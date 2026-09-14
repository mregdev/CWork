import { findProfile, profileMarks, projectPeerReviews, listProfiles, ProfileError } from '@/lib/server/profiles';
import { profileApi } from '@/lib/server/profile-api';
import { projectInfo } from '@/lib/project-reviews';
import { userEnrollments } from '@/lib/server/enrollments';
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
    const visibleReviews = user.id === profile.id || user.role === 'owner'
      ? reviews
      : reviews.filter((review) => review.reviewer_id === user.id);
    return { viewerId: user.id, viewerRole: user.role, profile, project, scope, projectId, marks, enrollment,
      reviews: visibleReviews,
      peers: user.id === profile.id ? (await listProfiles()).filter((p) => p.id !== user.id) : [] };
  });
}
