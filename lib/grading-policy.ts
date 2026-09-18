import type { AutomatedEvaluationResult } from './evaluator-types';
import { GRADING_POLICY_VERSION, getGradingProfile, getGradingProfileForVersion } from './grading-policy-data.mjs';

export const policyVersion = GRADING_POLICY_VERSION;

export function gradingPolicy(module: string, version?: string) {
  const profile = version
    ? getGradingProfileForVersion(module, version) ?? getGradingProfile(module)
    : getGradingProfile(module);
  return profile
    ? { ...profile, threshold: profile.passScore, supported: true }
    : { threshold: 100, passScore: 100, maxScore: 100, weights: [], scoreMode: 'contiguous-prefix',
        allowTrailingOmissions: false, bonusExercises: [], bonusRequiresMandatory: true,
        requiredExercises: [],
        hardBlockerStages: [], supported: false };
}

export function assessCombined(
  result: AutomatedEvaluationResult,
  peer: number,
  pendingMethodsConfirmed?: boolean,
) {
  const policy = gradingPolicy(result.module, result.policyVersion);
  // Peer review grades the mandatory 0-100 portion. An earned automatic bonus
  // is then added back so a perfect 125-point submission remains 125/100.
  const mandatoryScore = Math.min(result.score, 100);
  const bonusScore = Math.max(0, result.score - 100);
  const score = Math.floor(Math.min(
    policy.maxScore,
    (mandatoryScore + peer) / 2 + bonusScore,
  ));
  const blockers = result.results.filter((r) => r.status === 'failed' && policy.hardBlockerStages.includes(r.stage));
  const pending = result.results.some((r) => r.stage === 'review');
  // For an uncertain generation check, the reviewer must explicitly confirm
  // every rubric item. A high average alone cannot resolve the uncertainty.
  const reviewConfirmed = !pending || (pendingMethodsConfirmed ?? peer === 100);
  // A learning review can explain an automated failure, but peer points must
  // never override the missing automatic pass condition.
  const automaticPassed = result.outcome === 'passed';
  const passed = policy.supported && automaticPassed && score >= policy.threshold && blockers.length === 0 && reviewConfirmed;
  return { score, outcome: passed ? 'passed' as const : 'revision' as const,
    reason: !automaticPassed ? 'Otomatik test geçme koşulu sağlanmadı; akran değerlendirmesi öğrenme amacıyla tamamlandı.'
      : blockers.length ? 'Zorunlu kazanım veya çalıştırma koşulu eksik: ' + blockers.map((r) => r.id).join(', ')
      : !reviewConfirmed ? 'Kazanım incelemesinde tüm kontrol maddeleri doğrulanmadı.'
      : score < policy.threshold ? 'Birleşik puan geçme eşiğinin altında.' : 'Birleşik puan ve zorunlu kazanımlar yeterli.' };
}
