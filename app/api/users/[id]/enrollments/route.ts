import { getSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { projectInfo } from '@/lib/project-reviews';
import { jsonError, readJson } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, context: Context) {
  if (!isSameOrigin(request))
    return jsonError('İstek kaynağı doğrulanamadı.', 403);
  if ((await getSessionUser(request))?.role !== 'owner')
    return jsonError('Proje kaydını yalnızca yönetici iptal edebilir.', 403);

  let body: Record<string, unknown>;
  try {
    body = await readJson(request);
  } catch {
    return jsonError('Geçersiz istek biçimi.', 400);
  }
  if (
    typeof body.scope !== 'string' ||
    typeof body.projectId !== 'string' ||
    !projectInfo(body.scope, body.projectId)
  ) {
    return jsonError('Bilinmeyen proje.', 400);
  }

  const { id } = await context.params;
  const db = getDb();
  const target = await db
    .prepare('SELECT id FROM users WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!target) return jsonError('Kullanıcı bulunamadı.', 404);

  const existing = await db
    .prepare(
      'SELECT 1 AS enrolled FROM project_enrollments WHERE user_id = ? AND scope = ? AND item_id = ?',
    )
    .bind(id, body.scope, body.projectId)
    .first<{ enrolled: number }>();
  if (!existing) return Response.json({ ok: true, removed: false });

  // Administrative cleanup deliberately creates no evaluation, score or retry.
  await db
    .prepare(
      'DELETE FROM project_enrollments WHERE user_id = ? AND scope = ? AND item_id = ?',
    )
    .bind(id, body.scope, body.projectId)
    .run();
  return Response.json({ ok: true, removed: true });
}
