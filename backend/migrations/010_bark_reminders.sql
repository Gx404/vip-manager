CREATE TABLE IF NOT EXISTS reminder_rollout (
    id INTEGER PRIMARY KEY CHECK (id=1),
    started_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS bark_existing_periods (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subscription_id TEXT NOT NULL,
    end_date TEXT NOT NULL,
    PRIMARY KEY (user_id,subscription_id,end_date)
) STRICT;

INSERT OR IGNORE INTO bark_existing_periods(user_id,subscription_id,end_date)
SELECT user_id,id,end_date FROM subscriptions WHERE NOT EXISTS(SELECT 1 FROM reminder_rollout);
INSERT OR IGNORE INTO reminder_rollout(id,started_at) VALUES (1,unixepoch()*1000);

CREATE TABLE IF NOT EXISTS bark_notification_deliveries (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_key TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel = 'bark'),
  subscription_id TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reminder_days INTEGER NOT NULL CHECK(reminder_days BETWEEN 0 AND 365),
  status TEXT NOT NULL CHECK(status IN ('pending','sent','failed','uncertain')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  last_error TEXT,
  sent_at INTEGER,
  next_attempt_at INTEGER,
  claim_token TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,notification_key,channel)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_bark_notification_user_status ON bark_notification_deliveries(user_id,status,updated_at);

CREATE TABLE IF NOT EXISTS bark_test_attempts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  attempted_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','sent','failed','uncertain')),
  last_error TEXT
) STRICT;
