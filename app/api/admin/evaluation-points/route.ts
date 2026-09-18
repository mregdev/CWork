import { getActualSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { jsonError, readJson } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';

const operationPattern = /^[a-zA-Z0-9-]{16,80}$/;

type AdjustmentRow = {
  adminId: string;
  targetUserId: string | null;
  targetScope: 'user' | 'piscine';
  delta: number;
  affectedUsers: number;
  appliedAt: string | null;
};

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const admin = await getActualSessionUser(request);
  if (admin?.actualRole !== 'owner' || admin.adminViewMode !== 'admin')
    return jsonError('Ev.P yönetimini yalnızca yönetici görünümünde kullanabilirsin.', 403);

  let body: Record<string, unknown>;
  try { body = await readJson(request); }
  catch { return jsonError('Geçersiz istek biçimi.', 400); }

  const operationId = typeof body.operationId === 'string' ? body.operationId : '';
  const delta = Number(body.delta);
  const targetScope = body.targetScope === 'piscine' ? 'piscine' : 'user';
  const targetUserId = targetScope === 'user' && typeof body.userId === 'string'
    ? body.userId
    : null;
  if (!operationPattern.test(operationId)) return jsonError('Ev.P işlem kimliği geçersiz.', 400);
  if (!Number.isInteger(delta) || delta === 0 || delta < -100 || delta > 100)
    return jsonError('Ev.P değişikliği -100 ile 100 arasında, sıfırdan farklı bir tam sayı olmalıdır.', 400);
  if (targetScope === 'piscine' && body.confirmation !== 'TÜM HAVUZA EV.P UYGULA')
    return jsonError('Toplu Ev.P işlemi onayı eksik.', 400);
  if (targetScope === 'user' && !targetUserId)
    return jsonError('Ev.P değiştirilecek kullanıcı bulunamadı.', 400);

  const db = getDb();
  const clock = await db.prepare(`SELECT active,started_at AS startedAt,
    results_published_at AS resultsPublishedAt FROM piscine_clock WHERE id=1`)
    .first<{ active: number | boolean; startedAt: string | null; resultsPublishedAt: string | null }>();
  if (targetScope === 'piscine' && (!clock?.active || !clock.startedAt))
    return jsonError('Tüm havuza Ev.P uygulamak için önce havuzu başlatmalısın.', 409);
  if (targetScope === 'piscine' && clock?.resultsPublishedAt)
    return jsonError('Sonuçları yayımlanmış havuza toplu Ev.P uygulanamaz.', 409);

  const target = targetUserId
    ? await db.prepare('SELECT id,display_name AS displayName FROM users WHERE id=?')
      .bind(targetUserId).first<{ id: string; displayName: string }>()
    : null;
  if (targetUserId && !target) return jsonError('Kullanıcı bulunamadı.', 404);

  const existing = await db.prepare(`SELECT admin_id AS adminId,target_user_id AS targetUserId,
    target_scope AS targetScope,delta,affected_users AS affectedUsers,applied_at AS appliedAt
    FROM evaluation_point_admin_adjustments WHERE id=?`)
    .bind(operationId).first<AdjustmentRow>();
  if (existing && (existing.adminId !== admin.id || existing.targetScope !== targetScope ||
      existing.targetUserId !== targetUserId || Number(existing.delta) !== delta))
    return jsonError('Bu işlem kimliği farklı bir Ev.P işlemi için kullanılmış.', 409);
  if (existing?.appliedAt) {
    const current = targetUserId
      ? await db.prepare('SELECT evaluation_points AS points FROM users WHERE id=?')
        .bind(targetUserId).first<{ points: number }>()
      : null;
    return Response.json({ ok: true, idempotent: true, affectedUsers: existing.affectedUsers,
      evaluationPoints: current ? Number(current.points) : null });
  }

  const now = new Date().toISOString();
  await db.prepare(`INSERT INTO evaluation_point_admin_adjustments
    (id,admin_id,target_user_id,target_scope,delta,created_at)
    VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`)
    .bind(operationId, admin.id, targetUserId, targetScope, delta, now).run();
  const stored = await db.prepare(`SELECT admin_id AS adminId,target_user_id AS targetUserId,
    target_scope AS targetScope,delta,affected_users AS affectedUsers,applied_at AS appliedAt
    FROM evaluation_point_admin_adjustments WHERE id=?`)
    .bind(operationId).first<AdjustmentRow>();
  if (!stored || stored.adminId !== admin.id || stored.targetScope !== targetScope ||
      stored.targetUserId !== targetUserId || Number(stored.delta) !== delta)
    return jsonError('Bu işlem kimliği eşzamanlı olarak farklı bir işlemde kullanıldı.', 409);

  const currentPool = `SELECT u.id FROM users u
    JOIN piscine_cycle_members m ON m.user_id=u.id
    JOIN piscine_clock c ON c.id=1
    WHERE c.started_at IS NOT NULL AND m.joined_at>=c.started_at
      AND NOT EXISTS(SELECT 1 FROM progress p WHERE p.user_id=u.id
        AND p.scope='cursus' AND p.item_id='m0' AND p.status IN ('active','revision','passed'))`;
  const targetWhere = targetScope === 'piscine'
    ? `id IN (${currentPool})`
    : 'id=?';
  const count = targetScope === 'piscine'
    ? await db.prepare(`SELECT COUNT(*) AS count FROM users WHERE ${targetWhere}`).first<{ count: number }>()
    : { count: 1 };
  const affectedUsers = Number(count?.count ?? 0);
  const update = db.prepare(`UPDATE users SET evaluation_points=MIN(100,MAX(
      -5 + (SELECT COUNT(*) FROM evaluation_requests q
        WHERE q.owner_id=users.id AND q.status IN ('open','claimed')),
      evaluation_points + ?))
    WHERE ${targetWhere}
      AND EXISTS(SELECT 1 FROM evaluation_point_admin_adjustments a
        WHERE a.id=? AND a.applied_at IS NULL)`);
  const detail = targetScope === 'piscine'
    ? `Tüm güncel havuz öğrencilerinin Ev.P bakiyesi ${delta > 0 ? '+' : ''}${delta} değiştirildi.`
    : `${target!.displayName}: Ev.P ${delta > 0 ? '+' : ''}${delta} değiştirildi.`;
  const statements: D1PreparedStatement[] = [
    targetScope === 'piscine'
      ? update.bind(delta, operationId)
      : update.bind(delta, targetUserId, operationId),
    db.prepare(`INSERT INTO admin_activity(id,admin_id,action,target_id,detail,created_at)
      SELECT ?,a.admin_id,'evaluation_points',a.target_user_id,?,?
      FROM evaluation_point_admin_adjustments a WHERE a.id=? AND a.applied_at IS NULL`)
      .bind(crypto.randomUUID(), detail, now, operationId),
    db.prepare(`UPDATE evaluation_point_admin_adjustments
      SET affected_users=?,applied_at=? WHERE id=? AND applied_at IS NULL`)
      .bind(affectedUsers, now, operationId),
  ];
  await db.batch(statements);

  const current = targetUserId
    ? await db.prepare('SELECT evaluation_points AS points FROM users WHERE id=?')
      .bind(targetUserId).first<{ points: number }>()
    : null;
  return Response.json({ ok: true, affectedUsers,
    evaluationPoints: current ? Number(current.points) : null });
}
