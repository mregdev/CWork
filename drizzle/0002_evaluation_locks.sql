CREATE TABLE evaluation_locks (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

ALTER TABLE evaluations ADD COLUMN details_json TEXT;
