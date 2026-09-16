-- A decision written by an older release already represents a final grade.
-- The two-message workflow introduced later must not reopen or zero it.
UPDATE evaluation_requests
SET status = 'completed',
    completed_at = COALESCE(
      completed_at,
      (SELECT d.created_at FROM evaluation_decisions d
       WHERE d.evaluation_id = evaluation_requests.evaluation_id),
      (SELECT r.completed_at FROM peer_reviews r
       WHERE r.evaluation_id = evaluation_requests.evaluation_id
       ORDER BY r.completed_at DESC LIMIT 1)
    )
WHERE status = 'claimed'
  AND EXISTS (
    SELECT 1 FROM evaluation_decisions d
    WHERE d.evaluation_id = evaluation_requests.evaluation_id
  );

PRAGMA optimize;
