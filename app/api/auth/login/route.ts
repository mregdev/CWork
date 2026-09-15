import { clearRateLimit, consumeRateLimit } from '@/lib/server/rate-limit';
import { adminViewModeCookie, createSession, isSameOrigin, normalizeUsername, verifyCredentials } from '@/lib/server/auth';
import { jsonError, rateLimitError, readJson } from '@/lib/server/responses';

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);

  try {
    const body = await readJson(request);
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (username.length > 100 || password.length > 128)
      return jsonError('Kullanıcı adı veya şifre hatalı.', 401);
    const subject = normalizeUsername(username) || 'empty';
    const limit = await consumeRateLimit('login', subject, 12, 15 * 60 * 1000);
    if (!limit.allowed)
      return rateLimitError('Çok fazla giriş denemesi yapıldı. Bir süre bekleyip tekrar dene.', limit.retryAfterSeconds);
    const user = await verifyCredentials(username, password);
    if (!user) return jsonError('Kullanıcı adı veya şifre hatalı.', 401);

    await clearRateLimit('login', subject);
    const session = await createSession(user.id, request);
    const headers = new Headers();
    headers.append('Set-Cookie', session.cookie);
    headers.append('Set-Cookie', adminViewModeCookie(null, request));
    return Response.json({ user }, { headers });
  } catch {
    return jsonError('Giriş yapılamadı.', 400);
  }
}
