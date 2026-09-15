import { getDb } from './db';
import { isRunnerResult } from '../evaluation-feedback';

export type EffectiveProjectGrade = {
  evaluationId: string;
  scope: 'piscine' | 'cursus';
  itemId: string;
  score: number;
  outcome: 'passed' | 'revision';
  source: 'best-pass' | 'admin' | 'latest';
  moderationAction: 'invalidated' | 'cheating' | null;
  createdAt: string;
};

type GradeRow = {
  id: string;
  scope: 'piscine' | 'cursus';
  item_id: string;
  score: number;
  outcome: 'passed' | 'revision';
  details_json: string | null;
  created_at: string;
  decision_score: number | null;
  decision_outcome: 'passed' | 'revision' | null;
  feedback_at: string | null;
  moderation_action: 'invalidated' | 'cheating' | null;
  score_override: number | null;
  moderation_created_at: string | null;
};

function newer(left: GradeRow, right: GradeRow) {
  return (
    left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id)
  ) > 0;
}

function finalizedOutcome(row: GradeRow): 'passed' | 'revision' {
  if (row.scope === 'piscine' && row.details_json !== null)
    return row.decision_outcome ?? 'revision';
  return row.decision_outcome ?? row.outcome;
}

function awaitingPeerDecision(row: GradeRow) {
  if (
    row.scope !== 'piscine' || row.outcome !== 'passed' ||
    row.moderation_action ||
    row.details_json === null
  ) return false;
  try {
    return isRunnerResult(JSON.parse(row.details_json), row.item_id) &&
      (row.decision_outcome === null || row.feedback_at === null);
  } catch {
    return false;
  }
}

/**
 * Resolve the grade that counts for every project.
 *
 * Student retries never replace a successful result with a lower/failing one.
 * A project-wide admin action is a cutoff: old successes stop counting until a
 * newer successful evaluation is completed.
 */
export async function effectiveProjectGrades(
  userId: string,
): Promise<EffectiveProjectGrade[]> {
  const result = await getDb()
    .prepare(
      `SELECT e.id,e.scope,e.item_id,COALESCE(e.display_score,e.score) AS score,
       e.outcome,e.details_json,e.created_at,
       d.score AS decision_score,d.outcome AS decision_outcome,r.feedback_at,
       a.action AS moderation_action,a.score_override,
       a.created_at AS moderation_created_at
       FROM evaluations e
       LEFT JOIN evaluation_decisions d ON d.evaluation_id=e.id
       LEFT JOIN peer_reviews r ON r.id=d.peer_review_id
       LEFT JOIN evaluation_admin_actions a ON a.evaluation_id=e.id
       WHERE e.user_id=?
       ORDER BY e.created_at DESC,e.id DESC`,
    )
    .bind(userId)
    .all<GradeRow>();

  const groups = new Map<string, GradeRow[]>();
  for (const row of result.results) {
    const key = `${row.scope}:${row.item_id}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  const grades: EffectiveProjectGrade[] = [];
  for (const rows of groups.values()) {
    // A successful automated Piscine test is provisional until both sides have
    // responded. It must not become a grade, XP source, or overwrite an older
    // successful retry while the conversation is still waiting.
    const finalizedRows = rows.filter((row) => !awaitingPeerDecision(row));
    if (!finalizedRows.length) continue;
    const latest = finalizedRows.reduce((candidate, row) =>
      newer(row, candidate) ? row : candidate,
    );
    const adminRows = finalizedRows.filter(
      (row) => row.moderation_action && row.moderation_created_at,
    );
    const latestAdmin = adminRows.length
      ? adminRows.reduce((candidate, row) => {
          const order = row.moderation_created_at!.localeCompare(
            candidate.moderation_created_at!,
          );
          return order > 0 || (order === 0 && row.id > candidate.id)
            ? row
            : candidate;
        })
      : null;
    const adminCutoff = latestAdmin?.moderation_created_at ?? null;

    const successful = finalizedRows.filter((row) => {
      if (row.moderation_action) return false;
      return (
        finalizedOutcome(row) === 'passed' &&
        (!adminCutoff || row.created_at.localeCompare(adminCutoff) > 0)
      );
    });

    if (successful.length) {
      const best = successful.reduce((candidate, row) => {
        const candidateScore = candidate.decision_score ?? candidate.score;
        const rowScore = row.decision_score ?? row.score;
        return rowScore > candidateScore ||
          (rowScore === candidateScore && newer(row, candidate))
          ? row
          : candidate;
      });
      grades.push({
        evaluationId: best.id,
        scope: best.scope,
        itemId: best.item_id,
        score: best.decision_score ?? best.score,
        outcome: 'passed',
        source: 'best-pass',
        moderationAction: null,
        createdAt: best.created_at,
      });
      continue;
    }

    if (latestAdmin) {
      grades.push({
        evaluationId: latestAdmin.id,
        scope: latestAdmin.scope,
        itemId: latestAdmin.item_id,
        score: latestAdmin.score_override ?? 0,
        outcome: 'revision',
        source: 'admin',
        moderationAction: latestAdmin.moderation_action,
        createdAt: latestAdmin.moderation_created_at!,
      });
      continue;
    }

    grades.push({
      evaluationId: latest.id,
      scope: latest.scope,
      itemId: latest.item_id,
      score: latest.decision_score ?? latest.score,
      outcome: finalizedOutcome(latest),
      source: 'latest',
      moderationAction: null,
      createdAt: latest.created_at,
    });
  }
  return grades;
}
