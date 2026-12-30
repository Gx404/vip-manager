import { useState } from "react";
import { matchBrand } from "../../../shared/brands.ts";

export const initials = (name: string) => name.trim().match(/^[a-z0-9]{1,2}/i)?.[0].toUpperCase() ?? Array.from(name.trim())[0] ?? "订";
const mono = new Set([
  "openai", "grok", "notion", "cursor", "midjourney", "manus", "github", "capcut", "linear", "tailscale",
  "apple-tv", "apple-music", "dropbox", "shandun", "ppflight", "tianyi-cloud", "vmiss", "yunyoo",
]);

export function ServiceLogo({ name }: {name: string}) {
  const brand = matchBrand(name);
  const [failedPath, setFailedPath] = useState("");
  if (!brand || failedPath === brand.icon) {
    return <div className="service-logo logo-initial" title={name}><span aria-hidden="true">{initials(name)}</span></div>;
  }
  return (
    <div className={"service-logo" + (mono.has(brand.key) ? " mono" : "")} data-brand={brand.key} title={brand.label}>
      <img src={brand.icon} alt="" aria-hidden="true" width={44} height={44} loading="lazy" decoding="async"
        onError={() => setFailedPath(brand.icon)} />
    </div>
  );
}
