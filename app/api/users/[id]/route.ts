import { discardUserArchives } from '@/lib/server/evaluation-archive';
import { getActualSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { resumedDeadline } from '@/lib/server/evaluation-lifecycle';
import { jsonError } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';

type ClaimedReview = {
  requestId: string;
  evaluationId: string;
  ownerId: string;
  scope: 'piscine' | 'cursus';
  itemId: string;
  claimedAt: string;
  deadlineAt: string | null;
  pausedAt: string | null;
};

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSameOrigin(request))
    return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const admin = await getActualSessionUser(request);
  if (admin?.actualRole !== 'owner' || admin.adminViewMode !== 'admin')
    return jsonError('Bu işlem için yönetici görünümü gerekir.', 403);

  const { id } = await context.params;
  if (id === admin.id) return jsonError('Kendi yönetici hesabını silemezsin.', 400);

  const db = getDb();
  const target = await db.prepare(`SELECT id,username,display_name AS displayName,role,
    profile_staff AS profileStaff,profile_admin AS profileAdmin
    FROM users WHERE id=?`).bind(id).first<{
      id: string; username: string; displayName: string; role: string;
      profileStaff: number | boolean; profileAdmin: number | boolean;
    }>();
  if (!target) return jsonError('Öğrenci hesabı bulunamadı.', 404);
  if (target.role !== 'member' || target.profileStaff || target.profileAdmin)
    return jsonError('Yönetici veya staff hesapları öğrenci silme işlemiyle kaldırılamaz.', 409);

  const protectedHistory = await db.prepare(`SELECT
    (SELECT COUNT(*) FROM evaluation_admin_actions WHERE admin_id=?) +
    (SELECT COUNT(*) FROM piscine_results WHERE decided_by=?) +
    (SELECT COUNT(*) FROM evaluation_point_admin_adjustments WHERE admin_id=?) +
    (SELECT COUNT(*) FROM admin_activity WHERE admin_id=?) AS count`)
    .bind(id, id, id, id).first<{ count: number }>();
  if (Number(protectedHistory?.count ?? 0) > 0)
    return jsonError('Bu hesap geçmişte yönetim işlemi yaptığı için denetim kayıtları bozulmadan silinemez.', 409);

  const claimed = await db.prepare(`SELECT q.id AS requestId,q.evaluation_id AS evaluationId,
    q.owner_id AS ownerId,e.scope,e.item_id AS itemId,q.claimed_at AS claimedAt,
    r.deadline_at AS deadlineAt,r.evaluation_paused_at AS pausedAt
    FROM evaluation_requests q
    JOIN evaluations e ON e.id=q.evaluation_id
    LEFT JOIN project_enrollments r ON r.user_id=q.owner_id AND r.scope=e.scope AND r.item_id=e.item_id
    WHERE q.reviewer_id=? AND q.status='claimed'`)
    .bind(id).all<ClaimedReview>();

  if (!await discardUserArchives(id))
    return jsonError('Öğrencinin teslim arşivi silinemedi. Hesap güvenlik için korunuyor.', 503);

  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  for (const row of claimed.results) {
    statements.push(
      db.prepare(`DELETE FROM peer_reviews WHERE evaluation_id=? AND reviewer_id=?
        AND NOT EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=peer_reviews.evaluation_id)`)
        .bind(row.evaluationId, id),
      db.prepare(`UPDATE evaluation_requests SET status='cancelled',completed_at=?
        WHERE id=? AND reviewer_id=? AND status='claimed'`).bind(now, row.requestId, id),
    );
    if (row.scope === 'piscine') {
      statements.push(db.prepare(`UPDATE project_enrollments
        SET deadline_at=?,evaluation_paused_at=NULL
        WHERE user_id=? AND scope=? AND item_id=? AND evaluation_paused_at IS NOT NULL`)
        .bind(resumedDeadline(row.deadlineAt, row.pausedAt ?? row.claimedAt, now), row.ownerId, row.scope, row.itemId));
    }
    statements.push(db.prepare(`INSERT INTO evaluation_activity
      (id,request_id,evaluation_id,owner_id,reviewer_id,event_type,detail,created_at)
      SELECT ?,q.id,q.evaluation_id,q.owner_id,q.reviewer_id,'cancelled_by_admin',?,?
      FROM evaluation_requests q WHERE q.id=? AND q.status='cancelled'`)
      .bind(crypto.randomUUID(), 'Değerlendiren öğrenci hesabı silindiği için değerlendirme iptal edildi.', now, row.requestId));
  }
  statements.push(
    db.prepare('DELETE FROM admin_activity WHERE target_id=?').bind(id),
    db.prepare(`DELETE FROM users WHERE id=? AND role='member' AND profile_staff=0 AND profile_admin=0`).bind(id),
    db.prepare(`INSERT INTO admin_activity(id,admin_id,action,target_id,detail,created_at)
      VALUES (?,?, 'student_deleted',NULL,?,?)`)
      .bind(crypto.randomUUID(), admin.id, `${target.displayName} (@${target.username}) hesabı kalıcı olarak silindi.`, now),
  );
  await db.batch(statements);

  if (await db.prepare('SELECT id FROM users WHERE id=?').bind(id).first())
    return jsonError('Hesap silinemedi; hiçbir ek işlem yapılmadı.', 409);
  return Response.json({ ok: true });
}
