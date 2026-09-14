CREATE TABLE user_presence (
  user_id TEXT PRIMARY KEY NOT NULL,
  last_seen_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE user_logtime_daily (
  user_id TEXT NOT NULL,
  activity_date TEXT NOT NULL,
  seconds INTEGER NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, activity_date),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX idx_user_logtime_daily_user_date
ON user_logtime_daily(user_id, activity_date);

PRAGMA optimize;
