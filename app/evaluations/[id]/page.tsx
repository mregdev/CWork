import { EvaluationSessionScreen } from '@/components/evaluation-session-screen';

export default async function EvaluationSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EvaluationSessionScreen id={id} />;
}
