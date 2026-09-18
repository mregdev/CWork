import { getDb } from '@/lib/server/db';
import { profileApi, smallJson } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';
import { resumedDeadline } from '@/lib/server/evaluation-lifecycle';

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return profileApi(request, async (user) => {
    if (user.role !== 'owner') throw new ProfileError('Bu işlem yöneticiye ait.', 403);
    const body = await smallJson(request);
    if (body.action !== 'reopen') throw new ProfileError('Geçersiz işlem.', 400);
    const db = getDb();
    const row = await db.prepare(`SELECT q.evaluation_id AS evaluationId,q.owner_id AS ownerId,
      q.reviewer_id AS reviewerId,q.claimed_at AS claimedAt,e.scope,e.item_id AS itemId,
      r.deadline_at AS deadlineAt,r.evaluation_paused_at AS pausedAt
      FROM evaluation_requests q JOIN evaluations e ON e.id=q.evaluation_id
      LEFT JOIN project_enrollments r ON r.user_id=q.owner_id AND r.scope=e.scope AND r.item_id=e.item_id
      WHERE q.id=? AND q.status='claimed'
        AND NOT EXISTS (SELECT 1 FROM peer_reviews p WHERE p.evaluation_id=q.evaluation_id AND p.status='completed')
        AND NOT EXISTS (SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=q.evaluation_id)
        AND NOT EXISTS (SELECT 1 FROM evaluation_admin_actions a WHERE a.evaluation_id=q.evaluation_id)
        AND NOT EXISTS (SELECT 1 FROM piscine_clock c WHERE c.id=1 AND c.results_published_at IS NOT NULL)`)
      .bind(id).first<{
        evaluationId: string; ownerId: string; reviewerId: string; claimedAt: string;
        scope: 'piscine' | 'cursus'; itemId: string;
        deadlineAt: string | null; pausedAt: string | null;
      }>();
    if (!row) throw new ProfileError('Yalnızca henüz not verilmemiş, devam eden değerlendirmeler yeniden açılabilir.', 409);
    const now = new Date().toISOString();
    const deadlineAt = resumedDeadline(row.deadlineAt, row.pausedAt ?? row.claimedAt, now);
    const statements: D1PreparedStatement[] = [
      db.prepare(`INSERT INTO admin_activity(id,admin_id,action,target_id,detail,created_at)
        VALUES (?,?,'review_reopened',?,'Tamamlanmamış değerlendirme yeniden öğrencilere açıldı.',?)`)
        .bind(crypto.randomUUID(), user.id, id, now),
      db.prepare(`DELETE FROM peer_reviews WHERE status='pending' AND evaluation_id=?`)
        .bind(row.evaluationId),
      db.prepare(`UPDATE evaluation_requests SET status='open',reviewer_id=NULL,claimed_at=NULL,
        completed_at=NULL,reviewer_point_eligible=1,claimed_via_staff_panel=0,created_at=? WHERE id=? AND status='claimed'`)
        .bind(now, id),
    ];
    if (row.scope === 'piscine') statements.push(db.prepare(`UPDATE project_enrollments
      SET deadline_at=?,evaluation_paused_at=NULL
      WHERE user_id=? AND scope=? AND item_id=? AND evaluation_paused_at IS NOT NULL`)
      .bind(deadlineAt, row.ownerId, row.scope, row.itemId));
    statements.push(db.prepare(`INSERT INTO evaluation_activity
      (id,request_id,evaluation_id,owner_id,reviewer_id,event_type,detail,created_at)
      VALUES (?,?,?,?,?,'admin_reopened','Yönetici değerlendirmeyi yeniden açtı.',?)`)
      .bind(crypto.randomUUID(), id, row.evaluationId, row.ownerId, row.reviewerId, now));
    await db.batch(statements);
    return { ok: true };
  });
}
