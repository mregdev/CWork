import { AdminStudentInspection } from '@/components/admin-student-inspection';

export default async function AdminStudentInspectionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AdminStudentInspection userId={id} />;
}
