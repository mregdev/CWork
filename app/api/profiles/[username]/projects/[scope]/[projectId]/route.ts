import { findProfile, profileMarks, projectPeerReviews, listProfiles, ProfileError, redactPendingEvaluationScores } from '@/lib/server/profiles';
import { profileApi } from '@/lib/server/profile-api';
import { projectInfo } from '@/lib/project-reviews';
import { userEnrollments } from '@/lib/server/enrollments';
import { projectEvaluationRequests } from '@/lib/server/evaluation-requests';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ username: string; scope: string; projectId: string }> }) {
  const { username, scope, projectId } = await context.params;
  return profileApi(request, async (user) => {
    const project = projectInfo(scope, projectId);
    if (!project) throw new ProfileError('Proje bulunamadı.', 404);
    const profile = await findProfile(username);
    const marks = await profileMarks(profile.id, scope, projectId);
    const enrollment = (await userEnrollments(profile.id)).find((r) => r.scope === scope && r.item_id === projectId) ?? null;
    if (!marks.length && !enrollment) throw new ProfileError('Bu proje için henüz kayıt veya değerlendirme yok.', 404);
    const reviews = await projectPeerReviews(profile.id, scope, projectId);
    const evaluationRequests = await projectEvaluationRequests(profile.id, scope, projectId);
    const participantReviews = user.id === profile.id || user.role === 'owner'
      ? reviews
      : reviews.filter((review) => review.reviewer_id === user.id);
    const visibleReviews = user.role === 'owner'
      ? participantReviews
      : participantReviews.map((review) => review.feedback_at || review.decisionFinalized
          ? review
          : { ...review, score: null, answers: null });
    return { viewerId: user.id, viewerRole: user.role, profile, project, scope, projectId,
      marks: redactPendingEvaluationScores(marks, user.role === 'owner'), enrollment,
      reviews: visibleReviews, evaluationRequests,
      peers: user.id === profile.id ? (await listProfiles()).filter((p) => p.id !== user.id) : [] };
  });
}
