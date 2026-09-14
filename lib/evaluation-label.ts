import type { AutomatedEvaluationResult } from './evaluator-types';
export function evaluationLabel(outcome: string, details?: AutomatedEvaluationResult | null) {
  if (outcome === 'passed') return 'Geçti';
  if (details?.results.some((r) => r.stage === 'review') && details.results.every((r) => r.status === 'passed' || r.stage === 'review')) return 'Akran incelemesi bekleniyor';
  return 'Tekrar dene';
}
