ALTER TABLE evaluations ADD COLUMN submission_enrollment_at TEXT;
ALTER TABLE evaluations ADD COLUMN submission_cycle_at TEXT;

-- A runner result may arrive after a withdrawal, a new pool or expiry.
-- Abort the entire grade/progress batch rather than restoring stale data.
CREATE TRIGGER guard_automated_submission BEFORE INSERT ON evaluations
WHEN NEW.scope = 'piscine' AND NEW.reviewer = 'CWork Tester'
  AND NEW.submission_enrollment_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'stale_submission') WHERE
    NOT EXISTS (SELECT 1 FROM project_enrollments r
      WHERE r.user_id=NEW.user_id AND r.scope=NEW.scope AND r.item_id=NEW.item_id
        AND r.created_at=NEW.submission_enrollment_at)
    OR COALESCE(NEW.submission_cycle_at, '') !=
       COALESCE((SELECT started_at FROM piscine_clock WHERE id=1), '')
    OR EXISTS (SELECT 1 FROM evaluations e WHERE e.user_id=NEW.user_id
      AND e.scope=NEW.scope AND e.item_id=NEW.item_id
      AND e.created_at >= NEW.submission_enrollment_at)
    OR EXISTS (SELECT 1 FROM piscine_clock c WHERE c.id=1 AND c.active=1
      AND NOT EXISTS (SELECT 1 FROM progress p WHERE p.user_id=NEW.user_id
        AND p.scope='cursus' AND p.item_id='m0' AND p.status IN ('active','revision','passed'))
      AND (c.results_published_at IS NOT NULL
        OR NOT EXISTS (SELECT 1 FROM piscine_cycle_members m WHERE m.user_id=NEW.user_id)
        OR julianday(c.ends_at) + COALESCE((SELECT extra_days FROM piscine_time_adjustments a
          WHERE a.user_id=NEW.user_id),0) <= julianday('now')));
END;

CREATE TABLE admin_activity (
  id TEXT PRIMARY KEY NOT NULL,
  admin_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  target_id TEXT,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_admin_activity_date ON admin_activity(created_at DESC);
