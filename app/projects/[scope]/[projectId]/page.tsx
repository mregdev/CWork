import { ProjectWorkspace } from '@/components/project-workspace';

export default async function Page({ params }: { params: Promise<{ scope: string; projectId: string }> }) {
  const { scope, projectId } = await params;
  return <ProjectWorkspace key={scope + projectId} scope={scope} projectId={projectId.toLowerCase()} />;
}
