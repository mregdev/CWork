'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Clock3, Eye, LockKeyhole, UsersRound } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ReviewForm } from '@/components/profile-screens';
import { SubmissionArchive } from '@/components/submission-archive';
import { requestJson } from '@/lib/client-api';
import type { PeerReview } from '@/lib/profile-types';

type SessionData = {
  viewerId: string;
  viewerRole: 'owner' | 'member';
  session: {
    id: string; status: 'claimed' | 'completed' | 'cancelled'; evaluationId: string;
    ownerId: string; reviewerId: string; username: string; displayName: string;
    reviewerUsername: string; reviewerName: string; scope: 'piscine' | 'cursus';
    itemId: string; title: string; createdAt: string; claimedAt: string | null;
    completedAt: string | null;
  };
  review: PeerReview;
};

export function EvaluationSessionScreen({ id }: { id: string }) {
  const [data, setData] = useState<SessionData | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    requestJson<SessionData>('/api/evaluation-requests/' + encodeURIComponent(id), {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
    }).then((result) => { setData(result); setError(''); })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Değerlendirme oturumu açılamadı.'));
    return () => controller.abort();
  }, [id, revision]);

  if (!data) return <AppShell><main className="evaluation-session-state">
    <LockKeyhole />
    <h1>{error || 'Özel değerlendirme oturumu hazırlanıyor'}</h1>
    {error ? <><p>Bu sayfa yalnızca proje sahibi ve değerlendirmeyi üstlenen öğrenciye açıktır.</p><Button onClick={reload}>Tekrar dene</Button></> : <Spinner />}
  </main></AppShell>;

  const adminReadOnly = data.viewerRole === 'owner';
  const reviewer = !adminReadOnly && data.viewerId === data.session.reviewerId;
  const completed = data.review.status === 'completed';
  return <AppShell>
    <main className="evaluation-session-page">
      <Link className="profile-back" href="/evaluations"><ArrowLeft /> Değerlendirmelere dön</Link>
      <header className="evaluation-session-header">
        <span className="section-kicker">PRIVATE EVALUATION / {data.session.scope.toUpperCase()}</span>
        <h1>{data.session.title}</h1>
        <p><strong>@{data.session.username}</strong> değerlendiriliyor · <strong>@{data.session.reviewerUsername}</strong> değerlendiriyor</p>
        <b className={completed ? 'completed' : 'active'}>{adminReadOnly ? <LockKeyhole /> : completed ? <Check /> : <Clock3 />}{adminReadOnly ? 'ADMIN · SALT OKUNUR' : completed ? 'Tamamlandı' : 'Değerlendirme sürüyor'}</b>
      </header>
      {adminReadOnly ? <output className="admin-readonly-notice"><Eye aria-hidden="true" /> Bu oturumu yönetici olarak salt okunur görüntülüyorsun; puan, kutu ve yorum değiştirilemez.</output> : null}
      <section className="evaluation-session-grid">
        <article className="evaluation-defense-panel">
          <header><UsersRound /><div><strong>Savunma ve teslim</strong><span>Yalnızca bu oturumun iki katılımcısı görebilir.</span></div></header>
          <SubmissionArchive id={data.session.evaluationId} admin={adminReadOnly} />
        </article>
        <article className="evaluation-scale-panel">
          {!completed && reviewer ? <ReviewForm review={data.review} feedback={false} saved={reload} /> : !completed && !adminReadOnly ?
            <div className="evaluation-waiting"><Clock3 /><h2>Değerlendirici formu dolduruyor</h2><p>Sonuç gönderildiğinde puan ve açıklama burada görünecek.</p></div> : <>
              <h2>{data.review.rubric.title}</h2>
              <strong className="evaluation-final-score">{data.review.score === null ? '—' : data.review.score}/100</strong>
              <div className="evaluation-readonly-checks">{data.review.rubric.criteria.map((criterion) => <p key={criterion.id}><b>{data.review.answers?.[criterion.id] ? '✓' : '×'}</b><span>{criterion.label}</span><small>{criterion.points} puan</small></p>)}</div>
              <blockquote>{data.review.reviewer_comment ?? 'Değerlendirici henüz açıklama göndermedi.'}</blockquote>
              {!adminReadOnly && data.viewerId === data.session.ownerId && !data.review.feedback_at ? <ReviewForm review={data.review} feedback saved={reload} /> : null}
            </>}
        </article>
      </section>
    </main>
  </AppShell>;
}
