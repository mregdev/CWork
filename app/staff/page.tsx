'use client';

import { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Clock3, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { MemberAvatar } from '@/components/member-avatar';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { requestJson } from '@/lib/client-api';
import { projectEvaluationHref } from '@/lib/project-reviews';
import type { EvaluationRequestSummary } from '@/lib/profile-types';

type StaffQueue = {
  viewerId: string;
  viewerRole: 'owner' | 'staff';
  requests: EvaluationRequestSummary[];
};

export default function StaffPage() {
  const router = useRouter();
  const [data, setData] = useState<StaffQueue | null>(null);
  const [error, setError] = useState('');
  const [claiming, setClaiming] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await requestJson<StaffQueue>('/api/staff/evaluations'));
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Staff paneli yüklenemedi.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function claim(item: EvaluationRequestSummary) {
    if (claiming) return;
    setClaiming(item.id);
    setError('');
    try {
      await requestJson(`/api/evaluation-requests/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'claim', source: 'staff-panel' }),
      });
      router.push(projectEvaluationHref(item.username, item.scope, item.itemId, item.id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Değerlendirme üstlenilemedi.');
      await load();
    } finally {
      setClaiming(null);
    }
  }

  const open = data?.requests.filter((item) => item.status === 'open') ?? [];
  const mine = data?.requests.filter((item) => item.status === 'claimed' && item.reviewerId === data.viewerId) ?? [];
  return <AppShell>
    <section className="staff-panel-page">
      <header className="staff-panel-heading">
        <span><ShieldCheck /><small>YETKİLİ DEĞERLENDİRME PANELİ</small></span>
        <h1>Staff değerlendirme kuyruğu</h1>
        <p>Buradan alınan çağrılarda proje seviyesi istisnası uygulanır. Staff ve yöneticiler Ev.P kazanmaz; proje sahibinin normal Ev.P ve not akışı devam eder.</p>
      </header>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {!data ? <div className="staff-queue-empty"><Spinner /> Kuyruk yükleniyor</div> : <>
        {mine.length ? <section className="staff-queue-section">
          <header><h2>Üstlendiğin değerlendirme</h2><strong>{mine.length}</strong></header>
          {mine.map((item) => <button className="staff-evaluation-row active" key={item.id} onClick={() => router.push(projectEvaluationHref(item.username, item.scope, item.itemId, item.id))}>
            <Clock3 /><span><b>{item.title}</b><small>@{item.username} · devam ediyor</small></span>
          </button>)}
        </section> : null}
        <section className="staff-queue-section">
          <header><h2>Tüm bekleyen çağrılar</h2><strong>{open.length}</strong></header>
          {!open.length ? <div className="staff-queue-empty"><ClipboardCheck /><span>Bekleyen değerlendirme yok.</span></div> : open.map((item) => <article className="staff-evaluation-row" key={item.id}>
            <MemberAvatar id={item.ownerId} name={item.displayName} />
            <span><b>{item.title}</b><small>{item.displayName} · @{item.username}{item.automatedOutcome === 'revision' ? ' · öğrenme değerlendirmesi' : ''}</small></span>
            <time>{new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.createdAt))}</time>
            <Button disabled={claiming !== null || item.ownerId === data.viewerId} onClick={() => void claim(item)}>{claiming === item.id ? <Spinner /> : <ShieldCheck />} Yetkili olarak üstlen</Button>
          </article>)}
        </section>
      </>}
    </section>
  </AppShell>;
}
