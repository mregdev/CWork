import { adminViewModeCookie, deleteSession, expiredSessionCookie, isSameOrigin } from '@/lib/server/auth';
import { jsonError } from '@/lib/server/responses';

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  await deleteSession(request);
  const headers = new Headers();
  headers.append('Set-Cookie', expiredSessionCookie(request));
  headers.append('Set-Cookie', adminViewModeCookie(null, request));
  return Response.json(
    { ok: true },
    { headers },
  );
}
