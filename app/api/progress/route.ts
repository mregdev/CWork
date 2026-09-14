import { getSessionUser } from '@/lib/server/auth';
import { getUserProgress } from '@/lib/server/progress';
import { jsonError } from '@/lib/server/responses';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return jsonError('Oturum açman gerekiyor.', 401);
  return Response.json(await getUserProgress(user.id));
}
