import { getSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { jsonError, readJson } from '@/lib/server/responses';
import { isProfileColor, isProfileTheme } from '@/lib/profile-appearance';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request) {
  if (!isSameOrigin(request))
    return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const user = await getSessionUser(request);
  if (!user) return jsonError('Oturum açman gerekiyor.', 401);
  try {
    const body = await readJson(request);
    if (!isProfileTheme(body.profileTheme))
      return jsonError('Geçerli bir profil teması seç.', 400);
    if (!isProfileColor(body.profileColor))
      return jsonError('Geçerli bir arka plan rengi seç.', 400);
    const profileColor = body.profileColor.toLowerCase();
    await getDb()
      .prepare(
        'UPDATE users SET profile_theme = ?, profile_color = ? WHERE id = ?',
      )
      .bind(body.profileTheme, profileColor, user.id)
      .run();
    return Response.json({
      ok: true,
      profileTheme: body.profileTheme,
      profileColor,
    });
  } catch (error) {
    console.error('Profile settings error:', error);
    return jsonError('Profil ayarları kaydedilemedi.', 400);
  }
}
