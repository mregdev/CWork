CREATE TABLE security_rate_limits (
  bucket_key TEXT PRIMARY KEY NOT NULL,
  window_started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_security_rate_limits_updated
ON security_rate_limits(updated_at);

PRAGMA optimize;
