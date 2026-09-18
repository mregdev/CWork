import { clearRateLimit, consumeRateLimit } from '@/lib/server/rate-limit';
import { adminViewModeCookie, createSession, isSameOrigin, normalizeUsername, verifyCredentials } from '@/lib/server/auth';
import { jsonError, rateLimitError, readJson } from '@/lib/server/responses';

function loginSource(request: Request): string {
  // The web process is loopback-only behind Caddy. Use the last forwarded
  // address: a client-supplied prefix cannot replace the proxy-appended peer.
  const forwarded = request.headers.get('x-forwarded-for')
    ?.split(',')
    .at(-1)
    ?.trim();
  const candidate = forwarded || request.headers.get('x-real-ip')?.trim() || '';
  return /^[0-9a-f:.]{2,64}$/iu.test(candidate) ? candidate.toLowerCase() : 'direct';
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);

  try {
    const body = await readJson(request);
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (username.length > 100 || password.length > 128)
      return jsonError('Kullanıcı adı veya şifre hatalı.', 401);
    const sourceLimit = await consumeRateLimit('login-source', loginSource(request), 60, 15 * 60 * 1000);
    if (!sourceLimit.allowed)
      return rateLimitError('Bu bağlantıdan çok fazla giriş denemesi yapıldı. Bir süre bekleyip tekrar dene.', sourceLimit.retryAfterSeconds);
    const subject = normalizeUsername(username) || 'empty';
    const limit = await consumeRateLimit('login', subject, 12, 15 * 60 * 1000);
    // Still verify a real password after a username bucket fills. Otherwise an
    // attacker who only knows the username can lock its owner out for 15 min.
    const user = await verifyCredentials(username, password);
    if (!user) return !limit.allowed
      ? rateLimitError('Çok fazla giriş denemesi yapıldı. Bir süre bekleyip tekrar dene.', limit.retryAfterSeconds)
      : jsonError('Kullanıcı adı veya şifre hatalı.', 401);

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
