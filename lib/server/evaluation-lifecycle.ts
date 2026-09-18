import { getDb } from './db';
import { projectInfo } from '../project-reviews';
import type { EvaluationActivityItem } from '../profile-types';

export const REVIEW_LEASE_MS = 6 * 60 * 60 * 1000;
export const REVIEW_RECLAIM_COOLDOWN_MS = 15 * 60 * 1000;

type ExpiredClaim = {
  requestId: string;
  evaluationId: string;
  ownerId: string;
  reviewerId: string;
  scope: 'piscine' | 'cursus';
  itemId: string;
  claimedAt: string;
  deadlineAt: string | null;
  pausedAt: string | null;
};

export function resumedDeadline(deadlineAt: string | null, pausedAt: string | null, resumedAt: string) {
  if (!deadlineAt || !pausedAt) return deadlineAt;
  const deadline = Date.parse(deadlineAt);
  const paused = Date.parse(pausedAt);
  const resumed = Date.parse(resumedAt);
  if (![deadline, paused, resumed].every(Number.isFinite)) return deadlineAt;
  return new Date(deadline + Math.max(0, resumed - paused)).toISOString();
}

export async function releaseExpiredEvaluationClaims(now = Date.now()) {
  const db = getDb();
  const cutoff = new Date(now - REVIEW_LEASE_MS).toISOString();
  const rows = await db.prepare(`SELECT q.id AS requestId,q.evaluation_id AS evaluationId,
    q.owner_id AS ownerId,q.reviewer_id AS reviewerId,e.scope,e.item_id AS itemId,
    q.claimed_at AS claimedAt,r.deadline_at AS deadlineAt,
    r.evaluation_paused_at AS pausedAt
    FROM evaluation_requests q
    JOIN evaluations e ON e.id=q.evaluation_id
    LEFT JOIN project_enrollments r ON r.user_id=q.owner_id
      AND r.scope=e.scope AND r.item_id=e.item_id
    WHERE q.status='claimed' AND q.claimed_at <= ?
      AND NOT EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=q.evaluation_id)`)
    .bind(cutoff).all<ExpiredClaim>();
  if (!rows.results.length) return 0;

  const resumedAt = new Date(now).toISOString();
  for (const row of rows.results) {
    const deadlineAt = resumedDeadline(row.deadlineAt, row.pausedAt ?? row.claimedAt, resumedAt);
    const statements: D1PreparedStatement[] = [
      db.prepare(`DELETE FROM peer_reviews WHERE evaluation_id=? AND reviewer_id=?
        AND NOT EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=peer_reviews.evaluation_id)`)
        .bind(row.evaluationId, row.reviewerId),
      db.prepare(`UPDATE evaluation_requests SET status='cancelled',completed_at=?
        WHERE id=? AND status='claimed' AND reviewer_id=?`)
        .bind(resumedAt, row.requestId, row.reviewerId),
    ];
    if (row.scope === 'piscine') {
      statements.push(db.prepare(`UPDATE project_enrollments
        SET deadline_at=?,evaluation_paused_at=NULL
        WHERE user_id=? AND scope=? AND item_id=? AND evaluation_paused_at IS NOT NULL`)
        .bind(deadlineAt, row.ownerId, row.scope, row.itemId));
    }
    statements.push(db.prepare(`INSERT INTO evaluation_activity
      (id,request_id,evaluation_id,owner_id,reviewer_id,event_type,detail,created_at)
      SELECT ?,q.id,q.evaluation_id,q.owner_id,q.reviewer_id,'expired',
        'Değerlendirme 6 saat içinde tamamlanmadığı için iptal edildi.',?
      FROM evaluation_requests q WHERE q.id=? AND q.status='cancelled' AND q.completed_at=?
        AND NOT EXISTS(SELECT 1 FROM evaluation_activity a
          WHERE a.request_id=q.id AND a.event_type='expired' AND a.created_at=?)`)
      .bind(crypto.randomUUID(), resumedAt, row.requestId, resumedAt, resumedAt));
    await db.batch(statements);
  }
  return rows.results.length;
}

type ActivityRow = Omit<EvaluationActivityItem, 'title'>;

export async function evaluationActivity(userId: string): Promise<EvaluationActivityItem[]> {
  const rows = await getDb().prepare(`SELECT a.id,a.request_id AS requestId,
    a.evaluation_id AS evaluationId,a.owner_id AS ownerId,
    owner.username AS ownerUsername,owner.display_name AS ownerName,
    a.reviewer_id AS reviewerId,reviewer.username AS reviewerUsername,
    reviewer.display_name AS reviewerName,e.scope,e.item_id AS itemId,
    a.event_type AS eventType,a.detail,a.created_at AS createdAt
    FROM evaluation_activity a
    JOIN evaluations e ON e.id=a.evaluation_id
    JOIN users owner ON owner.id=a.owner_id
    LEFT JOIN users reviewer ON reviewer.id=a.reviewer_id
    WHERE a.owner_id=? OR a.reviewer_id=?
    ORDER BY a.created_at DESC,a.id DESC`)
    .bind(userId, userId).all<ActivityRow>();
  return rows.results.map((row) => ({
    ...row,
    title: projectInfo(row.scope, row.itemId)?.title ?? row.itemId,
  }));
}
