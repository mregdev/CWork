'use client';

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  ArrowRight,
  ChevronRight,
  Clock3,
  Code2,
  GitBranch,
  Lock,
  TerminalSquare,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';

import { AppShell } from '@/components/app-shell';
import { MemberAvatar } from '@/components/member-avatar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import {
  type MainMilestone,
  type PiscineModule,
  type ProgressStatus,
  cursusProjectId,
} from '@/lib/curriculum-data';
import type { AutomatedEvaluationResult } from '@/lib/evaluator-types';
import type { Experience } from '@/lib/experience';
import { ApiError, requestJson } from '@/lib/client-api';
import { projectEvaluationHref, projectHref } from '@/lib/project-reviews';
import type { Enrollment, EvaluationActivityItem, EvaluationHistoryItem, EvaluationRequestSummary } from '@/lib/profile-types';

type SessionUser = {
  id: string;
  username: string;
  displayName: string;
  role: 'owner' | 'staff' | 'member';
};

type DashboardData = {
  piscineReadOnly: boolean;
  enrollments: Enrollment[];
  evaluationRequests: EvaluationRequestSummary[];
  reviewHistory: EvaluationHistoryItem[];
  evaluationActivity: EvaluationActivityItem[];
  projectOutcomes: Array<{
    scope: 'piscine' | 'cursus';
    item_id: string;
    outcome: 'passed' | 'revision';
  }>;
  mainMilestones: MainMilestone[];
  piscineModules: PiscineModule[];
  evaluations: Array<{
    id: string;
    scope: 'piscine' | 'cursus';
    item_id: string;
    exercise_id: string | null;
    outcome: 'passed' | 'revision';
    score: number | null;
    summary: string;
    reviewer: string;
    created_at: string;
    details: AutomatedEvaluationResult | null;
    peerScore: number | null;
    combinedScore: number | null;
    evaluationPending: boolean;
  }>;
  stats: {
    passedExercises: number;
    totalExercises: number;
    passedProjects: number;
    totalProjects: number;
    averageScore: number | null;
    progressPercent: number;
    experience: Experience;
  };
  currentFocus: {
    module: string;
    moduleId: string;
    exercise: string;
    functionName: string;
    relativePath: string;
    status: ProgressStatus;
  } | null;
  currentReview: {
    outcome: 'passed' | 'revision' | 'waiting';
    title: string;
    message: string;
    score: number | null;
    updatedAt: string | null;
  };
};

type ProjectTileItem = {
  id: string;
  title: string;
  scope: 'piscine' | 'cursus';
  status: ProgressStatus;
  registered: boolean;
  previouslyFailed: boolean;
};

function ProjectTile({
  project,
}: {
  project: ProjectTileItem;
}) {
  const href = `/projects/${project.scope}/${encodeURIComponent(project.id)}`;
  return (
    <article
      className={`project-tile ${project.registered ? 'registered' : project.previouslyFailed ? 'available previously-failed' : 'available'}`}
    >
      <Link href={href} aria-label={`${project.title} · proje detaylarını aç`}>
        <strong>{project.title}</strong>
      </Link>
    </article>
  );
}

function ProjectTileSection({
  label,
  projects,
}: {
  label?: string;
  projects: ProjectTileItem[];
}) {
  if (!projects.length) return null;
  const headingId = label
    ? `project-section-${label.toLocaleLowerCase('en-US').replaceAll(' ', '-')}`
    : undefined;
  return (
    <section
      className={`project-tile-section${label ? '' : ' no-heading'}`}
      aria-labelledby={headingId}
      aria-label={label ? undefined : 'Ana eğitim projeleri'}
    >
      {label ? <h2 id={headingId}>{label}</h2> : null}
      <div
        className={`project-tile-grid columns-${Math.min(4, projects.length)}`}
      >
        {projects.map((project) => (
          <ProjectTile
            project={project}
            key={`${project.scope}-${project.id}`}
          />
        ))}
      </div>
    </section>
  );
}

function PiscineTrack({
  modules,
  track,
  isRevealed,
}: {
  modules: PiscineModule[];
  track: 'c' | 'shell';
  isRevealed: (module: PiscineModule) => boolean;
}) {
  const items = modules.filter((module) =>
    track === 'shell' ? module.track === 'shell' : module.track !== 'shell',
  );

  return (
    <div className="piscine-scroll">
      <div
        className={`piscine-track ${track === 'shell' ? 'shell-track' : ''}`}
      >
        {items.map((module, index) => {
          const revealed = isRevealed(module);
          return (
            <div className="piscine-track-step" key={module.id}>
              <Link
                className={`piscine-node piscine-node-static status-${module.status}${revealed ? '' : ' piscine-node-concealed'}`}
                href={`/projects/piscine/${encodeURIComponent(module.id)}`}
                aria-label={`${module.title} proje ayrıntılarını aç${revealed ? '' : ' · kayıt kilitli'}`}
              >
                <span className="piscine-node-top">
                  <strong>{module.title}</strong>
                  {revealed ? (track === 'shell' ? <TerminalSquare /> : <Code2 />) : <Lock aria-hidden="true" />}
                </span>
                <span>
                  {revealed ? `${module.completed} / ${module.total} egzersiz` : `${module.total} egzersiz · kilitli`}
                </span>
              </Link>
              {index < items.length - 1 ? (
                <ArrowRight className="track-arrow" aria-hidden="true" />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PiscineRoadmap({
  modules,
  isRevealed,
}: {
  modules: PiscineModule[];
  isRevealed: (module: PiscineModule) => boolean;
}) {
  return (
    <section
      className="piscine-section piscine-roadmap-page"
      aria-labelledby="piscine-title"
    >
      <header className="piscine-roadmap-heading">
        <div>
          <span className="section-kicker">BOOTCAMP / C LANGUAGE</span>
          <h1 id="piscine-title">C Havuzu</h1>
          <p>
            Tüm projeleri ve subject içeriklerini inceleyebilirsin. Ön koşulu
            tamamlanmayan projelerde kayıt ve teslim kapalıdır.
          </p>
        </div>
        <Link className="catalog-map-link" href="/projects">
          Kayıt olunabilir projeler <ChevronRight />
        </Link>
      </header>

      <PiscineTrack modules={modules} track="c" isRevealed={isRevealed} />

      <div className="shell-preparation">
        <h2>
          <TerminalSquare /> Shell hazırlığı
        </h2>
        <p>
          İstersen C ile paralel ilerle. Shell00, Shell01’i açar; C00 için ön
          koşul değildir.
        </p>
      </div>
      <PiscineTrack modules={modules} track="shell" isRevealed={isRevealed} />

      <div className="piscine-registration-callout">
        <span>
          <small>PROJECT DISCOVERY</small>
          <strong>Projeleri önceden incele, sırası geldiğinde kayıt ol.</strong>
          <p>
            Kilitli projelerin subject dosyaları okunabilir; kayıt ve teslim
            ancak ilerleme koşulları tamamlandığında açılır.
          </p>
        </span>
        <Link href="/projects">
          Projeleri aç <ChevronRight />
        </Link>
      </div>
    </section>
  );
}

const cursusRingDiameters = [0, 150, 300, 450, 600, 760, 930];
const cursusProjectPositions: Readonly<
  Record<string, { x: number; y: number }>
> = Object.freeze({
  Libft: { x: 500, y: 500 },
  Born2beroot: { x: 435, y: 465 },
  ft_printf: { x: 565, y: 465 },
  get_next_line: { x: 500, y: 575 },
  FdF: { x: 385, y: 420 },
  'fract-ol': { x: 500, y: 350 },
  minitalk: { x: 615, y: 420 },
  pipex: { x: 650, y: 535 },
  push_swap: { x: 500, y: 650 },
  so_long: { x: 350, y: 535 },
  minishell: { x: 295, y: 625 },
  Philosophers: { x: 705, y: 625 },
  'cub3d / miniRT': { x: 225, y: 390 },
  NetPractice: { x: 775, y: 390 },
  'CPP 00': { x: 660, y: 235 },
  'CPP 01': { x: 635, y: 270 },
  'CPP 02': { x: 685, y: 270 },
  'CPP 03': { x: 635, y: 310 },
  'CPP 04': { x: 685, y: 310 },
  'CPP 05': { x: 280, y: 675 },
  'CPP 06': { x: 255, y: 710 },
  'CPP 07': { x: 305, y: 710 },
  'CPP 08': { x: 255, y: 750 },
  'CPP 09': { x: 305, y: 750 },
  'ft_irc / webserv': { x: 190, y: 580 },
  Inception: { x: 720, y: 750 },
  ft_transcendence: { x: 820, y: 670 },
});

function CppClusterLines() {
  const clusters = [
    [
      [660, 235],
      [635, 270],
      [685, 270],
      [635, 310],
      [685, 310],
    ],
    [
      [280, 675],
      [255, 710],
      [305, 710],
      [255, 750],
      [305, 750],
    ],
  ];
  return (
    <svg
      className="cpp-cluster-lines"
      viewBox="0 0 1000 1000"
      aria-hidden="true"
    >
      {clusters.map((points, index) => (
        <g key={`cpp-cluster-${index}`}>
          <line
            x1={points[0][0]}
            y1={points[0][1]}
            x2={points[1][0]}
            y2={points[1][1]}
          />
          <line
            x1={points[0][0]}
            y1={points[0][1]}
            x2={points[2][0]}
            y2={points[2][1]}
          />
          <line
            x1={points[1][0]}
            y1={points[1][1]}
            x2={points[3][0]}
            y2={points[3][1]}
          />
          <line
            x1={points[2][0]}
            y1={points[2][1]}
            x2={points[4][0]}
            y2={points[4][1]}
          />
        </g>
      ))}
    </svg>
  );
}

function CursusRoadmap({
  milestones,
  hasAccess,
}: {
  milestones: MainMilestone[];
  hasAccess: boolean;
}) {
  const [zoom, setZoom] = useState(0.8);
  const zoomRef = useRef(0.8);
  const viewportRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
    pointerId: number;
  } | null>(null);
  const boundedZoom = (value: number) =>
    Math.min(1.3, Math.max(0.6, Math.round(value * 10) / 10));
  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (
      ![0, 1].includes(event.button) ||
      (event.target as HTMLElement).closest('.holy-node')
    )
      return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    event.preventDefault();
    panRef.current = {
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
      pointerId: event.pointerId,
    };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-panning');
  };
  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    const pan = panRef.current;
    if (!viewport || !pan || pan.pointerId !== event.pointerId) return;
    viewport.scrollLeft = pan.left - (event.clientX - pan.x);
    viewport.scrollTop = pan.top - (event.clientY - pan.y);
  };
  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    if (!viewport || panRef.current?.pointerId !== event.pointerId) return;
    panRef.current = null;
    viewport.classList.remove('is-panning');
    if (viewport.hasPointerCapture(event.pointerId))
      viewport.releasePointerCapture(event.pointerId);
  };
  const wheelZoom = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const viewport = viewportRef.current;
    if (!viewport) return;
    const currentZoom = zoomRef.current;
    const nextZoom = boundedZoom(currentZoom + (event.deltaY < 0 ? 0.1 : -0.1));
    if (nextZoom === currentZoom) return;

    const rect = viewport.getBoundingClientRect();
    const cursorX = event.clientX - rect.left;
    const cursorY = event.clientY - rect.top;
    const pointerX = viewport.scrollLeft + cursorX;
    const pointerY = viewport.scrollTop + cursorY;
    const ratio = nextZoom / currentZoom;
    zoomRef.current = nextZoom;
    setZoom(nextZoom);
    requestAnimationFrame(() => {
      viewport.scrollLeft = pointerX * ratio - cursorX;
      viewport.scrollTop = pointerY * ratio - cursorY;
    });
  };

  return (
    <section className="cursus-roadmap-page" aria-labelledby="cursus-title">
      <header className="cursus-roadmap-heading">
        <div>
          <span className="section-kicker">42 CURSUS / COMMON CORE</span>
          <h1 id="cursus-title">Ana Eğitim</h1>
          <p>
            Milestone halkaları ve projelerin eğitim boyunca izleyeceğin yolu
            gösterir.
          </p>
        </div>
      </header>

      <output
        className={`cursus-access-note ${hasAccess ? 'available' : 'locked'}`}
      >
        <Lock aria-hidden="true" />
        <span>
          <strong>
            {hasAccess
              ? 'Ana Eğitim erişimin açık.'
              : 'Şu anda C Havuzu’ndasın.'}
          </strong>
          <small>
            {hasAccess
              ? 'Açılmış projelerin ayrıntılarına halkadan ulaşabilirsin.'
              : 'Bu haritayı inceleyebilirsin fakat projelerle etkileşim kuramazsın. Ana Eğitim erişimini yalnızca admin açabilir.'}
          </small>
        </span>
      </output>

      <section
        className="graph-viewport cursus-graph-viewport"
        ref={viewportRef}
        onPointerDown={startPan}
        onPointerMove={movePan}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onLostPointerCapture={endPan}
        onWheel={wheelZoom}
        aria-label="Yakınlaştırılabilir Ana Eğitim haritası"
      >
        <div
          className="holy-graph-stage"
          style={{ '--graph-stage-size': `${1000 * zoom}px` } as CSSProperties}
        >
          <div
            className={`holy-graph${hasAccess ? '' : ' is-preview'}`}
            style={{ '--graph-zoom': zoom } as CSSProperties}
            aria-label="Ana Eğitim milestone haritası"
          >
            <CppClusterLines />
            {milestones.slice(1).map((milestone, index) => {
              const diameter = cursusRingDiameters[index + 1];
              return (
                <span
                  className={`holy-ring${index === milestones.length - 2 ? ' holy-ring-outer' : ''} status-${hasAccess ? milestone.status : 'locked'}`}
                  style={{ '--diameter': `${diameter}px` } as CSSProperties}
                  aria-hidden="true"
                  key={`ring-${milestone.id}`}
                />
              );
            })}
            {milestones.flatMap((milestone, milestoneIndex) => {
              return milestone.projects.map((project) => {
                const status =
                  milestone.projectStatuses?.[project] ?? milestone.status;
                const enabled =
                  hasAccess &&
                  ['active', 'revision', 'passed'].includes(status);
                const position = cursusProjectPositions[project] ?? {
                  x: 500,
                  y: 500,
                };
                const style = {
                  '--node-x': `${position.x}px`,
                  '--node-y': `${position.y}px`,
                } as CSSProperties;
                const className = `holy-node holy-node-positioned${milestoneIndex === 0 ? ' holy-node-core' : ''}${project.startsWith('CPP ') ? ' holy-node-cpp' : ''} status-${hasAccess ? status : 'locked'}`;
                const contents = <span>{project}</span>;
                return enabled ? (
                  <Link
                    className={className}
                    href={`/projects/cursus/${encodeURIComponent(cursusProjectId(project))}`}
                    style={style}
                    key={`${milestone.id}-${project}`}
                    aria-label={`${project} proje ayrıntılarını aç`}
                  >
                    {contents}
                  </Link>
                ) : (
                  <button
                    className={className}
                    disabled
                    style={style}
                    key={`${milestone.id}-${project}`}
                    title={
                      hasAccess
                        ? 'Bu proje henüz kilitli.'
                        : 'Ana Eğitim erişimi kapalı.'
                    }
                    type="button"
                  >
                    {contents}
                  </button>
                );
              });
            })}
          </div>
        </div>
      </section>
    </section>
  );
}

function formatDate(value: string | null) {
  if (!value) return 'Henüz değerlendirme yok';
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function PeerFeedbackList({
  title,
  description,
  reviews,
  user,
}: {
  title: string;
  description: string;
  reviews: EvaluationHistoryItem[];
  user: SessionUser;
}) {
  return (
    <section className="feedback-history-group">
      <header>
        <div>
          <span className="section-kicker">FEEDBACKS</span>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <strong>{String(reviews.length).padStart(2, '0')}</strong>
      </header>
      {!reviews.length ? (
        <p className="feedback-history-empty">
          Bu rotada henüz kayıtlı değerlendirme yok.
        </p>
      ) : (
        <div className="feedback-history-list">
          {reviews.map((review) => {
            const given = review.direction === 'given';
            const projectOwner = given ? review.username : user.username;
            const projectUrl =
              projectHref(projectOwner, review.scope, review.item_id) +
              '#review-' +
              review.id;
            const pendingSession =
              given && review.status === 'pending' && review.sessionId
                ? projectEvaluationHref(
                    review.username,
                    review.scope,
                    review.item_id,
                    review.sessionId,
                  )
                : null;
            return (
              <article
                className={`feedback-history-entry direction-${review.direction}`}
                key={`${review.direction}-${review.id}`}
              >
                <div className="feedback-entry-heading">
                  <MemberAvatar
                    id={review.counterpartId}
                    name={review.displayName}
                  />
                  <p>
                    {given ? (
                      <>
                        <strong>@{user.username}</strong>,{' '}
                        <b>@{review.username}</b> kullanıcısının projesini
                        değerlendirdi
                      </>
                    ) : (
                      <>
                        <strong>@{review.username}</strong>, senin projeni
                        değerlendirdi
                      </>
                    )}
                    <time dateTime={review.completed_at ?? review.created_at}>
                      {formatDate(review.completed_at ?? review.created_at)}
                    </time>
                  </p>
                  <span className="feedback-project-name">{review.title}</span>
                  <b className={`feedback-status ${review.status}`}>
                    {review.status === 'pending'
                      ? 'bekliyor'
                      : `${review.score ?? '—'}/100`}
                  </b>
                  <Link href={pendingSession ?? projectUrl}>
                    {pendingSession ? 'Değerlendir' : 'Göster'}
                    <ChevronRight />
                  </Link>
                </div>
                <div className="feedback-comment-row reviewer-feedback">
                  <strong>
                    <small>AKRAN PUANI</small>
                    {review.status === 'completed'
                      ? `${review.score ?? '—'}/100`
                      : '—'}
                  </strong>
                  <p>
                    <span>Değerlendirenin açıklaması</span>
                    {review.reviewerComment ||
                      (review.status === 'pending'
                        ? 'Değerlendirme henüz tamamlanmadı.'
                        : 'Bu değerlendirmede açıklama yazılmamış.')}
                  </p>
                </div>
                <div className="feedback-comment-row student-feedback">
                  <strong>
                    <small>GERİ BİLDİRİM</small>
                    {review.feedbackRating
                      ? `${review.feedbackRating}/5`
                      : '—/5'}
                  </strong>
                  <p>
                    <span>Proje sahibinin değerlendirmesi</span>
                    {review.studentComment ||
                      (review.status === 'pending'
                        ? 'Akran değerlendirmesi tamamlandıktan sonra yazılabilir.'
                        : 'Proje sahibinin geri bildirimi henüz yok.')}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default function LearningWorkspace({
  view = 'overview',
}: {
  view?: 'overview' | 'projects' | 'piscine' | 'cursus' | 'evaluations';
}) {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [evaluationScope, setEvaluationScope] = useState<'piscine' | 'cursus'>(
    'piscine',
  );
  const [claimingEvaluation, setClaimingEvaluation] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(20_000),
    ]);
    Promise.all([
      requestJson<{ user: SessionUser | null }>('/api/auth/me', { signal }),
      requestJson<DashboardData>('/api/progress', { signal }),
    ])
      .then(([auth, progress]) => {
        if (!active) return;
        if (!auth.user) {
          router.replace('/login');
          return;
        }
        setUser(auth.user);
        setData(progress);
        setLoadError('');
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401)
          router.replace('/login');
        else
          setLoadError(
            error instanceof Error ? error.message : 'Siteye ulaşılamadı.',
          );
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [router, loadAttempt]);

  if (!user || !data) {
    return (
      <main className="auth-loading" aria-live="polite">
        <span className="mini-logo"><Image className="site-mark" src="/53.png" alt="53" width={269} height={152} /></span>
        {loadError ? (
          <>
            <p role="alert">{loadError}</p>
            <Button
              onClick={() => {
                setLoadError('');
                setLoadAttempt((value) => value + 1);
              }}
            >
              Tekrar bağlan
            </Button>
          </>
        ) : (
          <>
            <Spinner />
            <p>Oturum hazırlanıyor</p>
          </>
        )}
      </main>
    );
  }

  const reloadProgress = async () =>
    setData(await requestJson<DashboardData>('/api/progress'));
  async function claimEvaluation(id: string) {
    if (claimingEvaluation || data!.piscineReadOnly) return;
    setClaimingEvaluation(id);
    setLoadError('');
    try {
      await requestJson(`/api/evaluation-requests/${encodeURIComponent(id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'claim' }),
      });
      const item = data!.evaluationRequests.find((request) => request.id === id);
      router.push(item
        ? projectEvaluationHref(item.username, item.scope, item.itemId, item.id)
        : `/evaluations/${encodeURIComponent(id)}`);
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : 'Değerlendirme üstlenilemedi.');
      await reloadProgress();
    } finally {
      setClaimingEvaluation(null);
    }
  }
  const visiblePeerHistory = data.reviewHistory.filter(
    (review) => review.scope === evaluationScope,
  );
  const givenPeerHistory = visiblePeerHistory.filter(
    (review) => review.direction === 'given',
  );
  const receivedPeerHistory = visiblePeerHistory.filter(
    (review) => review.direction === 'received',
  );
  const isRevealed = (module: PiscineModule) =>
    ['active', 'revision', 'passed'].includes(module.status) ||
    data.enrollments.some(
      (item) => item.scope === 'piscine' && item.item_id === module.id,
    );
  const piscineProjects: ProjectTileItem[] = data.piscineModules
    .filter((module) => module.status !== 'passed' && isRevealed(module))
    .map((module) => ({
      id: module.id,
      title: module.title,
      scope: 'piscine',
      status: module.status,
      registered: data.enrollments.some(
        (item) => item.scope === 'piscine' && item.item_id === module.id,
      ),
      previouslyFailed: data.projectOutcomes.some(
        (item) =>
          item.scope === 'piscine' &&
          item.item_id === module.id &&
          item.outcome === 'revision',
      ),
    }));
  const cProjects = piscineProjects.filter(
    (project) =>
      data.piscineModules.find((module) => module.id === project.id)?.track !==
      'shell',
  );
  const shellProjects = piscineProjects.filter(
    (project) =>
      data.piscineModules.find((module) => module.id === project.id)?.track ===
      'shell',
  );
  const cursusProjects: ProjectTileItem[] = data.mainMilestones
    .flatMap((milestone) =>
      milestone.projects.map((title) => ({
        id: title
          .toLocaleLowerCase('en-US')
          .replaceAll(' ', '-')
          .replaceAll('/', '-'),
        title,
        scope: 'cursus' as const,
        status: milestone.projectStatuses?.[title] ?? milestone.status,
        previouslyFailed: data.projectOutcomes.some(
          (item) =>
            item.scope === 'cursus' &&
            item.item_id ===
              title
                .toLocaleLowerCase('en-US')
                .replaceAll(' ', '-')
                .replaceAll('/', '-') &&
            item.outcome === 'revision',
        ),
      })),
    )
    .filter(
      (project) =>
        ['active', 'revision', 'passed'].includes(project.status) ||
        data.enrollments.some(
          (item) => item.scope === 'cursus' && item.item_id === project.id,
        ),
    )
    .map((project) => ({
      ...project,
      registered: data.enrollments.some(
        (item) => item.scope === 'cursus' && item.item_id === project.id,
      ),
    }));
  const hasCursusAccess = data.mainMilestones.some((milestone) =>
    ['active', 'revision', 'passed'].includes(milestone.status),
  );
  const projectGridView = view === 'projects';
  const exerciseProgressPercent = data.stats.totalExercises
    ? Math.round((data.stats.passedExercises / data.stats.totalExercises) * 100)
    : 0;

  return (
    <AppShell
      user={user}
      contentClassName={
        projectGridView
          ? 'campus-content-projects'
          : view === 'cursus'
            ? 'campus-content-cursus'
            : undefined
      }
    >
      <div className="dashboard-shell">
        {data.piscineReadOnly && view !== 'cursus' ? (
          <div className="piscine-readonly-notice workspace-notice">
            <Clock3 />
            <span><strong>Havuz süren tamamlandı.</strong> Siteyi incelemeye devam edebilirsin; proje ve değerlendirme işlemleri salt okunur durumdadır.</span>
          </div>
        ) : null}
        {view === 'overview' ? (
          <header className="page-heading overview-heading">
            <span className="section-kicker">ÇALIŞMA ALANIN</span>
            <h1>Merhaba, {user.displayName}.</h1>
            <p>Bugün kaldığın yerden küçük bir adımla devam et.</p>
          </header>
        ) : null}
        {loadError ? (
          <p className="submission-error" role="alert">
            {loadError}
          </p>
        ) : null}
        {view === 'overview' ? (
          <>
            <section
              className="profile-strip overview-summary"
              aria-label="Öğrenci özeti"
            >
              <div className="profile-identity">
                <MemberAvatar
                  className="profile-avatar"
                  id={user.id}
                  name={user.displayName}
                />
                <div>
                  <span>ÖĞRENCİ PROFİLİ</span>
                  <h1>
                    <Link
                      href={'/profiles/' + encodeURIComponent(user.username)}
                    >
                      {user.displayName}
                    </Link>
                  </h1>
                  <p>
                    <Link
                      href={'/profiles/' + encodeURIComponent(user.username)}
                    >
                      Profilim · Notlar ve görüşmeler{' '}
                      <ChevronRight className="inline size-4" />
                    </Link>
                  </p>
                </div>
              </div>
              <div className="profile-stat overview-stat">
                <small>İLERLEME</small>
                <strong>%{data.stats.progressPercent}</strong>
                <p>C havuzu tamamlanma oranı</p>
                <span
                  className="overview-meter"
                  role="progressbar"
                  aria-label="C havuzu ilerlemesi"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={data.stats.progressPercent}
                >
                  <i style={{ width: `${data.stats.progressPercent}%` }} />
                </span>
              </div>
              <div className="profile-stat overview-stat">
                <small>EGZERSİZLER</small>
                <strong>
                  {data.stats.passedExercises}/{data.stats.totalExercises}
                </strong>
                <p>Tamamlanan egzersiz</p>
                <span
                  className="overview-meter"
                  role="progressbar"
                  aria-label="Tamamlanan egzersizler"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={exerciseProgressPercent}
                >
                  <i style={{ width: `${exerciseProgressPercent}%` }} />
                </span>
              </div>
              <div className="profile-stat overview-stat overview-average">
                <small>ORTALAMA</small>
                <strong>
                  {data.stats.averageScore === null
                    ? '—'
                    : data.stats.averageScore.toFixed(1)}
                </strong>
                <p>
                  {data.stats.averageScore === null
                    ? 'Henüz puan yok'
                    : 'Genel proje notu'}
                </p>
              </div>
              <div className="profile-stat overview-stat overview-level">
                <small>LEVEL / XP</small>
                <div className="overview-level-values">
                  <strong>Lv. {data.stats.experience.level}</strong>
                  <b>{data.stats.experience.xp} XP</b>
                </div>
                <p>Sonraki seviye · %{data.stats.experience.levelPercent}</p>
                <span
                  className="overview-meter"
                  role="progressbar"
                  aria-label="Sonraki seviyeye ilerleme"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={data.stats.experience.levelPercent}
                >
                  <i
                    style={{ width: `${data.stats.experience.levelPercent}%` }}
                  />
                </span>
              </div>
            </section>

            <section className="workspace-grid workspace-grid-single">
              <Card className="current-card overview-current-card" id="current">
                <CardHeader>
                  <div>
                    <CardDescription>AKTİF PROJELER</CardDescription>
                    <CardTitle>
                      {data.enrollments.length
                        ? 'Kayıtlı projelerin'
                        : 'Aktif proje yok'}
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  {data.enrollments.length ? (
                    <ul className="overview-enrolled-projects" aria-label="Kayıtlı projeler">
                      {data.enrollments.map((enrollment) => (
                        <li key={`${enrollment.scope}:${enrollment.item_id}`}>
                          <Link href={`/projects/${enrollment.scope}/${encodeURIComponent(enrollment.item_id)}`}>
                            <GitBranch aria-hidden="true" />
                            <span>
                              <strong>{enrollment.title}</strong>
                              <small>{enrollment.scope === 'piscine' ? 'C Havuzu' : 'Ana eğitim'} · {enrollment.submitted ? 'Teslim edildi' : 'Çalışılıyor'}</small>
                            </span>
                            <ChevronRight aria-hidden="true" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="review-note">
                      <TerminalSquare aria-hidden="true" />
                      <div>
                        <strong>Henüz kayıtlı projen yok</strong>
                        <p>Projeler sayfasından bir projeye kayıt olduğunda burada görünecek.</p>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </section>

            <div className="overview-links">
              <Link href="/projects">
                <GitBranch />
                <strong>Projeler</strong>
                <span>Kayıt olunabilir ve aktif projelerin</span>
                <ChevronRight />
              </Link>
              <Link href="/evaluations">
                <TerminalSquare />
                <strong>Değerlendirmelerim</strong>
                <span>Test sonuçların ve akran geri bildirimleri</span>
                <ChevronRight />
              </Link>
            </div>
          </>
        ) : null}
        {view === 'piscine' ? (
          <PiscineRoadmap
            modules={data.piscineModules}
            isRevealed={isRevealed}
          />
        ) : null}
        {view === 'cursus' ? (
          <CursusRoadmap
            milestones={data.mainMilestones}
            hasAccess={hasCursusAccess}
          />
        ) : null}
        {projectGridView ? (
          <div className={`project-grid-page project-grid-page-${view}`}>
            <h1 className="sr-only">Projeler</h1>
            <ProjectTileSection
              label="C"
              projects={cProjects}
            />
            <ProjectTileSection
              label="SHELL"
              projects={shellProjects}
            />
            {cursusProjects.length ? (
              <ProjectTileSection
                label="COMMON CORE"
                projects={cursusProjects}
              />
            ) : null}
          </div>
        ) : null}
        {view === 'evaluations' ? (
          <section
            className="evaluations-section"
            aria-labelledby="evaluations-title"
          >
            <div className="section-heading compact-heading">
              <div>
                <span className="section-kicker">EVALUATIONS</span>
                <h2 id="evaluations-title">Değerlendirme geçmişi</h2>
              </div>
              <Select
                value={evaluationScope}
                onValueChange={(value) => {
                  if (value === 'piscine' || value === 'cursus')
                    setEvaluationScope(value);
                }}
              >
                <SelectTrigger aria-label="Değerlendirme rotası">
                  <SelectValue>
                    {evaluationScope === 'piscine' ? 'Havuz' : 'Ana eğitim'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="piscine">Havuz</SelectItem>
                  <SelectItem value="cursus">Ana eğitim</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="open-evaluation-board">
              <header>
                <span className="section-kicker">OPEN EVALUATIONS</span>
                <h3>Açık değerlendirmeler</h3>
              </header>
              <p className="people-muted">En fazla 2 bekleyen görev üstlenebilirsin. Değerlendirme iki tarafça 6 saat içinde tamamlanmazsa iptal edilir.</p>
              {!data.evaluationRequests.some((item) => item.status === 'open') ? (
                <p className="people-muted">Şu anda üstlenilebilecek değerlendirme yok.</p>
              ) : data.evaluationRequests.filter((item) => item.status === 'open').map((item) => (
                <article key={item.id}>
                  <MemberAvatar id={item.ownerId} name={item.displayName} />
                  <span>
                    <strong>{item.displayName} · {item.title}</strong>
                    <small>@{item.username} · akran savunması bekliyor</small>
                  </span>
                  {item.ownerId === user.id ? <b>Senin çağrın</b> : (
                    <Button disabled={claimingEvaluation !== null || data.piscineReadOnly} onClick={() => void claimEvaluation(item.id)}>
                      {claimingEvaluation === item.id ? <Spinner /> : null} Değerlendirmeyi üstlen
                    </Button>
                  )}
                </article>
              ))}
              {data.evaluationRequests.filter((item) => item.status === 'claimed').map((item) => (
                <Link className="claimed-evaluation-link" href={projectEvaluationHref(item.username, item.scope, item.itemId, item.id)} key={item.id}>
                  <strong>{item.title}</strong>
                  <span>{item.reviewStatus === 'completed' && !item.feedbackAt
                    ? item.ownerId === user.id
                      ? `${item.reviewerName} gönderdi · mesajın bekleniyor`
                      : `${item.displayName} proje sahibinin mesajını yazıyor`
                    : item.ownerId === user.id ? `${item.reviewerName} değerlendiriyor` : `${item.displayName} değerlendiriliyor`}</span>
                  <ChevronRight />
                </Link>
              ))}
            </div>
            <section className="evaluation-activity-board">
              <header><span className="section-kicker">ACTIVITY</span><h3>Değerlendirme hareketleri</h3></header>
              {!data.evaluationActivity.length ? <p className="people-muted">Henüz değerlendirme hareketi yok.</p> : (
                <div>{data.evaluationActivity.map((item) => {
                  const cancelled = ['cancelled_by_reviewer', 'cancelled_by_owner', 'cancelled_by_admin', 'expired'].includes(item.eventType);
                  const person = ['admin_reopened', 'cancelled_by_admin'].includes(item.eventType)
                    ? 'Yönetici'
                    : item.eventType === 'cancelled_by_owner' ? `@${item.ownerUsername}`
                    : item.reviewerUsername ? `@${item.reviewerUsername}` : `@${item.ownerUsername}`;
                  const label = ({
                    opened: 'değerlendirmeye açtı',
                    claimed: 'değerlendirmeyi üstlendi',
                    cancelled_by_reviewer: 'değerlendirmeyi bıraktı',
                    cancelled_by_owner: 'projeden çıkarak çağrıyı kapattı',
                    cancelled_by_admin: 'değerlendirmeyi kapattı',
                    expired: 'süre aşımı nedeniyle kapatıldı',
                    completed: 'değerlendirmeyi tamamladı',
                    reopened: 'çağrıyı yeniden açtı',
                    admin_reopened: 'yönetici tarafından yeniden açıldı',
                  })[item.eventType];
                  return <article className={cancelled ? 'cancelled' : item.eventType} key={item.id}>
                    <Clock3 />
                    <span><strong>{person} · {label}</strong><small>{item.title} · {item.detail}</small></span>
                    <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
                  </article>;
                })}</div>
              )}
            </section>
            <div className="feedback-history-board">
              <PeerFeedbackList
                title="Yaptığın değerlendirmeler"
                description="Başka öğrencilerin projelerine verdiğin puanlar ve karşılıklı geri bildirimler."
                reviews={givenPeerHistory}
                user={user}
              />
              <PeerFeedbackList
                title="Sana yapılan değerlendirmeler"
                description="Projelerini değerlendiren öğrencilerin puanları, açıklamaları ve senin geri bildirimin."
                reviews={receivedPeerHistory}
                user={user}
              />
            </div>
          </section>
        ) : null}
        {!projectGridView ? (
          <footer>
            <span>LOCAL INTRA · Veriler bu bilgisayarda tutulur.</span>
            <span>
              Son değerlendirme <ChevronRight />{' '}
              {formatDate(data.currentReview.updatedAt)}
            </span>
          </footer>
        ) : null}
      </div>
    </AppShell>
  );
}
