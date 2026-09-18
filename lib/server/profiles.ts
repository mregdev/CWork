import { getDb } from './db';
import { normalizeUsername } from './auth';
import { projectInfo } from '../project-reviews';
import { isRunnerResult } from '../evaluation-feedback';
import type {
  Mark,
  PeerReview,
  PublicProfile,
  ReviewAssignment,
  EvaluationHistoryItem,
} from '../profile-types';
import { gradeDecisions } from './combined-grades';
import { userExperience } from './experience';
import {
  normalizeProfileColor,
  normalizeProfileTheme,
} from '../profile-appearance';
import { effectiveProjectGrades } from './effective-grades';
import { peerReviewEligibility } from '../peer-review-eligibility';
import {
  piscineTimer,
  piscineTimerForUser,
  readPiscineClock,
} from './piscine-clock';

type ProfileRow = Omit<PublicProfile, 'piscineTimer' | 'cursusAccess'> & {
  cursusAccess: number | boolean;
};

export class ProfileError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export function parseSaved<T>(value: string | null, fallback: T): T {
  try {
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}
export async function listProfiles() {
  const db = getDb();
  const [rows, clock, adjustmentRows] = await Promise.all([
    db
      .prepare(`SELECT id, username, display_name AS displayName,
      created_at AS createdAt,
      EXISTS(SELECT 1 FROM progress p WHERE p.user_id = users.id AND p.scope = 'cursus' AND p.item_id = 'm0' AND p.status IN ('active', 'revision', 'passed')) AS cursusAccess,
      evaluation_points AS evaluationPoints,
      profile_theme AS profileTheme,
      profile_color AS profileColor,
      profile_staff AS profileStaff,
      profile_admin AS profileAdmin
      FROM users ORDER BY display_name, id`)
      .all<ProfileRow>(),
    readPiscineClock(),
    db
      .prepare('SELECT user_id AS userId, extra_days AS extraDays FROM piscine_time_adjustments')
      .all<{ userId: string; extraDays: number }>(),
  ]);
  const adjustments = new Map(
    adjustmentRows.results.map((row) => [row.userId, Number(row.extraDays)]),
  );
  const profiles = await Promise.all(
    rows.results.map(async (profile) => {
      const experience = await userExperience(profile.id);
      const cursusAccess = Boolean(profile.cursusAccess);
      return {
        ...profile,
        cursusAccess,
        evaluationPoints: Number(profile.evaluationPoints ?? 10),
        profileTheme: normalizeProfileTheme(profile.profileTheme),
        profileColor: normalizeProfileColor(profile.profileColor),
        profileStaff: Boolean(profile.profileStaff),
        profileAdmin: Boolean(profile.profileAdmin),
        level: experience.level,
        xp: experience.xp,
        piscineTimer: piscineTimer(
          cursusAccess,
          clock,
          adjustments.get(profile.id) ?? 0,
        ),
      };
    }),
  );
  return profiles.sort(
    (left, right) =>
      (right.level ?? 0) - (left.level ?? 0) ||
      (right.xp ?? 0) - (left.xp ?? 0) ||
      left.displayName.localeCompare(right.displayName, 'tr'),
  );
}
export async function findProfile(username: string) {
  const profile = await getDb()
    .prepare(`SELECT id, username, display_name AS displayName, created_at AS createdAt,
    EXISTS(SELECT 1 FROM progress p WHERE p.user_id = users.id AND p.scope = 'cursus' AND p.item_id = 'm0' AND p.status IN ('active', 'revision', 'passed')) AS cursusAccess,
    evaluation_points AS evaluationPoints,
    profile_theme AS profileTheme,
    profile_color AS profileColor,
    profile_staff AS profileStaff,
    profile_admin AS profileAdmin
    FROM users WHERE username_normalized = ?`)
    .bind(normalizeUsername(username))
    .first<ProfileRow>();
  if (!profile) throw new ProfileError('Profil bulunamadı.', 404);
  const cursusAccess = Boolean(profile.cursusAccess);
  return {
    ...profile,
    cursusAccess,
    evaluationPoints: Number(profile.evaluationPoints ?? 10),
    profileTheme: normalizeProfileTheme(profile.profileTheme),
    profileColor: normalizeProfileColor(profile.profileColor),
    profileStaff: Boolean(profile.profileStaff),
    profileAdmin: Boolean(profile.profileAdmin),
    piscineTimer: await piscineTimerForUser(profile.id, cursusAccess),
  };
}
export async function profileMarks(
  userId: string,
  scope?: string,
  projectId?: string,
): Promise<Mark[]> {
  const statement = getDb()
    .prepare(`SELECT id, scope, item_id, exercise_id, COALESCE(display_score, score) AS score, outcome, summary, reviewer, created_at, details_json,
    (SELECT q.status FROM evaluation_requests q WHERE q.evaluation_id=evaluations.id) AS evaluation_status,
    EXISTS(SELECT 1 FROM evaluation_archives a WHERE a.evaluation_id = evaluations.id) AS hasArchive
    FROM evaluations WHERE user_id = ? ${scope ? 'AND scope = ? AND item_id = ?' : ''}
    ORDER BY created_at DESC, id DESC`);
  const result = await (
    scope ? statement.bind(userId, scope, projectId) : statement.bind(userId)
  ).all<
    Omit<Mark, 'title' | 'details' | 'peerScore' | 'combinedScore' | 'evaluationStatus' | 'evaluationPending'> & {
      details_json: string | null;
      evaluation_status: Mark['evaluationStatus'];
    }
  >();
  const [decisions, effectiveGrades] = await Promise.all([
    gradeDecisions(userId),
    effectiveProjectGrades(userId),
  ]);
  const effectiveIds = new Set(
    effectiveGrades.map((grade) => grade.evaluationId),
  );
  const actionRows = await getDb()
    .prepare(`SELECT a.evaluation_id,a.action,a.score_override,a.reason
    FROM evaluation_admin_actions a JOIN evaluations e ON e.id=a.evaluation_id WHERE e.user_id=?`)
    .bind(userId)
    .all<{
      evaluation_id: string;
      action: 'invalidated' | 'cheating';
      score_override: number;
      reason: string;
    }>();
  const actions = new Map(
    actionRows.results.map((row) => [row.evaluation_id, row]),
  );
  const totals = new Map<string, number>();
  for (const mark of result.results) {
    const key = `${mark.scope}:${mark.item_id}`;
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return result.results.map(({ details_json, evaluation_status, ...mark }) => {
    const candidate = parseSaved<unknown>(details_json, null);
    const info = projectInfo(mark.scope, mark.item_id);
    const details = isRunnerResult(candidate, mark.item_id) ? candidate : null;
    const decision = decisions.get(mark.id);
    const action = actions.get(mark.id);
    const key = `${mark.scope}:${mark.item_id}`;
    const position = seen.get(key) ?? 0;
    seen.set(key, position + 1);
    return {
      ...mark,
      score: action?.score_override ?? mark.score,
      hasArchive: Boolean(mark.hasArchive),
      outcome: action ? 'revision' : (decision?.outcome ?? mark.outcome),
      title: info?.title ?? mark.item_id,
      details,
      peerScore: action ? null : (decision?.peer_score ?? null),
      combinedScore: action ? null : (decision?.score ?? null),
      decisionReason: action?.reason ?? decision?.reason ?? null,
      moderationAction: action?.action ?? null,
      moderationReason: action?.reason ?? null,
      attemptNumber: (totals.get(key) ?? 1) - position,
      effective: effectiveIds.has(mark.id),
      evaluationStatus: evaluation_status,
      evaluationPending: Boolean(
        !action && !decision && mark.scope === 'piscine' &&
        ((evaluation_status === 'open' || evaluation_status === 'claimed') ||
          (details && peerReviewEligibility(details).eligible))
      ),
    };
  });
}

export function redactPendingEvaluationScores(
  marks: Mark[],
  allowAutomatedScore: boolean,
): Mark[] {
  if (allowAutomatedScore) return marks;
  return marks.map((mark) =>
    mark.evaluationPending && mark.outcome === 'passed'
      ? {
          ...mark,
          score: null,
          peerScore: null,
          combinedScore: null,
          details: null,
          summary: 'Otomatik test tamamlandı. Nihai sonuç için iki tarafın değerlendirme mesajları bekleniyor.',
        }
      : mark,
  );
}
type ReviewRow = Omit<PeerReview, 'rubric' | 'answers' | 'feedback' | 'decisionFinalized'> & {
  rubric_json: string;
  answers_json: string | null;
  feedback_json: string | null;
  decisionFinalized: number;
};
export async function projectPeerReviews(
  userId: string,
  scope: string,
  projectId: string,
): Promise<PeerReview[]> {
  const result = await getDb()
    .prepare(`SELECT r.*, u.username AS reviewerUsername, u.display_name AS reviewerName,
    q.id AS sessionId,
    EXISTS(SELECT 1 FROM evaluation_decisions d WHERE d.evaluation_id=r.evaluation_id) AS decisionFinalized
    FROM peer_reviews r JOIN evaluations e ON e.id = r.evaluation_id JOIN users u ON u.id = r.reviewer_id
    LEFT JOIN evaluation_requests q ON q.evaluation_id=r.evaluation_id AND q.reviewer_id=r.reviewer_id
    WHERE e.user_id = ? AND e.scope = ? AND e.item_id = ? ORDER BY r.created_at DESC, r.id DESC`)
    .bind(userId, scope, projectId)
    .all<ReviewRow>();
  return result.results.map(
    ({ rubric_json, answers_json, feedback_json, ...row }) => ({
      ...row,
      decisionFinalized: Boolean(row.decisionFinalized),
      rubric: parseSaved(rubric_json, {
        version: 'unavailable',
        title: 'Kontrol listesi okunamadı',
        criteria: [],
      }),
      answers: parseSaved(answers_json, null),
      feedback: parseSaved(feedback_json, null),
    }),
  );
}
export async function assignedReviews(
  userId: string,
): Promise<ReviewAssignment[]> {
  const result = await getDb()
    .prepare(`SELECT r.id, r.status, r.created_at, e.scope, e.item_id, u.username, u.display_name AS displayName,
    q.id AS sessionId
    FROM peer_reviews r JOIN evaluations e ON e.id = r.evaluation_id JOIN users u ON u.id = e.user_id
    LEFT JOIN evaluation_requests q ON q.evaluation_id=r.evaluation_id AND q.reviewer_id=r.reviewer_id
    WHERE r.reviewer_id = ?
      AND (e.scope != 'piscine' OR q.status IN ('claimed','completed'))
    ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC`)
    .bind(userId)
    .all<Omit<ReviewAssignment, 'title'>>();
  return result.results.map((row) => ({
    ...row,
    title: projectInfo(row.scope, row.item_id)?.title ?? row.item_id,
  }));
}

type EvaluationHistoryRow = {
  id: string;
  evaluation_id: string;
  reviewer_id: string;
  owner_id: string;
  scope: 'piscine' | 'cursus';
  item_id: string;
  status: 'pending' | 'completed';
  score: number | null;
  created_at: string;
  completed_at: string | null;
  feedback_at: string | null;
  decision_id: string | null;
  request_status: 'open' | 'claimed' | 'completed' | 'cancelled' | null;
  owner_username: string;
  owner_name: string;
  reviewer_username: string;
  reviewer_name: string;
  sessionId: string | null;
  reviewer_comment: string | null;
  student_comment: string | null;
  feedback_rating: number | null;
};

/** Both sides of the signed-in learner's peer-evaluation history. */
export async function evaluationHistory(
  userId: string,
): Promise<EvaluationHistoryItem[]> {
  const result = await getDb()
    .prepare(`SELECT r.id,r.evaluation_id,r.reviewer_id,e.user_id AS owner_id,
      e.scope,e.item_id,r.status,r.score,r.created_at,r.completed_at,r.feedback_at,
      r.reviewer_comment,r.student_comment,r.feedback_rating,
      d.evaluation_id AS decision_id,q.status AS request_status,
      owner.username AS owner_username,owner.display_name AS owner_name,
      reviewer.username AS reviewer_username,reviewer.display_name AS reviewer_name,
      q.id AS sessionId
      FROM peer_reviews r
      JOIN evaluations e ON e.id=r.evaluation_id
      JOIN users owner ON owner.id=e.user_id
      JOIN users reviewer ON reviewer.id=r.reviewer_id
      LEFT JOIN evaluation_requests q
        ON q.evaluation_id=r.evaluation_id AND q.reviewer_id=r.reviewer_id
      LEFT JOIN evaluation_decisions d ON d.evaluation_id=r.evaluation_id
      WHERE (e.user_id=? OR r.reviewer_id=?)
        AND (
          e.scope!='piscine'
          OR r.status='completed'
          OR q.status IN ('claimed','completed')
        )
      ORDER BY COALESCE(r.completed_at,r.created_at) DESC,r.id DESC`)
    .bind(userId, userId)
    .all<EvaluationHistoryRow>();

  return result.results.map((row) => {
    const received = row.owner_id === userId;
    const awaitingConversationReply = row.scope === 'piscine' && row.feedback_at === null &&
      row.decision_id === null && row.request_status !== 'completed';
    return {
      id: row.id,
      evaluationId: row.evaluation_id,
      direction: received ? 'received' : 'given',
      counterpartId: received ? row.reviewer_id : row.owner_id,
      username: received ? row.reviewer_username : row.owner_username,
      displayName: received ? row.reviewer_name : row.owner_name,
      scope: row.scope,
      item_id: row.item_id,
      title: projectInfo(row.scope, row.item_id)?.title ?? row.item_id,
      status: awaitingConversationReply ? 'pending' as const : row.status,
      score: awaitingConversationReply ? null : row.score,
      created_at: row.created_at,
      completed_at: row.completed_at,
      sessionId: row.sessionId,
      reviewerComment: row.reviewer_comment,
      studentComment: row.student_comment,
      feedbackRating:
        row.feedback_rating === null ? null : Number(row.feedback_rating),
    };
  });
}
