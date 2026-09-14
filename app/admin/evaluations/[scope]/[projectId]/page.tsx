import { AdminEvaluationTemplateScreen } from '@/components/admin-evaluation-template-screen';

export default async function AdminEvaluationTemplatePage({
  params,
}: {
  params: Promise<{ scope: string; projectId: string }>;
}) {
  const { scope, projectId } = await params;
  return <AdminEvaluationTemplateScreen scope={scope} projectId={projectId} />;
}
