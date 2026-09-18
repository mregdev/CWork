import { getActualSessionUser, isSameOrigin } from '@/lib/server/auth';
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
  const admin = await getActualSessionUser(request);
  if (admin?.actualRole !== 'owner' || admin.adminViewMode !== 'admin') {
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
    .prepare('SELECT id,role FROM users WHERE id = ?')
    .bind(id)
    .first<{ id: string; role: string }>();
  if (!user) return jsonError('Kullanıcı bulunamadı.', 404);
  if (user.role === 'owner')
    return jsonError('Kurucu yönetici rolü değiştirilemez.', 409);
  if (id === admin.id)
    return jsonError('Kendi yönetici rolünü bu ekrandan değiştiremezsin.', 409);

  const role = body.enabled ? body.badge : 'member';
  await getDb().prepare(`UPDATE users SET profile_staff=?,profile_admin=? WHERE id=?`)
    .bind(role === 'staff' ? 1 : 0, role === 'admin' ? 1 : 0, id).run();
  return Response.json({
    ok: true,
    badge: body.badge,
    enabled: body.enabled,
    role: role === 'admin' ? 'owner' : role,
  });
}
