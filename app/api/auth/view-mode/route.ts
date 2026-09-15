import {
  adminViewModeCookie,
  getActualSessionUser,
  isSameOrigin,
  type AdminViewMode,
} from '@/lib/server/auth';
import { jsonError, readJson } from '@/lib/server/responses';

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const user = await getActualSessionUser(request);
  if (user?.actualRole !== 'owner')
    return jsonError('Görünüm modunu yalnızca gerçek yönetici değiştirebilir.', 403);

  let body: Record<string, unknown>;
  try { body = await readJson(request); }
  catch { return jsonError('Görünüm seçimi okunamadı.', 400); }
  if (body.mode !== 'admin' && body.mode !== 'student')
    return jsonError('Görünüm seçimi geçersiz.', 400);

  const mode = body.mode as AdminViewMode;
  return Response.json(
    { ok: true, mode },
    { headers: { 'Set-Cookie': adminViewModeCookie(mode, request) } },
  );
}
