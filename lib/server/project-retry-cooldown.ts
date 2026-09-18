import { getDb } from './db';
import type { ProjectRetryCooldown } from '../profile-types';
import type { Scope } from '../project-reviews';

export const PROJECT_RETRY_COOLDOWN_MS = 15 * 60 * 1000;

type CooldownRow = {
  scope: Scope;
  item_id: string;
  blocked_at: string;
};

export function retryCooldownRemainingSeconds(blockedAt: string, now = Date.now()) {
  const blockedTime = Date.parse(blockedAt);
  if (!Number.isFinite(blockedTime)) return 0;
  return Math.max(0, Math.ceil((blockedTime + PROJECT_RETRY_COOLDOWN_MS - now) / 1000));
}

/**
 * A retry is delayed per learner and project after every finalized failure.
 * Revision evaluations cover automated failures, deadline expiry and voluntary
 * withdrawal; decision/admin timestamps cover failures finalized later.
 */
export async function projectRetryCooldowns(
  userId: string,
  now = Date.now(),
): Promise<ProjectRetryCooldown[]> {
  const rows = await getDb().prepare(`
    SELECT scope, item_id, MAX(blocked_at) AS blocked_at
    FROM (
      SELECT e.scope, e.item_id, e.created_at AS blocked_at
      FROM evaluations e
      WHERE e.user_id=? AND e.outcome='revision'
      UNION ALL
      SELECT e.scope, e.item_id, d.created_at AS blocked_at
      FROM evaluation_decisions d
      JOIN evaluations e ON e.id=d.evaluation_id
      WHERE e.user_id=? AND d.outcome='revision'
      UNION ALL
      SELECT e.scope, e.item_id, a.created_at AS blocked_at
      FROM evaluation_admin_actions a
      JOIN evaluations e ON e.id=a.evaluation_id
      WHERE e.user_id=?
    ) failures
    GROUP BY scope, item_id
  `).bind(userId, userId, userId).all<CooldownRow>();

  return rows.results.flatMap((row) => {
    const remainingSeconds = retryCooldownRemainingSeconds(row.blocked_at, now);
    if (!remainingSeconds) return [];
    return [{
      scope: row.scope,
      itemId: row.item_id,
      availableAt: new Date(Date.parse(row.blocked_at) + PROJECT_RETRY_COOLDOWN_MS).toISOString(),
      remainingSeconds,
    }];
  });
}

export function retryCooldownLabel(totalSeconds: number) {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes
    ? `${minutes} dk ${remainder.toString().padStart(2, '0')} sn`
    : `${remainder} sn`;
}
