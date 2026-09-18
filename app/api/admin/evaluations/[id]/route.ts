import { getSessionUser, isSameOrigin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { nextModuleId, piscineModules } from '@/lib/curriculum-data';
import { jsonError, readJson } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  if (!isSameOrigin(request)) return jsonError('İstek kaynağı doğrulanamadı.', 403);
  const admin = await getSessionUser(request);
  if (admin?.role !== 'owner') return jsonError('Bu karar için yönetici hesabı gerekir.', 403);
  let body: Record<string, unknown>;
  try { body = await readJson(request); } catch { return jsonError('Geçersiz istek biçimi.', 400); }
  if (!['invalidate', 'cheating'].includes(String(body.action)))
    return jsonError('Yönetici kararı geçersiz.', 400);
  if (typeof body.reason !== 'string' || body.reason.trim().length < 3 || body.reason.trim().length > 500)
    return jsonError('Karar gerekçesi 3–500 karakter olmalı.', 400);
  const { id } = await context.params;
  const db = getDb();
  const evaluation = await db.prepare(`SELECT id,user_id,scope,item_id,
    (SELECT MAX(e2.created_at) FROM evaluations e2
      WHERE e2.user_id=evaluations.user_id AND e2.scope=evaluations.scope
        AND e2.item_id=evaluations.item_id) AS newest_created_at
    FROM evaluations WHERE id=?`).bind(id)
    .first<{ id: string; user_id: string; scope: 'piscine' | 'cursus'; item_id: string; newest_created_at: string }>();
  if (!evaluation) return jsonError('Değerlendirme bulunamadı.', 404);
  const action = body.action === 'cheating' ? 'cheating' : 'invalidated';
  const score = action === 'cheating' ? -53 : 0;
  const newestTime = Date.parse(evaluation.newest_created_at);
  const now = new Date(
    Math.max(Date.now(), Number.isFinite(newestTime) ? newestTime + 1 : 0),
  ).toISOString();
  const statements: D1PreparedStatement[] = [
    db.prepare(`INSERT INTO evaluation_admin_actions(evaluation_id,admin_id,action,score_override,reason,created_at)
      VALUES (?,?,?,?,?,?) ON CONFLICT(evaluation_id) DO UPDATE SET admin_id=excluded.admin_id,
      action=excluded.action,score_override=excluded.score_override,reason=excluded.reason,created_at=excluded.created_at`)
      .bind(id, admin.id, action, score, body.reason.trim(), now),
    db.prepare(`UPDATE evaluation_requests SET status='cancelled',completed_at=?
      WHERE status IN ('open','claimed') AND evaluation_id IN (
        SELECT id FROM evaluations WHERE user_id=? AND scope=? AND item_id=?
      )`).bind(now, evaluation.user_id, evaluation.scope, evaluation.item_id),
    db.prepare(`INSERT INTO evaluation_activity
      (id,request_id,evaluation_id,owner_id,reviewer_id,event_type,detail,created_at)
      SELECT lower(hex(randomblob(16))),q.id,q.evaluation_id,q.owner_id,q.reviewer_id,
        'cancelled_by_admin',?,?
      FROM evaluation_requests q JOIN evaluations e ON e.id=q.evaluation_id
      WHERE q.owner_id=? AND q.status='cancelled' AND q.completed_at=?
        AND e.scope=? AND e.item_id=?
        AND NOT EXISTS(SELECT 1 FROM evaluation_activity a
          WHERE a.request_id=q.id AND a.event_type='cancelled_by_admin' AND a.created_at=?)`)
      .bind(`Yönetici kararı: ${body.reason.trim()}`, now, evaluation.user_id, now,
        evaluation.scope, evaluation.item_id, now),
    db.prepare(`INSERT INTO progress(user_id,scope,item_id,status,completed,current_exercise,updated_at)
      VALUES (?,?,?,'revision',0,?,?) ON CONFLICT(user_id,scope,item_id) DO UPDATE SET
      status='revision',completed=0,current_exercise=excluded.current_exercise,updated_at=excluded.updated_at`)
      .bind(evaluation.user_id, evaluation.scope, evaluation.item_id,
        action === 'cheating' ? 'Cheating · yönetici kararı' : 'Geçersiz kılındı · yönetici kararı', now),
    db.prepare(`DELETE FROM project_enrollments WHERE user_id=? AND scope=? AND item_id=?`)
      .bind(evaluation.user_id, evaluation.scope, evaluation.item_id),
  ];
  if (evaluation.scope === 'piscine') {
    const next = piscineModules.find((item) => item.id === nextModuleId(evaluation.item_id));
    if (next) for (const itemId of [next.id, ...next.exercises.map((exercise) => `${next.id}/${exercise.id}`)]) {
      statements.push(db.prepare(`UPDATE progress SET status='locked',completed=0,current_exercise=NULL,updated_at=?
        WHERE user_id=? AND scope='piscine' AND item_id=? AND status IN ('active','queued')`)
        .bind(now, evaluation.user_id, itemId));
    }
  }
  await db.batch(statements);
  return Response.json({ ok: true, action, score });
}
