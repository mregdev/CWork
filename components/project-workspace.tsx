'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clock3,
  GitBranch,
  Lock,
  Star,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { ProjectHistoryPanel } from '@/components/project-history-panel';
import {
  EvaluationSessionScreen,
  type EvaluationSessionSummary,
} from '@/components/evaluation-session-screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, requestJson } from '@/lib/client-api';
import { useConfirmationDialog } from '@/components/confirmation-dialog';
import type { PiscineModule, ProgressStatus } from '@/lib/curriculum-data';
import type {
  AutomatedEvaluationResult,
} from '@/lib/evaluator-types';
import type { Experience } from '@/lib/experience';
import type { Enrollment, EvaluationRequestSummary, ProjectData, ProjectRetryCooldown } from '@/lib/profile-types';
import { gradingPolicy } from '@/lib/grading-policy';
import { minimumPassingExercises } from '@/lib/grading-policy-data.mjs';
import type { EffectiveProjectGrade } from '@/lib/server/effective-grades';

type SessionUser = {
  id: string;
  username: string;
  displayName: string;
  role: 'owner' | 'staff' | 'member';
};
type Evaluation = {
  id: string;
  scope: 'piscine' | 'cursus';
  item_id: string;
  score: number | null;
  outcome: 'passed' | 'revision';
  details: AutomatedEvaluationResult | null;
  combinedScore: number | null;
  created_at: string;
  effective: boolean;
  evaluationPending: boolean;
};
type ProjectProgress = {
  piscineReadOnly: boolean;
  retryCooldowns: ProjectRetryCooldown[];
  enrollments: Enrollment[];
  evaluationRequests: EvaluationRequestSummary[];
  piscineModules: PiscineModule[];
  evaluations: Evaluation[];
  effectiveGrades: EffectiveProjectGrade[];
  stats: { experience: Experience };
};

function deadlineLabel(value: string) {
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value));
}

function retryWaitLabel(totalSeconds: number) {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes
    ? `${minutes} dk ${remainder.toString().padStart(2, '0')} sn`
    : `${remainder} sn`;
}

const stateLabels: Record<ProgressStatus, string> = {
  locked: 'Kilitli',
  queued: 'Sırada',
  active: 'Çalışılıyor',
  revision: 'Tekrar dene',
  passed: 'Geçti',
};

export function ProjectWorkspace({
  scope,
  projectId,
  profileUsername,
  evaluationId,
}: {
  scope: string;
  projectId: string;
  profileUsername?: string;
  evaluationId?: string;
}) {
  const router = useRouter();
  const { confirm, confirmationDialog } = useConfirmationDialog();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [data, setData] = useState<ProjectProgress | null>(null);
  const [viewedProject, setViewedProject] = useState<ProjectData | null>(null);
  const [repositoryUrl, setRepositoryUrl] = useState('');
  const [result, setResult] = useState<AutomatedEvaluationResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [evaluationSummary, setEvaluationSummary] = useState<EvaluationSessionSummary | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(20_000),
    ]);
    Promise.all([
      requestJson<{ user: SessionUser | null }>('/api/auth/me', { signal }),
      requestJson<ProjectProgress>('/api/progress', { signal }),
    ])
      .then(async ([auth, progress]) => {
        if (!active) return;
        if (!auth.user) {
          router.replace('/login');
          return;
        }
        const viewingAnother = Boolean(
          profileUsername &&
          profileUsername.toLowerCase() !== auth.user.username.toLowerCase(),
        );
        const remote = viewingAnother
          ? await requestJson<ProjectData>(
              `/api/profiles/${encodeURIComponent(profileUsername!)}/projects/${encodeURIComponent(scope)}/${encodeURIComponent(projectId)}`,
              { signal },
            )
          : null;
        if (!active) return;
        setUser(auth.user);
        setData(progress);
        setViewedProject(remote);
        setError('');
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof ApiError && reason.status === 401)
          router.replace('/login');
        else
          setError(
            reason instanceof Error
              ? reason.message
              : 'Proje bilgileri alınamadı.',
          );
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [profileUsername, projectId, reloadKey, router, scope]);

  const viewingAnother = Boolean(
    profileUsername &&
    user &&
    profileUsername.toLowerCase() !== user.username.toLowerCase(),
  );

  const project = useMemo(
    () => data?.piscineModules.find((item) => item.id === projectId) ?? null,
    [data, projectId],
  );
  const ownEnrollment = data?.enrollments.find(
    (item) => item.scope === 'piscine' && item.item_id === projectId,
  );
  const enrollment = viewingAnother
    ? viewedProject?.enrollment ?? undefined
    : ownEnrollment;
  const ownAttempts = data?.evaluations.filter(
    (item) => item.scope === 'piscine' && item.item_id === projectId,
  ) ?? [];
  const viewedAttempts = viewedProject?.marks ?? [];
  const attempts = viewingAnother ? viewedAttempts : ownAttempts;
  const chronologicalLatest = attempts[0];
  const effectiveAttempt = attempts.find((item) => item.effective);
  const effectiveGrade = data?.effectiveGrades.find(
    (item) => item.scope === 'piscine' && item.itemId === projectId,
  );
  const enrolledAttempt = enrollment
    ? attempts.find((item) => item.created_at >= enrollment.created_at)
    : undefined;
  const latest = enrollment
    ? enrolledAttempt
    : (effectiveAttempt ?? chronologicalLatest);
  const evaluationRequest = latest
    ? (viewingAnother
        ? viewedProject?.evaluationRequests
        : data?.evaluationRequests
      )?.find((item) => item.evaluationId === latest.id) ?? null
    : null;
  const projectEvaluationRequests = viewingAnother
    ? viewedProject?.evaluationRequests ?? []
    : data?.evaluationRequests.filter(
        (item) => item.scope === 'piscine' && item.itemId === projectId,
      ) ?? [];
  const displayedEvaluationRequest = evaluationId
    ? projectEvaluationRequests.find((item) => item.id === evaluationId) ?? evaluationRequest
    : evaluationRequest;
  const embeddedEvaluationId = displayedEvaluationRequest &&
    ['claimed', 'completed'].includes(displayedEvaluationRequest.status)
    ? displayedEvaluationRequest.id
    : null;
  const historyRefreshToken = viewingAnother && viewedProject
    ? [
        ...viewedProject.marks.map((item) => `${item.id}:${item.outcome}:${item.combinedScore ?? ''}`),
        ...viewedProject.reviews.map((item) => `${item.id}:${item.status}:${item.score ?? ''}`),
        ...viewedProject.evaluationRequests.map((item) => `${item.id}:${item.status}:${item.reviewStatus ?? ''}:${item.feedbackAt ?? ''}`),
      ].join('|')
    : data
    ? [
        ...data.evaluations
          .filter((item) => item.scope === 'piscine' && item.item_id === projectId)
          .map((item) => `${item.id}:${item.outcome}:${item.combinedScore ?? ''}`),
        ...data.evaluationRequests
          .filter((item) => item.scope === 'piscine' && item.itemId === projectId)
          .map((item) => `${item.id}:${item.status}:${item.reviewStatus ?? ''}:${item.feedbackAt ?? ''}`),
      ].join('|')
    : '';
  const policy = gradingPolicy(projectId);
  const passScore = policy.passScore;
  const minimumExercises = minimumPassingExercises(projectId, passScore);
  const requiredExerciseLabels = policy.requiredExercises.map((id: string) => {
    const exercise = project?.exercises.find((item) => item.id === id);
    return exercise ? `${id} · ${exercise.title}` : id;
  });
  const awaitingPeer = Boolean(
    latest?.evaluationPending ||
    (enrollment?.submitted && latest && evaluationRequest?.status !== 'completed'),
  );
  const rawScore = result?.score ?? latest?.combinedScore ?? latest?.score ?? effectiveGrade?.score ?? null;
  const score = enrollment && !enrollment.submitted
    ? null
    : awaitingPeer
      ? null
      : rawScore;
  const bonusScore = score !== null && score > 100;
  const adminAutomatedScore = awaitingPeer && viewingAnother && user?.role === 'owner'
    ? latest?.score ?? null
    : null;
  const outcome = enrollment && !enrollment.submitted
    ? 'waiting'
    : awaitingPeer
    ? 'waiting'
    : result?.outcome ??
      latest?.outcome ?? effectiveGrade?.outcome ??
      (viewingAnother
        ? 'waiting'
        : project?.status === 'passed'
        ? 'passed'
        : project?.status === 'revision'
          ? 'revision'
          : 'waiting');
  const displayStatus: ProgressStatus = viewingAnother
    ? awaitingPeer
      ? 'active'
      : latest?.outcome ?? (enrollment ? 'active' : 'locked')
    : enrollment
      ? 'active'
      : project?.status ?? 'locked';
  const enrollmentLocked = !['active', 'revision', 'passed'].includes(
    project?.status ?? 'locked',
  );
  const retryCooldown = data?.retryCooldowns.find(
    (item) => item.scope === 'piscine' && item.itemId === projectId,
  );
  const retryAvailableAt = retryCooldown ? Date.parse(retryCooldown.availableAt) : 0;
  const retryRemainingSeconds = Number.isFinite(retryAvailableAt)
    ? Math.max(0, Math.ceil((retryAvailableAt - clockNow) / 1000))
    : 0;
  const pausedDeadlineRemaining = enrollment?.deadline_at && enrollment.evaluation_paused_at
    ? Math.max(0, Date.parse(enrollment.deadline_at) - Date.parse(enrollment.evaluation_paused_at))
    : null;
  useEffect(() => {
    if (!retryRemainingSeconds) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryRemainingSeconds]);
  const refreshWorkspace = useCallback(
    () => setReloadKey((value) => value + 1),
    [],
  );
  const updateEvaluationSummary = useCallback(
    (summary: EvaluationSessionSummary | null) => setEvaluationSummary(summary),
    [],
  );
  useEffect(() => {
    if (!embeddedEvaluationId) setEvaluationSummary(null);
  }, [embeddedEvaluationId]);
  const projectCompleted = outcome === 'passed' && !enrollment && !awaitingPeer;

  async function enroll() {
    if (viewingAnother || !project || busy || enrollment || enrollmentLocked || retryRemainingSeconds > 0) return;
    const retrying = project.status === 'passed' || project.status === 'revision' || outcome === 'revision';
    if (retrying && !await confirm({
      title: 'Projeye yeniden kayıt olunsun mu?',
      description: `${project.title} için yeni bir deneme başlatılacak. Önceki başarılı notun daha düşük sonuçta korunur.`,
    })) return;
    setBusy(true);
    setError('');
    try {
      await requestJson('/api/enrollments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'piscine', projectId: project.id }),
      });
      setData(await requestJson<ProjectProgress>('/api/progress'));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Projeye kayıt olunamadı.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (viewingAnother || !project || busy || !enrollment || evaluationRequest?.status === 'claimed') return;
    if (!await confirm({
      title: 'Projeden çıkılsın mı?',
      description: `${project.title} projesi bırakılacak. Bu işlem başarısız deneme olarak kaydedilir ve tekrar sayısını artırır.`,
      confirmLabel: 'Evet, projeden çık',
      destructive: true,
    })) return;
    setBusy(true);
    setError('');
    try {
      await requestJson('/api/enrollments', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'piscine', projectId: project.id }),
      });
      setRepositoryUrl('');
      setResult(null);
      setData(await requestJson<ProjectProgress>('/api/progress'));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Projeden çıkılamadı.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (viewingAnother || !project || busy || !repositoryUrl.trim()) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const evaluation = await requestJson<AutomatedEvaluationResult>(
        '/api/evaluate/github',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            module: project.id,
            repositoryUrl: repositoryUrl.trim(),
          }),
          signal: AbortSignal.timeout(270_000),
        },
      );
      // A passed automated test is only provisional. Keep the learner-facing
      // grade hidden until the required peer evaluation is completed.
      setResult(evaluation.outcome === 'passed' ? null : evaluation);
      try {
        setData(await requestJson<ProjectProgress>('/api/progress'));
      } catch {
        setError(
          'Sonuç kaydedildi; güncel ilerlemeyi görmek için sayfayı yenile.',
        );
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Değerlendirme tamamlanamadı.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function openEvaluation() {
    if (viewingAnother || !latest || busy) return;
    setBusy(true);
    setError('');
    try {
      await requestJson('/api/evaluation-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ evaluationId: latest.id }),
      });
      setData(await requestJson<ProjectProgress>('/api/progress'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Değerlendirme çağrısı açılamadı.');
    } finally {
      setBusy(false);
    }
  }

  if (scope !== 'piscine')
    return (
      <AppShell>
        <div className="project-workspace-empty">
          <h1>Bu proje için teslim ekranı henüz hazır değil.</h1>
          <Link href="/cursus">Ana eğitime dön</Link>
        </div>
      </AppShell>
    );
  if (!user || !data || (viewingAnother && !viewedProject))
    return (
      <main className="auth-loading" aria-live="polite">
        <span className="mini-logo"><Image className="site-mark" src="/53.png" alt="53" width={269} height={152} /></span>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <Button onClick={() => setReloadKey((value) => value + 1)}>
              Tekrar bağlan
            </Button>
          </>
        ) : (
          <>
            <Spinner />
            <p>Proje hazırlanıyor</p>
          </>
        )}
      </main>
    );
  if (!project)
    return (
      <AppShell user={user}>
        <div className="project-workspace-empty">
          <h1>Proje bulunamadı.</h1>
          <Link href="/piscine">Havuza dön</Link>
        </div>
      </AppShell>
    );
  const canSubmit =
    !viewingAnother &&
    !data.piscineReadOnly &&
    Boolean(enrollment) &&
    !enrollment?.submitted &&
    project.automated &&
    ['active', 'revision', 'passed'].includes(project.status);
  return (
    <AppShell user={user} busy={busy}>
      {confirmationDialog}
      <div className="project-workspace">
        <Link
          className="project-workspace-back"
          href={viewingAnother ? `/profiles/${encodeURIComponent(viewedProject!.profile.username)}` : '/projects'}
        >
          <ArrowLeft /> {viewingAnother ? `${viewedProject!.profile.displayName} profiline dön` : 'Projelere dön'}
        </Link>
        <div className="project-console">
          <aside className={`project-score-card ${outcome} ${bonusScore ? 'bonus' : ''} ${enrollment ? 'enrolled' : 'not-enrolled'}`}>
            <div className={`project-result-summary ${enrollmentLocked && !viewingAnother && !enrollment ? 'locked' : outcome} ${bonusScore ? 'bonus' : ''}`}>
              <span>
                {enrollmentLocked && !viewingAnother && !enrollment ? (
                  <Lock />
                ) : outcome === 'passed' ? (
                  <>{bonusScore ? <Star className="project-bonus-star" /> : <Check />}</>
                ) : outcome === 'revision' ? (
                  <X />
                ) : (
                  <Clock3 />
                )}
                {enrollmentLocked && !viewingAnother && !enrollment
                  ? 'LOCKED'
                  : outcome === 'waiting'
                  ? viewingAnother
                    ? enrollment
                      ? 'BEKLENİYOR'
                      : 'KAYIT YOK'
                    : enrollment
                      ? 'BEKLENİYOR'
                      : 'AVAILABLE'
                  : outcome === 'passed'
                    ? bonusScore ? 'BONUS SUCCESS' : 'SUCCESS'
                    : 'FAILED'}
              </span>
              {score !== null ? (
                <strong>
                  {score}
                  <small>/100</small>
                </strong>
              ) : null}
              <p>
                {enrollmentLocked && !viewingAnother && !enrollment
                  ? 'Önceki proje koşulu tamamlanmadı'
                  : awaitingPeer
                  ? 'Değerlendirme bekleniyor'
                  : <>
                      Geçme notu {passScore}
                      {enrollment && minimumExercises !== null ? (
                        <>
                          {' · '}En az {minimumExercises}/{project.total} egzersiz
                          <span className="project-pass-hint" title="Bu, otomatik test eşiğidir. Nihai sonuçta akran değerlendirmesi ve zorunlu kurallar da geçerlidir.">
                            ex00–ex{String(minimumExercises - 1).padStart(2, '0')} sırayla başarılı olmalı.
                          </span>
                          {requiredExerciseLabels.length ? (
                            <span className="project-required-hint">
                              Zorunlu kazanım: {requiredExerciseLabels.join(', ')}
                            </span>
                          ) : null}
                          {policy.maxScore > 100 ? (
                            <span className="project-bonus-hint">
                              <Star /> Bonus egzersizi tamamlayanlar 125/100&apos;e kadar çıkabilir.
                            </span>
                          ) : null}
                        </>
                      ) : null}
                    </>}
              </p>
            </div>
            <p className="project-effort">Bireysel · about {project.durationDays ?? 3} days · {project.xp ?? 0} XP</p>
            {project.subjectUrl ? (
              <a href={project.subjectUrl} target="_blank" rel="noreferrer">
                subject.pdf <ChevronRight />
              </a>
            ) : null}
            {!viewingAnother && !enrollment ? (
              <Button
                className="project-enroll-action"
                disabled={busy || enrollmentLocked || data.piscineReadOnly || retryRemainingSeconds > 0}
                onClick={enroll}
              >
                {busy ? <Spinner /> : null}
                {data.piscineReadOnly
                  ? <><Lock /> Havuz süresi doldu</>
                  : enrollmentLocked
                  ? <><Lock /> Kayıt kilitli</>
                  : retryRemainingSeconds > 0
                  ? <><Clock3 /> {retryWaitLabel(retryRemainingSeconds)} kaldı</>
                  : project.status === 'passed' || outcome === 'revision'
                  ? 'Tekrar dene'
                  : 'Projeye kayıt ol'}
              </Button>
            ) : null}
            {!viewingAnother && !enrollment && retryRemainingSeconds > 0 ? (
              <p className="project-retry-cooldown" role="status">
                <Clock3 />
                <span><strong>Yeniden kayıt beklemede.</strong> Başarısız deneme veya projeden çıkıştan sonra 15 dakika beklemelisin.</span>
              </p>
            ) : null}
            {!viewingAnother && enrollment ? (
              <Button
                className="project-withdraw-action"
                disabled={busy || data.piscineReadOnly || evaluationRequest?.status === 'claimed'}
                onClick={withdraw}
              >
                {busy ? <Spinner /> : null}
                {evaluationRequest?.status === 'claimed' ? 'Değerlendirme sürüyor' : 'Projeden çık'}
              </Button>
            ) : null}
            {evaluationSummary?.completed ? (
              <dl className="project-evaluation-metrics">
                <div><dt>SİSTEM PUANI</dt><dd>{evaluationSummary.automatedScore ?? '—'}/100</dd></div>
                <div><dt>AKRAN PUANI</dt><dd>{evaluationSummary.peerScore ?? '—'}/100</dd></div>
                <div className={`final-result ${evaluationSummary.finalOutcome ?? 'waiting'} ${(evaluationSummary.finalScore ?? 0) > 100 ? 'bonus' : ''}`}><dt>NİHAİ SONUÇ</dt><dd>{(evaluationSummary.finalScore ?? 0) > 100 ? <Star /> : null}{evaluationSummary.finalScore ?? '—'}/100</dd></div>
                <div><dt>KONTROL</dt><dd>{evaluationSummary.checkedCriteria}/{evaluationSummary.totalCriteria}</dd></div>
              </dl>
            ) : null}
            {error ? (
              <small className="project-enroll-error" role="alert">
                {error}
              </small>
            ) : null}
          </aside>

          <section className="project-console-main">
            <header>
              <div>
                <span className="section-kicker">PISCINE / PROJECT</span>
                <h1>{project.title}</h1>
                <p>{project.summary}</p>
              </div>
              {enrollment ? <Badge
                className={`status-badge status-${displayStatus}`}
                variant="outline"
              >
                {viewingAnother && awaitingPeer ? 'Değerlendirme bekliyor' : stateLabels[displayStatus]}
              </Badge> : null}
            </header>
            {projectCompleted ? <div className={`project-completed-status ${bonusScore ? 'bonus' : ''}`}>{bonusScore ? <Star /> : <Check />} {bonusScore ? 'Bu proje bonusla tamamlandı.' : 'Bu proje tamamlandı.'}</div> : null}
            {!viewingAnother && data.piscineReadOnly ? (
              <div className="piscine-readonly-notice">
                <Clock3 />
                <span><strong>Havuz süren tamamlandı.</strong> Projeleri ve geçmişini inceleyebilirsin; yeni kayıt, teslim veya değerlendirme işlemi yapamazsın.</span>
              </div>
            ) : null}
            <div className="project-private-strip">
              <strong>@{viewingAnother ? viewedProject!.profile.username : user.username}</strong>
              <span>
                {viewingAnother
                  ? `${viewedProject!.profile.displayName} kullanıcısının salt okunur proje görünümü.`
                  : enrollment
                  ? 'Bu teslim ve kaynak arşivi yalnızca hesabına aittir.'
                  : enrollmentLocked
                  ? 'Projeyi ve subject dosyasını inceleyebilirsin; kayıt için önceki koşulları tamamlamalısın.'
                  : 'Projeyi inceleyebilir, hazır olduğunda sol taraftan kayıt olabilirsin.'}
              </span>
              <b>
                {viewingAnother
                  ? awaitingPeer
                    ? 'Değerlendirme bekliyor'
                    : outcome === 'passed'
                      ? 'Tamamlandı'
                      : outcome === 'revision'
                        ? 'Başarısız'
                        : enrollment
                          ? 'Kayıtlı'
                          : 'Kayıt yok'
                  : enrollment
                    ? awaitingPeer
                      ? 'Değerlendirme bekleniyor'
                      : enrollment.submitted
                      ? 'Teslim edildi'
                      : 'Kayıtlı · Bekliyor'
                    : project.status === 'passed'
                      ? 'Tamamlandı'
                      : enrollmentLocked
                      ? 'Kayıt kilitli'
                      : !enrollment
                    ? 'Kayıt bekliyor'
                    : 'Kayıt bekliyor'}
              </b>
            </div>
            {adminAutomatedScore !== null ? (
              <div className="admin-automated-result">
                <span>YÖNETİCİ / TEST MOTORU</span>
                <strong>{adminAutomatedScore}/100</strong>
                <p>Bu otomatik test sonucudur; nihai proje notu değildir.</p>
              </div>
            ) : null}
            {enrollment?.deadline_at ? <p className={`project-deadline${enrollment.evaluation_paused_at ? ' paused' : ''}`}>
              {enrollment.evaluation_paused_at && pausedDeadlineRemaining !== null
                ? <>Değerlendirme sırasında proje süresi durduruldu · {Math.ceil(pausedDeadlineRemaining / 3600000)} saat saklandı</>
                : <>Son teslim: {deadlineLabel(enrollment.deadline_at)} · yaklaşık 3 gün</>}
            </p> : null}
            {embeddedEvaluationId ? (
              <EvaluationSessionScreen
                id={embeddedEvaluationId}
                embedded
                onUpdated={refreshWorkspace}
                onSummary={updateEvaluationSummary}
              />
            ) : null}
            {viewingAnother ? (
              <div className="project-readonly-panel">
                <span className="section-kicker">READ ONLY</span>
                <strong>Öğrencinin proje kaydı ve değerlendirme geçmişi</strong>
                <p>Bu görünümden kayıt, teslim, retry veya değerlendirme işlemi yapılamaz.</p>
              </div>
            ) : projectCompleted ? null : (
            <div className={`project-submit-panel ${!canSubmit ? 'disabled' : ''}`}>
              <div>
                <span className="section-kicker">PROJECT SUBMISSION</span>
                <h2>{project.id} GitHub deposunu teslim et</h2>
                <p>
                  Public GitHub deponu gönder. Sistem son commit&apos;i sabitler,
                  subject dışı dosyaları eler ve projeyi sunucuda test eder.
                </p>
              </div>
              {project.status === 'locked' || project.status === 'queued' ? (
                <p className="project-submit-notice">
                  Önceki C modülü tamamlandığında teslim açılır.
                </p>
              ) : !project.automated ? (
                <p className="project-submit-notice">
                  Otomatik test motoru hazırlanıyor.
                </p>
              ) : !enrollment ? (
                <p className="project-submit-notice">
                  Teslim alanını açmak için önce projeye kayıt ol.
                </p>
              ) : enrollment.submitted ? (
                <div className="project-submit-actions project-evaluation-open">
                  {!evaluationRequest ? (
                    <Button disabled={busy || !latest || data.piscineReadOnly} onClick={openEvaluation}>
                      {busy ? <Spinner /> : <Clock3 />}
                      Değerlendirmeye aç
                    </Button>
                  ) : evaluationRequest.status === 'open' ? (
                    <p className="project-submit-notice">Değerlendirme çağrısı açık · başka bir öğrencinin üstlenmesi bekleniyor.</p>
                  ) : evaluationRequest.status === 'claimed' ? (
                    <div className="project-submit-notice">
                      <p>{evaluationRequest.reviewStatus === 'completed' && !evaluationRequest.feedbackAt
                        ? `${evaluationRequest.reviewerName} değerlendirmeyi gönderdi. Şimdi kendi görüşme mesajını yazmalısın.`
                        : `${evaluationRequest.reviewerName} değerlendirmeyi üstlendi.`}</p>
                      <a className="evaluation-project-link" href={`#evaluation-${encodeURIComponent(evaluationRequest.id)}`}>
                        {evaluationRequest.reviewStatus === 'completed' && !evaluationRequest.feedbackAt ? 'Yukarıdan mesajını yaz' : 'Yukarıdaki değerlendirme aşamasına git'} <ChevronRight />
                      </a>
                    </div>
                  ) : evaluationRequest.status === 'cancelled' ? (
                    <div className="project-submit-notice cancelled">
                      <p>Önceki değerlendirme iptal edildi. Projen hazır; yeni bir değerlendirme çağrısı açmalısın.</p>
                      <Button disabled={busy || !latest || data.piscineReadOnly} onClick={openEvaluation}>
                        {busy ? <Spinner /> : <Clock3 />} Yeniden değerlendirmeye aç
                      </Button>
                    </div>
                  ) : (
                    <p className="project-submit-notice passed"><Check /> Değerlendirme tamamlandı.</p>
                  )}
                </div>
              ) : (
                <div className="project-submit-actions github-submission-actions">
                  <label htmlFor="github-repository-url">
                    <GitBranch />
                    <span>Public GitHub deposu</span>
                  </label>
                  <input
                    id="github-repository-url"
                    type="url"
                    inputMode="url"
                    autoComplete="url"
                    disabled={busy || data.piscineReadOnly}
                    placeholder={`https://github.com/kullanici/${project.id}`}
                    value={repositoryUrl}
                    onChange={(event) => setRepositoryUrl(event.target.value)}
                  />
                  <small>Depo adı <b>{project.id}</b> olmalı. README ve Git dosyaları nota dahil edilmez.</small>
                  <Button disabled={busy || !repositoryUrl.trim() || data.piscineReadOnly} onClick={submit}>
                    {busy ? <Spinner /> : <GitBranch />}
                    {busy ? 'Test ediliyor…' : 'Teslim et ve test et'}
                  </Button>
                </div>
              )}
              {result?.repositoryUrl && result.commitSha ? (
                <p className="project-file-note github-commit-note">
                  Test edilen commit: <code>{result.commitSha.slice(0, 12)}</code> · {result.repositoryUrl}
                </p>
              ) : null}
              {error ? (
                <p className="submission-error" role="alert">
                  <X />
                  {error}
                </p>
              ) : null}
            </div>
            )}
            <ProjectHistoryPanel
              username={viewingAnother ? viewedProject!.profile.username : user.username}
              scope="piscine"
              projectId={project.id}
              refreshToken={historyRefreshToken}
              pendingEvaluationId={awaitingPeer ? latest?.id : undefined}
              showPendingAutomatedScore={user.role === 'owner' && viewingAnother}
            />
          </section>
        </div>
      </div>
    </AppShell>
  );
}
