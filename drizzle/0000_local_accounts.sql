CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL,
  username_normalized TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_iterations INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_users_username_normalized
ON users(username_normalized);

CREATE UNIQUE INDEX idx_users_single_owner
ON users(role)
WHERE role = 'owner';

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX idx_sessions_user_id
ON sessions(user_id);

CREATE INDEX idx_sessions_expires_at
ON sessions(expires_at);

CREATE TABLE progress (
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('piscine', 'cursus')),
  item_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('locked', 'queued', 'active', 'revision', 'passed')),
  completed INTEGER NOT NULL DEFAULT 0,
  current_exercise TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, scope, item_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX idx_progress_user_scope
ON progress(user_id, scope);

PRAGMA optimize;
