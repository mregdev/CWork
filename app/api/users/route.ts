import { getActualSessionUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { projectInfo } from '@/lib/project-reviews';
import { jsonError } from '@/lib/server/responses';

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
      evaluationSessions: [],
    });
  }
  const db = getDb();
  const [users, enrollments, evaluationSessions] = await Promise.all([
    db
      .prepare(
        `SELECT id, username, display_name AS displayName, role,
       profile_staff AS profileStaff, profile_admin AS profileAdmin, created_at AS createdAt,
       EXISTS(SELECT 1 FROM progress p WHERE p.user_id = users.id AND p.scope = 'piscine' AND p.item_id = 'c09' AND p.status = 'passed') AS piscineComplete,
       EXISTS(SELECT 1 FROM progress p WHERE p.user_id = users.id AND p.scope = 'cursus' AND p.item_id = 'm0' AND p.status IN ('active', 'revision', 'passed')) AS cursusAccess
       FROM users ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, display_name`,
      )
      .all<{ id: string }>(),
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
      reviewer.username AS reviewerUsername,reviewer.display_name AS reviewerName
      FROM evaluation_requests q JOIN evaluations e ON e.id=q.evaluation_id
      JOIN users owner ON owner.id=q.owner_id
      LEFT JOIN users reviewer ON reviewer.id=q.reviewer_id
      ORDER BY q.created_at DESC`).all<{
        id: string; status: string; createdAt: string; scope: string; itemId: string;
        ownerId: string; username: string; displayName: string;
        reviewerUsername: string | null; reviewerName: string | null;
      }>(),
  ]);
  const managedUsers = users.results.map((user) => ({
    ...user,
    enrollments: enrollments.results
      .filter((item) => item.userId === user.id)
      .map((item) => ({
        ...item,
        title: projectInfo(item.scope, item.itemId)?.title ?? item.itemId,
      })),
  }));
  return Response.json({
    adminViewMode: 'admin',
    users: managedUsers,
    evaluationSessions: evaluationSessions.results.map((item) => ({
      ...item,
      title: projectInfo(item.scope, item.itemId)?.title ?? item.itemId,
    })),
  });
}
