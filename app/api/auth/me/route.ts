import { getSessionUser, hasAnyUser, hasSetupToken } from '@/lib/server/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const [user, setupRequired] = await Promise.all([
    getSessionUser(request),
    hasAnyUser().then((exists) => !exists),
  ]);
  return Response.json({ user, setupRequired, canSetup: hasSetupToken() });
}
