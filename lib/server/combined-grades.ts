import { getDb } from './db';
import { assessCombined, policyVersion } from '../grading-policy';
import { isRunnerResult } from '../evaluation-feedback';
import { nextModuleId, piscineModules } from '../curriculum-data';
export type GradeDecision = { peer_score: number; score: number; outcome: 'passed' | 'revision'; reason: string; feedback_at: string | null };
export async function gradeDecisions(userId: string) {
  const rows = await getDb().prepare(`SELECT d.evaluation_id, d.peer_score, d.score, d.outcome, d.reason,
    r.feedback_at FROM evaluation_decisions d JOIN evaluations e ON e.id=d.evaluation_id
    LEFT JOIN peer_reviews r ON r.id=d.peer_review_id WHERE e.user_id=?`)
    .bind(userId).all<GradeDecision & { evaluation_id: string }>();
  return new Map(rows.results.map((r) => [r.evaluation_id, r]));
}
// Same transaction as the response that finalizes the conversation. The first
// scored v2/v3 review closes the decision; later requests cannot change it.
export async function decisionStatements(evaluationId: string, reviewId: string, peerScore: number, requireFeedback = false) {
  const db = getDb();
  const evaluation = await db.prepare(`SELECT e.user_id,e.item_id,e.outcome,e.details_json,
    r.answers_json FROM evaluations e
    LEFT JOIN peer_reviews r ON r.id=? AND r.evaluation_id=e.id
    WHERE e.id=?`)
    .bind(reviewId, evaluationId).first<{ user_id: string; item_id: string; outcome: string;
      details_json: string | null; answers_json: string | null }>();
  if (!evaluation) return [];
  let result: unknown;
  try { result = JSON.parse(evaluation.details_json ?? 'null'); } catch { return []; }
  if (!isRunnerResult(result, evaluation.item_id)) return [];
  let answers: Record<string, unknown> = {};
  try { answers = JSON.parse(evaluation.answers_json ?? '{}') as Record<string, unknown>; }
  catch { /* A malformed legacy answer must fail closed for method confirmation. */ }
  const pendingMethodsConfirmed = result.results
    .filter((exercise) => exercise.stage === 'review')
    .every((exercise) => answers[exercise.id] === true);
  const decision = assessCombined(result, peerScore, pendingMethodsConfirmed);
  const now = new Date().toISOString();
  const feedbackGuard = requireFeedback ? ' AND feedback_at IS NOT NULL' : '';
  const statements = [db.prepare(`INSERT INTO evaluation_decisions(evaluation_id, peer_review_id, peer_score, score, outcome, policy_version, reason, created_at)
    SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM peer_reviews WHERE id=? AND status='completed' AND score=?${feedbackGuard})
      AND NOT EXISTS(SELECT 1 FROM evaluation_admin_actions a WHERE a.evaluation_id=?)
    ON CONFLICT(evaluation_id) DO NOTHING`)
    .bind(evaluationId, reviewId, peerScore, decision.score, decision.outcome, policyVersion, decision.reason, now, reviewId, peerScore, evaluationId)];
  const guard = `EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=? AND d.outcome='passed')
    AND (SELECT id FROM evaluations WHERE user_id=? AND scope='piscine' AND item_id=? ORDER BY created_at DESC,id DESC LIMIT 1)=?`;
  const bindGuard = [evaluationId, evaluation.user_id, evaluation.item_id, evaluationId];
  statements.push(db.prepare(`INSERT INTO progress(user_id,scope,item_id,status,completed,current_exercise,updated_at)
    SELECT ?,'piscine',?,'passed',?,NULL,? WHERE ${guard}
    ON CONFLICT(user_id,scope,item_id) DO UPDATE SET status='passed',completed=excluded.completed,current_exercise=NULL,updated_at=excluded.updated_at`)
    .bind(evaluation.user_id, evaluation.item_id, result.passed + result.results.filter((r) => r.stage === 'review').length, now, ...bindGuard));
  for (const exercise of result.results.filter((r) => r.stage === 'review')) {
    statements.push(db.prepare(`INSERT INTO progress(user_id,scope,item_id,status,completed,current_exercise,updated_at)
      SELECT ?,'piscine',?,'passed',1,NULL,? WHERE ${guard}
      ON CONFLICT(user_id,scope,item_id) DO UPDATE SET status='passed',completed=1,current_exercise=NULL,updated_at=excluded.updated_at`)
      .bind(evaluation.user_id, evaluation.item_id + '/' + exercise.id, now, ...bindGuard));
  }
  statements.push(db.prepare(`DELETE FROM project_enrollments
    WHERE user_id=? AND scope='piscine' AND item_id=? AND ${guard}`)
    .bind(evaluation.user_id, evaluation.item_id, ...bindGuard));
  const revisionGuard = `EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=? AND d.outcome='revision')
    AND (SELECT id FROM evaluations WHERE user_id=? AND scope='piscine' AND item_id=? ORDER BY created_at DESC,id DESC LIMIT 1)=?`;
  statements.push(db.prepare(`INSERT INTO progress(user_id,scope,item_id,status,completed,current_exercise,updated_at)
    SELECT ?,'piscine',?,'revision',?,'Akran değerlendirmesi sonrası tekrar gerekli',? WHERE ${revisionGuard}
    ON CONFLICT(user_id,scope,item_id) DO UPDATE SET status='revision',completed=excluded.completed,
      current_exercise=excluded.current_exercise,updated_at=excluded.updated_at
      WHERE progress.status!='passed'`)
    .bind(evaluation.user_id, evaluation.item_id, result.passed, now,
      evaluationId, evaluation.user_id, evaluation.item_id, evaluationId));
  statements.push(db.prepare(`DELETE FROM project_enrollments WHERE user_id=? AND scope='piscine' AND item_id=?
    AND ${revisionGuard}`)
    .bind(evaluation.user_id, evaluation.item_id,
      evaluationId, evaluation.user_id, evaluation.item_id, evaluationId));
  const next = piscineModules.find((m) => m.id === nextModuleId(evaluation.item_id));
  if (next) for (const id of [next.id, ...next.exercises.map((e) => next.id + '/' + e.id)]) {
    statements.push(db.prepare(`INSERT INTO progress(user_id,scope,item_id,status,completed,current_exercise,updated_at)
      SELECT ?,'piscine',?,'active',0,NULL,? WHERE ${guard}
      ON CONFLICT(user_id,scope,item_id) DO UPDATE SET status='active',updated_at=excluded.updated_at WHERE progress.status IN ('locked','queued')`)
      .bind(evaluation.user_id, id, now, ...bindGuard));
  }
  return statements;
}
