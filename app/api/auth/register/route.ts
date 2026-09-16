import { createUser, hasAnyUser, isSameOrigin, validateNewUser } from '@/lib/server/auth';
import { consumeRateLimit } from '@/lib/server/rate-limit';
import { jsonError, rateLimitError, readJson } from '@/lib/server/responses';
import { getDb } from '@/lib/server/db';

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  if (!await hasAnyUser()) return jsonError('Önce ana bilgisayardan ilk yönetici hesabı oluşturulmalı.', 409);
  try {
    const limit = await consumeRateLimit('registration', 'public', 10, 60 * 60 * 1000);
    if (!limit.allowed)
      return rateLimitError('Çok fazla hesap oluşturma isteği yapıldı. Daha sonra tekrar dene.', limit.retryAfterSeconds);
    const user = await createUser(validateNewUser(await readJson(request)), 'member');
    await getDb().prepare(`INSERT INTO piscine_cycle_members (user_id, joined_at)
      SELECT ?, ? WHERE EXISTS (
        SELECT 1 FROM piscine_clock
        WHERE id=1 AND active=1 AND results_published_at IS NULL
      ) ON CONFLICT(user_id) DO NOTHING`)
      .bind(user.id, new Date().toISOString()).run();
    return Response.json({ user }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Kayıt oluşturulamadı.';
    const duplicate = message.toLowerCase().includes('unique');
    return jsonError(duplicate ? 'Bu kullanıcı adı zaten kullanılıyor.' : message, duplicate ? 409 : 400);
  }
}
