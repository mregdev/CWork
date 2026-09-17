import { getDb } from './db';
import { projectInfo } from '../project-reviews';
import type { EvaluationRequestSummary } from '../profile-types';

export const MAX_PENDING_REVIEWS = 2;
export const REVIEW_LEASE_MS = 24 * 60 * 60 * 1000;

export async function releaseExpiredEvaluationClaims(now = Date.now()) {
  const db = getDb();
  const cutoff = new Date(now - REVIEW_LEASE_MS).toISOString();
  const expired = `SELECT q.evaluation_id FROM evaluation_requests q
    WHERE q.status='claimed' AND q.claimed_at <= ?
      AND NOT EXISTS(SELECT 1 FROM peer_reviews r WHERE r.evaluation_id=q.evaluation_id AND r.status='completed')
      AND NOT EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=q.evaluation_id)`;
  await db.batch([
    db.prepare(`DELETE FROM peer_reviews WHERE status='pending' AND evaluation_id IN (${expired})`).bind(cutoff),
    db.prepare(`UPDATE evaluation_requests SET status='open',reviewer_id=NULL,claimed_at=NULL,completed_at=NULL
      WHERE evaluation_id IN (${expired})`).bind(cutoff),
  ]);
}

type RequestRow = Omit<EvaluationRequestSummary, 'title' | 'decisionFinalized'> & {
  decisionFinalized: number;
};

function titled(row: RequestRow): EvaluationRequestSummary {
  return {
    ...row,
    status: row.decisionFinalized ? 'completed' : row.status,
    decisionFinalized: Boolean(row.decisionFinalized),
    title: projectInfo(row.scope, row.itemId)?.title ?? row.itemId,
  };
}

export async function visibleEvaluationRequests(userId: string) {
  await releaseExpiredEvaluationClaims();
  const rows = await getDb().prepare(`SELECT q.id, q.evaluation_id AS evaluationId,
    q.owner_id AS ownerId, owner.username, owner.display_name AS displayName,
    q.reviewer_id AS reviewerId, reviewer.username AS reviewerUsername,
    reviewer.display_name AS reviewerName, e.scope, e.item_id AS itemId,
    q.status, q.created_at AS createdAt, q.claimed_at AS claimedAt,
    q.completed_at AS completedAt, r.status AS reviewStatus,
    r.feedback_at AS feedbackAt,
    EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=q.evaluation_id) AS decisionFinalized
    FROM evaluation_requests q
    JOIN evaluations e ON e.id=q.evaluation_id
    JOIN users owner ON owner.id=q.owner_id
    LEFT JOIN users reviewer ON reviewer.id=q.reviewer_id
    LEFT JOIN peer_reviews r ON r.evaluation_id=q.evaluation_id AND r.reviewer_id=q.reviewer_id
    WHERE q.status='open' OR q.owner_id=? OR q.reviewer_id=?
    ORDER BY CASE q.status WHEN 'open' THEN 0 WHEN 'claimed' THEN 1 ELSE 2 END,
      q.created_at DESC`)
    .bind(userId, userId).all<RequestRow>();
  return rows.results.map(titled);
}

export async function projectEvaluationRequests(userId: string, scope: string, itemId: string) {
  await releaseExpiredEvaluationClaims();
  const rows = await getDb().prepare(`SELECT q.id, q.evaluation_id AS evaluationId,
    q.owner_id AS ownerId, owner.username, owner.display_name AS displayName,
    q.reviewer_id AS reviewerId, reviewer.username AS reviewerUsername,
    reviewer.display_name AS reviewerName, e.scope, e.item_id AS itemId,
    q.status, q.created_at AS createdAt, q.claimed_at AS claimedAt,
    q.completed_at AS completedAt, r.status AS reviewStatus,
    r.feedback_at AS feedbackAt,
    EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=q.evaluation_id) AS decisionFinalized
    FROM evaluation_requests q
    JOIN evaluations e ON e.id=q.evaluation_id
    JOIN users owner ON owner.id=q.owner_id
    LEFT JOIN users reviewer ON reviewer.id=q.reviewer_id
    LEFT JOIN peer_reviews r ON r.evaluation_id=q.evaluation_id AND r.reviewer_id=q.reviewer_id
    WHERE q.owner_id=? AND e.scope=? AND e.item_id=?
    ORDER BY q.created_at DESC`)
    .bind(userId, scope, itemId).all<RequestRow>();
  return rows.results.map(titled);
}
