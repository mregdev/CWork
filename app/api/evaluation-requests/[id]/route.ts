import { getDb } from '@/lib/server/db';
import { profileApi, smallJson } from '@/lib/server/profile-api';
import { ProfileError, parseSaved } from '@/lib/server/profiles';
import { projectInfo, projectRubric, type Rubric } from '@/lib/project-reviews';
import type { PeerReview } from '@/lib/profile-types';
import { isRunnerResult } from '@/lib/evaluation-feedback';
import { MAX_PENDING_REVIEWS, releaseExpiredEvaluationClaims } from '@/lib/server/evaluation-requests';
import { resumedDeadline, REVIEW_LEASE_MS, REVIEW_RECLAIM_COOLDOWN_MS } from '@/lib/server/evaluation-lifecycle';
import { expireOverduePiscineEnrollments } from '@/lib/server/enrollment-expiry';
import { mayEvaluateProject } from '@/lib/server/evaluation-eligibility';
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
      q.claimed_via_staff_panel AS claimedViaStaffPanel,
      q.created_at AS createdAt, q.claimed_at AS claimedAt,
      q.completed_at AS completedAt, e.scope, e.item_id AS itemId, e.details_json,
      e.outcome AS automatedOutcome,
      owner.username, owner.display_name AS displayName,
      reviewer.username AS reviewerUsername, reviewer.display_name AS reviewerName,
      CASE WHEN reviewer.role='owner' OR reviewer.profile_admin=1 THEN 'owner'
        WHEN reviewer.profile_staff=1 THEN 'staff' ELSE 'member' END AS reviewerRole,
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
    const adminReadOnly = user.role === 'owner' && row.reviewerId !== user.id;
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
    const privilegedReviewer = Boolean(row.claimedViaStaffPanel) &&
      row.reviewerId === user.id && (user.role === 'owner' || user.role === 'staff');
    const piscineReadOnly = row.scope === 'piscine' && !privilegedReviewer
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
        reviewerRole: row.reviewerRole,
        claimedViaStaffPanel: Boolean(row.claimedViaStaffPanel),
        scope: row.scope, itemId: row.itemId, title: info.title,
        automatedOutcome: row.automatedOutcome,
        createdAt: row.createdAt, claimedAt: row.claimedAt,
        leaseExpiresAt: typeof row.claimedAt === 'string' && Number.isFinite(Date.parse(row.claimedAt))
          ? new Date(Date.parse(row.claimedAt) + REVIEW_LEASE_MS).toISOString()
          : null,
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
    const body = await smallJson(request);
    const db = getDb();
    const privilegedRole = user.role === 'owner' || user.role === 'staff';
    const privilegedCancel = body.action === 'cancel' && privilegedRole && Boolean(
      await db.prepare(`SELECT 1 AS found FROM evaluation_requests
        WHERE id=? AND reviewer_id=? AND status='claimed' AND claimed_via_staff_panel=1`)
        .bind(id, user.id).first(),
    );
    const privilegedPanel = body.action === 'claim' && body.source === 'staff-panel' && privilegedRole;
    if (!privilegedPanel && !privilegedCancel) {
      try { await ensurePiscineWriteAccess(user.id); }
      catch (error) {
        if (error instanceof PiscineReadOnlyError) throw new ProfileError(error.message, 409);
        throw error;
      }
    }
    await releaseExpiredEvaluationClaims();
    await expireOverduePiscineEnrollments();
    if (body.action === 'cancel') {
      const active = await db.prepare(`SELECT q.evaluation_id AS evaluationId,q.owner_id AS ownerId,
        q.reviewer_id AS reviewerId,e.scope,e.item_id AS itemId,q.claimed_at AS claimedAt,
        r.deadline_at AS deadlineAt,r.evaluation_paused_at AS pausedAt,
        p.status AS reviewStatus
        FROM evaluation_requests q JOIN evaluations e ON e.id=q.evaluation_id
        JOIN peer_reviews p ON p.evaluation_id=q.evaluation_id AND p.reviewer_id=q.reviewer_id
        LEFT JOIN project_enrollments r ON r.user_id=q.owner_id AND r.scope=e.scope AND r.item_id=e.item_id
        WHERE q.id=? AND q.status='claimed' AND q.reviewer_id=?`)
        .bind(id, user.id).first<{
          evaluationId: string; ownerId: string; reviewerId: string;
          scope: 'piscine' | 'cursus'; itemId: string; claimedAt: string;
          deadlineAt: string | null; pausedAt: string | null; reviewStatus: string;
        }>();
      if (!active) throw new ProfileError('Bu değerlendirme artık bırakılamaz.', 409);
      if (active.reviewStatus !== 'pending')
        throw new ProfileError('Gönderilmiş değerlendirme bırakılamaz; proje sahibinin mesajı bekleniyor.', 409);
      const now = new Date().toISOString();
      const deadlineAt = resumedDeadline(active.deadlineAt, active.pausedAt ?? active.claimedAt, now);
      const statements: D1PreparedStatement[] = [
        db.prepare(`DELETE FROM peer_reviews WHERE evaluation_id=? AND reviewer_id=? AND status='pending'`)
          .bind(active.evaluationId, user.id),
        db.prepare(`UPDATE evaluation_requests SET status='cancelled',completed_at=?
          WHERE id=? AND status='claimed' AND reviewer_id=?`).bind(now, id, user.id),
      ];
      if (active.scope === 'piscine') statements.push(db.prepare(`UPDATE project_enrollments
        SET deadline_at=?,evaluation_paused_at=NULL
        WHERE user_id=? AND scope=? AND item_id=? AND evaluation_paused_at IS NOT NULL`)
        .bind(deadlineAt, active.ownerId, active.scope, active.itemId));
      statements.push(db.prepare(`INSERT INTO evaluation_activity
        (id,request_id,evaluation_id,owner_id,reviewer_id,event_type,detail,created_at)
        SELECT ?,q.id,q.evaluation_id,q.owner_id,q.reviewer_id,'cancelled_by_reviewer',
          'Değerlendiren öğrenci oturumu bıraktı.',?
        FROM evaluation_requests q WHERE q.id=? AND q.status='cancelled' AND q.completed_at=?
          AND NOT EXISTS(SELECT 1 FROM evaluation_activity a
            WHERE a.request_id=q.id AND a.event_type='cancelled_by_reviewer' AND a.created_at=?)`)
        .bind(crypto.randomUUID(), now, id, now, now));
      const [, changed] = await db.batch(statements);
      if (!changed.meta.changes)
        throw new ProfileError('Değerlendirme başka bir işlemde kapatıldı. Sayfayı yenile.', 409);
      return { ok: true, status: 'cancelled' };
    }
    if (body.action !== 'claim') throw new ProfileError('Bilinmeyen değerlendirme işlemi.', 400);
    const row = await db.prepare(`SELECT q.evaluation_id, q.owner_id, e.scope, e.item_id
      FROM evaluation_requests q JOIN evaluations e ON e.id=q.evaluation_id
      WHERE q.id=? AND q.status='open' AND q.reviewer_id IS NULL`)
      .bind(id).first<{ evaluation_id: string; owner_id: string; scope: 'piscine'; item_id: string }>();
    if (!row) throw new ProfileError('Bu çağrı artık alınabilir değil.', 409);
    if (row.owner_id === user.id) throw new ProfileError('Kendi projenin değerlendirmesini üstlenemezsin.', 403);
    if (!await mayEvaluateProject(user.id, row.scope, row.item_id, privilegedPanel))
      throw new ProfileError('Bu proje mevcut ilerleme seviyenin iki projeden fazla ilerisinde. Yetkiliysen çağrıyı Staff panelinden üstlenebilirsin.', 403);
    const ownerBusy = await db.prepare(`SELECT 1 AS found FROM evaluation_requests
      WHERE reviewer_id=? AND status='claimed' AND claimed_via_staff_panel=0 LIMIT 1`).bind(row.owner_id).first();
    if (ownerBusy)
      throw new ProfileError('Proje sahibi başka bir değerlendirmeyi tamamlıyor. Bu proje şimdilik değerlendirme alamaz.', 409);
    const reviewId = crypto.randomUUID();
    const now = new Date().toISOString();
    const reclaimCutoff = new Date(Date.now() - REVIEW_RECLAIM_COOLDOWN_MS).toISOString();
    const [claimed, review] = await db.batch([
      db.prepare(`UPDATE evaluation_requests SET reviewer_id=?,status='claimed',claimed_at=?,
        reviewer_point_eligible=?,claimed_via_staff_panel=?
        WHERE id=? AND status='open' AND reviewer_id IS NULL
          AND (SELECT COUNT(*) FROM evaluation_requests busy
            WHERE busy.reviewer_id=? AND busy.status='claimed') < ?
          AND NOT EXISTS(SELECT 1 FROM evaluation_requests owner_busy
            WHERE owner_busy.reviewer_id=evaluation_requests.owner_id AND owner_busy.status='claimed'
              AND owner_busy.claimed_via_staff_panel=0)
          AND NOT EXISTS(SELECT 1 FROM evaluation_activity a
            WHERE a.request_id=evaluation_requests.id AND a.reviewer_id=?
              AND a.event_type IN ('cancelled_by_reviewer','expired') AND a.created_at>?)`)
        .bind(
          user.id,
          now,
          user.role === 'member' && !privilegedPanel ? 1 : 0,
          privilegedPanel ? 1 : 0,
          id,
          user.id,
          MAX_PENDING_REVIEWS,
          user.id,
          reclaimCutoff,
        ),
      db.prepare(`INSERT INTO peer_reviews(id,evaluation_id,reviewer_id,rubric_json,created_at)
        SELECT ?,q.evaluation_id,?, ?,? FROM evaluation_requests q
        WHERE q.id=? AND q.reviewer_id=? AND q.status='claimed'
          AND NOT EXISTS(SELECT 1 FROM peer_reviews r WHERE r.evaluation_id=q.evaluation_id)`)
        .bind(reviewId, user.id, JSON.stringify(projectRubric(row.scope, row.item_id)), now, id, user.id),
      db.prepare(`UPDATE project_enrollments SET evaluation_paused_at=?
        WHERE user_id=? AND scope=? AND item_id=? AND evaluation_paused_at IS NULL
          AND EXISTS(SELECT 1 FROM evaluation_requests q
            JOIN peer_reviews p ON p.evaluation_id=q.evaluation_id AND p.reviewer_id=q.reviewer_id
            WHERE q.id=? AND q.status='claimed' AND q.reviewer_id=? AND p.status='pending')`)
        .bind(now, row.owner_id, row.scope, row.item_id, id, user.id),
      db.prepare(`INSERT INTO evaluation_activity
        (id,request_id,evaluation_id,owner_id,reviewer_id,event_type,detail,created_at)
        SELECT ?,q.id,q.evaluation_id,q.owner_id,q.reviewer_id,'claimed',?,?
        FROM evaluation_requests q WHERE q.id=? AND q.status='claimed' AND q.reviewer_id=? AND q.claimed_at=?
          AND EXISTS(SELECT 1 FROM peer_reviews p
            WHERE p.evaluation_id=q.evaluation_id AND p.reviewer_id=q.reviewer_id AND p.status='pending')`)
        .bind(
          crypto.randomUUID(),
          privilegedPanel
            ? `Değerlendirme ${user.role === 'owner' ? 'yönetici' : 'staff'} panelinden yetkili olarak üstlenildi.`
            : 'Değerlendirme öğrenci akışından üstlenildi.',
          now,
          id,
          user.id,
          now,
        ),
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
      throw new ProfileError('Çağrı artık uygun değil; aynı anda yalnızca bir değerlendirme üstlenebilirsin veya bıraktığın çağrı için 15 dakikalık bekleme süren devam ediyor.', 409);
    return { id, reviewId, status: 'claimed' };
  });
}
