CREATE TABLE evaluations (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('piscine', 'cursus')),
  item_id TEXT NOT NULL,
  exercise_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('passed', 'revision')),
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100),
  summary TEXT NOT NULL,
  reviewer TEXT NOT NULL DEFAULT 'Codex',
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX idx_evaluations_user_created
ON evaluations(user_id, created_at DESC);

CREATE INDEX idx_evaluations_user_item
ON evaluations(user_id, scope, item_id, exercise_id);

PRAGMA optimize;
