import { getActualSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { jsonError, readJson } from '@/lib/server/responses';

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
    await db
      .prepare(`UPDATE piscine_clock SET active = 0, updated_at = ?, updated_by = ?
        WHERE id = 1`)
      .bind(now.toISOString(), admin.id)
      .run();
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
    db
      .prepare(`UPDATE piscine_clock SET active = 1, started_at = ?, ends_at = ?,
        duration_days = ?, updated_at = ?, updated_by = ? WHERE id = 1`)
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
