import { getActualSessionUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { projectInfo } from '@/lib/project-reviews';
import { jsonError } from '@/lib/server/responses';
import { piscineTimer, readPiscineCycleState } from '@/lib/server/piscine-clock';
import { releaseExpiredEvaluationClaims } from '@/lib/server/evaluation-requests';

export const dynamic = 'force-dynamic';

async function requireOwner(request: Request) {
  const user = await getActualSessionUser(request);
  return user?.actualRole === 'owner' ? user : null;
}

export async function GET(request: Request) {
  const admin = await requireOwner(request);
  if (!admin)
    return jsonError('Bu işlem için yönetici hesabı gerekir.', 403);
  if (admin.adminViewMode === 'student') {
    return Response.json({
      adminViewMode: 'student',
      users: [],
      piscine: null,
      evaluationSessions: [],
    });
  }
  const db = getDb();
  await releaseExpiredEvaluationClaims();
  const [users, enrollments, evaluationSessions, clock, adjustmentRows, memberRows, activity] = await Promise.all([
    db
      .prepare(
        `SELECT id, username, display_name AS displayName, role,
       profile_staff AS profileStaff, profile_admin AS profileAdmin, created_at AS createdAt,
       (SELECT decision FROM piscine_results r WHERE r.user_id=users.id) AS piscineResult,
       EXISTS(SELECT 1 FROM progress p WHERE p.user_id = users.id AND p.scope = 'piscine' AND p.item_id = 'c09' AND p.status = 'passed') AS piscineComplete,
       EXISTS(SELECT 1 FROM progress p WHERE p.user_id = users.id AND p.scope = 'cursus' AND p.item_id = 'm0' AND p.status IN ('active', 'revision', 'passed')) AS cursusAccess
       FROM users ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, display_name`,
      )
      .all<{
        id: string;
        username: string;
        displayName: string;
        role: 'owner' | 'member';
        profileStaff: number | boolean;
        profileAdmin: number | boolean;
        createdAt: string;
        piscineComplete: number | boolean;
        piscineResult: 'passed' | 'failed' | null;
        cursusAccess: number | boolean;
      }>(),
    db
      .prepare(`SELECT user_id AS userId, scope, item_id AS itemId, created_at AS createdAt
      FROM project_enrollments ORDER BY created_at DESC, item_id`)
      .all<{
        userId: string;
        scope: string;
        itemId: string;
        createdAt: string;
      }>(),
    db.prepare(`SELECT q.id,q.status,q.created_at AS createdAt,e.scope,e.item_id AS itemId,
      owner.id AS ownerId,owner.username,owner.display_name AS displayName,
      reviewer.username AS reviewerUsername,reviewer.display_name AS reviewerName,
      q.claimed_at AS claimedAt,
      EXISTS(SELECT 1 FROM peer_reviews r WHERE r.evaluation_id=q.evaluation_id AND r.status='completed') AS reviewSubmitted
      FROM evaluation_requests q JOIN evaluations e ON e.id=q.evaluation_id
      JOIN users owner ON owner.id=q.owner_id
      LEFT JOIN users reviewer ON reviewer.id=q.reviewer_id
      ORDER BY q.created_at DESC`).all<{
        id: string; status: string; createdAt: string; scope: string; itemId: string;
        ownerId: string; username: string; displayName: string;
        reviewerUsername: string | null; reviewerName: string | null;
        claimedAt: string | null; reviewSubmitted: number | boolean;
      }>(),
    readPiscineCycleState(),
    db
      .prepare('SELECT user_id AS userId, extra_days AS extraDays FROM piscine_time_adjustments')
      .all<{ userId: string; extraDays: number }>(),
    db.prepare('SELECT user_id AS userId FROM piscine_cycle_members')
      .all<{ userId: string }>(),
    db.prepare(`SELECT a.id,a.detail,a.created_at AS createdAt,u.display_name AS adminName
      FROM admin_activity a JOIN users u ON u.id=a.admin_id ORDER BY a.created_at DESC LIMIT 30`)
      .all<{ id: string; detail: string; createdAt: string; adminName: string }>(),
  ]);
  const adjustments = new Map(
    adjustmentRows.results.map((row) => [row.userId, Number(row.extraDays)]),
  );
  const members = new Set(memberRows.results.map((row) => row.userId));
  const managedUsers = users.results.map((user) => {
    const cursusAccess = Boolean(user.cursusAccess);
    const cycleTimer = piscineTimer(false, clock, adjustments.get(user.id) ?? 0);
    return {
      ...user,
      cursusAccess,
      piscineComplete:
        Boolean(user.piscineComplete) ||
        (members.has(user.id) && cycleTimer.expired),
      piscineTimer: piscineTimer(
        cursusAccess,
        clock,
        adjustments.get(user.id) ?? 0,
      ),
      enrollments: enrollments.results
        .filter((item) => item.userId === user.id)
        .map((item) => ({
          ...item,
          title: projectInfo(item.scope, item.itemId)?.title ?? item.itemId,
        })),
    };
  });
  return Response.json({
    adminViewMode: 'admin',
    activity: activity.results,
    users: managedUsers,
    piscine: {
      active: Boolean(clock.active),
      startedAt: clock.startedAt,
      endsAt: clock.endsAt,
      durationDays: clock.durationDays,
      ended: clock.ended,
      finalEndsAt: clock.finalEndsAt,
      resultsPublishedAt: clock.resultsPublishedAt,
      poolStudentCount: members.size,
    },
    evaluationSessions: evaluationSessions.results.map((item) => ({
      ...item,
      title: projectInfo(item.scope, item.itemId)?.title ?? item.itemId,
    })),
  });
}
