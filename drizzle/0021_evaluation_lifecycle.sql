-- Every learner starts the evaluation economy from the same baseline.
UPDATE users SET evaluation_points = 10;

-- The legacy column default was 50. Application registration writes 10
-- explicitly; this trigger also protects imports that omit the column.
CREATE TRIGGER normalize_new_user_evaluation_points
AFTER INSERT ON users
WHEN NEW.evaluation_points = 50
BEGIN
  UPDATE users SET evaluation_points = 10 WHERE id = NEW.id;
END;

ALTER TABLE project_enrollments ADD COLUMN evaluation_paused_at TEXT;
ALTER TABLE evaluation_requests ADD COLUMN reviewer_point_eligible INTEGER NOT NULL DEFAULT 1
  CHECK (reviewer_point_eligible IN (0, 1));
ALTER TABLE evaluation_requests ADD COLUMN claimed_via_staff_panel INTEGER NOT NULL DEFAULT 0
  CHECK (claimed_via_staff_panel IN (0, 1));

CREATE TABLE evaluation_activity (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL REFERENCES evaluation_requests(id) ON DELETE CASCADE,
  evaluation_id TEXT NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'opened', 'claimed', 'cancelled_by_reviewer', 'cancelled_by_owner',
    'cancelled_by_admin', 'expired', 'completed', 'reopened', 'admin_reopened'
  )),
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_evaluation_activity_created
ON evaluation_activity(created_at DESC);

CREATE INDEX idx_evaluation_activity_people
ON evaluation_activity(owner_id, reviewer_id, created_at DESC);

CREATE TABLE evaluation_point_transactions (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL REFERENCES evaluation_requests(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delta INTEGER NOT NULL CHECK (delta IN (-1, 1)),
  reason TEXT NOT NULL CHECK (reason IN ('review_completed', 'project_evaluated')),
  created_at TEXT NOT NULL,
  UNIQUE(request_id, user_id)
);

CREATE INDEX idx_evaluation_point_transactions_user
ON evaluation_point_transactions(user_id, created_at DESC);

CREATE TABLE evaluation_point_admin_adjustments (
  id TEXT PRIMARY KEY NOT NULL,
  admin_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_scope TEXT NOT NULL CHECK (target_scope IN ('user', 'piscine')),
  delta INTEGER NOT NULL CHECK (delta BETWEEN -100 AND 100 AND delta != 0),
  affected_users INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  applied_at TEXT
);

CREATE INDEX idx_evaluation_point_admin_adjustments_created
ON evaluation_point_admin_adjustments(created_at DESC);

CREATE TRIGGER apply_evaluation_point_transaction
AFTER INSERT ON evaluation_point_transactions
BEGIN
  UPDATE users
  SET evaluation_points = MIN(100, MAX(-5, evaluation_points + NEW.delta))
  WHERE id = NEW.user_id;
END;

PRAGMA optimize;
