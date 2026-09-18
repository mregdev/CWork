import { getDb } from './db';
import { projectInfo } from '../project-reviews';
import type { EvaluationRequestSummary } from '../profile-types';
import {
  releaseExpiredEvaluationClaims,
  REVIEW_LEASE_MS,
} from './evaluation-lifecycle';
import { ordinaryEvaluationProjectIds } from './evaluation-eligibility';

export const MAX_PENDING_REVIEWS = 1;
export { releaseExpiredEvaluationClaims, REVIEW_LEASE_MS };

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

export async function visibleEvaluationRequests(userId: string, privilegedPanel = false) {
  await releaseExpiredEvaluationClaims();
  const rows = await getDb().prepare(`SELECT q.id, q.evaluation_id AS evaluationId,
    q.owner_id AS ownerId, owner.username, owner.display_name AS displayName,
    q.reviewer_id AS reviewerId, reviewer.username AS reviewerUsername,
    reviewer.display_name AS reviewerName, e.scope, e.item_id AS itemId,
    e.outcome AS automatedOutcome,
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
  const allowed = privilegedPanel ? null : await ordinaryEvaluationProjectIds(userId);
  return rows.results
    .filter((row) => row.status !== 'open' || row.ownerId === userId ||
      row.reviewerId === userId || row.scope !== 'piscine' || allowed?.has(row.itemId))
    .map(titled);
}

export async function projectEvaluationRequests(userId: string, scope: string, itemId: string) {
  await releaseExpiredEvaluationClaims();
  const rows = await getDb().prepare(`SELECT q.id, q.evaluation_id AS evaluationId,
    q.owner_id AS ownerId, owner.username, owner.display_name AS displayName,
    q.reviewer_id AS reviewerId, reviewer.username AS reviewerUsername,
    reviewer.display_name AS reviewerName, e.scope, e.item_id AS itemId,
    e.outcome AS automatedOutcome,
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
