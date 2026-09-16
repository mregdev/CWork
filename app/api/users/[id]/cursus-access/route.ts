import { getSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { jsonError } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  if ((await getSessionUser(request))?.role !== 'owner') return jsonError('Common Core erişimini yalnızca yönetici açabilir.', 403);
  const { id } = await context.params;
  const user = await getDb().prepare('SELECT id FROM users WHERE id = ?').bind(id).first();
  if (!user) return jsonError('Kullanıcı bulunamadı.', 404);
  const activeCycleMember = await getDb().prepare(`SELECT 1 AS found
    FROM piscine_cycle_members m JOIN piscine_clock c ON c.id=1
    WHERE m.user_id=? AND c.active=1`).bind(id).first();
  if (activeCycleMember)
    return jsonError('Aktif havuz katılımcılarının geçişi Sonuçlar ekranından yönetilir.', 409);
  const completed = await getDb().prepare("SELECT 1 AS ok FROM progress WHERE user_id = ? AND scope = 'piscine' AND item_id = 'c09' AND status = 'passed' LIMIT 1").bind(id).first();
  if (!completed) return jsonError('Common Core açılmadan önce öğrenci C09 dahil C havuzunu tamamlamalı.', 409);
  const now = new Date().toISOString();
  await getDb().batch([
    getDb().prepare(`INSERT INTO progress(user_id, scope, item_id, status, completed, current_exercise, updated_at)
      VALUES (?, 'cursus', 'm0', 'active', 0, NULL, ?)
      ON CONFLICT(user_id, scope, item_id) DO UPDATE SET status = CASE WHEN status = 'passed' THEN status ELSE 'active' END, updated_at = excluded.updated_at`).bind(id, now),
    getDb().prepare(`INSERT INTO progress(user_id, scope, item_id, status, completed, current_exercise, updated_at)
      VALUES (?, 'cursus', 'libft', 'active', 0, NULL, ?)
      ON CONFLICT(user_id, scope, item_id) DO UPDATE SET status = CASE WHEN status = 'passed' THEN status ELSE 'active' END, updated_at = excluded.updated_at`).bind(id, now),
  ]);
  return Response.json({ ok: true });
}
