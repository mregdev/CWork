import { ProjectWorkspace } from '@/components/project-workspace';
import { ProjectScreen } from '@/components/profile-screens';
export default async function Page({ params }: { params: Promise<{ username: string; scope: string; projectId: string }> }) {
  const { username, scope, projectId } = await params;
  return scope === 'piscine' ? (
    <ProjectWorkspace
      key={username + scope + projectId}
      profileUsername={username}
      scope={scope}
      projectId={projectId}
    />
  ) : (
    <ProjectScreen
      key={username + scope + projectId}
      username={username}
      scope={scope}
      projectId={projectId}
    />
  );
}
