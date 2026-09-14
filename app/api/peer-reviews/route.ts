import { getDb } from '@/lib/server/db';
import { profileApi, smallJson } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';
import { projectInfo, projectRubric, type Scope } from '@/lib/project-reviews';
export const dynamic = 'force-dynamic';
export function POST(request: Request) {
  return profileApi(request, async (user) => {
    const body = await smallJson(request);
    if (typeof body.evaluationId !== 'string' || typeof body.reviewerId !== 'string') throw new ProfileError('Deneme ve değerlendireni seç.', 400);
    const evaluation = await getDb().prepare('SELECT user_id, scope, item_id FROM evaluations WHERE id = ?')
      .bind(body.evaluationId).first<{ user_id: string; scope: Scope; item_id: string }>();
    if (!evaluation || evaluation.user_id !== user.id) throw new ProfileError('Yalnızca kendi teslimin için değerlendirme isteyebilirsin.', 403);
    if (evaluation.scope === 'piscine')
      throw new ProfileError('Havuz değerlendirmesi proje ekranındaki açık çağrı üzerinden üstlenilir.', 409);
    if (body.reviewerId === user.id) throw new ProfileError('Kendi projeni değerlendiremezsin.', 400);
    const reviewer = await getDb().prepare('SELECT id FROM users WHERE id = ?').bind(body.reviewerId).first();
    if (!reviewer) throw new ProfileError('Değerlendiren bulunamadı.', 404);
    if (!projectInfo(evaluation.scope, evaluation.item_id)) throw new ProfileError('Bu kayıt için değerlendirme formu tanımlı değil.', 400);
    const id = crypto.randomUUID();
    const saved = await getDb().prepare(`INSERT INTO peer_reviews (id, evaluation_id, reviewer_id, rubric_json, created_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(evaluation_id, reviewer_id) DO NOTHING`)
      .bind(id, body.evaluationId, body.reviewerId, JSON.stringify(projectRubric(evaluation.scope, evaluation.item_id)), new Date().toISOString()).run();
    if (!saved.meta.changes) throw new ProfileError('Bu kişi için bu denemede zaten bir değerlendirme var.', 409);
    return { id };
  });
}
