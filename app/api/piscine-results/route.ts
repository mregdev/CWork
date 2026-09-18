import { getActualSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { calculateExperience } from '@/lib/experience';
import { effectiveProjectGrades } from '@/lib/server/effective-grades';
import { readPiscineCycleState } from '@/lib/server/piscine-clock';
import { jsonError, readJson } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';

type Decision = 'passed' | 'failed';
type MemberRow = {
  id: string;
  username: string;
  displayName: string;
  decision: Decision | null;
};

async function admin(request: Request) {
  const user = await getActualSessionUser(request);
  return user?.actualRole === 'owner' && user.adminViewMode === 'admin'
    ? user
    : null;
}

export async function GET(request: Request) {
  const viewer = await getActualSessionUser(request);
  if (!viewer) return jsonError('Oturum açman gerekiyor.', 401);
  const cycle = await readPiscineCycleState();
  const canAdmin = viewer.actualRole === 'owner' && viewer.adminViewMode === 'admin';
  const published = Boolean(cycle.resultsPublishedAt);
  if (!published && !(canAdmin && cycle.ended)) {
    return Response.json({
      available: false,
      ended: cycle.ended,
      published: false,
      finalEndsAt: cycle.finalEndsAt,
      canManage: false,
      passed: [],
      failed: [],
      pending: [],
    });
  }

  const rows = await getDb().prepare(`SELECT u.id,u.username,
    u.display_name AS displayName,r.decision
    FROM piscine_cycle_members m
    JOIN users u ON u.id=m.user_id
    JOIN piscine_clock c ON c.id=1
    LEFT JOIN piscine_results r ON r.user_id=m.user_id AND r.decided_at>=m.joined_at
    WHERE c.started_at IS NOT NULL AND m.joined_at>=c.started_at`)
    .all<MemberRow>();
  const members = await Promise.all(rows.results.map(async (member) => {
    const grades = (await effectiveProjectGrades(member.id))
      .filter((grade) => grade.scope === 'piscine')
      .map((grade) => ({
        scope: grade.scope,
        itemId: grade.itemId,
        score: grade.score,
        outcome: grade.outcome,
      }));
    return { ...member, ...calculateExperience(grades) };
  }));
  const ranked = (items: typeof members) => [...items].sort((left, right) =>
    right.level - left.level ||
    right.xp - left.xp ||
    left.displayName.localeCompare(right.displayName, 'tr'),
  );
  return Response.json({
    available: true,
    ended: cycle.ended,
    published,
    publishedAt: cycle.resultsPublishedAt,
    finalEndsAt: cycle.finalEndsAt,
    canManage: canAdmin && cycle.ended && !published,
    passed: ranked(members.filter((member) => member.decision === 'passed')),
    failed: ranked(members.filter((member) => member.decision === 'failed')),
    pending: canAdmin && !published
      ? ranked(members.filter((member) => member.decision === null))
      : [],
  });
}

export async function PATCH(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const manager = await admin(request);
  if (!manager) return jsonError('Sonuç kararlarını yalnızca yönetici düzenleyebilir.', 403);
  const cycle = await readPiscineCycleState();
  if (!cycle.ended) return jsonError('Havuz henüz bitmedi.', 409);
  if (cycle.resultsPublishedAt) return jsonError('Yayımlanmış sonuçlar değiştirilemez.', 409);
  let body: Record<string, unknown>;
  try { body = await readJson(request); }
  catch { return jsonError('Karar isteği okunamadı.', 400); }
  const userId = typeof body.userId === 'string' ? body.userId : '';
  const decision = body.decision === 'passed' || body.decision === 'failed'
    ? body.decision
    : null;
  if (!userId || !decision) return jsonError('Geçerli bir öğrenci ve karar seç.', 400);
  const member = await getDb().prepare(`SELECT 1 AS found FROM piscine_cycle_members m
    JOIN piscine_clock c ON c.id=1 WHERE m.user_id=? AND c.started_at IS NOT NULL
      AND m.joined_at>=c.started_at`)
    .bind(userId).first();
  if (!member) return jsonError('Öğrenci bu havuz turunun katılımcısı değil.', 404);
  const saved = await getDb().prepare(`INSERT INTO piscine_results (user_id,decision,decided_at,decided_by)
    SELECT ?,?,?,? WHERE EXISTS (
      SELECT 1 FROM piscine_clock WHERE id=1 AND results_published_at IS NULL
    ) ON CONFLICT(user_id) DO UPDATE SET
      decision=excluded.decision,decided_at=excluded.decided_at,decided_by=excluded.decided_by
    WHERE EXISTS (
      SELECT 1 FROM piscine_clock WHERE id=1 AND results_published_at IS NULL
    )`)
    .bind(userId, decision, new Date().toISOString(), manager.id).run();
  if (!saved.meta.changes)
    return jsonError('Sonuçlar başka bir işlemde yayımlandı; karar artık değiştirilemez.', 409);
  return Response.json({ ok: true });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const manager = await admin(request);
  if (!manager) return jsonError('Sonuçları yalnızca yönetici yayımlayabilir.', 403);
  const cycle = await readPiscineCycleState();
  if (!cycle.ended) return jsonError('Havuz henüz bitmedi.', 409);
  if (cycle.resultsPublishedAt) return jsonError('Sonuçlar zaten yayımlandı.', 409);
  let body: Record<string, unknown>;
  try { body = await readJson(request); }
  catch { return jsonError('Yayınlama isteği okunamadı.', 400); }
  if (body.confirmation !== 'SONUÇLARI YAYINLA')
    return jsonError('Yayınlama onayı eksik.', 400);
  const undecided = await getDb().prepare(`SELECT COUNT(*) AS count
    FROM piscine_cycle_members m
    JOIN piscine_clock c ON c.id=1
    LEFT JOIN piscine_results r ON r.user_id=m.user_id AND r.decided_at>=m.joined_at
    WHERE c.started_at IS NOT NULL AND m.joined_at>=c.started_at AND r.user_id IS NULL`).first<{ count: number }>();
  if (Number(undecided?.count ?? 0) > 0)
    return jsonError('Yayınlamadan önce bütün öğrenciler için geçti veya kaldı kararı ver.', 409);
  const now = new Date().toISOString();
  const db = getDb();
  const published = db.prepare(`UPDATE piscine_clock SET
    results_published_at=?,results_published_by=?,updated_at=?,updated_by=?
    WHERE id=1 AND active=1 AND results_published_at IS NULL
      AND julianday('now') >= COALESCE((
        SELECT MAX(julianday(c.ends_at) + COALESCE(a.extra_days,0))
        FROM piscine_cycle_members m
        JOIN piscine_clock c ON c.id=1
        LEFT JOIN piscine_time_adjustments a ON a.user_id=m.user_id
        WHERE c.started_at IS NOT NULL AND m.joined_at>=c.started_at
      ),julianday(ends_at))
      AND NOT EXISTS (
        SELECT 1 FROM piscine_cycle_members m
        LEFT JOIN piscine_results r ON r.user_id=m.user_id AND r.decided_at>=m.joined_at
        WHERE piscine_clock.started_at IS NOT NULL
          AND m.joined_at>=piscine_clock.started_at AND r.user_id IS NULL
      )`).bind(now, manager.id, now, manager.id);
  const currentPassed = `SELECT r.user_id FROM piscine_results r
    JOIN piscine_cycle_members m ON m.user_id=r.user_id
    JOIN piscine_clock c ON c.id=1
    WHERE r.decision='passed' AND c.results_published_at=?
      AND c.started_at IS NOT NULL AND m.joined_at>=c.started_at
      AND r.decided_at>=m.joined_at`;
  const statements: D1PreparedStatement[] = [
    published,
    db.prepare(`INSERT INTO admin_activity(id,admin_id,action,target_id,detail,created_at)
      SELECT ?,?,'results_published',NULL,'Havuz sonuçları yayımlandı.',?
      WHERE changes()=1`).bind(crypto.randomUUID(), manager.id, now),
    db.prepare(`INSERT INTO progress(user_id,scope,item_id,status,completed,current_exercise,updated_at)
      SELECT user_id,'cursus','m0','active',0,NULL,? FROM (${currentPassed}) WHERE true
      ON CONFLICT(user_id,scope,item_id) DO UPDATE SET
        status=CASE WHEN status='passed' THEN status ELSE 'active' END,
        updated_at=excluded.updated_at`).bind(now, now),
    db.prepare(`INSERT INTO progress(user_id,scope,item_id,status,completed,current_exercise,updated_at)
      SELECT user_id,'cursus','libft','active',0,NULL,? FROM (${currentPassed}) WHERE true
      ON CONFLICT(user_id,scope,item_id) DO UPDATE SET
        status=CASE WHEN status='passed' THEN status ELSE 'active' END,
        updated_at=excluded.updated_at`).bind(now, now),
  ];
  const [result] = await db.batch(statements);
  if (!result.meta.changes)
    return jsonError('Havuz süresi, kararlar veya yayın durumu başka bir işlemde değişti. Sayfayı yenile.', 409);
  const passed = await db.prepare(`SELECT COUNT(*) AS count FROM (${currentPassed})`)
    .bind(now).first<{ count: number }>();
  return Response.json({ ok: true, publishedAt: now, passedUsers: Number(passed?.count ?? 0) });
}
