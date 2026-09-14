'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Eye, FileText, Square } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Spinner } from '@/components/ui/spinner';
import { requestJson } from '@/lib/client-api';
import type { Rubric } from '@/lib/project-reviews';

type TemplateData = {
  scope: 'piscine' | 'cursus';
  projectId: string;
  project: { title: string; subjectUrl: string | null };
  rubric: Rubric;
};

export function AdminEvaluationTemplateScreen({ scope, projectId }: { scope: string; projectId: string }) {
  const [data, setData] = useState<TemplateData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ scope, projectId });
    requestJson<TemplateData>(`/api/admin/evaluation-templates?${query}`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
    }).then(setData).catch((reason) => setError(reason instanceof Error ? reason.message : 'Form açılamadı.'));
    return () => controller.abort();
  }, [scope, projectId]);

  if (!data) return <AppShell><main className="evaluation-session-state"><Eye /><h1>{error || 'Salt okunur form hazırlanıyor'}</h1>{error ? <Link href="/users">Admin paneline dön</Link> : <Spinner />}</main></AppShell>;
  return <AppShell>
    <main className="evaluation-session-page admin-evaluation-template">
      <Link className="profile-back" href="/users"><ArrowLeft /> Admin paneline dön</Link>
      <header className="evaluation-session-header">
        <span className="section-kicker">ADMIN / READ ONLY / {data.scope.toUpperCase()}</span>
        <h1>{data.project.title}</h1>
        <p>Bu, öğrenciye atanacak değerlendirme sayfasının salt okunur şablonudur.</p>
        <b className="active"><Eye /> SALT OKUNUR</b>
      </header>
      <section className="evaluation-template-sheet">
        <header>
          <div><FileText /><span><strong>{data.rubric.title}</strong><small>{data.rubric.version}</small></span></div>
          <strong>100 puan</strong>
        </header>
        <div className="evaluation-readonly-checks">
          {data.rubric.criteria.map((criterion) => <p key={criterion.id}>
            <Square aria-hidden="true" />
            <span>{criterion.label}</span>
            <small>{criterion.points} puan</small>
          </p>)}
        </div>
        {data.project.subjectUrl ? <a className="evaluation-template-subject" href={data.project.subjectUrl} target="_blank" rel="noreferrer">Subject PDF’ini aç</a> : null}
      </section>
    </main>
  </AppShell>;
}
