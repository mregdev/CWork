import {
  accessiblePiscineModuleIds,
  piscineModules,
  type ProgressStatus,
} from '@/lib/curriculum-data';
import { getDb } from './db';

export type AppRole = 'owner' | 'staff' | 'member';

type ProgressRow = { itemId: string; status: ProgressStatus };

const cProjectIds = piscineModules
  .filter((module) => module.track !== 'shell')
  .map((module) => module.id);
const shellProjectIds = piscineModules
  .filter((module) => module.track === 'shell')
  .map((module) => module.id);

export function effectiveRole(row: {
  role: string;
  profileStaff?: number | boolean;
  profileAdmin?: number | boolean;
}): AppRole {
  if (row.role === 'owner' || Boolean(row.profileAdmin)) return 'owner';
  if (Boolean(row.profileStaff)) return 'staff';
  return 'member';
}

/**
 * Computes the projects a learner may evaluate in the ordinary student flow.
 * The current enrollable project is the baseline and two later projects are
 * added. This deliberately reuses the enrollment graph, including the Shell
 * bridge which can expose one additional C project.
 */
export async function ordinaryEvaluationProjectIds(userId: string): Promise<ReadonlySet<string>> {
  const rows = await getDb().prepare(`SELECT item_id AS itemId,status FROM progress
    WHERE user_id=? AND scope='piscine'`).bind(userId).all<ProgressRow>();
  const statuses = Object.fromEntries(
    rows.results.map((row) => [row.itemId, row.status]),
  ) as Record<string, ProgressStatus>;
  const accessible = new Set(accessiblePiscineModuleIds(statuses));

  const enrollments = await getDb().prepare(`SELECT item_id AS itemId FROM project_enrollments
    WHERE user_id=? AND scope='piscine'`).bind(userId).all<{ itemId: string }>();
  for (const row of enrollments.results) accessible.add(row.itemId);

  const allowed = new Set(accessible);
  const extendTrack = (ids: readonly string[]) => {
    const furthest = ids.reduce(
      (maximum, id, index) => accessible.has(id) ? Math.max(maximum, index) : maximum,
      -1,
    );
    for (let index = 0; index <= Math.min(ids.length - 1, furthest + 2); index += 1)
      allowed.add(ids[index]);
  };
  extendTrack(cProjectIds);
  extendTrack(shellProjectIds);
  return allowed;
}

export async function mayEvaluateProject(
  userId: string,
  scope: string,
  itemId: string,
  privilegedPanel = false,
): Promise<boolean> {
  if (scope !== 'piscine') return true;
  if (privilegedPanel) {
    const row = await getDb().prepare(`SELECT role,profile_staff AS profileStaff,
      profile_admin AS profileAdmin FROM users WHERE id=?`).bind(userId)
      .first<{ role: string; profileStaff: number | boolean; profileAdmin: number | boolean }>();
    if (row && effectiveRole(row) !== 'member') return true;
  }
  return (await ordinaryEvaluationProjectIds(userId)).has(itemId);
}

