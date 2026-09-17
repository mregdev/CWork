import { getDb } from '@/lib/server/db';
import { profileApi, smallJson } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';
import type { Rubric } from '@/lib/project-reviews';
import { decisionStatements } from '@/lib/server/combined-grades';
import { ensurePiscineWriteAccess, PiscineReadOnlyError } from '@/lib/server/piscine-clock';
import { releaseExpiredEvaluationClaims } from '@/lib/server/evaluation-requests';
export const dynamic = 'force-dynamic';
function comment(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length < 3 || value.trim().length > 2000) throw new ProfileError('Yorum 3–2000 karakter olmalı.', 400);
  return value.trim();
}
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return profileApi(request, async (user) => {
    await releaseExpiredEvaluationClaims();
    const body = await smallJson(request);
    const row = await getDb().prepare(`SELECT r.evaluation_id, r.reviewer_id, r.status, r.rubric_json, r.feedback_at, r.score,
      e.user_id, e.scope, q.status AS request_status, a.action AS moderation_action
      FROM peer_reviews r JOIN evaluations e ON e.id = r.evaluation_id
      LEFT JOIN evaluation_requests q ON q.evaluation_id=r.evaluation_id AND q.reviewer_id=r.reviewer_id
      LEFT JOIN evaluation_admin_actions a ON a.evaluation_id=r.evaluation_id
      WHERE r.id = ?`)
      .bind(id).first<{ evaluation_id: string; reviewer_id: string; user_id: string; scope: string;
        status: string; rubric_json: string; feedback_at: string | null; score: number | null;
        request_status: string | null; moderation_action: string | null }>();
    if (!row) throw new ProfileError('Değerlendirme bulunamadı.', 404);
    if (row.scope === 'piscine') {
      try { await ensurePiscineWriteAccess(user.id); }
      catch (error) {
        if (error instanceof PiscineReadOnlyError) throw new ProfileError(error.message, 409);
        throw error;
      }
    }
    if (row.moderation_action)
      throw new ProfileError('Bu proje yönetici kararıyla kapatıldı; değerlendirme değiştirilemez.', 409);
    if (body.action === 'evaluate') {
      if (row.reviewer_id !== user.id || row.user_id === user.id) throw new ProfileError('Bu formu yalnızca atanmış değerlendiren tamamlayabilir.', 403);
      if (row.status !== 'pending') throw new ProfileError('Bu değerlendirme zaten tamamlandı.', 409);
      if (row.scope === 'piscine' && row.request_status !== 'claimed')
        throw new ProfileError('Bu özel değerlendirme oturumu artık etkin değil.', 409);
      const rubric = JSON.parse(row.rubric_json) as Rubric;
      const answers = body.answers;
      if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new ProfileError('Kontrol maddeleri eksik.', 400);
      const entries = Object.entries(answers);
      if (entries.length !== rubric.criteria.length || entries.some(([key, value]) =>
        typeof value !== 'boolean' || !rubric.criteria.some((criterion) => criterion.id === key))) throw new ProfileError('Kontrol listesiyle yanıtlar eşleşmiyor.', 400);
      const score = rubric.criteria.length
        ? rubric.criteria.reduce((sum, criterion) => sum + ((answers as Record<string, boolean>)[criterion.id] ? criterion.points : 0), 0) : null;
      const update = getDb().prepare(`UPDATE peer_reviews SET status = 'completed', answers_json = ?, score = ?,
        reviewer_comment = ?, completed_at = ? WHERE id = ? AND reviewer_id = ? AND status = 'pending'
          AND (? != 'piscine' OR EXISTS (SELECT 1 FROM evaluation_requests q
            WHERE q.evaluation_id=peer_reviews.evaluation_id AND q.reviewer_id=peer_reviews.reviewer_id AND q.status='claimed'))`)
        .bind(JSON.stringify(answers), score, comment(body.comment), new Date().toISOString(), id, user.id, row.scope);
      // Piscine grades stay provisional until the project owner also submits
      // their conversation feedback. Cursus keeps its existing one-step flow.
      const extra = row.scope !== 'piscine' && ['53-peer-v2', '53-peer-v3'].includes(rubric.version) && score !== null
        ? await decisionStatements(row.evaluation_id, id, score)
        : [];
      // A failed grade write must roll back the review too, so the user can retry.
      const [result] = await getDb().batch([update, ...extra]);
      if (!result.meta.changes) throw new ProfileError('Bu değerlendirme başka bir istekte tamamlandı. Sayfayı yenile.', 409);
      return { ok: true, awaitingOwnerFeedback: row.scope === 'piscine' };
    }
    if (body.action === 'feedback') {
      if (row.user_id !== user.id) throw new ProfileError('Görüşmeye yalnızca proje sahibi geri bildirim verebilir.', 403);
      if (row.status !== 'completed') throw new ProfileError('Önce değerlendirme tamamlanmalı.', 409);
      if (row.feedback_at) throw new ProfileError('Geri bildirimin zaten kaydedildi.', 409);
      if (!Number.isInteger(body.rating) || Number(body.rating) < 1 || Number(body.rating) > 5
        || typeof body.clear !== 'boolean' || typeof body.respectful !== 'boolean') throw new ProfileError('Görüşme puanını ve geri bildirim maddelerini kontrol et.', 400);
      const rubric = JSON.parse(row.rubric_json) as Rubric;
      const now = new Date().toISOString();
      const update = getDb().prepare(`UPDATE peer_reviews SET student_comment = ?, feedback_rating = ?, feedback_json = ?, feedback_at = ?
        WHERE id = ? AND status = 'completed' AND feedback_at IS NULL`)
        .bind(comment(body.comment), body.rating, JSON.stringify({ clear: body.clear, respectful: body.respectful }), now, id);
      const finalize = row.scope === 'piscine' && ['53-peer-v2', '53-peer-v3'].includes(rubric.version) && row.score !== null
        ? await decisionStatements(row.evaluation_id, id, row.score, true)
        : [];
      if (row.scope === 'piscine') finalize.push(getDb().prepare(`UPDATE evaluation_requests SET status='completed',completed_at=?
        WHERE evaluation_id=? AND reviewer_id=? AND status='claimed'
          AND EXISTS(SELECT 1 FROM peer_reviews r WHERE r.id=? AND r.feedback_at IS NOT NULL)`)
        .bind(now, row.evaluation_id, row.reviewer_id, id));
      const [result] = await getDb().batch([update, ...finalize]);
      if (!result.meta.changes) throw new ProfileError('Geri bildirim zaten kaydedilmiş. Sayfayı yenile.', 409);
      return { ok: true };
    }
    throw new ProfileError('Bilinmeyen değerlendirme işlemi.', 400);
  });
}
