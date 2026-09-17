export const GRADING_POLICY_VERSION = '53-grading-v2';

// Piscine scales are intentionally project-specific.  The weights reproduce the
// cumulative/contiguous grading style seen in historical Moulinette reports:
// later exercises are worth more, and work after the first gap/failure does not
// increase the grade.  A trailing part of a project may be left unsubmitted.
export const GRADING_PROFILES = Object.freeze({
  shell00: profile(50, [10, 15, 15, 15, 20, 25]),
  shell01: profile(50, [10, 15, 15, 15, 20, 25]),
  c00: profile(50, [10, 10, 10, 10, 10, 15, 15, 20]),
  c01: profile(50, [10, 10, 10, 10, 10, 10, 10, 15, 15]),
  c02: profile(50, [5, 5, 5, 5, 5, 5, 5, 10, 10, 10, 15, 20]),
  c03: profile(50, [15, 15, 15, 15, 15, 25]),
  c04: profile(50, [20, 20, 25, 35]),
  c05: profile(50, [5, 5, 5, 5, 10, 10, 20, 40]),
  c06: profile(50, [30, 30, 40]),
  c07: profile(50, [20, 25, 25, 30]),
  c08: profile(50, [10, 10, 10, 10, 20, 40]),
  c09: profile(50, [30, 30, 40]),
});

function profile(passScore, weights, options = {}) {
  return Object.freeze({
    passScore,
    maxScore: options.maxScore ?? 100,
    weights: Object.freeze([...weights]),
    scoreMode: 'contiguous-prefix',
    allowTrailingOmissions: true,
    bonusExercises: Object.freeze(options.bonusExercises ?? []),
    bonusRequiresMandatory: options.bonusRequiresMandatory ?? true,
    hardBlockerStages: Object.freeze(options.hardBlockerStages ?? ['validation', 'rules']),
  });
}

export function getGradingProfile(moduleId) {
  return GRADING_PROFILES[moduleId] ?? null;
}

// Use the evaluator itself, not a percentage of the exercise count: weights
// differ by project and only a successful prefix contributes to the grade.
export function minimumPassingExercises(moduleId, passScore) {
  const registered = getGradingProfile(moduleId);
  if (!registered) return null;
  const profile = { ...registered, passScore: passScore ?? registered.passScore };
  const ids = profile.weights.map((_, index) => `ex${String(index).padStart(2, '0')}`);
  for (let count = 1; count <= ids.length; count++) {
    const results = ids.slice(0, count).map(id => ({ id, status: 'passed', stage: 'complete' }));
    if (scoreWithProfile(profile, ids, results)?.outcome === 'passed') return count;
  }
  return null;
}

export function scoreAutomatedResults(moduleId, exerciseIds, results) {
  const profile = getGradingProfile(moduleId);
  if (!profile || profile.weights.length !== exerciseIds.length) return null;
  return scoreWithProfile(profile, exerciseIds, results);
}

// Kept independent from the registered projects so future Rush/Common Core
// profiles can use 120/125-point scales without changing the evaluator.
export function scoreWithProfile(profile, exerciseIds, results) {
  if (!profile || profile.weights.length !== exerciseIds.length) return null;
  const byId = new Map(results.map((result) => [result.id, result]));
  const bonusIds = new Set(profile.bonusExercises ?? []);
  const mandatoryIds = exerciseIds.filter((id) => !bonusIds.has(id));
  const mandatoryComplete = mandatoryIds.every((id) => {
    const result = byId.get(id);
    return result && (result.status === 'passed' || result.stage === 'review');
  });
  let score = 0;
  let pendingReview = false;
  let stoppedAt = null;

  for (let index = 0; index < exerciseIds.length; index++) {
    const result = byId.get(exerciseIds[index]);
    if (!result || (result.status !== 'passed' && result.stage !== 'review')) {
      stoppedAt = exerciseIds[index];
      break;
    }
    if (bonusIds.has(exerciseIds[index]) && profile.bonusRequiresMandatory && !mandatoryComplete) continue;
    score += profile.weights[index];
    if (result.stage === 'review') pendingReview = true;
  }

  const hardBlockers = results.filter((result) =>
    result.status === 'failed' && profile.hardBlockerStages.includes(result.stage),
  );
  score = Math.min(profile.maxScore, score);
  const passed = score >= profile.passScore && hardBlockers.length === 0 && !pendingReview;
  return { score, outcome: passed ? 'passed' : 'revision', pendingReview, stoppedAt, hardBlockers };
}
