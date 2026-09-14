CREATE TABLE peer_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  evaluation_id TEXT NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
  reviewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  rubric_json TEXT NOT NULL,
  answers_json TEXT,
  score INTEGER CHECK (score >= 0 AND score <= 100),
  reviewer_comment TEXT,
  student_comment TEXT,
  feedback_rating INTEGER CHECK (feedback_rating >= 1 AND feedback_rating <= 5),
  feedback_json TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  feedback_at TEXT,
  UNIQUE (evaluation_id, reviewer_id)
);
CREATE INDEX idx_peer_reviews_reviewer_status ON peer_reviews(reviewer_id, status, created_at DESC);
PRAGMA optimize;
