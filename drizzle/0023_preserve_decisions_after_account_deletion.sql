-- A student account can be deleted without revoking grades that were already
-- finalized for other learners. The review itself remains personal data and is
-- removed with the reviewer; the immutable grading decision keeps its score.
CREATE TABLE evaluation_decisions_preserved (
  evaluation_id TEXT PRIMARY KEY REFERENCES evaluations(id) ON DELETE CASCADE,
  peer_review_id TEXT UNIQUE REFERENCES peer_reviews(id) ON DELETE SET NULL,
  peer_score REAL NOT NULL CHECK(peer_score BETWEEN 0 AND 100),
  score REAL NOT NULL CHECK(score BETWEEN 0 AND 125),
  outcome TEXT NOT NULL CHECK(outcome IN ('passed','revision')),
  policy_version TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

INSERT INTO evaluation_decisions_preserved(
  evaluation_id, peer_review_id, peer_score, score, outcome, policy_version, reason, created_at
)
SELECT evaluation_id, peer_review_id, peer_score, score, outcome, policy_version, reason, created_at
FROM evaluation_decisions;

DROP TABLE evaluation_decisions;
ALTER TABLE evaluation_decisions_preserved RENAME TO evaluation_decisions;

PRAGMA optimize;
