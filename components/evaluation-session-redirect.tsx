'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FolderGit2 } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { requestJson } from '@/lib/client-api';
import type { SessionData } from '@/components/evaluation-session-screen';

export function EvaluationSessionRedirect({ id }: { id: string }) {
  const router = useRouter();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const retry = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    requestJson<SessionData>(`/api/evaluation-requests/${encodeURIComponent(id)}`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
    }).then((data) => {
      const ownProject = data.viewerId === data.session.ownerId;
      const base = ownProject
        ? `/projects/${data.session.scope}/${encodeURIComponent(data.session.itemId)}`
        : `/profiles/${encodeURIComponent(data.session.username)}/projects/${data.session.scope}/${encodeURIComponent(data.session.itemId)}`;
      router.replace(`${base}?evaluation=${encodeURIComponent(id)}#evaluation-${encodeURIComponent(id)}`);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : 'Proje açılamadı.'));
    return () => controller.abort();
  }, [id, revision, router]);

  return <AppShell><main className="evaluation-session-state">
    <FolderGit2 />
    <h1>{error || 'Proje detayına yönlendiriliyorsun'}</h1>
    {error ? <Button onClick={retry}>Tekrar dene</Button> : <Spinner />}
  </main></AppShell>;
}
