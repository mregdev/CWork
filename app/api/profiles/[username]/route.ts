import { findProfile, profileMarks, assignedReviews, evaluationHistory, redactPendingEvaluationScores } from '@/lib/server/profiles';
import { profileApi } from '@/lib/server/profile-api';
import { userEnrollments } from '@/lib/server/enrollments';
import { userExperience } from '@/lib/server/experience';
import { profileLogtime, profilePresence } from '@/lib/server/logtime';
import { expireOverduePiscineEnrollments } from '@/lib/server/enrollment-expiry';
import { visibleEvaluationRequests } from '@/lib/server/evaluation-requests';
import { piscineWriteAccess } from '@/lib/server/piscine-clock';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ username: string }> }) {
  const { username } = await context.params;
  return profileApi(request, async (user) => {
    const profile = await findProfile(username);
    await expireOverduePiscineEnrollments(profile.id);
    const [marks, enrollments, logtime, presence, experience, assignments, reviewHistory, evaluationRequests, viewerPiscineAccess] = await Promise.all([
      profileMarks(profile.id), userEnrollments(profile.id), profileLogtime(profile.id), profilePresence(profile.id), userExperience(profile.id),
      user.id === profile.id ? assignedReviews(user.id) : Promise.resolve([]),
      user.id === profile.id ? evaluationHistory(user.id) : Promise.resolve([]),
      user.id === profile.id ? visibleEvaluationRequests(user.id) : Promise.resolve([]),
      piscineWriteAccess(user.id),
    ]);
    return { viewerId: user.id, viewerPiscineReadOnly: viewerPiscineAccess.readOnly, profile,
      marks: redactPendingEvaluationScores(marks, user.role === 'owner'),
      enrollments, logtime, presence, experience, assignments, reviewHistory, evaluationRequests };
  });
}
