export const GRADING_POLICY_VERSION = '53-grading-v4';
export const BONUS_GRADING_POLICY_VERSION = '53-grading-v3';
export const LEGACY_GRADING_POLICY_VERSION = '53-grading-v2';

// Piscine scales are intentionally project-specific.  The weights reproduce the
// cumulative/contiguous grading style seen in historical Moulinette reports:
// later exercises are worth more, and work after the first gap/failure does not
// increase the grade.  A trailing part of a project may be left unsubmitted.
export const GRADING_PROFILES = Object.freeze({
  // Thresholds follow the learning goal rather than the raw exercise count.
  // They stay approachable for beginners but require each module's core idea.
  shell00: profile(55, [10, 15, 15, 15, 20, 25]),
  shell01: profile(55, [10, 15, 15, 15, 20, 25]),
  c00: profile(60, [10, 10, 10, 10, 10, 15, 15, 20], {
    requiredExercises: ['ex05'],
  }),
  // Longer chains keep their final exercise(s) as optional 42-style bonuses.
  // The mandatory prefix reaches 100; the bonus can raise the mark to 125.
  c01: profile(75, [10, 10, 10, 10, 10, 20, 30, 12.5, 12.5], {
    maxScore: 125,
    bonusExercises: ['ex07', 'ex08'],
    requiredExercises: ['ex06'],
  }),
  c02: profile(60, [5, 5, 5, 5, 5, 5, 5, 10, 15, 40, 12.5, 12.5], {
    maxScore: 125,
    bonusExercises: ['ex10', 'ex11'],
  }),
  c03: profile(60, [15, 15, 15, 15, 15, 25]),
  c04: profile(70, [15, 15, 20, 50], {
    requiredExercises: ['ex03'],
  }),
  c05: profile(75, [10, 10, 10, 10, 15, 20, 25, 25], {
    maxScore: 125,
    bonusExercises: ['ex07'],
  }),
  c06: profile(60, [30, 30, 40]),
  c07: profile(70, [20, 25, 25, 30], {
    requiredExercises: ['ex02'],
  }),
  c08: profile(60, [10, 10, 10, 10, 20, 40], {
    requiredExercises: ['ex04'],
  }),
  c09: profile(75, [30, 30, 40], {
    requiredExercises: ['ex02'],
  }),
});

const BONUS_GRADING_PROFILES = Object.freeze({
  ...GRADING_PROFILES,
  shell00: profile(50, [10, 15, 15, 15, 20, 25]),
  shell01: profile(50, [10, 15, 15, 15, 20, 25]),
  c00: profile(50, [10, 10, 10, 10, 10, 15, 15, 20]),
  c01: profile(50, [10, 10, 10, 10, 10, 20, 30, 12.5, 12.5], {
    maxScore: 125,
    bonusExercises: ['ex07', 'ex08'],
  }),
  c02: profile(50, [5, 5, 5, 5, 5, 5, 5, 5, 10, 50, 12.5, 12.5], {
    maxScore: 125,
    bonusExercises: ['ex10', 'ex11'],
  }),
  c03: profile(50, [15, 15, 15, 15, 15, 25]),
  c04: profile(50, [20, 20, 25, 35]),
  c05: profile(50, [5, 5, 5, 5, 10, 10, 60, 25], {
    maxScore: 125,
    bonusExercises: ['ex07'],
  }),
  c06: profile(50, [30, 30, 40]),
  c07: profile(50, [20, 25, 25, 30]),
  c08: profile(50, [10, 10, 10, 10, 20, 40]),
  c09: profile(50, [30, 30, 40]),
});

const LEGACY_GRADING_PROFILES = Object.freeze({
  ...GRADING_PROFILES,
  c01: profile(50, [10, 10, 10, 10, 10, 10, 10, 15, 15]),
  c02: profile(50, [5, 5, 5, 5, 5, 5, 5, 10, 10, 10, 15, 20]),
  c05: profile(50, [5, 5, 5, 5, 10, 10, 20, 40]),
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
    requiredExercises: Object.freeze(options.requiredExercises ?? []),
    hardBlockerStages: Object.freeze(options.hardBlockerStages ?? ['validation', 'rules']),
  });
}

export function getGradingProfile(moduleId) {
  return GRADING_PROFILES[moduleId] ?? null;
}

export function getGradingProfileForVersion(moduleId, version) {
  if (version === GRADING_POLICY_VERSION) return getGradingProfile(moduleId);
  if (version === BONUS_GRADING_POLICY_VERSION)
    return BONUS_GRADING_PROFILES[moduleId] ?? null;
  if (version === LEGACY_GRADING_POLICY_VERSION)
    return LEGACY_GRADING_PROFILES[moduleId] ?? null;
  return null;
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

// Kept independent from the registered projects so Piscine and future
// Rush/Common Core profiles can use 120/125-point scales consistently.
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
  const requiredUnmet = (profile.requiredExercises ?? []).filter((id) => {
    const result = byId.get(id);
    return !result || (result.status !== 'passed' && result.stage !== 'review');
  });
  // Public project marks are integers. Fractional bonus steps (for example
  // 112.5) are deliberately floored to the 42-style displayed mark (112).
  score = Math.floor(Math.min(profile.maxScore, score));
  // A review stage means the behavioral tests passed but the learning method
  // needs a person to confirm it. It must reach peer evaluation rather than
  // being treated as an automated failure; assessCombined enforces unanimous
  // peer confirmation before the final project can pass.
  const passed = score >= profile.passScore && hardBlockers.length === 0 && requiredUnmet.length === 0;
  return { score, outcome: passed ? 'passed' : 'revision', pendingReview, stoppedAt, hardBlockers, requiredUnmet };
}
