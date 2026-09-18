import { getDb } from './db';

const POOL_DURATION_MS = 3 * 24 * 60 * 60 * 1000;

type EnrollmentExpiryRow = {
  user_id: string;
  scope: 'piscine';
  item_id: string;
  created_at: string;
  deadline_at: string | null;
};

/** Record a failed attempt for an unsubmitted pool enrollment after its
 * three-day window. The enrollment is removed so it can be retried. */
export async function expireOverduePiscineEnrollments(userId?: string) {
  const db = getDb();
  const query = `SELECT r.user_id, r.scope, r.item_id, r.created_at, r.deadline_at
    FROM project_enrollments r
    WHERE r.scope = 'piscine'
      ${userId ? 'AND r.user_id = ?' : ''}
      AND r.evaluation_paused_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM evaluations e JOIN evaluation_decisions d ON d.evaluation_id=e.id
        WHERE e.user_id=r.user_id AND e.scope=r.scope AND e.item_id=r.item_id
          AND e.created_at >= r.created_at
      )
      AND NOT EXISTS (
        SELECT 1 FROM evaluations e JOIN evaluation_requests q ON q.evaluation_id=e.id
        WHERE e.user_id=r.user_id AND e.scope=r.scope AND e.item_id=r.item_id
          AND e.created_at >= r.created_at AND q.status='claimed'
      )`;
  const rows = await (userId ? db.prepare(query).bind(userId) : db.prepare(query))
    .all<EnrollmentExpiryRow>();
  const overdue = rows.results.filter((row) => {
    const deadline = row.deadline_at
      ? Date.parse(row.deadline_at)
      : Date.parse(row.created_at) + POOL_DURATION_MS;
    return Number.isFinite(deadline) && deadline <= Date.now();
  });
  if (!overdue.length) return 0;

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  for (const row of overdue) {
    const deadline = row.deadline_at ?? new Date(Date.parse(row.created_at) + POOL_DURATION_MS).toISOString();
    statements.push(
      db.prepare(`UPDATE evaluation_requests SET status='cancelled',completed_at=?
        WHERE owner_id=? AND status='open' AND evaluation_id IN (
          SELECT e.id FROM evaluations e
          WHERE e.user_id=? AND e.scope='piscine' AND e.item_id=? AND e.created_at>=?
        )`).bind(now, row.user_id, row.user_id, row.item_id, row.created_at),
      db.prepare(`INSERT INTO evaluation_activity
        (id,request_id,evaluation_id,owner_id,reviewer_id,event_type,detail,created_at)
        SELECT lower(hex(randomblob(16))),q.id,q.evaluation_id,q.owner_id,q.reviewer_id,'expired',
          'Projenin kalan teslim süresi değerlendirme üstlenilmeden doldu.',?
        FROM evaluation_requests q JOIN evaluations e ON e.id=q.evaluation_id
        WHERE q.owner_id=? AND q.status='cancelled' AND q.completed_at=?
          AND q.reviewer_id IS NULL AND e.scope='piscine' AND e.item_id=? AND e.created_at>=?
          AND NOT EXISTS(SELECT 1 FROM evaluation_activity a
            WHERE a.request_id=q.id AND a.event_type='expired' AND a.created_at=?)`)
        .bind(now, row.user_id, now, row.item_id, row.created_at, now),
      db.prepare(`INSERT INTO evaluations
        (id, user_id, scope, item_id, exercise_id, outcome, score, summary, reviewer, created_at)
        SELECT ?, r.user_id, 'piscine', r.item_id, NULL, 'revision', 0,
          'Süre doldu: yaklaşık 3 günlük teslim süresi içinde proje teslim edilmedi.',
          '53 System', ?
        FROM project_enrollments r
        WHERE r.user_id = ? AND r.scope = 'piscine' AND r.item_id = ?
          AND r.created_at = ? AND (r.deadline_at = ? OR r.deadline_at IS NULL)
          AND r.evaluation_paused_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM evaluations e JOIN evaluation_decisions d ON d.evaluation_id=e.id
            WHERE e.user_id=r.user_id AND e.scope=r.scope AND e.item_id=r.item_id
              AND e.created_at >= r.created_at
          )
          AND NOT EXISTS (
            SELECT 1 FROM evaluations e JOIN evaluation_requests q ON q.evaluation_id=e.id
            WHERE e.user_id=r.user_id AND e.scope=r.scope AND e.item_id=r.item_id
              AND e.created_at >= r.created_at AND q.status='claimed'
          )`)
        .bind(crypto.randomUUID(), now, row.user_id, row.item_id, row.created_at, deadline),
      db.prepare(`DELETE FROM project_enrollments
        WHERE user_id = ? AND scope = 'piscine' AND item_id = ? AND created_at = ?
          AND (deadline_at = ? OR deadline_at IS NULL) AND evaluation_paused_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM evaluations e JOIN evaluation_decisions d ON d.evaluation_id=e.id
            WHERE e.user_id=project_enrollments.user_id AND e.scope=project_enrollments.scope
              AND e.item_id=project_enrollments.item_id AND e.created_at>=project_enrollments.created_at
          )
          AND NOT EXISTS (
            SELECT 1 FROM evaluations e JOIN evaluation_requests q ON q.evaluation_id=e.id
            WHERE e.user_id=project_enrollments.user_id AND e.scope=project_enrollments.scope
              AND e.item_id=project_enrollments.item_id AND e.created_at>=project_enrollments.created_at
              AND q.status='claimed'
          )`)
        .bind(row.user_id, row.item_id, row.created_at, deadline),
    );
  }
  await db.batch(statements);
  return overdue.length;
}
