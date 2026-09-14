import { listProfiles } from '@/lib/server/profiles';
import { profileApi } from '@/lib/server/profile-api';
export const dynamic = 'force-dynamic';
export function GET(request: Request) {
  return profileApi(request, async (user) => ({ viewerId: user.id, profiles: await listProfiles() }));
}
