import { profileApi } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';
import { getDb } from '@/lib/server/db';
import { storageRequest } from '@/lib/server/local-storage';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return profileApi(request, async (user) => {
    const row = await getDb().prepare(`SELECT e.user_id, e.scope, e.item_id FROM evaluations e
      JOIN evaluation_archives a ON a.evaluation_id = e.id WHERE e.id = ? AND
      (e.user_id = ? OR ? = 'owner' OR EXISTS (
        SELECT 1 FROM peer_reviews r WHERE r.evaluation_id = e.id AND r.reviewer_id = ?
          AND (e.scope='cursus' OR EXISTS (
            SELECT 1 FROM evaluation_requests q WHERE q.evaluation_id=e.id
              AND q.reviewer_id=r.reviewer_id AND q.status IN ('claimed','completed')
          ))
      ))`)
      .bind(id, user.id, user.role, user.id).first<{ user_id: string; scope: string; item_id: string }>();
    if (!row) throw new ProfileError('Bu teslim arşivine erişimin yok veya eski teslimin kodları saklanmamış.', 404);
    return storageRequest('read', { userId: row.user_id, scope: row.scope, projectId: row.item_id, attemptId: id });
  });
}
