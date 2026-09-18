'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, CheckCheck, ChevronDown, Clock3, X } from 'lucide-react';
import { ApiError, requestJson } from '@/lib/client-api';
import { evaluationLabel } from '@/lib/evaluation-label';
import type { Mark, ProjectData } from '@/lib/profile-types';
import { SubmissionArchive } from '@/components/submission-archive';

function date(value: string) {
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value));
}

function score(mark: Mark) {
  return mark.combinedScore ?? mark.score;
}

export function ProjectHistoryPanel({
  username,
  scope,
  projectId,
  refreshToken,
  pendingEvaluationId,
  showPendingAutomatedScore = false,
}: {
  username: string;
  scope: string;
  projectId: string;
  refreshToken: string;
  pendingEvaluationId?: string;
  showPendingAutomatedScore?: boolean;
}) {
  const [data, setData] = useState<ProjectData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    requestJson<ProjectData>(
      `/api/profiles/${encodeURIComponent(username)}/projects/${encodeURIComponent(scope)}/${encodeURIComponent(projectId)}`,
      { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) },
    ).then((result) => {
      if (!active) return;
      setData(result);
      setError('');
    }).catch((reason: unknown) => {
      if (!active) return;
      setError(reason instanceof ApiError ? reason.message : 'Değerlendirme geçmişi alınamadı.');
    });
    return () => { active = false; controller.abort(); };
  }, [projectId, refreshToken, scope, username]);

  useEffect(() => {
    if (!data || !window.location.hash.startsWith('#attempt-')) return;
    const target = document.querySelector(window.location.hash);
    if (target instanceof HTMLDetailsElement) {
      target.open = true;
      requestAnimationFrame(() => target.scrollIntoView({ block: 'center' }));
    }
  }, [data]);

  const marks = [...(data?.marks ?? [])].sort(
    (left, right) => Number(right.effective) - Number(left.effective),
  );
  return (
    <section className="embedded-project-history" aria-live="polite">
      <header>
        <span>
          <small>EVALUATIONS</small>
          <strong>Denemeler ve değerlendirmeler</strong>
        </span>
        <b>{marks.length.toString().padStart(2, '0')}</b>
      </header>
      {error ? <p className="embedded-history-state error" role="alert">{error}</p> : null}
      {!data && !error ? <p className="embedded-history-state"><Clock3 /> Geçmiş yükleniyor</p> : null}
      {data && !marks.length ? <p className="embedded-history-state"><Clock3 /> Henüz bir deneme yok.</p> : null}
      {marks.map((mark) => {
        const pending = mark.evaluationPending || mark.id === pendingEvaluationId;
        const learningReview = pending && mark.outcome === 'revision';
        const bonus = (score(mark) ?? 0) > 100;
        const withdrawn = mark.reviewer === 'Öğrenci' &&
          mark.summary === 'Proje kaydı öğrenci tarafından bırakıldı.';
        const reviews = data?.reviews.filter((review) => review.evaluation_id === mark.id) ?? [];
        const failed = mark.details?.results.filter((result) => result.status === 'failed') ?? [];
        const canViewArchive = data?.viewerRole === 'owner';
        return (
          <details className="embedded-attempt" id={`attempt-${mark.id}`} key={mark.id}>
            <summary>
              <span>
                <strong>Deneme {mark.attemptNumber}</strong>
                <small>{date(mark.created_at)}{mark.effective && !pending ? ' · Geçerli not' : ''}</small>
              </span>
              <span className={pending ? 'waiting' : mark.outcome === 'passed' ? bonus ? 'passed bonus' : 'passed' : 'revision'}>
                {pending ? <Clock3 /> : mark.outcome === 'passed' ? bonus ? <CheckCheck /> : <Check /> : <X />}
                <b>{pending ? learningReview ? 'Öğrenme değerlendirmesi' : 'Değerlendirme bekleniyor' : evaluationLabel(mark.outcome, mark.details)}</b>
                {pending && (showPendingAutomatedScore || learningReview) && mark.score !== null ? (
                  <strong>Otomatik {mark.score}/100</strong>
                ) : !pending && score(mark) !== null ? (
                  <strong>{score(mark)}/100</strong>
                ) : null}
              </span>
              <ChevronDown aria-hidden="true" />
            </summary>
            <div className="embedded-attempt-body">
              <p>
                {withdrawn
                  ? 'Bu proje öğrenci tarafından bırakıldı.'
                  : pending && learningReview
                  ? 'Otomatik geçiş koşulu sağlanmadı. Bu görüşme geri bildirim içindir ve projeyi başarılı duruma getiremez.'
                  : pending && !showPendingAutomatedScore
                  ? 'Otomatik test tamamlandı. Nihai sonuç için değerlendirici ve proje sahibinin mesajları bekleniyor.'
                  : mark.summary}
              </p>
              {mark.moderationAction ? (
                <p className="embedded-moderation">
                  <strong>{mark.moderationAction === 'cheating' ? 'CHEATING · −53' : 'GEÇERSİZ · 0'}</strong>
                  <span>{mark.moderationReason}</span>
                </p>
              ) : null}
              {mark.hasArchive && canViewArchive ? <SubmissionArchive id={mark.id} admin /> : null}
              {failed.length ? (
                <details className="automatic-details">
                  <summary>Başarısız otomatik testler · {failed.length}</summary>
                  {failed.map((result) => <p key={result.id}><strong>{result.id}</strong> · {result.message}</p>)}
                </details>
              ) : null}
              {!withdrawn ? <div className="embedded-peer-list">
                <strong>Akran değerlendirmesi</strong>
                {!reviews.length ? <span>Henüz değerlendirme yok.</span> : null}
                {reviews.map((review) => {
                  const conversationCompleted = Boolean(review.feedback_at || review.decisionFinalized);
                  const canSeeScore = data?.viewerRole === 'owner' || conversationCompleted;
                  const awaitingOwnerReply = Boolean(
                    review.status === 'completed' && !conversationCompleted && data &&
                    data.viewerId === data.profile.id,
                  );
                  const awaitingReviewer = Boolean(
                    review.status === 'pending' && data && review.reviewer_id === data.viewerId,
                  );
                  const canOpenSession = Boolean(review.sessionId && (awaitingOwnerReply || awaitingReviewer));
                  return <article key={review.id}>
                    <span>
                      <b>{review.reviewerName}</b>
                      <small>@{review.reviewerUsername}</small>
                    </span>
                    <strong>{review.status !== 'completed'
                      ? 'Değerlendirici bekleniyor'
                      : !canSeeScore
                        ? 'Proje sahibinin mesajı bekleniyor'
                        : `${review.score ?? '—'}/100`}</strong>
                    {review.reviewer_comment ? <p>{review.reviewer_comment}</p> : null}
                    {review.feedback_at ? (
                      <div className="embedded-owner-comment">
                        <span>
                          <b>{data?.profile.displayName ?? 'Proje sahibi'}</b>
                          <small>@{data?.profile.username} · proje sahibi</small>
                          {review.feedback_rating !== null ? <strong>{review.feedback_rating}/5</strong> : null}
                        </span>
                        <p>{review.student_comment || 'Proje sahibi açıklama bırakmadı.'}</p>
                      </div>
                    ) : review.decisionFinalized ? (
                      <div className="embedded-owner-comment legacy">
                        <span>
                          <b>{data?.profile.displayName ?? 'Proje sahibi'}</b>
                          <small>@{data?.profile.username} · proje sahibi</small>
                        </span>
                        <p>Bu değerlendirme, proje sahibi açıklamasının zorunlu olmadığı önceki sistemde tamamlandı.</p>
                      </div>
                    ) : null}
                    {canOpenSession ? <Link href={`${data && data.viewerId === data.profile.id ? `/projects/${scope}/${encodeURIComponent(projectId)}` : `/profiles/${encodeURIComponent(username)}/projects/${scope}/${encodeURIComponent(projectId)}`}?evaluation=${encodeURIComponent(review.sessionId!)}#evaluation-${encodeURIComponent(review.sessionId!)}`}>{awaitingOwnerReply ? 'Mesajını yaz ve değerlendirmeyi tamamla' : 'Değerlendirmeyi tamamla'}</Link> : null}
                  </article>;
                })}
              </div> : null}
            </div>
          </details>
        );
      })}
    </section>
  );
}
