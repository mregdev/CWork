import { getDb } from './db';

export async function acquireEvaluationLock(userId: string): Promise<string | null> {
  const token = crypto.randomUUID();
  const now = Date.now();
  const result = await getDb().prepare(
    `INSERT INTO evaluation_locks (user_id, token, expires_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at
     WHERE evaluation_locks.expires_at < ?`,
  ).bind(userId, token, now + 300_000, now).run();
  return result.meta.changes === 1 ? token : null;
}

export async function releaseEvaluationLock(userId: string, token: string) {
  await getDb().prepare('DELETE FROM evaluation_locks WHERE user_id = ? AND token = ?')
    .bind(userId, token).run();
}
