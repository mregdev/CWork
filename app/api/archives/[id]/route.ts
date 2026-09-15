import { profileApi } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';
import { getDb } from '@/lib/server/db';
import { storageRequest } from '@/lib/server/local-storage';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return profileApi(request, async (user) => {
    if (user.role !== 'owner')
      throw new ProfileError('Teslim kodu arşivini yalnızca yönetici açabilir.', 403);
    const row = await getDb().prepare(`SELECT e.user_id, e.scope, e.item_id FROM evaluations e
      JOIN evaluation_archives a ON a.evaluation_id = e.id WHERE e.id = ?`)
      .bind(id).first<{ user_id: string; scope: string; item_id: string }>();
    if (!row) throw new ProfileError('Bu eski teslimin kodları saklanmamış.', 404);
    return storageRequest('read', { userId: row.user_id, scope: row.scope, projectId: row.item_id, attemptId: id });
  });
}
