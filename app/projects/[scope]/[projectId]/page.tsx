import { ProjectWorkspace } from '@/components/project-workspace';

export default async function Page({ params, searchParams }: {
  params: Promise<{ scope: string; projectId: string }>;
  searchParams: Promise<{ evaluation?: string | string[] }>;
}) {
  const { scope, projectId } = await params;
  const query = await searchParams;
  const evaluationId = Array.isArray(query.evaluation) ? query.evaluation[0] : query.evaluation;
  return <ProjectWorkspace key={scope + projectId} scope={scope} projectId={projectId.toLowerCase()} evaluationId={evaluationId} />;
}
