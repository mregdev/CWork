import type { AutomatedEvaluationResult } from './evaluator-types';
import { GRADING_POLICY_VERSION, getGradingProfile } from './grading-policy-data.mjs';

export const policyVersion = GRADING_POLICY_VERSION;

export function gradingPolicy(module: string) {
  const profile = getGradingProfile(module);
  return profile
    ? { ...profile, threshold: profile.passScore, supported: true }
    : { threshold: 100, passScore: 100, maxScore: 100, weights: [], scoreMode: 'contiguous-prefix',
        allowTrailingOmissions: false, bonusExercises: [], bonusRequiresMandatory: true,
        hardBlockerStages: [], supported: false };
}

export function assessCombined(result: AutomatedEvaluationResult, peer: number) {
  const policy = gradingPolicy(result.module);
  const score = Math.round((result.score + peer) * 50) / 100;
  const blockers = result.results.filter((r) => r.status === 'failed' && policy.hardBlockerStages.includes(r.stage));
  const pending = result.results.some((r) => r.stage === 'review');
  // For an uncertain generation check, the reviewer must explicitly confirm
  // every rubric item. A high average alone cannot resolve the uncertainty.
  const reviewConfirmed = !pending || peer === 100;
  const passed = policy.supported && score >= policy.threshold && blockers.length === 0 && reviewConfirmed;
  return { score, outcome: passed ? 'passed' as const : 'revision' as const,
    reason: blockers.length ? 'Zorunlu kazanım veya çalıştırma koşulu eksik: ' + blockers.map((r) => r.id).join(', ')
      : !reviewConfirmed ? 'Kazanım incelemesinde tüm kontrol maddeleri doğrulanmadı.'
      : score < policy.threshold ? 'Birleşik puan geçme eşiğinin altında.' : 'Birleşik puan ve zorunlu kazanımlar yeterli.' };
}
