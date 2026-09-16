'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Clock3, ExternalLink, Eye, GitBranch, LockKeyhole, UsersRound } from 'lucide-react';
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
    completedAt: string | null; repositoryUrl: string | null; commitSha: string | null;
    automatedScore: number | null;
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
  const reviewSubmitted = data.review.status === 'completed';
  const conversationCompleted = reviewSubmitted &&
    (Boolean(data.review.feedback_at) || data.review.decisionFinalized);
  const revealScores = adminReadOnly || conversationCompleted;
  const repositoryHref = data.session.repositoryUrl && data.session.commitSha
    ? `${data.session.repositoryUrl}/commit/${data.session.commitSha}`
    : data.session.repositoryUrl;
  return <AppShell>
    <main className="evaluation-session-page">
      <Link className="profile-back" href="/evaluations"><ArrowLeft /> Değerlendirmelere dön</Link>
      <header className="evaluation-session-header">
        <span className="section-kicker">PRIVATE EVALUATION / {data.session.scope.toUpperCase()}</span>
        <h1>{data.session.title}</h1>
        <p><strong>@{data.session.username}</strong> değerlendiriliyor · <strong>@{data.session.reviewerUsername}</strong> değerlendiriyor</p>
        {repositoryHref ? <a className="evaluation-repository-link" href={repositoryHref} target="_blank" rel="noreferrer"><GitBranch /> GitHub reposunu aç{data.session.commitSha ? ` · ${data.session.commitSha.slice(0, 12)}` : ''}<ExternalLink /></a> : null}
        {adminReadOnly && data.session.automatedScore !== null ? <span className="evaluation-admin-score"><Eye /> Test motoru notu · {data.session.automatedScore}/100</span> : null}
        <b className={conversationCompleted ? 'completed' : 'active'}>{adminReadOnly ? <LockKeyhole /> : conversationCompleted ? <Check /> : <Clock3 />}{adminReadOnly ? 'ADMIN · SALT OKUNUR' : conversationCompleted ? 'Tamamlandı' : reviewSubmitted ? 'Proje sahibinin yanıtı bekleniyor' : 'Değerlendirme sürüyor'}</b>
      </header>
      {adminReadOnly ? <output className="admin-readonly-notice"><Eye aria-hidden="true" /> Bu oturumu yönetici olarak salt okunur görüntülüyorsun; puan, kutu ve yorum değiştirilemez.</output> : null}
      <section className="evaluation-session-grid">
        <article className="evaluation-defense-panel">
          <header><UsersRound /><div><strong>Savunma ve teslim</strong><span>Değerlendirme bu oturumdaki GitHub teslimi üzerinden yapılır.</span></div></header>
          {adminReadOnly ? <SubmissionArchive id={data.session.evaluationId} admin /> : <p className="evaluation-code-private"><LockKeyhole /> Teslim anındaki dahili kod arşivini yalnızca yönetici açabilir. Katılımcılar yukarıdaki GitHub deposunu kullanır.</p>}
        </article>
        <article className="evaluation-scale-panel">
          {!reviewSubmitted && reviewer ? <ReviewForm review={data.review} feedback={false} saved={reload} /> : !reviewSubmitted && !adminReadOnly ?
            <div className="evaluation-waiting"><Clock3 /><h2>Değerlendirici formu dolduruyor</h2><p>Sonuç gönderildiğinde puan ve açıklama burada görünecek.</p></div> : <>
              <h2>{data.review.rubric.title}</h2>
              {revealScores ? <><strong className="evaluation-final-score">{data.review.score === null ? '—' : data.review.score}/100</strong>
              <div className="evaluation-readonly-checks">{data.review.rubric.criteria.map((criterion) => <p key={criterion.id}><b>{data.review.answers?.[criterion.id] ? '✓' : '×'}</b><span>{criterion.label}</span><small>{criterion.points} puan</small></p>)}</div></> : <div className="evaluation-waiting compact"><Clock3 /><h2>Not henüz açıklanmadı</h2><p>Proje sahibi de görüşme mesajını gönderdikten sonra bütün notlar görünecek.</p></div>}
              <blockquote>{data.review.reviewer_comment ?? 'Değerlendirici henüz açıklama göndermedi.'}</blockquote>
              {!adminReadOnly && data.viewerId === data.session.ownerId && !conversationCompleted ? <ReviewForm review={data.review} feedback saved={reload} /> : null}
              {data.review.feedback_at ? <div className="evaluation-owner-feedback"><strong>Proje sahibinin mesajı · {data.review.feedback_rating}/5</strong><p>{data.review.student_comment}</p></div> : !conversationCompleted && !adminReadOnly && reviewer ? <div className="evaluation-waiting compact"><Clock3 /><p>Proje sahibinin görüşme mesajı bekleniyor.</p></div> : null}
            </>}
        </article>
      </section>
    </main>
  </AppShell>;
}
