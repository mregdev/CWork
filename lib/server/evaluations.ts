import {
  accessiblePiscineModuleIds,
  piscineModules,
  type ProgressStatus,
} from '@/lib/curriculum-data';
import type { AutomatedEvaluationResult } from '@/lib/evaluator-types';
import { getDb } from '@/lib/server/db';
import { applyFeedbackLevel } from '@/lib/evaluation-feedback';
import { expireOverduePiscineEnrollments } from './enrollment-expiry';
import { readPiscineClock } from './piscine-clock';
import { peerReviewEligibility } from '../peer-review-eligibility';

const AUTOMATED_REVIEWER = 'CWork Tester';

export class SubmissionNotAllowedError extends Error {}
export type SubmissionContext = { enrollmentCreatedAt: string; cycleStartedAt: string | null };

export async function ensurePiscineSubmissionAllowed(userId: string, moduleId: string) {
  await expireOverduePiscineEnrollments(userId);
  const moduleIndex = piscineModules.findIndex((module) => module.id === moduleId);
  if (moduleIndex === -1) throw new SubmissionNotAllowedError('Bilinmeyen havuz modülü.');

  const enrollment = await getDb()
    .prepare(`SELECT created_at AS createdAt FROM project_enrollments WHERE user_id = ? AND scope = 'piscine' AND item_id = ? LIMIT 1`)
    .bind(userId, moduleId)
    .first<{ createdAt: string }>();
  if (!enrollment) throw new SubmissionNotAllowedError('Teslimden önce Projeler sayfasından bu projeye kayıt ol.');

  const submitted = await getDb().prepare(`SELECT 1 AS submitted
    FROM evaluations e JOIN project_enrollments r
      ON r.user_id=e.user_id AND r.scope=e.scope AND r.item_id=e.item_id
    WHERE e.user_id=? AND e.scope='piscine' AND e.item_id=?
      AND e.created_at>=r.created_at LIMIT 1`)
    .bind(userId, moduleId).first();
  if (submitted)
    throw new SubmissionNotAllowedError('Bu proje teslim edildi. Yeni teslimden önce akran değerlendirmesi sonucunu bekle.');

  const progress = await getDb()
    .prepare(`SELECT item_id, status FROM progress
      WHERE user_id = ? AND scope = 'piscine'`)
    .bind(userId)
    .all<{ item_id: string; status: ProgressStatus }>();
  const moduleIds = new Set(piscineModules.map((module) => module.id));
  const statuses = Object.fromEntries(
    progress.results
      .filter((row) => moduleIds.has(row.item_id))
      .map((row) => [row.item_id, row.status]),
  );
  if (!accessiblePiscineModuleIds(statuses).has(moduleId)) {
    throw new SubmissionNotAllowedError('Bu modülün ilerleme koşulları henüz tamamlanmadı.');
  }
  return { enrollmentCreatedAt: enrollment.createdAt, cycleStartedAt: (await readPiscineClock()).startedAt } satisfies SubmissionContext;
}

export async function recordAutomatedEvaluation(
  userId: string,
  result: AutomatedEvaluationResult,
  context: SubmissionContext,
  archivedId?: string,
): Promise<number> {
  const db = getDb();
  const piscineModule = piscineModules.find((item) => item.id === result.module);
  if (!piscineModule) throw new Error('Değerlendirme modülü bulunamadı.');

  const previousAttempts = await db
    .prepare(
      `SELECT COUNT(*) AS count FROM evaluations
       WHERE user_id = ? AND scope = 'piscine' AND item_id = ? AND reviewer = ?`,
    )
    .bind(userId, result.module, AUTOMATED_REVIEWER)
    .first<{ count: number }>();
  const attempt = Number(previousAttempts?.count ?? 0) + 1;
  const pending = result.results.filter((exercise) => exercise.stage === 'review');
  const failed = result.results.filter((exercise) => exercise.status === 'failed' && exercise.stage !== 'review');
  const firstFailed = failed[0] ?? null;
  const omitted = Math.max(0, result.total - result.results.length);
  const peerEligibility = peerReviewEligibility(result);
  const now = new Date().toISOString();
  const summary = result.outcome === 'passed'
    ? `${result.score}/100 puanla otomatik aşamayı geçti${result.score > 100 ? ' ve bonus kazandı' : ''}; ${result.passed + pending.length}/${result.results.length} teslim edilen egzersizin davranışı onaylandı.${pending.length ? ` Yöntemi akran incelemesinde doğrulanacaklar: ${pending.map((exercise) => exercise.id).join(', ')}.` : ''}${omitted ? ` ${omitted} son egzersiz teslim edilmedi.` : ''}`
    : `${result.score}/100 puan; ${result.passed}/${result.results.length} teslim edilen egzersiz onaylandı.${failed.length ? ' Tekrar gerekenler: ' + failed.map((exercise) => exercise.id).join(', ') + '.' : ''}${omitted ? ` ${omitted} son egzersiz teslim edilmedi.` : ''}${pending.length ? ' Çıktısı doğru, puan kırılmadan akran incelemesi bekleyenler: ' + pending.map((exercise) => exercise.id).join(', ') + '.' : ''}${peerEligibility.learningReview ? ' Otomatik geçiş sağlanmadı; bu deneme yalnızca öğrenme amacıyla akran değerlendirmesine açılabilir.' : ''}`;
  const statements: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO evaluations (
        id, user_id, scope, item_id, exercise_id, outcome, score, display_score, summary, reviewer, created_at, details_json,
        submission_enrollment_at, submission_cycle_at
      ) VALUES (?, ?, 'piscine', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      archivedId ?? crypto.randomUUID(),
      userId,
      result.module,
      result.outcome === 'revision' ? firstFailed?.id ?? null : null,
      result.outcome,
      Math.min(result.score, 100),
      result.score,
      summary,
      AUTOMATED_REVIEWER,
      now,
      JSON.stringify(applyFeedbackLevel(result, attempt)),
      context.enrollmentCreatedAt,
      context.cycleStartedAt,
    ),
  ];
  if (archivedId) statements.push(db.prepare('INSERT INTO evaluation_archives(evaluation_id, created_at) VALUES (?, ?)').bind(archivedId, now));
  for (const exercise of result.results) {
    const status = exercise.status === 'passed' ? 'passed' : 'revision';
    statements.push(
      db.prepare(
        `INSERT INTO progress (user_id, scope, item_id, status, completed, current_exercise, updated_at)
         VALUES (?, 'piscine', ?, ?, ?, NULL, ?)
         ON CONFLICT(user_id, scope, item_id) DO UPDATE SET
           status = CASE WHEN progress.status='passed' THEN 'passed' ELSE excluded.status END,
           completed = MAX(progress.completed, excluded.completed),
           current_exercise = NULL,
           updated_at = excluded.updated_at`,
      ).bind(userId, `${result.module}/${exercise.id}`, status, exercise.status === 'passed' ? 1 : 0, now),
    );
  }

  if (peerEligibility.eligible) {
    statements.push(
      db.prepare(
        `INSERT INTO progress (user_id, scope, item_id, status, completed, current_exercise, updated_at)
         VALUES (?, 'piscine', ?, 'active', ?, ?, ?)
         ON CONFLICT(user_id, scope, item_id) DO UPDATE SET
           status = CASE WHEN progress.status='passed' THEN 'passed' ELSE 'active' END,
           completed = MAX(progress.completed, excluded.completed),
           current_exercise = excluded.current_exercise, updated_at = excluded.updated_at`,
      ).bind(
        userId,
        result.module,
        result.passed,
        peerEligibility.learningReview
          ? 'Otomatik puan yetersiz · öğrenme değerlendirmesine aç'
          : 'Teslim edildi · akran değerlendirmesine aç',
        now,
      ),
    );
  } else {
    statements.push(
      db.prepare(
        `INSERT INTO progress (user_id, scope, item_id, status, completed, current_exercise, updated_at)
         VALUES (?, 'piscine', ?, 'revision', ?, ?, ?)
         ON CONFLICT(user_id, scope, item_id) DO UPDATE SET
           status = CASE WHEN progress.status='passed' THEN 'passed' ELSE 'revision' END,
           completed = MAX(progress.completed, excluded.completed),
           current_exercise = CASE WHEN progress.status='passed' THEN NULL ELSE excluded.current_exercise END,
           updated_at = excluded.updated_at`,
      ).bind(userId, result.module, result.passed, firstFailed?.id ?? null, now),
      db.prepare(`DELETE FROM project_enrollments
        WHERE user_id=? AND scope='piscine' AND item_id=?`).bind(userId, result.module),
    );
  }

  try {
    await db.batch(statements);
  } catch (error) {
    if (String(error).includes('stale_submission'))
      throw new SubmissionNotAllowedError('Teslim sırasında proje kaydı veya havuz dönemi değişti ya da süren doldu. Eski test sonucu kaydedilmedi. Sayfayı yenile.');
    throw error;
  }
  return attempt;
}
