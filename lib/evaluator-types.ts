export type EvaluationStage =
  | 'validation'
  | 'compile'
  | 'rules'
  | 'review'
  | 'link'
  | 'runtime'
  | 'output'
  | 'complete';

export type ExerciseEvaluationResult = {
  id: string;
  title: string;
  status: 'passed' | 'failed';
  stage: EvaluationStage;
  message: string;
  durationMs: number;
};

export type AutomatedEvaluationResult = {
  module: string;
  repositoryUrl?: string;
  commitSha?: string;
  policyVersion?: string;
  outcome: 'passed' | 'revision';
  score: number;
  passScore?: number;
  maxScore?: number;
  submitted?: number;
  passed: number;
  total: number;
  attempt?: number;
  feedbackLevel?: 0 | 1 | 2;
  results: ExerciseEvaluationResult[];
};
