import type { AutomatedEvaluationResult } from './evaluator-types';
import { gradingPolicy } from './grading-policy';

export type PeerReviewEligibility = {
  eligible: boolean;
  learningReview: boolean;
  reason: string;
};

/** Decide whether an automated attempt contains enough real work to defend.
 * A learning review can explain a failed attempt, but can never turn that
 * attempt into a passing project. */
export function peerReviewEligibility(
  result: AutomatedEvaluationResult,
): PeerReviewEligibility {
  if (!result || typeof result !== 'object' || !Array.isArray(result.results)) return {
    eligible: false,
    learningReview: false,
    reason: 'Otomatik test kaydı doğrulanamadı.',
  };
  if (result.outcome === 'passed') return {
    eligible: true,
    learningReview: false,
    reason: 'Otomatik geçiş koşulları sağlandı.',
  };

  const policy = gradingPolicy(result.module, result.policyVersion);
  const hardBlocker = result.results.some((exercise) =>
    exercise.status === 'failed' && policy.hardBlockerStages.includes(exercise.stage));
  const first = result.results[0];
  const firstExerciseWorks = Boolean(first &&
    (first.status === 'passed' || first.stage === 'review'));
  const meaningfulProgress = result.score > 0 && firstExerciseWorks;

  if (hardBlocker) return {
    eligible: false,
    learningReview: false,
    reason: 'Kritik doğrulama veya proje kuralı ihlali var.',
  };
  if (!meaningfulProgress) return {
    eligible: false,
    learningReview: false,
    reason: 'İlk egzersiz çalışmadığı için savunulabilecek yeterli ilerleme yok.',
  };
  return {
    eligible: true,
    learningReview: true,
    reason: 'Otomatik geçiş koşulu sağlanmadı; deneme öğrenme değerlendirmesine açılabilir.',
  };
}
