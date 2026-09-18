import {
  accessiblePiscineModuleIds,
  cursusProjectId,
  mainMilestones,
  piscineModules,
  type ProgressStatus,
} from '@/lib/curriculum-data';
import { getDb } from '@/lib/server/db';
import { isRunnerResult } from '@/lib/evaluation-feedback';
import { userEnrollments } from './enrollments';
import { gradeDecisions } from './combined-grades';
import { projectInfo } from '../project-reviews';
import { evaluationLabel } from '../evaluation-label';
import { userExperience } from './experience';
import { expireOverduePiscineEnrollments } from './enrollment-expiry';
import { visibleEvaluationRequests } from './evaluation-requests';
import { effectiveProjectGrades } from './effective-grades';
import { evaluationHistory } from './profiles';
import { piscineWriteAccess } from './piscine-clock';
import { projectRetryCooldowns } from './project-retry-cooldown';
import { evaluationActivity, releaseExpiredEvaluationClaims } from './evaluation-lifecycle';
import { peerReviewEligibility } from '../peer-review-eligibility';

type ProgressRow = {
  scope: 'piscine' | 'cursus';
  item_id: string;
  status: ProgressStatus;
  completed: number;
  current_exercise: string | null;
};

type EvaluationRow = {
  id: string;
  scope: 'piscine' | 'cursus';
  item_id: string;
  exercise_id: string | null;
  outcome: 'passed' | 'revision';
  score: number;
  summary: string;
  reviewer: string;
  created_at: string;
  details_json: string | null;
  moderation_action: 'invalidated' | 'cheating' | null;
  moderation_reason: string | null;
};

export async function getUserProgress(userId: string) {
  await expireOverduePiscineEnrollments(userId);
  await releaseExpiredEvaluationClaims();
  const [progressResult, evaluationResult, effectiveGrades, enrollments, peers, experience, reviewHistory, evaluationRequests, piscineAccess, retryCooldowns, evaluationActivityItems] = await Promise.all([
    getDb()
      .prepare(
        `SELECT scope, item_id, status, completed, current_exercise
         FROM progress WHERE user_id = ?`,
      )
      .bind(userId)
      .all<ProgressRow>(),
    getDb()
      .prepare(
        `SELECT e.id, e.scope, e.item_id, e.exercise_id,
         CASE WHEN a.evaluation_id IS NOT NULL THEN 'revision' ELSE e.outcome END AS outcome,
         COALESCE(a.score_override,e.display_score,e.score) AS score,
         e.summary,e.reviewer,e.created_at,e.details_json,
         a.action AS moderation_action,a.reason AS moderation_reason
         FROM evaluations e LEFT JOIN evaluation_admin_actions a ON a.evaluation_id=e.id
         WHERE e.user_id = ?
         ORDER BY e.created_at DESC LIMIT 20`,
      )
      .bind(userId)
      .all<EvaluationRow>(),
    effectiveProjectGrades(userId),
    userEnrollments(userId),
    gradeDecisions(userId),
    userExperience(userId),
    evaluationHistory(userId),
    visibleEvaluationRequests(userId),
    piscineWriteAccess(userId),
    projectRetryCooldowns(userId),
    evaluationActivity(userId),
  ]);

  const rows = new Map(progressResult.results.map((row) => [`${row.scope}:${row.item_id}`, row]));

  const storedModules = piscineModules.map((module) => {
    const moduleRow = rows.get(`piscine:${module.id}`);
    const resolvedExercises = module.exercises.map((exercise) => {
      const row = rows.get(`piscine:${module.id}/${exercise.id}`);
      return row ? { ...exercise, status: row.status } : exercise;
    });
    const completed = resolvedExercises.filter((exercise) => exercise.status === 'passed').length;
    const current = resolvedExercises.find((exercise) => exercise.status === 'revision')
      ?? resolvedExercises.find((exercise) => exercise.status === 'active')
      ?? resolvedExercises.find((exercise) => exercise.status === 'queued');
    const status = moduleRow?.status
      ?? (completed === resolvedExercises.length ? 'passed' : module.status);

    return {
      ...module,
      status,
      completed,
      currentExercise: status === 'passed'
        ? undefined
        : moduleRow?.current_exercise ?? (current ? `${current.id} · ${current.title}` : undefined),
      exercises: resolvedExercises,
    };
  });
  const moduleStatuses = Object.fromEntries(
    storedModules.map((module) => [module.id, module.status]),
  );
  const accessibleModuleIds = accessiblePiscineModuleIds(moduleStatuses);
  const resolvedModules = storedModules.map((module) => {
    const newlyAccessible =
      accessibleModuleIds.has(module.id) && ['locked', 'queued'].includes(module.status);
    if (!newlyAccessible) return module;
    const exercises = module.exercises.map((exercise) => ({
      ...exercise,
      status: ['locked', 'queued'].includes(exercise.status)
        ? 'active' as const
        : exercise.status,
    }));
    const current = exercises.find((exercise) => exercise.status === 'revision')
      ?? exercises.find((exercise) => exercise.status === 'active')
      ?? exercises.find((exercise) => exercise.status === 'queued');
    return {
      ...module,
      status: 'active' as const,
      currentExercise: module.currentExercise
        ?? (current ? `${current.id} · ${current.title}` : undefined),
      exercises,
    };
  });

  const resolvedMilestones = mainMilestones.map((milestone) => {
    const milestoneRow = rows.get(`cursus:${milestone.id}`);
    const projectStatuses = Object.fromEntries(
      milestone.projects.map((project) => {
        const projectRow = rows.get(`cursus:${cursusProjectId(project)}`);
        return [project, projectRow?.status ?? milestone.status];
      }),
    );
    const values = Object.values(projectStatuses);
    const derivedStatus: ProgressStatus = values.every((status) => status === 'passed')
      ? 'passed'
      : values.some((status) => status === 'revision')
        ? 'revision'
        : values.some((status) => status === 'active')
          ? 'active'
          : milestone.status;
    return {
      ...milestone,
      status: milestoneRow?.status ?? derivedStatus,
      projectStatuses,
    };
  });

  const totalExercises = resolvedModules.reduce((sum, module) => sum + module.exercises.length, 0);
  const passedExercises = resolvedModules.reduce(
    (sum, module) => sum + module.exercises.filter((exercise) => exercise.status === 'passed').length,
    0,
  );
  const projectStatuses = resolvedMilestones.flatMap((milestone) => Object.values(milestone.projectStatuses));
  const passedProjects = projectStatuses.filter((status) => status === 'passed').length;
  const averageScore = effectiveGrades.length
    ? Math.round(
        (effectiveGrades.reduce((sum, evaluation) => sum + Number(evaluation.score), 0)
          / effectiveGrades.length) * 10,
      ) / 10
    : null;
  const enrolledPiscineIds = new Set(enrollments.filter((item) => item.scope === 'piscine').map((item) => item.item_id));
  const activeModule = resolvedModules.find((module) => enrolledPiscineIds.has(module.id) && module.status === 'revision')
    ?? resolvedModules.find((module) => enrolledPiscineIds.has(module.id) && module.status === 'active');
  const focusExercise = activeModule?.exercises.find((exercise) => exercise.status === 'revision')
    ?? activeModule?.exercises.find((exercise) => exercise.status === 'active')
    ?? activeModule?.exercises.find((exercise) => exercise.status === 'queued');
  const latestEvaluation = evaluationResult.results[0] ?? null;
  const latestDecision = latestEvaluation && !latestEvaluation.moderation_action ? peers.get(latestEvaluation.id) : undefined;
  let latestDetails = null;
  try {
    const raw = JSON.parse(latestEvaluation?.details_json ?? 'null');
    if (latestEvaluation && isRunnerResult(raw, latestEvaluation.item_id)) latestDetails = raw;
  } catch { /* Older records may lack valid structured feedback. */ }
  const latestAwaitingPeer = Boolean(
    latestEvaluation?.scope === 'piscine' && latestDetails &&
    peerReviewEligibility(latestDetails).eligible &&
    !latestDecision &&
    !latestEvaluation.moderation_action,
  );

  return {
    piscineTimer: piscineAccess.timer,
    piscineReadOnly: piscineAccess.readOnly,
    retryCooldowns,
    enrollments,
    evaluationRequests,
    reviewHistory,
    evaluationActivity: evaluationActivityItems,
    effectiveGrades,
    projectOutcomes: effectiveGrades.map((grade) => ({
      scope: grade.scope,
      item_id: grade.itemId,
      outcome: grade.outcome,
    })),
    piscineModules: resolvedModules,
    mainMilestones: resolvedMilestones,
    evaluations: evaluationResult.results.map(({ details_json, ...evaluation }) => {
      let details: unknown = null;
      try { details = details_json ? JSON.parse(details_json) : null; } catch { /* Keep the recorded grade available. */ }
      const validDetails = isRunnerResult(details, evaluation.item_id) ? details : null;
      const decision = evaluation.moderation_action ? undefined : peers.get(evaluation.id);
      const learningReview = Boolean(validDetails &&
        peerReviewEligibility(validDetails).learningReview);
      const evaluationPending = Boolean(
        evaluation.scope === 'piscine' && validDetails &&
        peerReviewEligibility(validDetails).eligible &&
        !decision &&
        !evaluation.moderation_action,
      );
      return { ...evaluation,
        score: evaluationPending && !learningReview ? null : evaluation.score,
        summary: evaluationPending
          ? learningReview
            ? 'Otomatik geçiş koşulu sağlanmadı. Bu deneme öğrenme amacıyla akran değerlendirmesine açık; değerlendirme projeyi geçiremez.'
            : 'Otomatik test tamamlandı. Nihai sonuç için iki tarafın değerlendirme mesajları bekleniyor.'
          : evaluation.summary,
        outcome: decision?.outcome ?? evaluation.outcome,
        details: evaluationPending && !learningReview ? null : validDetails,
        evaluationPending,
        effective: effectiveGrades.some((grade) => grade.evaluationId === evaluation.id),
        peerScore: evaluationPending ? null : (decision?.peer_score ?? null),
        combinedScore: evaluationPending ? null : (decision?.score ?? null) };
    }),
    stats: {
      passedExercises,
      totalExercises,
      passedProjects,
      totalProjects: projectStatuses.length,
      averageScore,
      progressPercent: Math.round((passedExercises / totalExercises) * 100),
      experience,
    },
    currentFocus: activeModule && focusExercise
      ? {
          module: activeModule.title,
          moduleId: activeModule.id,
          exercise: focusExercise.id,
          functionName: focusExercise.title,
          relativePath: enrollments.some((e) => e.scope === 'piscine' && e.item_id === activeModule.id)
            ? `progress-map/.local-data/users/${userId}/piscine/${activeModule.id}/rendu/${focusExercise.id}/${focusExercise.file}`
            : `${activeModule.id}/rendu/${focusExercise.id}/${focusExercise.file} · Kişisel sunucu klasörü için projeye kayıt ol`,
          status: focusExercise.status,
        }
      : null,
    currentReview: latestEvaluation
      ? {
          outcome: latestAwaitingPeer ? 'waiting' as const : (latestDecision?.outcome ?? latestEvaluation.outcome),
          title: latestAwaitingPeer
            ? `${projectInfo(latestEvaluation.scope, latestEvaluation.item_id)?.title ?? latestEvaluation.item_id} · Değerlendirme bekleniyor`
            : `${projectInfo(latestEvaluation.scope, latestEvaluation.item_id)?.title ?? latestEvaluation.item_id} · ${evaluationLabel(latestDecision?.outcome ?? latestEvaluation.outcome, latestDetails)}`,
          message: latestAwaitingPeer
            ? 'Otomatik test tamamlandı. Nihai sonuç için iki tarafın değerlendirme mesajları bekleniyor.'
            : latestEvaluation.summary,
          score: latestAwaitingPeer ? null : (latestDecision?.score ?? latestEvaluation.score),
          updatedAt: latestEvaluation.created_at,
        }
      : {
          outcome: 'waiting' as const,
          title: 'Proje kaydı bekleniyor',
          message: 'Projeler sayfasından C00 veya Shell00 projelerinden birine kayıt ol. Gelecek projeler, ön koşulları tamamladıkça görünür.',
          score: null,
          updatedAt: null,
        },
  };
}
