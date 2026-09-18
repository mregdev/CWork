import { getDb } from './db';
import { effectiveProjectGrades } from './effective-grades';
import { deleteEvaluationArchive } from './evaluation-archive';

type ArchiveRow = {
  evaluation_id: string;
};

/**
 * Keep attempt/score history in the database while bounding source storage.
 *
 * For one Piscine project we retain:
 * - the newest archived submission,
 * - the currently effective highest successful submission,
 * - submissions participating in an open or claimed peer review.
 *
 * Cleanup is deliberately best-effort. A runner outage must not turn an
 * otherwise valid submission or peer review into an error.
 */
export async function prunePiscineEvaluationArchives(
  userId: string,
  projectId: string,
): Promise<void> {
  try {
    const db = getDb();
    const result = await db.prepare(`SELECT a.evaluation_id
      FROM evaluation_archives a
      JOIN evaluations e ON e.id=a.evaluation_id
      WHERE e.user_id=? AND e.scope='piscine' AND e.item_id=?
      ORDER BY e.created_at DESC,e.id DESC`)
      .bind(userId, projectId)
      .all<ArchiveRow>();
    if (result.results.length <= 1) return;

    const keep = new Set<string>([result.results[0].evaluation_id]);
    const effective = (await effectiveProjectGrades(userId)).find((grade) =>
      grade.scope === 'piscine' && grade.itemId === projectId &&
      grade.outcome === 'passed' && grade.source === 'best-pass');
    if (effective) keep.add(effective.evaluationId);

    const active = await db.prepare(`SELECT q.evaluation_id
      FROM evaluation_requests q
      JOIN evaluations e ON e.id=q.evaluation_id
      WHERE e.user_id=? AND e.scope='piscine' AND e.item_id=?
        AND q.status IN ('open','claimed')`)
      .bind(userId, projectId)
      .all<ArchiveRow>();
    for (const row of active.results) keep.add(row.evaluation_id);

    for (const row of result.results) {
      if (keep.has(row.evaluation_id)) continue;
      const removed = await deleteEvaluationArchive(userId, projectId, row.evaluation_id);
      if (!removed) continue;
      await db.prepare(`DELETE FROM evaluation_archives
        WHERE evaluation_id=? AND EXISTS(
          SELECT 1 FROM evaluations e WHERE e.id=evaluation_archives.evaluation_id
            AND e.user_id=? AND e.scope='piscine' AND e.item_id=?)`)
        .bind(row.evaluation_id, userId, projectId)
        .run();
    }
  } catch (error) {
    console.error('Evaluation archive retention cleanup failed:', error);
  }
}
