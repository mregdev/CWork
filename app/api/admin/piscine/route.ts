import { getActualSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { jsonError, readJson } from '@/lib/server/responses';
import { readPiscineCycleState } from '@/lib/server/piscine-clock';
import { adminActivity } from '@/lib/server/admin-activity';
import { resumedDeadline } from '@/lib/server/evaluation-lifecycle';
import { discardPiscineArchives } from '@/lib/server/evaluation-archive';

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
  const poolIds = `SELECT id FROM users WHERE ${POOL_STUDENT}`;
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

  if (body.action === 'reset_projects') {
    if (body.confirmation !== 'TÜM HAVUZ PROJELERİNİ SİL')
      return jsonError('Havuz projelerini silme onayı eksik.', 400);
    const [counts, poolUsers] = await Promise.all([
      db.prepare(`SELECT
      (SELECT COUNT(*) FROM project_enrollments WHERE scope='piscine' AND user_id IN (${poolIds})) AS enrollments,
      (SELECT COUNT(*) FROM evaluations WHERE scope='piscine' AND user_id IN (${poolIds})) AS evaluations,
      (SELECT COUNT(*) FROM progress WHERE scope='piscine' AND user_id IN (${poolIds})) AS progress`)
        .first<{ enrollments: number; evaluations: number; progress: number }>(),
      db.prepare(`SELECT id FROM users WHERE ${POOL_STUDENT}`).all<{ id: string }>(),
    ]);
    const detail = `${Number(counts?.enrollments ?? 0)} kayıt, ${Number(counts?.evaluations ?? 0)} teslim/değerlendirme ve ${Number(counts?.progress ?? 0)} ilerleme kaydı silindi.`;
    // Do not orphan source folders by deleting their database ownership first.
    // If the local runner is unavailable, leave every record intact so the
    // administrator can safely retry the same destructive operation.
    const archivesCleared = await discardPiscineArchives(poolUsers.results.map((user) => user.id));
    if (!archivesCleared)
      return jsonError('Proje arşivleri temizlenemedi. Hiçbir proje kaydı silinmedi; test motorunu kontrol edip tekrar dene.', 503);
    await db.batch([
      db.prepare(`DELETE FROM evaluation_locks WHERE user_id IN (${poolIds})`),
      db.prepare(`DELETE FROM project_enrollments WHERE scope='piscine' AND user_id IN (${poolIds})`),
      db.prepare(`DELETE FROM evaluations WHERE scope='piscine' AND user_id IN (${poolIds})`),
      db.prepare(`DELETE FROM progress WHERE scope='piscine' AND user_id IN (${poolIds})`),
      db.prepare(`DELETE FROM piscine_results WHERE user_id IN (${poolIds})`),
      adminActivity(admin.id, 'pool_projects_reset', null, detail),
    ]);
    return Response.json({ ok: true, ...counts, archivesCleared });
  }

  if (body.action === 'reset_evaluations') {
    if (body.confirmation !== 'TÜM HAVUZ DEĞERLENDİRMELERİNİ SİL')
      return jsonError('Havuz değerlendirmelerini silme onayı eksik.', 400);
    const resumedAt = now.toISOString();
    const paused = await db.prepare(`SELECT r.user_id AS userId,r.item_id AS itemId,
      r.deadline_at AS deadlineAt,r.evaluation_paused_at AS pausedAt
      FROM project_enrollments r WHERE r.scope='piscine' AND r.evaluation_paused_at IS NOT NULL
        AND r.user_id IN (${poolIds})`)
      .all<{ userId: string; itemId: string; deadlineAt: string | null; pausedAt: string }>();
    const counts = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM evaluation_requests q JOIN evaluations e ON e.id=q.evaluation_id
        WHERE e.scope='piscine' AND e.user_id IN (${poolIds})) AS requests,
      (SELECT COUNT(*) FROM peer_reviews p JOIN evaluations e ON e.id=p.evaluation_id
        WHERE e.scope='piscine' AND e.user_id IN (${poolIds})) AS reviews`)
      .first<{ requests: number; reviews: number }>();
    const statements: D1PreparedStatement[] = paused.results.map((row) =>
      db.prepare(`UPDATE project_enrollments SET deadline_at=?,evaluation_paused_at=NULL
        WHERE user_id=? AND scope='piscine' AND item_id=? AND evaluation_paused_at=?`)
        .bind(resumedDeadline(row.deadlineAt, row.pausedAt, resumedAt), row.userId, row.itemId, row.pausedAt));
    statements.push(
      db.prepare(`DELETE FROM evaluation_requests WHERE evaluation_id IN (
        SELECT id FROM evaluations WHERE scope='piscine' AND user_id IN (${poolIds}))`),
      db.prepare(`DELETE FROM peer_reviews WHERE evaluation_id IN (
        SELECT id FROM evaluations WHERE scope='piscine' AND user_id IN (${poolIds}))`),
      db.prepare(`UPDATE users SET evaluation_points=10 WHERE id IN (${poolIds})`),
      adminActivity(admin.id, 'pool_evaluations_reset', null,
        `${Number(counts?.requests ?? 0)} çağrı ve ${Number(counts?.reviews ?? 0)} akran değerlendirmesi silindi; otomatik teslimler korundu ve havuzdaki Ev.P bakiyeleri 10 yapıldı.`),
    );
    await db.batch(statements);
    return Response.json({ ok: true, ...counts });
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

  await db.batch([
    adminActivity(admin.id, 'pool_started', null, `${durationDays} günlük havuz başlatıldı; ${Number(affected?.count ?? 0)} öğrencinin mevcut proje ve değerlendirme verileri korundu.`),
    db.prepare(`INSERT INTO piscine_cycle_members (user_id, joined_at)
      SELECT id, ? FROM users WHERE ${POOL_STUDENT}
      ON CONFLICT(user_id) DO UPDATE SET joined_at=excluded.joined_at`).bind(now.toISOString()),
    db.prepare(`INSERT INTO piscine_time_adjustments(user_id,extra_days,updated_at,updated_by)
      SELECT id,0,?,? FROM users WHERE ${POOL_STUDENT}
      ON CONFLICT(user_id) DO UPDATE SET extra_days=0,updated_at=excluded.updated_at,
        updated_by=excluded.updated_by`).bind(now.toISOString(), admin.id),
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
    JOIN piscine_clock c ON c.id=1
    LEFT JOIN piscine_time_adjustments a ON a.user_id=m.user_id
    WHERE c.started_at IS NOT NULL AND m.joined_at>=c.started_at
      AND COALESCE(a.extra_days,0) + ? NOT BETWEEN -3650 AND 3650`)
    .bind(deltaDays).first<{ count: number }>();
  if (Number(invalid?.count ?? 0) > 0)
    return jsonError('En az bir öğrencinin toplam gün farkı izin verilen aralığı aşıyor.', 409);
  const now = new Date().toISOString();
  const [result] = await db.batch([
    db.prepare(`INSERT INTO piscine_time_adjustments (
      user_id, extra_days, updated_at, updated_by
      ) SELECT m.user_id, ?, ?, ? FROM piscine_cycle_members m
      JOIN piscine_clock c ON c.id=1
      WHERE c.started_at IS NOT NULL AND m.joined_at>=c.started_at
      ON CONFLICT(user_id) DO UPDATE SET
        extra_days = piscine_time_adjustments.extra_days + excluded.extra_days,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by`)
      .bind(deltaDays, now, admin.id),
    db.prepare(`DELETE FROM piscine_results WHERE user_id IN (
      SELECT m.user_id FROM piscine_cycle_members m JOIN piscine_clock c ON c.id=1
      WHERE c.started_at IS NOT NULL AND m.joined_at>=c.started_at)
      AND decided_at>=(SELECT joined_at FROM piscine_cycle_members m WHERE m.user_id=piscine_results.user_id)`),
    adminActivity(admin.id, 'pool_days', null, `Tüm havuz öğrencilerinin süresi ${deltaDays > 0 ? '+' : ''}${deltaDays} gün değiştirildi.`),
  ]);
  return Response.json({ ok: true, affectedUsers: Number(result.meta.changes ?? 0), deltaDays });
}
