import { getActualSessionUser } from '@/lib/server/auth';
import { readPiscineCycleState } from '@/lib/server/piscine-clock';
import { jsonError } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await getActualSessionUser(request);
  if (!user) return jsonError('Oturum açman gerekiyor.', 401);
  const cycle = await readPiscineCycleState();
  const admin = user.actualRole === 'owner' && user.adminViewMode === 'admin';
  return Response.json({
    visible: Boolean(cycle.resultsPublishedAt) || (admin && cycle.ended),
    ended: cycle.ended,
    published: Boolean(cycle.resultsPublishedAt),
  });
}
