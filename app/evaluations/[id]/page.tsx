import { EvaluationSessionRedirect } from '@/components/evaluation-session-redirect';

export default async function EvaluationSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EvaluationSessionRedirect id={id} />;
}
