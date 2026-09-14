CREATE TABLE evaluation_requests (
  id TEXT PRIMARY KEY NOT NULL,
  evaluation_id TEXT NOT NULL UNIQUE REFERENCES evaluations(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'completed', 'cancelled')),
  created_at TEXT NOT NULL,
  claimed_at TEXT,
  completed_at TEXT
);

CREATE INDEX idx_evaluation_requests_open
ON evaluation_requests(status, created_at DESC);

CREATE INDEX idx_evaluation_requests_participants
ON evaluation_requests(owner_id, reviewer_id, status);

CREATE TABLE evaluation_admin_actions (
  evaluation_id TEXT PRIMARY KEY NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
  admin_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('invalidated', 'cheating')),
  score_override INTEGER NOT NULL CHECK (score_override IN (-53, 0)),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_evaluation_admin_actions_admin
ON evaluation_admin_actions(admin_id, created_at DESC);

PRAGMA optimize;
