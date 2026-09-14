import { getSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { jsonError, readJson } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
type ProfileBadge = 'staff' | 'admin';

function isProfileBadge(value: unknown): value is ProfileBadge {
  return value === 'staff' || value === 'admin';
}

export async function PATCH(request: Request, context: Context) {
  if (!isSameOrigin(request))
    return jsonError('İstek kaynağı doğrulanamadı.', 403);
  if ((await getSessionUser(request))?.role !== 'owner') {
    return jsonError(
      'Profil etiketlerini yalnızca yönetici düzenleyebilir.',
      403,
    );
  }

  let body: Record<string, unknown>;
  try { body = await readJson(request); }
  catch { return jsonError('Geçersiz istek biçimi.', 400); }
  if (!isProfileBadge(body.badge))
    return jsonError('Geçerli bir profil etiketi seç.', 400);
  if (typeof body.enabled !== 'boolean')
    return jsonError('Etiket durumu geçersiz.', 400);

  const { id } = await context.params;
  const user = await getDb()
    .prepare('SELECT id FROM users WHERE id = ?')
    .bind(id)
    .first();
  if (!user) return jsonError('Kullanıcı bulunamadı.', 404);

  await getDb()
    .prepare(
      `UPDATE users SET ${body.badge === 'staff' ? 'profile_staff' : 'profile_admin'} = ? WHERE id = ?`,
    )
    .bind(body.enabled ? 1 : 0, id)
    .run();
  return Response.json({ ok: true, badge: body.badge, enabled: body.enabled });
}
