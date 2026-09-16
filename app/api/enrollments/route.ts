import { profileApi, smallJson } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';
import { getDb } from '@/lib/server/db';
import { getUserProgress } from '@/lib/server/progress';
import { cursusProjectId } from '@/lib/curriculum-data';
import { projectInfo } from '@/lib/project-reviews';
import { consumeRateLimit } from '@/lib/server/rate-limit';
import { ensurePiscineWriteAccess, PiscineReadOnlyError } from '@/lib/server/piscine-clock';
export const dynamic = 'force-dynamic';
export function POST(request: Request) {
  return profileApi(request, async (user) => {
    const body = await smallJson(request);
    if (typeof body.scope !== 'string' || typeof body.projectId !== 'string' || !projectInfo(body.scope, body.projectId)) throw new ProfileError('Bilinmeyen proje.', 400);
    if (body.scope === 'piscine') {
      try { await ensurePiscineWriteAccess(user.id); }
      catch (error) {
        if (error instanceof PiscineReadOnlyError) throw new ProfileError(error.message, 409);
        throw error;
      }
    }
    const limit = await consumeRateLimit('enrollment', user.id, 40, 60 * 60 * 1000);
    if (!limit.allowed) throw new ProfileError('Çok fazla proje kayıt işlemi yaptın. Bir süre bekleyip tekrar dene.', 429);
    const data = await getUserProgress(user.id);
    const existing = data.enrollments.find((r) => r.scope === body.scope && r.item_id === body.projectId);
    if (existing) return { enrollment: existing };
    const status = body.scope === 'piscine'
      ? data.piscineModules.find((m) => m.id === body.projectId)?.status
      : data.mainMilestones.flatMap((m) => Object.entries(m.projectStatuses)).find(([name]) => cursusProjectId(name) === body.projectId)?.[1];
    if (!['active', 'revision', 'passed'].includes(status ?? '')) throw new ProfileError('Bu projeye kayıt için önceki koşulları tamamla.', 409);
    const createdAt = new Date().toISOString();
    const deadlineAt = body.scope === 'piscine'
      ? new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()
      : null;
    await getDb().prepare(`INSERT INTO project_enrollments(user_id, scope, item_id, created_at, deadline_at, repository_path) VALUES (?, ?, ?, ?, ?, NULL)
      ON CONFLICT(user_id, scope, item_id) DO NOTHING`).bind(user.id, body.scope, body.projectId, createdAt, deadlineAt).run();
    return { ok: true };
  });
}

export function DELETE(request: Request) {
  return profileApi(request, async (user) => {
    const body = await smallJson(request);
    if (typeof body.scope !== 'string' || typeof body.projectId !== 'string' || !projectInfo(body.scope, body.projectId)) throw new ProfileError('Bilinmeyen proje.', 400);
    if (body.scope === 'piscine') {
      try { await ensurePiscineWriteAccess(user.id); }
      catch (error) {
        if (error instanceof PiscineReadOnlyError) throw new ProfileError(error.message, 409);
        throw error;
      }
    }
    const limit = await consumeRateLimit('enrollment', user.id, 40, 60 * 60 * 1000);
    if (!limit.allowed) throw new ProfileError('Çok fazla proje kayıt işlemi yaptın. Bir süre bekleyip tekrar dene.', 429);
    const db = getDb();
    const existing = await db.prepare('SELECT 1 AS enrolled FROM project_enrollments WHERE user_id = ? AND scope = ? AND item_id = ?')
      .bind(user.id, body.scope, body.projectId).first<{ enrolled: number }>();
    if (!existing) return { ok: true, withdrawn: false };
    const now = new Date().toISOString();
    await db.batch([
      db.prepare('DELETE FROM project_enrollments WHERE user_id = ? AND scope = ? AND item_id = ?')
        .bind(user.id, body.scope, body.projectId),
      db.prepare(`UPDATE evaluation_requests SET status='cancelled',completed_at=?
        WHERE owner_id=? AND status IN ('open','claimed') AND evaluation_id IN (
          SELECT id FROM evaluations WHERE user_id=? AND scope=? AND item_id=?
        )`).bind(now, user.id, user.id, body.scope, body.projectId),
      db.prepare(`INSERT INTO evaluations(id, user_id, scope, item_id, outcome, score, summary, reviewer, created_at)
        VALUES (?, ?, ?, ?, 'revision', 0, ?, ?, ?)`).bind(
          crypto.randomUUID(), user.id, body.scope, body.projectId,
          'Proje kaydı öğrenci tarafından bırakıldı.', 'Öğrenci', now,
        ),
    ]);
    return { ok: true, withdrawn: true };
  });
}
