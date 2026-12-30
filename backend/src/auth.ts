import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Config } from "./config.ts";
import { ApiError } from "./errors.ts";
import { transaction } from "./database.ts";
import { assertPasswordLength, PASSWORD_MIN_LENGTH } from "./password-policy.ts";

const scryptOptions = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const derive = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, salt, 64, scryptOptions, (error, key) => error ? reject(error) : resolve(key));
});

/** Hash a password using a unique random salt; never persist plaintext passwords. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return "scrypt:" + salt + ":" + (await derive(password, salt)).toString("hex");
}

/** Constant-time hash comparison for passwords created by hashPassword. */
export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [scheme, salt, digest] = encoded.split(":");
  if (scheme !== "scrypt" || !/^[a-f0-9]{32}$/.test(salt ?? "") || !/^[a-f0-9]{128}$/.test(digest ?? "")) return false;
  return timingSafeEqual(await derive(password, salt), Buffer.from(digest, "hex"));
}

export const digestToken = (token: string) => createHash("sha256").update(token).digest("hex");
export type User = { id: number; username: string };
export const tokenScopes = ["read", "read_write", "full"] as const;
type Scope = typeof tokenScopes[number];

/** Normalize IPv4-mapped peers so the same client cannot get separate IPv4/IPv6 buckets. */
export function normalizeClientIp(ip: string): string { return ip.trim().toLowerCase().replace(/^::ffff:/, ""); }
export function isLoopbackIp(ip: string): boolean { return ip === "::1" || /^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(ip); }
/** A username cannot lock every other account sharing its client/proxy address. */
export function loginAttemptKey(ip: string, username: string): string { return digestToken(`${normalizeClientIp(ip)}:${username}`); }

function generatedPassword(filename: string): string {
  mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  try {
    writeFileSync(filename, randomBytes(24).toString("base64url") + "\n", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw new Error("无法写入初始密码文件。");
  }
  const info = lstatSync(filename);
  if (!info.isFile() || info.size !== 33 || (process.platform !== "win32" && (info.mode & 0o077))) {
    throw new Error("初始密码文件格式或权限无效。");
  }
  const password = readFileSync(filename, "utf8").trimEnd();
  if (!/^[A-Za-z0-9_-]{32}$/.test(password)) throw new Error("初始密码文件格式无效。");
  return password;
}

/** Bootstrap a single owner only on an empty database; environment changes never reset passwords. */
export async function bootstrapAdmin(db: DatabaseSync, config: Config): Promise<void> {
  if (db.prepare("SELECT id FROM users LIMIT 1").get()) return;
  const password = config.adminPassword || (config.adminBootstrapFile && generatedPassword(config.adminBootstrapFile));
  if (!password) throw new Error(`首次启动必须配置 ADMIN_PASSWORD（至少 ${PASSWORD_MIN_LENGTH} 个字符）。`);
  assertPasswordLength(password, "初始管理员密码");
  const hash = await hashPassword(password);
  transaction(db, () => {
    if (!db.prepare("SELECT id FROM users LIMIT 1").get()) {
      db.prepare("INSERT INTO users (username,password_hash,created_at) VALUES (?,?,?)").run(config.adminUsername, hash, Date.now());
    }
  });
}

/** Persistent composite login limits with bounded password work and short loopback recovery. */
export class AuthService {
  private db: DatabaseSync;
  private config: Config;
  private clock: () => number;
  private pending = 0;
  private warnedLoopback = false;
  constructor(db: DatabaseSync, config: Config, clock: () => number = Date.now) { this.db = db; this.config = config; this.clock = clock; }

  async login(username: string, password: string, ip: string): Promise<{ token: string; user: User }> {
    const now = this.clock();
    const loopback = isLoopbackIp(normalizeClientIp(ip));
    const windowMs = loopback ? 30_000 : 900_000;
    if (loopback && !this.warnedLoopback) {
      this.warnedLoopback = true;
      console.warn("登录来源为回环地址：使用 30 秒短限流窗口。若经过反向代理，请检查 TRUST_PROXY、可信代理网段和 X-Forwarded-For 传递；不会自动信任转发头。");
    }
    const key = loginAttemptKey(ip, username);
    this.db.prepare("DELETE FROM login_attempts WHERE expires_at<=?").run(now);
    const limit = this.db.prepare("SELECT failures,expires_at FROM login_attempts WHERE key=?").get(key);
    if (limit && Number(limit.expires_at) > now && Number(limit.failures) >= 10) {
      const seconds = Math.max(1, Math.ceil((Number(limit.expires_at) - now) / 1000));
      throw new ApiError(429, `尝试次数过多，请 ${seconds} 秒后再试。`, "RATE_LIMITED", seconds);
    }
    if (this.pending >= 2) throw new ApiError(429, "登录校验繁忙，请稍后重试。", "LOGIN_BUSY", 1);
    if (!limit && Number(this.db.prepare("SELECT count(*) AS count FROM login_attempts").get()?.count) >= 10_000) {
      throw new ApiError(429, "登录请求较多，请稍后重试。", "LOGIN_BUSY", 30);
    }
    // Reserve an attempt before awaiting scrypt, so parallel requests cannot bypass the limit.
    this.db.prepare(`INSERT INTO login_attempts(key,failures,expires_at) VALUES(?,1,?)
      ON CONFLICT(key) DO UPDATE SET failures=CASE WHEN expires_at<=? THEN 1 ELSE failures+1 END,
      expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END`)
      .run(key, now + windowMs, now, now);
    const owner = this.db.prepare("SELECT id,username,password_hash FROM users ORDER BY id LIMIT 1").get();
    this.pending++;
    let verified: boolean;
    try { verified = owner ? await verifyPassword(password, String(owner.password_hash)) : false; }
    finally { this.pending--; }
    if (!owner || String(owner.username) !== username || !verified) throw new ApiError(401, "账号或密码不正确。", "INVALID_CREDENTIALS");
    const token = randomBytes(32).toString("base64url");
    transaction(this.db, () => {
      this.db.prepare("DELETE FROM login_attempts WHERE key=? OR expires_at<=?").run(key, now);
      this.db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(now);
      this.db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").run(digestToken(token), Number(owner.id), now + this.config.sessionSeconds * 1000);
    });
    return { token, user: { id: Number(owner.id), username: String(owner.username) } };
  }

  session(token: string): User | null {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const row = this.db.prepare(`SELECT users.id,users.username FROM sessions JOIN users ON users.id=sessions.user_id
      WHERE sessions.token_hash=? AND sessions.expires_at>?`).get(digestToken(token), Date.now());
    return row ? { id: Number(row.id), username: String(row.username) } : null;
  }

  createToken(owner: number, name: string, scopes: Scope) {
    const token = "vip_" + randomBytes(32).toString("base64url");
    const item = { id: randomUUID(), name, tokenPrefix: token.slice(0, 12), scopes, createdAt: this.clock(), lastUsedAt: null };
    this.db.prepare(`INSERT INTO api_tokens(id,user_id,name,token_prefix,token_hash,scopes,created_at)
      VALUES(?,?,?,?,?,?,?)`).run(item.id, owner, name, item.tokenPrefix, digestToken(token), scopes, item.createdAt);
    return { item, token };
  }

  listTokens(owner: number) {
    return this.db.prepare(`SELECT id,name,token_prefix AS tokenPrefix,scopes,created_at AS createdAt,last_used_at AS lastUsedAt
      FROM api_tokens WHERE user_id=? AND revoked_at IS NULL ORDER BY created_at DESC,id`).all(owner);
  }

  revokeToken(owner: number, id: string): void {
    const result = this.db.prepare("UPDATE api_tokens SET revoked_at=? WHERE user_id=? AND id=? AND revoked_at IS NULL")
      .run(this.clock(), owner, id);
    if (!result.changes) throw new ApiError(404, "令牌不存在或已吊销。", "NOT_FOUND");
  }

  bearer(header: string): { user: User; scopes: Scope; tokenId: string } {
    const token = /^Bearer +(vip_[A-Za-z0-9_-]{43})$/i.exec(header)?.[1];
    const row = token && this.db.prepare(`SELECT users.id,users.username,t.scopes,t.id AS tokenId
      FROM api_tokens t JOIN users ON users.id=t.user_id WHERE t.token_hash=? AND t.revoked_at IS NULL`)
      .get(digestToken(token));
    if (!row) throw new ApiError(401, "API 令牌无效或已吊销。", "INVALID_TOKEN");
    return { user: { id: Number(row.id), username: String(row.username) }, scopes: row.scopes as Scope, tokenId: String(row.tokenId) };
  }

  recordTokenUse(tokenId: string): void {
    if (!this.db.prepare("UPDATE api_tokens SET last_used_at=? WHERE id=? AND revoked_at IS NULL")
      .run(this.clock(), tokenId).changes) {
      throw new ApiError(401, "API 令牌无效或已吊销。", "INVALID_TOKEN");
    }
  }

  logout(token: string): void {
    this.db.prepare("DELETE FROM sessions WHERE token_hash=?").run(digestToken(token));
  }
}
