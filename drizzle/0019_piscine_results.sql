ALTER TABLE piscine_clock ADD COLUMN results_published_at TEXT;
ALTER TABLE piscine_clock ADD COLUMN results_published_by TEXT REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE piscine_cycle_members (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL
);

CREATE TABLE piscine_results (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('passed', 'failed')),
  decided_at TEXT NOT NULL,
  decided_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX idx_piscine_results_decision ON piscine_results(decision);

INSERT INTO piscine_cycle_members (user_id, joined_at)
SELECT users.id, COALESCE(
  (SELECT started_at FROM piscine_clock WHERE id = 1),
  strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
)
FROM users
WHERE EXISTS(SELECT 1 FROM piscine_clock WHERE id = 1 AND active = 1)
  AND NOT EXISTS (
    SELECT 1 FROM progress cursus
    WHERE cursus.user_id = users.id
      AND cursus.scope = 'cursus'
      AND cursus.item_id = 'm0'
      AND cursus.status IN ('active', 'revision', 'passed')
  );

PRAGMA optimize;
