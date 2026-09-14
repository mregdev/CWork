'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { requestJson } from '@/lib/client-api';
export default function MyProfile() {
  const router = useRouter();
  useEffect(() => {
    const controller = new AbortController();
    requestJson<{ user: { username: string } | null }>('/api/auth/me', { signal: controller.signal })
      .then(({ user }) => router.replace(user ? '/profiles/' + encodeURIComponent(user.username) : '/login'))
      .catch(() => { if (!controller.signal.aborted) router.replace('/login'); });
    return () => controller.abort();
  }, [router]);
  return <main className="people-shell"><output className="people-empty">Profilin açılıyor…</output></main>;
}
