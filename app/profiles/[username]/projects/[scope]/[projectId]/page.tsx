import { ProjectWorkspace } from '@/components/project-workspace';
import { ProjectScreen } from '@/components/profile-screens';
export default async function Page({ params, searchParams }: {
  params: Promise<{ username: string; scope: string; projectId: string }>;
  searchParams: Promise<{ evaluation?: string | string[] }>;
}) {
  const { username, scope, projectId } = await params;
  const query = await searchParams;
  const evaluationId = Array.isArray(query.evaluation) ? query.evaluation[0] : query.evaluation;
  return scope === 'piscine' ? (
    <ProjectWorkspace
      key={username + scope + projectId}
      profileUsername={username}
      scope={scope}
      projectId={projectId}
      evaluationId={evaluationId}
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
