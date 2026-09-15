import {
  adminViewModeCookie,
  createSession,
  createUser,
  hasAnyUser,
  isSameOrigin,
  validateNewUser,
  verifySetupToken,
} from '@/lib/server/auth';
import { jsonError, readJson } from '@/lib/server/responses';

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  if (await hasAnyUser()) return jsonError('İlk yönetici hesabı daha önce oluşturulmuş.', 409);

  try {
    const body = await readJson(request);
    if (!verifySetupToken(body.setupToken))
      return jsonError('Kurulum kodu geçersiz. Kodu sunucudaki site.cmd penceresinden al.', 403);
    const input = validateNewUser(body);
    const user = await createUser(input, 'owner');
    const session = await createSession(user.id, request);
    const headers = new Headers();
    headers.append('Set-Cookie', session.cookie);
    headers.append('Set-Cookie', adminViewModeCookie(null, request));
    return Response.json(
      { user },
      { status: 201, headers },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Hesap oluşturulamadı.';
    return jsonError(message, 400);
  }
}
