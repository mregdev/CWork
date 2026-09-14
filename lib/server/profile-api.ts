import { getSessionUser, isSameOrigin, type SessionUser } from './auth';
import { ProfileError } from './profiles';
import { jsonError } from './responses';

export async function profileApi(request: Request, handle: (user: SessionUser) => Promise<unknown>) {
  try {
    if (request.method !== 'GET' && !isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
    const user = await getSessionUser(request);
    if (!user) return jsonError('Oturum açman gerekiyor.', 401);
    return Response.json(await handle(user), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof ProfileError) return jsonError(error.message, error.status);
    console.error('Profile service error:', error);
    return jsonError('Profil servisine ulaşılamadı. Girdiğin bilgileri koruyup tekrar dene.', 503);
  }
}

export async function smallJson(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new ProfileError('JSON isteği gerekiyor.', 415);
  const reader = request.body?.getReader();
  if (!reader) throw new ProfileError('İstek boş.', 400);
  const chunks: Uint8Array[] = [];
  let size = 0, timedOut = false;
  const timer = setTimeout(() => { timedOut = true; void reader.cancel().catch(() => {}); }, 10_000);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 16384) { await reader.cancel(); throw new ProfileError('Geri bildirim isteği çok büyük.', 413); }
      chunks.push(value);
    }
  } finally { clearTimeout(timer); reader.releaseLock(); }
  if (timedOut) throw new ProfileError('İstek süre sınırını aştı.', 408);
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(buffer));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch { throw new ProfileError('İstek okunamadı.', 400); }
}
