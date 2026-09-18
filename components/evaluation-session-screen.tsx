'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, ChevronDown, Clock3, ExternalLink, Eye, GitBranch, LockKeyhole, MessageSquare, Star, X } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { MemberAvatar } from '@/components/member-avatar';
import { EvaluationCriterionRow } from '@/components/evaluation-criterion-row';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ReviewForm } from '@/components/profile-screens';
import { SubmissionArchive } from '@/components/submission-archive';
import { requestJson } from '@/lib/client-api';
import { useConfirmationDialog } from '@/components/confirmation-dialog';
import type { PeerReview } from '@/lib/profile-types';

export type SessionData = {
  viewerId: string;
  viewerRole: 'owner' | 'staff' | 'member';
  piscineReadOnly: boolean;
  session: {
    id: string; status: 'claimed' | 'completed' | 'cancelled'; evaluationId: string;
    ownerId: string; reviewerId: string; username: string; displayName: string;
    reviewerUsername: string; reviewerName: string; scope: 'piscine' | 'cursus';
    reviewerRole: 'owner' | 'staff' | 'member';
    claimedViaStaffPanel: boolean;
    automatedOutcome: 'passed' | 'revision';
    itemId: string; title: string; createdAt: string; claimedAt: string | null;
    leaseExpiresAt: string | null;
    completedAt: string | null; repositoryUrl: string | null; commitSha: string | null;
    automatedScore: number | null; finalScore: number | null;
    finalOutcome: 'passed' | 'revision' | null;
  };
  review: PeerReview;
};

export type EvaluationSessionSummary = {
  automatedScore: number | null;
  peerScore: number | null;
  finalScore: number | null;
  finalOutcome: 'passed' | 'revision' | null;
  checkedCriteria: number;
  totalCriteria: number;
  completed: boolean;
};

export function EvaluationSessionScreen({
  id,
  embedded = false,
  onUpdated,
  onSummary,
}: {
  id: string;
  embedded?: boolean;
  onUpdated?: () => void;
  onSummary?: (summary: EvaluationSessionSummary | null) => void;
}) {
  const { confirm, confirmationDialog } = useConfirmationDialog();
  const [data, setData] = useState<SessionData | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const reload = useCallback(() => {
    setRevision((value) => value + 1);
    onUpdated?.();
  }, [onUpdated]);
  useEffect(() => {
    const controller = new AbortController();
    requestJson<SessionData>('/api/evaluation-requests/' + encodeURIComponent(id), {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
    }).then((result) => { setData(result); setError(''); })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Değerlendirme oturumu açılamadı.'));
    return () => controller.abort();
  }, [id, revision]);
  useEffect(() => {
    if (!embedded || !data || window.location.hash !== `#evaluation-${id}`) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(`evaluation-${id}`)?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [data, embedded, id]);
  useEffect(() => {
    if (!data) {
      onSummary?.(null);
      return;
    }
    const completed = data.review.status === 'completed' &&
      (Boolean(data.review.feedback_at) || data.review.decisionFinalized);
    onSummary?.({
      automatedScore: data.session.automatedScore,
      peerScore: completed ? data.review.score : null,
      finalScore: completed ? data.session.finalScore : null,
      finalOutcome: completed ? data.session.finalOutcome : null,
      checkedCriteria: data.review.rubric.criteria.filter(
        (criterion) => data.review.answers?.[criterion.id],
      ).length,
      totalCriteria: data.review.rubric.criteria.length,
      completed,
    });
  }, [data, onSummary]);
  const leaseExpiresAt = data?.session.leaseExpiresAt
    ? Date.parse(data.session.leaseExpiresAt)
    : 0;
  const leaseRemaining = Number.isFinite(leaseExpiresAt)
    ? Math.max(0, Math.ceil((leaseExpiresAt - clockNow) / 1000))
    : 0;
  useEffect(() => {
    if (!data || data.session.status !== 'claimed' || !leaseRemaining) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [data, leaseRemaining]);
  useEffect(() => {
    if (!data?.session.leaseExpiresAt || data.session.status !== 'claimed' || leaseRemaining) return;
    if (embedded) onUpdated?.();
    else window.location.assign('/evaluations');
  }, [data, embedded, leaseRemaining, onUpdated]);

  async function cancelEvaluation() {
    if (!data || busy || data.review.status !== 'pending') return;
    if (!await confirm({
      title: 'Değerlendirme bırakılsın mı?',
      description: 'Puan yaptırımı uygulanmayacak. Proje sahibinin değerlendirme çağrısını yeniden açması gerekecek.',
      confirmLabel: 'Evet, bırak',
      destructive: true,
    })) return;
    setBusy(true);
    setError('');
    try {
      await requestJson(`/api/evaluation-requests/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      });
      if (embedded) onUpdated?.();
      else window.location.assign('/evaluations');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Değerlendirme bırakılamadı.');
      setBusy(false);
    }
  }

  function leaseLabel(seconds: number) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${remainder.toString().padStart(2, '0')}`;
  }

  if (!data) {
    const state = <main className={`evaluation-session-state${embedded ? ' embedded' : ''}`}>
    <LockKeyhole />
    <h1>{error || 'Özel değerlendirme oturumu hazırlanıyor'}</h1>
    {error ? <><p>Bu sayfa yalnızca proje sahibi ve değerlendirmeyi üstlenen öğrenciye açıktır.</p><Button onClick={reload}>Tekrar dene</Button></> : <Spinner />}
    </main>;
    return embedded ? state : <AppShell>{state}</AppShell>;
  }

  const adminReadOnly = data.viewerRole === 'owner' && data.viewerId !== data.session.reviewerId;
  const reviewer = !adminReadOnly && data.viewerId === data.session.reviewerId;
  const reviewSubmitted = data.review.status === 'completed';
  const conversationCompleted = reviewSubmitted &&
    (Boolean(data.review.feedback_at) || data.review.decisionFinalized);
  const revealScores = adminReadOnly || conversationCompleted;
  const checkedCriteria = data.review.rubric.criteria.filter(
    (criterion) => data.review.answers?.[criterion.id],
  ).length;
  const repositoryHref = data.session.repositoryUrl && data.session.commitSha
    ? `${data.session.repositoryUrl}/commit/${data.session.commitSha}`
    : data.session.repositoryUrl;
  const content = <section id={`evaluation-${data.session.id}`} className={`evaluation-intra-card${embedded ? ' embedded-evaluation-session' : ''}`}>
        {embedded ? <header className="embedded-evaluation-heading">
          <span><small>PEER EVALUATION</small><strong>Akran değerlendirmesi</strong></span>
          <b className={conversationCompleted ? 'completed' : 'active'}>{conversationCompleted ? <Check /> : <Clock3 />}{conversationCompleted ? 'Tamamlandı' : reviewSubmitted ? 'Yanıt bekleniyor' : 'Değerlendirme sürüyor'}</b>
        </header> : <header className="evaluation-session-header">
          <span className="section-kicker">PRIVATE EVALUATION / {data.session.scope.toUpperCase()}</span>
          <h1>{data.session.title}</h1>
          <p>Özel akran değerlendirmesi · yalnızca katılımcılar ve yönetici erişebilir.</p>
          <b className={conversationCompleted ? 'completed' : 'active'}>{adminReadOnly ? <LockKeyhole /> : conversationCompleted ? <Check /> : <Clock3 />}{adminReadOnly ? 'ADMIN · SALT OKUNUR' : conversationCompleted ? 'Tamamlandı' : reviewSubmitted ? 'Proje sahibinin yanıtı bekleniyor' : 'Değerlendirme sürüyor'}</b>
        </header>}
        {adminReadOnly ? <output className="admin-readonly-notice"><Eye aria-hidden="true" /> Bu oturumu yönetici olarak salt okunur görüntülüyorsun; puan, kutu ve yorum değiştirilemez.</output> : null}
        {data.session.automatedOutcome === 'revision' ? <output className="evaluation-learning-notice"><MessageSquare aria-hidden="true" /><span><strong>Öğrenme değerlendirmesi</strong> Otomatik geçme koşulu sağlanmadı. Bu görüşme geri bildirim içindir ve projeyi başarılı duruma getiremez.</span></output> : null}
        {!adminReadOnly && data.piscineReadOnly ? <output className="piscine-readonly-notice"><Clock3 /><span><strong>Havuz süren tamamlandı.</strong> Bu değerlendirme artık salt okunur.</span></output> : null}
        {!conversationCompleted && data.session.status === 'claimed' ? <div className="evaluation-lease-bar">
          <span><Clock3 /><b>{leaseLabel(leaseRemaining)}</b><small>Değerlendirmeyi iki tarafın da tamamlaması için kalan süre</small></span>
          {reviewer && !reviewSubmitted && !data.piscineReadOnly ? <Button variant="outline" disabled={busy} onClick={cancelEvaluation}>{busy ? <Spinner /> : <X />} Değerlendirmeyi bırak</Button> : null}
        </div> : null}
        {error ? <p className="evaluation-action-error" role="alert">{error}</p> : null}
        <div className="evaluation-intra-layout">
          {!embedded ? <aside className="evaluation-project-summary">
            <div className={`evaluation-result-tile ${data.session.finalOutcome ?? 'waiting'} ${(data.session.finalScore ?? 0) > 100 ? 'bonus' : ''}`}>
              <span>{data.session.finalOutcome === 'passed' ? (data.session.finalScore ?? 0) > 100 ? <><Star /> BONUS SUCCESS</> : <><Check /> SUCCESS</> : data.session.finalOutcome === 'revision' ? '× RETRY' : <><Clock3 /> WAITING</>}</span>
              <strong>{revealScores ? data.session.finalScore ?? '—' : '—'}<small>/100</small></strong>
              <p>{conversationCompleted ? 'Nihai proje sonucu' : 'Değerlendirme devam ediyor'}</p>
            </div>
            <dl>
              <div><dt>PROJE</dt><dd>{data.session.title}</dd></div>
              {data.session.automatedScore !== null ? <div><dt>SİSTEM PUANI</dt><dd>{data.session.automatedScore}/100</dd></div> : null}
              <div><dt>AKRAN PUANI</dt><dd>{revealScores ? data.review.score ?? '—' : '—'}/100</dd></div>
              <div><dt>KONTROL</dt><dd>{revealScores ? `${checkedCriteria}/${data.review.rubric.criteria.length}` : 'Bekleniyor'}</dd></div>
            </dl>
          </aside> : null}

          <article className="evaluation-detail-panel">
            <section className="evaluation-team-section">
              <span className="evaluation-block-label">USERS · 2 PARTICIPANTS</span>
              <div className="evaluation-participants">
                <Link href={`/profiles/${encodeURIComponent(data.session.username)}`} className="evaluation-person">
                  <MemberAvatar id={data.session.ownerId} name={data.session.displayName} />
                  <span><small>PROJE SAHİBİ</small><strong>{data.session.displayName}</strong><em>@{data.session.username}</em></span>
                </Link>
                <Link href={`/profiles/${encodeURIComponent(data.session.reviewerUsername)}`} className="evaluation-person">
                  <MemberAvatar id={data.session.reviewerId} name={data.session.reviewerName} />
                  <span><small>DEĞERLENDİREN{data.session.reviewerRole === 'owner' ? ' · YÖNETİCİ' : data.session.reviewerRole === 'staff' ? ' · STAFF' : ''}</small><strong>{data.session.reviewerName}</strong><em>@{data.session.reviewerUsername}</em></span>
                </Link>
              </div>
            </section>

            {repositoryHref ? <section className="evaluation-repository-section"><span className="evaluation-block-label">GIT REPOSITORY</span><a href={repositoryHref} target="_blank" rel="noreferrer"><GitBranch /><span>{data.session.repositoryUrl}</span>{data.session.commitSha ? <code>{data.session.commitSha.slice(0, 12)}</code> : null}<ExternalLink /></a></section> : null}

            <section className="evaluation-dialogue">
              <h2><MessageSquare /> Değerlendirmeler</h2>
              {reviewSubmitted ? <article className="evaluation-message reviewer-message">
                <MemberAvatar id={data.session.reviewerId} name={data.session.reviewerName} />
                <div>
                  <header><span><strong>{data.session.reviewerName}</strong><small>@{data.session.reviewerUsername} · değerlendiren</small></span>{revealScores && data.review.score !== null ? <b>{data.review.score}/100</b> : null}</header>
                  <p>{revealScores ? data.review.reviewer_comment ?? 'Değerlendirici açıklama bırakmadı.' : 'Değerlendirici mesajını gönderdi. Proje sahibinin yanıtı bekleniyor.'}</p>
                </div>
              </article> : <div className="evaluation-waiting compact"><Clock3 /><p>Değerlendirici kontrol listesini ve açıklamasını hazırlıyor.</p></div>}

              {data.review.feedback_at ? <article className="evaluation-message owner-message">
                <MemberAvatar id={data.session.ownerId} name={data.session.displayName} />
                <div><header><span><strong>{data.session.displayName}</strong><small>@{data.session.username} · proje sahibi</small></span><b>{data.review.feedback_rating}/5</b></header><p>{data.review.student_comment}</p></div>
              </article> : conversationCompleted ? <article className="evaluation-message owner-message legacy-message">
                <MemberAvatar id={data.session.ownerId} name={data.session.displayName} />
                <div><header><span><strong>{data.session.displayName}</strong><small>@{data.session.username} · proje sahibi</small></span></header><p>Bu değerlendirme, proje sahibi mesajının zorunlu olmadığı önceki sistemde tamamlandı.</p></div>
              </article> : null}

              {!adminReadOnly && !data.piscineReadOnly && data.viewerId === data.session.ownerId && reviewSubmitted && !conversationCompleted ? <ReviewForm review={data.review} feedback saved={reload} /> : null}
              {!conversationCompleted && reviewSubmitted && !adminReadOnly && reviewer ? <div className="evaluation-waiting compact"><Clock3 /><p>Proje sahibinin görüşme mesajı bekleniyor.</p></div> : null}
            </section>

            <section className="evaluation-scale-panel">
              {!reviewSubmitted && reviewer && !data.piscineReadOnly ? <ReviewForm review={data.review} feedback={false} saved={reload} /> : !reviewSubmitted && !adminReadOnly ?
                <div className="evaluation-waiting"><Clock3 /><h2>Değerlendirici formu dolduruyor</h2><p>Sonuç gönderildiğinde puan ve açıklama burada görünecek.</p></div> : <>
                  {revealScores ? <details className="evaluation-checklist-details">
                    <summary><span>Evaluation kontrol listesi</span><b>{checkedCriteria}/{data.review.rubric.criteria.length} · {data.review.score ?? '—'}/100</b><ChevronDown /></summary>
                    <div className="evaluation-readonly-checks">{data.review.rubric.criteria.map((criterion) => <EvaluationCriterionRow key={criterion.id} criterion={criterion} checked={Boolean(data.review.answers?.[criterion.id])} />)}</div>
                  </details> : <div className="evaluation-waiting compact"><Clock3 /><h2>Not henüz açıklanmadı</h2><p>Proje sahibi de görüşme mesajını gönderdikten sonra bütün notlar görünecek.</p></div>}
                </>}
            </section>

            {adminReadOnly ? <details className="evaluation-admin-archive"><summary><LockKeyhole /> Teslim anındaki kod arşivini aç <ChevronDown /></summary><SubmissionArchive id={data.session.evaluationId} admin /></details> : null}
          </article>
        </div>
      </section>;
  if (embedded) return <>{confirmationDialog}{content}</>;
  return <AppShell>
    {confirmationDialog}
    <main className="evaluation-session-page">
      <Link className="profile-back" href="/evaluations"><ArrowLeft /> Değerlendirmelere dön</Link>
      {content}
    </main>
  </AppShell>;
}
