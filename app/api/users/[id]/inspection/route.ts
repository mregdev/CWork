import { getSessionUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { userEnrollments } from '@/lib/server/enrollments';
import { userExperience } from '@/lib/server/experience';
import { profileMarks } from '@/lib/server/profiles';
import { jsonError } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const admin = await getSessionUser(request);
  if (admin?.role !== 'owner')
    return jsonError('Bu ekran yalnızca yöneticiye açıktır.', 403);

  const { id } = await context.params;
  const db = getDb();
  const student = await db.prepare(`SELECT id,username,display_name AS displayName,role,
    created_at AS createdAt,evaluation_points AS evaluationPoints,
    EXISTS(SELECT 1 FROM progress p WHERE p.user_id=users.id AND p.scope='piscine'
      AND p.item_id='c09' AND p.status='passed') AS piscineComplete,
    EXISTS(SELECT 1 FROM progress p WHERE p.user_id=users.id AND p.scope='cursus'
      AND p.item_id='m0' AND p.status IN ('active','revision','passed')) AS cursusAccess
    FROM users WHERE id=?`).bind(id).first<{
      id: string; username: string; displayName: string; role: 'owner' | 'member';
      createdAt: string; evaluationPoints: number; piscineComplete: number;
      cursusAccess: number;
    }>();
  if (!student) return jsonError('Kullanıcı bulunamadı.', 404);

  const [marks, enrollments, experience, sessions] = await Promise.all([
    profileMarks(student.id),
    userEnrollments(student.id),
    userExperience(student.id),
    db.prepare(`SELECT q.id,q.evaluation_id AS evaluationId,q.status,
      q.created_at AS createdAt,q.claimed_at AS claimedAt,q.completed_at AS completedAt,
      reviewer.username AS reviewerUsername,reviewer.display_name AS reviewerName,
      r.id AS reviewId,r.status AS reviewStatus,r.score AS reviewScore,
      r.reviewer_comment AS reviewerComment
      FROM evaluation_requests q
      LEFT JOIN users reviewer ON reviewer.id=q.reviewer_id
      LEFT JOIN peer_reviews r ON r.evaluation_id=q.evaluation_id
        AND r.reviewer_id=q.reviewer_id
      WHERE q.owner_id=? ORDER BY q.created_at DESC`)
      .bind(student.id).all<{
        id: string; evaluationId: string;
        status: 'open' | 'claimed' | 'completed' | 'cancelled';
        createdAt: string; claimedAt: string | null; completedAt: string | null;
        reviewerUsername: string | null; reviewerName: string | null;
        reviewId: string | null; reviewStatus: 'pending' | 'completed' | null;
        reviewScore: number | null; reviewerComment: string | null;
      }>(),
  ]);

  return Response.json({
    student: {
      ...student,
      evaluationPoints: Number(student.evaluationPoints ?? 50),
      piscineComplete: Boolean(student.piscineComplete),
      cursusAccess: Boolean(student.cursusAccess),
    },
    marks,
    enrollments,
    experience,
    evaluationSessions: sessions.results,
  });
}
