import { deleteSession, expiredSessionCookie, isSameOrigin } from '@/lib/server/auth';
import { jsonError } from '@/lib/server/responses';

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  await deleteSession(request);
  return Response.json(
    { ok: true },
    { headers: { 'Set-Cookie': expiredSessionCookie(request) } },
  );
}
