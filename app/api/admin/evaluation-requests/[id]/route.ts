import { getDb } from '@/lib/server/db';
import { profileApi, smallJson } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return profileApi(request, async (user) => {
    if (user.role !== 'owner') throw new ProfileError('Bu işlem yöneticiye ait.', 403);
    const body = await smallJson(request);
    if (body.action !== 'reopen') throw new ProfileError('Geçersiz işlem.', 400);
    const db = getDb();
    const eligible = `SELECT q.evaluation_id FROM evaluation_requests q WHERE q.id=? AND q.status='claimed'
      AND NOT EXISTS (SELECT 1 FROM peer_reviews r WHERE r.evaluation_id=q.evaluation_id AND r.status='completed')
      AND NOT EXISTS (SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=q.evaluation_id)
      AND NOT EXISTS (SELECT 1 FROM evaluation_admin_actions a WHERE a.evaluation_id=q.evaluation_id)
      AND NOT EXISTS (SELECT 1 FROM piscine_clock c WHERE c.id=1 AND c.results_published_at IS NOT NULL)`;
    const now = new Date().toISOString();
    const [, , changed] = await db.batch([
      db.prepare(`INSERT INTO admin_activity(id,admin_id,action,target_id,detail,created_at)
        SELECT ?,?,'review_reopened',?,'Tamamlanmamış değerlendirme yeniden öğrencilere açıldı.',?
        WHERE EXISTS(${eligible})`).bind(crypto.randomUUID(), user.id, id, now, id),
      db.prepare(`DELETE FROM peer_reviews WHERE status='pending' AND evaluation_id IN (${eligible})`).bind(id),
      db.prepare(`UPDATE evaluation_requests SET status='open',reviewer_id=NULL,claimed_at=NULL,completed_at=NULL
        WHERE evaluation_id IN (${eligible})`).bind(id),
    ]);
    if (!changed.meta.changes) throw new ProfileError('Yalnızca henüz not verilmemiş, devam eden değerlendirmeler yeniden açılabilir.', 409);
    return { ok: true };
  });
}
