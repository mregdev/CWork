import { getDb } from '@/lib/server/db';
import { profileApi, smallJson } from '@/lib/server/profile-api';
import { ProfileError, parseSaved } from '@/lib/server/profiles';
import { projectInfo, projectRubric, type Rubric } from '@/lib/project-reviews';
import type { PeerReview } from '@/lib/profile-types';
import { isRunnerResult } from '@/lib/evaluation-feedback';
import { MAX_PENDING_REVIEWS, releaseExpiredEvaluationClaims } from '@/lib/server/evaluation-requests';
import {
  ensurePiscineWriteAccess,
  piscineWriteAccess,
  PiscineReadOnlyError,
} from '@/lib/server/piscine-clock';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  return profileApi(request, async (user) => {
    await releaseExpiredEvaluationClaims();
    const row = await getDb().prepare(`SELECT q.id, q.status, q.evaluation_id AS evaluationId,
      q.owner_id AS ownerId, q.reviewer_id AS reviewerId,
      q.created_at AS createdAt, q.claimed_at AS claimedAt,
      q.completed_at AS completedAt, e.scope, e.item_id AS itemId, e.details_json,
      owner.username, owner.display_name AS displayName,
      reviewer.username AS reviewerUsername, reviewer.display_name AS reviewerName,
      r.id AS reviewId, r.status AS reviewStatus, r.rubric_json,
      r.answers_json, r.score, r.reviewer_comment, r.student_comment,
      r.feedback_rating, r.feedback_json, r.created_at AS reviewCreatedAt,
      r.completed_at AS reviewCompletedAt, r.feedback_at,
      d.evaluation_id AS decisionId, d.score AS finalScore, d.outcome AS finalOutcome
      FROM evaluation_requests q
      JOIN evaluations e ON e.id=q.evaluation_id
      JOIN users owner ON owner.id=q.owner_id
      LEFT JOIN users reviewer ON reviewer.id=q.reviewer_id
      LEFT JOIN peer_reviews r ON r.evaluation_id=q.evaluation_id AND r.reviewer_id=q.reviewer_id
      LEFT JOIN evaluation_decisions d ON d.evaluation_id=q.evaluation_id
      WHERE q.id=?`).bind(id).first<Record<string, unknown>>();
    if (!row) throw new ProfileError('Değerlendirme oturumu bulunamadı.', 404);
    const adminReadOnly = user.role === 'owner';
    if (!adminReadOnly && (!['claimed', 'completed'].includes(String(row.status)) ||
      (row.ownerId !== user.id && row.reviewerId !== user.id)))
      throw new ProfileError('Bu özel değerlendirme oturumuna erişimin yok.', 403);
    const info = projectInfo(String(row.scope), String(row.itemId));
    if (!info || typeof row.reviewId !== 'string')
      throw new ProfileError('Değerlendirme formu hazırlanamadı.', 409);
    const savedDetails = parseSaved<unknown>(row.details_json as string | null, null);
    const details = isRunnerResult(savedDetails, String(row.itemId)) ? savedDetails : null;
    const decisionFinalized = row.decisionId !== null;
    const revealScores = adminReadOnly || row.feedback_at !== null || decisionFinalized;
    const review: PeerReview = {
      id: row.reviewId,
      evaluation_id: String(row.evaluationId),
      reviewer_id: String(row.reviewerId),
      sessionId: String(row.id),
      reviewerUsername: String(row.reviewerUsername),
      reviewerName: String(row.reviewerName),
      status: row.reviewStatus as PeerReview['status'],
      rubric: parseSaved(String(row.rubric_json), { version: 'unavailable', title: 'Form okunamadı', criteria: [] } as Rubric),
      answers: revealScores ? parseSaved(row.answers_json as string | null, null) : null,
      score: revealScores && row.score !== null ? Number(row.score) : null,
      reviewer_comment: row.reviewer_comment as string | null,
      student_comment: row.student_comment as string | null,
      feedback_rating: row.feedback_rating === null ? null : Number(row.feedback_rating),
      feedback: parseSaved(row.feedback_json as string | null, null),
      created_at: String(row.reviewCreatedAt),
      completed_at: row.reviewCompletedAt as string | null,
      feedback_at: row.feedback_at as string | null,
      decisionFinalized,
    };
    const piscineReadOnly = row.scope === 'piscine'
      ? (await piscineWriteAccess(user.id)).readOnly
      : false;
    return {
      viewerId: user.id,
      viewerRole: user.role,
      piscineReadOnly,
      session: {
        id: row.id, status: row.status, evaluationId: row.evaluationId,
        ownerId: row.ownerId, reviewerId: row.reviewerId,
        username: row.username, displayName: row.displayName,
        reviewerUsername: row.reviewerUsername, reviewerName: row.reviewerName,
        scope: row.scope, itemId: row.itemId, title: info.title,
        createdAt: row.createdAt, claimedAt: row.claimedAt,
        completedAt: row.completedAt,
        repositoryUrl: details?.repositoryUrl ?? null,
        commitSha: details?.commitSha ?? null,
        automatedScore: adminReadOnly || decisionFinalized ? (details?.score ?? null) : null,
        finalScore: decisionFinalized && row.finalScore !== null ? Number(row.finalScore) : null,
        finalOutcome: decisionFinalized ? row.finalOutcome : null,
      },
      review,
    };
  });
}

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  return profileApi(request, async (user) => {
    try { await ensurePiscineWriteAccess(user.id); }
    catch (error) {
      if (error instanceof PiscineReadOnlyError) throw new ProfileError(error.message, 409);
      throw error;
    }
    const body = await smallJson(request);
    if (body.action !== 'claim') throw new ProfileError('Bilinmeyen değerlendirme işlemi.', 400);
    const db = getDb();
    await releaseExpiredEvaluationClaims();
    const row = await db.prepare(`SELECT q.evaluation_id, q.owner_id, e.scope, e.item_id
      FROM evaluation_requests q JOIN evaluations e ON e.id=q.evaluation_id
      WHERE q.id=? AND q.status='open' AND q.reviewer_id IS NULL`)
      .bind(id).first<{ evaluation_id: string; owner_id: string; scope: 'piscine'; item_id: string }>();
    if (!row) throw new ProfileError('Bu çağrı artık alınabilir değil.', 409);
    if (row.owner_id === user.id) throw new ProfileError('Kendi projenin değerlendirmesini üstlenemezsin.', 403);
    const reviewId = crypto.randomUUID();
    const now = new Date().toISOString();
    const [claimed, review] = await db.batch([
      db.prepare(`UPDATE evaluation_requests SET reviewer_id=?,status='claimed',claimed_at=?
        WHERE id=? AND status='open' AND reviewer_id IS NULL
          AND (SELECT COUNT(*) FROM evaluation_requests busy
            WHERE busy.reviewer_id=? AND busy.status='claimed'
              AND EXISTS(SELECT 1 FROM peer_reviews r WHERE r.evaluation_id=busy.evaluation_id AND r.status='pending')) < ?`)
        .bind(user.id, now, id, user.id, MAX_PENDING_REVIEWS),
      db.prepare(`INSERT INTO peer_reviews(id,evaluation_id,reviewer_id,rubric_json,created_at)
        SELECT ?,q.evaluation_id,?, ?,? FROM evaluation_requests q
        WHERE q.id=? AND q.reviewer_id=? AND q.status='claimed'
          AND NOT EXISTS(SELECT 1 FROM peer_reviews r WHERE r.evaluation_id=q.evaluation_id)`)
        .bind(reviewId, user.id, JSON.stringify(projectRubric(row.scope, row.item_id)), now, id, user.id),
    ]);
    if (claimed.meta.changes && !review.meta.changes) {
      // Repair an inconsistent legacy row instead of leaving an inaccessible
      // claimed session without a review form.
      await db.prepare(`UPDATE evaluation_requests
        SET status='cancelled',completed_at=?
        WHERE id=? AND reviewer_id=? AND status='claimed'
          AND NOT EXISTS(SELECT 1 FROM peer_reviews r
            WHERE r.evaluation_id=evaluation_requests.evaluation_id AND r.reviewer_id=?)`)
        .bind(now, id, user.id, user.id).run();
    }
    if (!claimed.meta.changes || !review.meta.changes)
      throw new ProfileError('Çağrı artık uygun değil veya iki bekleyen değerlendirme sınırına ulaştın. Önce üstlendiğin değerlendirmeyi tamamla.', 409);
    return { id, reviewId, status: 'claimed' };
  });
}
