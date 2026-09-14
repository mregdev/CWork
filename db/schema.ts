export type UserRole = 'owner' | 'member';
export type ProgressScope = 'piscine' | 'cursus';
export type ReviewOutcome = 'passed' | 'revision';

export const tables = {
  users: 'users',
  sessions: 'sessions',
  progress: 'progress',
  evaluations: 'evaluations',
  evaluationLocks: 'evaluation_locks',
  peerReviews: 'peer_reviews',
  projectEnrollments: 'project_enrollments',
  evaluationDecisions: 'evaluation_decisions',
  evaluationRequests: 'evaluation_requests',
  evaluationAdminActions: 'evaluation_admin_actions',
} as const;
