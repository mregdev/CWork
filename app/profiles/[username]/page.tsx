import { ProfileScreen } from '@/components/profile-screens';
export default async function Page({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return <ProfileScreen key={username} username={username} />;
}
