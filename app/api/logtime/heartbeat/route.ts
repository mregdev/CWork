import { getSessionUser } from '@/lib/server/auth';
import { recordHeartbeat } from '@/lib/server/logtime';
import { jsonError, readJson, requireSameOrigin } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const user = await getSessionUser(request);
  if (!user) return jsonError('Oturum açman gerekiyor.', 401);
  let body: Record<string, unknown>;
  try {
    body = await readJson(request);
  } catch {
    return jsonError('Geçersiz istek biçimi.', 400);
  }
  const activeSeconds = Number(body.activeSeconds);
  if (!Number.isFinite(activeSeconds) || activeSeconds < 0 || activeSeconds > 120) return jsonError('Geçersiz çevrimiçi süre bilgisi.', 400);
  try {
    const recordedSeconds = await recordHeartbeat(user.id, activeSeconds);
    return Response.json({ recordedSeconds }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Logtime heartbeat error:', error);
    return jsonError('Çevrimiçi süre kaydedilemedi.', 503);
  }
}
