CREATE TABLE evaluation_decisions (
  evaluation_id TEXT PRIMARY KEY REFERENCES evaluations(id) ON DELETE CASCADE,
  peer_review_id TEXT NOT NULL UNIQUE REFERENCES peer_reviews(id) ON DELETE CASCADE,
  peer_score REAL NOT NULL CHECK(peer_score BETWEEN 0 AND 100),
  score REAL NOT NULL CHECK(score BETWEEN 0 AND 100),
  outcome TEXT NOT NULL CHECK(outcome IN ('passed','revision')),
  policy_version TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
