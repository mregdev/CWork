import { getActualSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { piscineTimer, readPiscineClock } from '@/lib/server/piscine-clock';
import { jsonError, readJson } from '@/lib/server/responses';
import { adminActivity } from '@/lib/server/admin-activity';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  if (!isSameOrigin(request))
    return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const admin = await getActualSessionUser(request);
  if (admin?.actualRole !== 'owner' || admin.adminViewMode !== 'admin')
    return jsonError('Havuz süresini yalnızca yönetici görünümünde değiştirebilirsin.', 403);

  let body: Record<string, unknown>;
  try {
    body = await readJson(request);
  } catch {
    return jsonError('Geçersiz istek biçimi.', 400);
  }
  const deltaDays = Number(body.deltaDays);
  if (
    !Number.isInteger(deltaDays) ||
    deltaDays === 0 ||
    deltaDays < -3650 ||
    deltaDays > 3650
  ) {
    return jsonError('Gün değişikliği -3650 ile 3650 arasında, sıfırdan farklı bir tam sayı olmalıdır.', 400);
  }

  const { id } = await context.params;
  const db = getDb();
  const [target, clock, current] = await Promise.all([
    db
      .prepare(`SELECT id, display_name AS displayName,
        EXISTS(SELECT 1 FROM piscine_cycle_members m JOIN piscine_clock c ON c.id=1
          WHERE m.user_id=users.id AND c.started_at IS NOT NULL AND m.joined_at>=c.started_at) AS piscineMember,
        EXISTS(SELECT 1 FROM progress p WHERE p.user_id = users.id
          AND p.scope = 'cursus' AND p.item_id = 'm0'
          AND p.status IN ('active', 'revision', 'passed')) AS cursusAccess
        FROM users WHERE id = ?`)
      .bind(id)
      .first<{ id: string; displayName: string; piscineMember: number | boolean; cursusAccess: number | boolean }>(),
    readPiscineClock(),
    db
      .prepare('SELECT extra_days AS extraDays FROM piscine_time_adjustments WHERE user_id = ?')
      .bind(id)
      .first<{ extraDays: number }>(),
  ]);
  if (!target) return jsonError('Kullanıcı bulunamadı.', 404);
  if (!target.piscineMember)
    return jsonError('Kullanıcı mevcut havuz turunun katılımcısı değil.', 409);
  if (target.cursusAccess)
    return jsonError('Common Core öğrencilerine havuz günü uygulanamaz.', 409);
  if (!clock.active)
    return jsonError('Gün değiştirmek için önce havuzu başlatmalısın.', 409);
  if (clock.resultsPublishedAt)
    return jsonError('Yayımlanmış bir havuzun süresi değiştirilemez. Yeni tur başlatabilirsin.', 409);

  const extraDays = Number(current?.extraDays ?? 0) + deltaDays;
  if (extraDays < -3650 || extraDays > 3650)
    return jsonError('Kullanıcının toplam gün farkı -3650 ile 3650 arasında kalmalıdır.', 400);
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`INSERT INTO piscine_time_adjustments (
        user_id, extra_days, updated_at, updated_by
      ) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        extra_days = piscine_time_adjustments.extra_days + excluded.extra_days,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by`)
      .bind(id, deltaDays, now, admin.id),
    db.prepare(`DELETE FROM piscine_results WHERE user_id=? AND decided_at>=(
      SELECT joined_at FROM piscine_cycle_members WHERE user_id=?)`).bind(id, id),
    adminActivity(admin.id, 'student_days', id, `${target.displayName}: ${deltaDays > 0 ? '+' : ''}${deltaDays} gün.`),
  ]);
  const updated = await db.prepare('SELECT extra_days AS extraDays FROM piscine_time_adjustments WHERE user_id = ?')
    .bind(id).first<{ extraDays: number }>();

  return Response.json({
    ok: true,
    displayName: target.displayName,
    piscineTimer: piscineTimer(false, clock, Number(updated?.extraDays ?? extraDays)),
  });
}
