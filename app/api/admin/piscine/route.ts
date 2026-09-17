import { getActualSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { jsonError, readJson } from '@/lib/server/responses';
import { readPiscineCycleState } from '@/lib/server/piscine-clock';
import { adminActivity } from '@/lib/server/admin-activity';

export const dynamic = 'force-dynamic';

const POOL_STUDENT = `NOT EXISTS (
  SELECT 1 FROM progress cursus
  WHERE cursus.user_id = users.id
    AND cursus.scope = 'cursus'
    AND cursus.item_id = 'm0'
    AND cursus.status IN ('active', 'revision', 'passed')
)`;

export async function POST(request: Request) {
  if (!isSameOrigin(request))
    return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const admin = await getActualSessionUser(request);
  if (admin?.actualRole !== 'owner' || admin.adminViewMode !== 'admin')
    return jsonError('Havuz yönetimini yalnızca yönetici görünümünde kullanabilirsin.', 403);

  let body: Record<string, unknown>;
  try {
    body = await readJson(request);
  } catch {
    return jsonError('Geçersiz istek biçimi.', 400);
  }

  const db = getDb();
  const now = new Date();
  if (body.action === 'stop') {
    if (body.confirmation !== 'HAVUZU DURDUR')
      return jsonError('Havuzu durdurma onayı eksik.', 400);
    const cycle = await readPiscineCycleState();
    if (cycle.ended || cycle.resultsPublishedAt)
      return jsonError('Tamamlanmış havuz durdurulamaz. Kararları Sonuçlar ekranından yönet.', 409);
    await db.batch([
      db.prepare(`UPDATE piscine_clock SET active = 0, updated_at = ?, updated_by = ?
        WHERE id = 1`)
      .bind(now.toISOString(), admin.id),
      adminActivity(admin.id, 'pool_stopped', null, 'Havuz durduruldu; süre sınırı kaldırıldı.'),
    ]);
    return Response.json({ ok: true, active: false });
  }

  if (body.action !== 'start') return jsonError('Bilinmeyen havuz işlemi.', 400);
  if (body.confirmation !== 'HAVUZU BAŞLAT')
    return jsonError('Havuzu başlatma onayı eksik.', 400);
  const durationDays = Number(body.durationDays);
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650)
    return jsonError('Havuz süresi 1 ile 3650 gün arasında olmalıdır.', 400);

  const affected = await db
    .prepare(`SELECT COUNT(*) AS count FROM users WHERE ${POOL_STUDENT}`)
    .first<{ count: number }>();
  const endsAt = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);
  const poolIds = `SELECT id FROM users WHERE ${POOL_STUDENT}`;

  await db.batch([
    adminActivity(admin.id, 'pool_started', null, `${durationDays} günlük havuz başlatıldı; ${Number(affected?.count ?? 0)} öğrencinin havuz ilerlemesi sıfırlandı.`),
    db.prepare('DELETE FROM piscine_results'),
    db.prepare('DELETE FROM piscine_cycle_members'),
    db.prepare(`DELETE FROM evaluation_locks WHERE user_id IN (${poolIds})`),
    db.prepare(
      `DELETE FROM project_enrollments WHERE scope = 'piscine' AND user_id IN (${poolIds})`,
    ),
    db.prepare(
      `DELETE FROM evaluations WHERE scope = 'piscine' AND user_id IN (${poolIds})`,
    ),
    db.prepare(
      `DELETE FROM progress WHERE scope = 'piscine' AND user_id IN (${poolIds})`,
    ),
    db.prepare(
      `DELETE FROM piscine_time_adjustments WHERE user_id IN (${poolIds})`,
    ),
    db.prepare(`INSERT INTO piscine_cycle_members (user_id, joined_at)
      SELECT id, ? FROM users WHERE ${POOL_STUDENT}`).bind(now.toISOString()),
    db
      .prepare(`UPDATE piscine_clock SET active = 1, started_at = ?, ends_at = ?,
        duration_days = ?, results_published_at = NULL,
        results_published_by = NULL, updated_at = ?, updated_by = ? WHERE id = 1`)
      .bind(
        now.toISOString(),
        endsAt.toISOString(),
        durationDays,
        now.toISOString(),
        admin.id,
      ),
  ]);

  return Response.json({
    ok: true,
    active: true,
    durationDays,
    startedAt: now.toISOString(),
    endsAt: endsAt.toISOString(),
    affectedUsers: Number(affected?.count ?? 0),
  });
}

export async function PATCH(request: Request) {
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
  if (!Number.isInteger(deltaDays) || deltaDays === 0 || deltaDays < -3650 || deltaDays > 3650)
    return jsonError('Gün değişikliği -3650 ile 3650 arasında, sıfırdan farklı bir tam sayı olmalıdır.', 400);
  if (body.confirmation !== 'TÜM HAVUZA UYGULA')
    return jsonError('Toplu gün değişikliği onayı eksik.', 400);

  const db = getDb();
  const clock = await db.prepare(`SELECT active,results_published_at AS resultsPublishedAt
    FROM piscine_clock WHERE id = 1`)
    .first<{ active: number | boolean; resultsPublishedAt: string | null }>();
  if (!clock?.active) return jsonError('Gün değiştirmek için önce havuzu başlatmalısın.', 409);
  if (clock.resultsPublishedAt)
    return jsonError('Yayımlanmış bir havuzun süresi değiştirilemez. Yeni tur başlatabilirsin.', 409);
  const invalid = await db.prepare(`SELECT COUNT(*) AS count
    FROM piscine_cycle_members m
    LEFT JOIN piscine_time_adjustments a ON a.user_id=m.user_id
    WHERE COALESCE(a.extra_days,0) + ? NOT BETWEEN -3650 AND 3650`)
    .bind(deltaDays).first<{ count: number }>();
  if (Number(invalid?.count ?? 0) > 0)
    return jsonError('En az bir öğrencinin toplam gün farkı izin verilen aralığı aşıyor.', 409);
  const now = new Date().toISOString();
  const [result] = await db.batch([
    db.prepare(`INSERT INTO piscine_time_adjustments (
        user_id, extra_days, updated_at, updated_by
      ) SELECT user_id, ?, ?, ? FROM piscine_cycle_members WHERE 1
      ON CONFLICT(user_id) DO UPDATE SET
        extra_days = piscine_time_adjustments.extra_days + excluded.extra_days,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by`)
      .bind(deltaDays, now, admin.id),
    db.prepare('DELETE FROM piscine_results'),
    adminActivity(admin.id, 'pool_days', null, `Tüm havuz öğrencilerinin süresi ${deltaDays > 0 ? '+' : ''}${deltaDays} gün değiştirildi.`),
  ]);
  return Response.json({ ok: true, affectedUsers: Number(result.meta.changes ?? 0), deltaDays });
}
