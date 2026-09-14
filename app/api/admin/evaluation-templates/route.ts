import { profileApi } from '@/lib/server/profile-api';
import { ProfileError } from '@/lib/server/profiles';
import { projectInfo, projectRubric, type Scope } from '@/lib/project-reviews';

export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  return profileApi(request, async (user) => {
    if (user.role !== 'owner')
      throw new ProfileError('Bu formu yalnızca yönetici görüntüleyebilir.', 403);
    const url = new URL(request.url);
    const scope = url.searchParams.get('scope');
    const projectId = url.searchParams.get('projectId');
    if ((scope !== 'piscine' && scope !== 'cursus') || !projectId)
      throw new ProfileError('Değerlendirme formu seçilmedi.', 400);
    const info = projectInfo(scope, projectId);
    if (!info) throw new ProfileError('Proje bulunamadı.', 404);
    return {
      scope,
      projectId,
      project: info,
      rubric: projectRubric(scope as Scope, projectId),
    };
  });
}
