import { getDb } from './db';
import { projectInfo } from '../project-reviews';
import type { Enrollment } from '../profile-types';
import { expireOverduePiscineEnrollments } from './enrollment-expiry';

export async function userEnrollments(userId: string): Promise<Enrollment[]> {
  await expireOverduePiscineEnrollments(userId);
  const rows = await getDb()
    .prepare(`SELECT r.scope, r.item_id, r.created_at, r.deadline_at, r.repository_path,
    r.evaluation_paused_at,
    EXISTS(SELECT 1 FROM evaluations e WHERE e.user_id=r.user_id AND e.scope=r.scope AND e.item_id=r.item_id AND e.created_at >= r.created_at) AS submitted
    FROM project_enrollments r WHERE r.user_id=? ORDER BY r.created_at DESC, r.item_id`)
    .bind(userId)
    .all<Omit<Enrollment, 'title' | 'submitted'> & { submitted: number }>();
  return rows.results.map((row) => ({
    ...row,
    submitted: Boolean(row.submitted),
    title: projectInfo(row.scope, row.item_id)?.title ?? row.item_id,
  }));
}
