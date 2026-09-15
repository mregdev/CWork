'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, Clock3, X } from 'lucide-react';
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
        const pending = mark.id === pendingEvaluationId;
        const reviews = data?.reviews.filter((review) => review.evaluation_id === mark.id) ?? [];
        const failed = mark.details?.results.filter((result) => result.status === 'failed') ?? [];
        const canViewArchive = Boolean(
          data &&
          (data.viewerRole === 'owner' ||
            data.viewerId === data.profile.id ||
            reviews.some((review) => review.reviewer_id === data.viewerId)),
        );
        return (
          <details className="embedded-attempt" id={`attempt-${mark.id}`} key={mark.id}>
            <summary>
              <span>
                <strong>Deneme {mark.attemptNumber}</strong>
                <small>{date(mark.created_at)}{mark.effective && !pending ? ' · Geçerli not' : ''}</small>
              </span>
              <span className={pending ? 'waiting' : mark.outcome === 'passed' ? 'passed' : 'revision'}>
                {pending ? <Clock3 /> : mark.outcome === 'passed' ? <Check /> : <X />}
                <b>{pending ? 'Değerlendirme bekleniyor' : evaluationLabel(mark.outcome, mark.details)}</b>
                {pending && showPendingAutomatedScore && mark.score !== null ? (
                  <strong>Otomatik {mark.score}/100</strong>
                ) : !pending && score(mark) !== null ? (
                  <strong>{score(mark)}/100</strong>
                ) : null}
              </span>
              <ChevronDown aria-hidden="true" />
            </summary>
            <div className="embedded-attempt-body">
              <p>
                {pending && !showPendingAutomatedScore
                  ? 'Otomatik test tamamlandı. Nihai sonuç için akran değerlendirmesi bekleniyor.'
                  : mark.summary}
              </p>
              {mark.moderationAction ? (
                <p className="embedded-moderation">
                  <strong>{mark.moderationAction === 'cheating' ? 'CHEATING · −53' : 'GEÇERSİZ · 0'}</strong>
                  <span>{mark.moderationReason}</span>
                </p>
              ) : null}
              {mark.hasArchive && canViewArchive ? <SubmissionArchive id={mark.id} admin={data?.viewerRole === 'owner' && data.viewerId !== data.profile.id} /> : null}
              {failed.length ? (
                <details className="automatic-details">
                  <summary>Başarısız otomatik testler · {failed.length}</summary>
                  {failed.map((result) => <p key={result.id}><strong>{result.id}</strong> · {result.message}</p>)}
                </details>
              ) : null}
              <div className="embedded-peer-list">
                <strong>Akran değerlendirmesi</strong>
                {!reviews.length ? <span>Henüz değerlendirme yok.</span> : null}
                {reviews.map((review) => (
                  <article key={review.id}>
                    <span>
                      <b>{review.reviewerName}</b>
                      <small>@{review.reviewerUsername}</small>
                    </span>
                    <strong>{review.status === 'completed' ? `${review.score ?? '—'}/100` : 'Bekliyor'}</strong>
                    {review.reviewer_comment ? <p>{review.reviewer_comment}</p> : null}
                    {review.sessionId && review.status === 'pending' &&
                    (review.reviewer_id === data?.viewerId || data?.viewerRole === 'owner') ? (
                      <Link href={`/evaluations/${encodeURIComponent(review.sessionId)}`}>Değerlendirme oturumunu aç</Link>
                    ) : null}
                  </article>
                ))}
              </div>
            </div>
          </details>
        );
      })}
    </section>
  );
}
