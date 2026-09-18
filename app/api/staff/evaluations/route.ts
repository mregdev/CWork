import { getActualSessionUser } from '@/lib/server/auth';
import { visibleEvaluationRequests } from '@/lib/server/evaluation-requests';
import { jsonError } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await getActualSessionUser(request);
  const allowed = user?.actualRole === 'staff' ||
    (user?.actualRole === 'owner' && user.adminViewMode === 'admin');
  if (!user || !allowed)
    return jsonError('Bu panel yalnızca Staff ve yönetici rollerine açıktır.', 403);
  const requests = await visibleEvaluationRequests(user.id, true);
  return Response.json({
    viewerId: user.id,
    viewerRole: user.actualRole,
    requests: requests.filter((item) => item.status === 'open' || item.reviewerId === user.id),
  }, { headers: { 'Cache-Control': 'no-store' } });
}

