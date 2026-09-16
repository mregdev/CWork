import { getDb } from '@/lib/server/db';
import { profileApi, smallJson } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';
import { visibleEvaluationRequests } from '@/lib/server/evaluation-requests';
import { ensurePiscineWriteAccess, PiscineReadOnlyError } from '@/lib/server/piscine-clock';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return profileApi(request, async (user) => ({
    viewerId: user.id,
    requests: await visibleEvaluationRequests(user.id),
  }));
}

export function POST(request: Request) {
  return profileApi(request, async (user) => {
    try { await ensurePiscineWriteAccess(user.id); }
    catch (error) {
      if (error instanceof PiscineReadOnlyError) throw new ProfileError(error.message, 409);
      throw error;
    }
    const body = await smallJson(request);
    if (typeof body.evaluationId !== 'string')
      throw new ProfileError('Değerlendirmeye açılacak teslim bulunamadı.', 400);
    const db = getDb();
    const evaluation = await db.prepare(`SELECT e.id, e.user_id, e.scope, e.item_id
      FROM evaluations e
      WHERE e.id=? AND e.user_id=? AND e.scope='piscine'
        AND e.id=(SELECT e2.id FROM evaluations e2
          WHERE e2.user_id=e.user_id AND e2.scope=e.scope AND e2.item_id=e.item_id
          ORDER BY e2.created_at DESC,e2.id DESC LIMIT 1)
        AND EXISTS(SELECT 1 FROM evaluation_archives a WHERE a.evaluation_id=e.id)
        AND NOT EXISTS(SELECT 1 FROM evaluation_admin_actions a WHERE a.evaluation_id=e.id)`)
      .bind(body.evaluationId, user.id)
      .first<{ id: string; user_id: string; scope: 'piscine'; item_id: string }>();
    if (!evaluation)
      throw new ProfileError('Yalnızca son, arşivlenmiş ve geçerli havuz teslimini değerlendirmeye açabilirsin.', 409);
    const enrollment = await db.prepare(`SELECT 1 AS found FROM project_enrollments
      WHERE user_id=? AND scope='piscine' AND item_id=?`)
      .bind(user.id, evaluation.item_id).first();
    if (!enrollment)
      throw new ProfileError('Bu teslimin aktif proje kaydı bulunmuyor.', 409);
    const id = crypto.randomUUID();
    const saved = await db.prepare(`INSERT INTO evaluation_requests
      (id,evaluation_id,owner_id,status,created_at)
      VALUES (?,?,?,'open',?) ON CONFLICT(evaluation_id) DO NOTHING`)
      .bind(id, evaluation.id, user.id, new Date().toISOString()).run();
    if (!saved.meta.changes)
      throw new ProfileError('Bu teslim zaten değerlendirmeye açılmış.', 409);
    return { id, status: 'open' };
  });
}
