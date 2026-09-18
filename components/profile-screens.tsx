'use client';

import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
  type ComponentProps,
  type CSSProperties,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  BadgeCheck,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  GitBranch,
  MessageSquare,
  ShieldAlert,
  X,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MemberAvatar } from '@/components/member-avatar';
import { AppShell } from '@/components/app-shell';
import { useTextPromptDialog } from '@/components/confirmation-dialog';
import { SubmissionArchive } from '@/components/submission-archive';
import { EvaluationCriterionRow } from '@/components/evaluation-criterion-row';
import { evaluationLabel } from '@/lib/evaluation-label';
import { piscineTimeProgress } from '@/lib/piscine-time-progress.mjs';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Progress } from '@/components/ui/progress';
import { ApiError, requestJson } from '@/lib/client-api';
import { projectEvaluationHref, projectHref, type Scope } from '@/lib/project-reviews';
import type {
  PublicProfile,
  ProfileData,
  ProjectData,
  PeerReview,
  Mark,
} from '@/lib/profile-types';

type SubmitEvent = Parameters<
  NonNullable<ComponentProps<'form'>['onSubmit']>
>[0];

function useProfileData<T>(url: string) {
  const router = useRouter();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    requestJson<T>(url, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
    })
      .then((result) => {
        if (active) {
          setData(result);
          setError('');
        }
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof ApiError && reason.status === 401)
          router.replace('/login');
        else
          setError(
            reason instanceof Error ? reason.message : 'Bilgiler alınamadı.',
          );
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [url, revision, router]);
  useEffect(() => {
    if (!data) return;
    const frame = requestAnimationFrame(() => {
      const anchor = window.location.hash.slice(1);
      if (anchor)
        document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [data]);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  return { data, error, reload };
}
function date(value: string) {
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function relativeAge(value: string) {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.floor(elapsed / 3_600_000);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(elapsed / 86_400_000);
  if (days === 1) return '1 day ago';
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months === 1) return '1 month ago';
  if (months < 12) return `${months} months ago`;
  const years = Math.floor(days / 365);
  return years === 1 ? '1 year ago' : `${years} years ago`;
}

const multiBonusProjects = new Set([
  'minishell',
  'philosophers',
  'cub3d',
  'minirt',
  'webserv',
  'ft_irc',
  'inception',
  'ft_transcendence',
]);

function pendingPeerEvaluation(mark: Mark) {
  return mark.evaluationPending;
}

function ProfileMarkScore({ mark }: { mark: Mark }) {
  if (pendingPeerEvaluation(mark))
    return (
      <b className="pending">
        <Clock3 aria-hidden="true" />
        <span>Bekliyor</span>
      </b>
    );
  const score = mark.combinedScore ?? mark.score ?? 0;
  const bonus = score > 100;
  const multiBonus =
    bonus && multiBonusProjects.has(mark.item_id.toLowerCase());
  const className =
    mark.outcome === 'passed'
      ? bonus
        ? `bonus${multiBonus ? ' multi-bonus' : ''}`
        : 'passed'
      : 'revision';
  return (
    <b className={className}>
      <i aria-hidden="true">
        {mark.outcome !== 'passed' ? (
          '×'
        ) : multiBonus ? (
          <>
            <span>☆</span>
            <span>☆</span>
            <span>☆</span>
          </>
        ) : bonus ? (
          '☆'
        ) : (
          '✓'
        )}
      </i>
      {score}
    </b>
  );
}

function ProfileMarkIdentity({
  mark,
  retryCount,
  attempt,
  href,
}: {
  mark: Mark;
  retryCount?: number;
  attempt?: number;
  href?: string;
}) {
  return (
    <span>
      {href ? (
        <Link
          className="profile42-project-name"
          href={href}
          onClick={(event) => event.stopPropagation()}
        >
          <strong>{mark.title}</strong>
        </Link>
      ) : (
        <strong>{attempt ? `Deneme ${attempt}` : mark.title}</strong>
      )}
      <small>
        {relativeAge(mark.created_at)}
        {retryCount ? ` · ${retryCount} retry` : ''}
        {mark.effective && !pendingPeerEvaluation(mark) ? ' · geçerli not' : ''}
        {pendingPeerEvaluation(mark) ? ' · değerlendirme bekleniyor' : ''}
      </small>
    </span>
  );
}

function Frame({
  children,
  fullWidth = false,
}: {
  children: ReactNode;
  fullWidth?: boolean;
}) {
  return (
    <AppShell
      contentClassName={fullWidth ? 'campus-content-profile' : undefined}
    >
      <div className="people-shell">
        <div className="people-content">{children}</div>
      </div>
    </AppShell>
  );
}
function LoadState({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="people-empty" aria-live="polite">
      {error ? (
        <>
          <p role="alert">{error}</p>
          <Button onClick={retry} variant="outline">
            Tekrar dene
          </Button>
        </>
      ) : (
        <>
          <Spinner />
          <p>Profil yükleniyor</p>
        </>
      )}
    </div>
  );
}
type ProfileActivity = {
  key: string;
  date: string;
  label: string;
  detail: string;
  href: string;
  kind: 'project' | 'review';
  requestId?: string;
  requestOwnerId?: string;
};

function monthLabel(value: Date) {
  return new Intl.DateTimeFormat('tr-TR', { month: 'short' })
    .format(value)
    .replace('.', '');
}

function dateKey(value: string | Date) {
  const item = typeof value === 'string' ? new Date(value) : value;
  return `${item.getFullYear()}-${String(item.getMonth() + 1).padStart(2, '0')}-${String(item.getDate()).padStart(2, '0')}`;
}

function durationLabel(seconds: number) {
  if (seconds < 60) return seconds > 0 ? '<1dk' : '0dk';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}sa${minutes ? ` ${minutes}dk` : ''}` : `${minutes}dk`;
}

function activityMonths(logtime: ProfileData['logtime'], dates: string[]) {
  const events = new Map<string, number>();
  const seconds = new Map(logtime.map((item) => [item.date, item.seconds]));
  dates.forEach((value) =>
    events.set(dateKey(value), (events.get(dateKey(value)) ?? 0) + 1),
  );
  const now = new Date();
  return Array.from({ length: 2 }, (_, offset) => {
    const month = new Date(now.getFullYear(), now.getMonth() - (1 - offset), 1);
    const days = new Date(
      month.getFullYear(),
      month.getMonth() + 1,
      0,
    ).getDate();
    const entries = Array.from({ length: days }, (_, index) => {
      const key = dateKey(
        new Date(month.getFullYear(), month.getMonth(), index + 1),
      );
      return {
        day: index + 1,
        seconds: seconds.get(key) ?? 0,
        events: events.get(key) ?? 0,
      };
    });
    return {
      key: `${month.getFullYear()}-${month.getMonth()}`,
      label: monthLabel(month),
      seconds: entries.reduce((sum, item) => sum + item.seconds, 0),
      events: entries.reduce((sum, item) => sum + item.events, 0),
      days: entries,
    };
  });
}

function ProfileLogtime({
  logtime,
  dates,
}: {
  logtime: ProfileData['logtime'];
  dates: string[];
}) {
  const months = activityMonths(logtime, dates);
  return (
    <div className="logtime-months">
      {months.map((month) => (
        <section key={month.key}>
          <header>
            <strong>{month.label}</strong>
            <span>
              {durationLabel(month.seconds)} · {month.events} etk.
            </span>
          </header>
          <div className="logtime-days">
            {month.days.map((day) => {
              const heat = Math.min(
                100,
                Math.round((day.seconds / 21_600) * 100),
              );
              return (
                <i
                  data-dark={heat >= 60 ? 'true' : undefined}
                  key={day.day}
                  style={{ '--heat': `${heat}%` } as CSSProperties}
                  title={`${day.day} ${month.label} · ${durationLabel(day.seconds)} çevrimiçi · ${day.events} etkinlik`}
                >
                  {day.day}
                  {day.events ? <b aria-hidden="true" /> : null}
                </i>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function ProfilesScreen() {
  const { data, error, reload } = useProfileData<{
    viewerId: string;
    profiles: PublicProfile[];
  }>('/api/profiles');
  return (
    <Frame fullWidth>
      <div className="profiles-ranking-page">
        <div className="people-heading profiles-ranking-heading">
          <span className="section-kicker">53 / RANKING</span>
          <h1>Sıralama</h1>
          <p>Kayıtlı öğrenciler Level ve XP sırasına göre listelenir.</p>
        </div>
        {!data ? (
          <LoadState error={error} retry={reload} />
        ) : (
          <div className="people-directory profiles-ranking">
            {data.profiles.map((profile, index) => (
              <Link
                className="person-card ranking-card"
                href={'/profiles/' + encodeURIComponent(profile.username)}
                key={profile.id}
              >
                <strong className="ranking-position">
                  {String(index + 1).padStart(2, '0')}
                </strong>
                <MemberAvatar id={profile.id} name={profile.displayName} />
                <div>
                  <strong>{profile.displayName}</strong>
                  <span>
                    @{profile.username}
                    {profile.id === data.viewerId ? ' · Sen' : ''}
                  </span>
                  <small>
                    Level {profile.level ?? 0} · {profile.xp ?? 0} XP
                  </small>
                </div>
                <b className="ranking-level">L{profile.level ?? 0}</b>
                <ChevronRight />
              </Link>
            ))}
          </div>
        )}
      </div>
    </Frame>
  );
}

export function ProfileScreen({ username }: { username: string }) {
  const router = useRouter();
  const { data, error, reload } = useProfileData<ProfileData>(
    '/api/profiles/' + encodeURIComponent(username),
  );
  const [scope, setScope] = useState<Scope>('piscine');
  const [agendaFilter, setAgendaFilter] = useState<
    'all' | 'project' | 'review'
  >('all');
  const [reviewFilter, setReviewFilter] = useState<'pending' | 'all'>(
    'pending',
  );
  const [claiming, setClaiming] = useState<string | null>(null);
  const profileId = data?.profile.id;
  const viewerId = data?.viewerId;
  const hasCursusAccess = data?.profile.cursusAccess ?? false;
  useEffect(() => {
    if (!profileId || !viewerId) return;
    const refresh = () => reload();
    const own = viewerId === profileId;
    if (own) window.addEventListener('53:logtime-recorded', refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      if (own) window.removeEventListener('53:logtime-recorded', refresh);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [profileId, viewerId, reload]);
  if (!data)
    return (
      <Frame>
        <LoadState error={error} retry={reload} />
      </Frame>
    );
  const marks = data.marks.filter((mark) => mark.scope === scope);
  const projects = [...new Set(marks.map((mark) => mark.item_id))].map((id) => {
    const attempts = marks.filter((mark) => mark.item_id === id);
    const effective = attempts.find((mark) => mark.effective) ?? attempts[0];
    return { latest: effective, attempts };
  });
  const own = data.viewerId === data.profile.id;
  const piscineTimer = data.profile.piscineTimer;
  const piscineDays =
    !hasCursusAccess && piscineTimer.running
      ? piscineTimer.remainingDays ?? 0
      : '∞';
  const { remainingRatio: piscineRemainingRatio, elapsedRatio: piscineElapsedRatio } =
    piscineTimeProgress(piscineTimer);
  const piscineClockLow =
    !hasCursusAccess &&
    piscineTimer.running &&
    piscineRemainingRatio <= 0.25;
  const piscineClockUrgent =
    piscineClockLow && (piscineTimer.remainingDays ?? 0) <= 1;
  const piscineClockStopped =
    !hasCursusAccess && !piscineTimer.running && !piscineTimer.expired;
  const enrolled = data.enrollments.filter((e) => e.scope === scope);
  const pendingEnrollments = enrolled.filter((item) => !item.submitted);
  const passed = projects.filter(
    (p) => p.latest.outcome === 'passed' && !pendingPeerEvaluation(p.latest),
  ).length;
  const projectTotal = new Set([
    ...projects.map((p) => p.latest.item_id),
    ...enrolled.map((e) => e.item_id),
  ]).size;
  const pendingReviews = data.assignments.filter(
    (assignment) => assignment.status === 'pending',
  );
  const activities: ProfileActivity[] = [
    ...enrolled
      .filter((item) => !item.submitted)
      .map((item) => ({
        key: `project-${item.scope}-${item.item_id}`,
        date: item.created_at,
        label: item.title,
        detail: 'Proje kaydı · teslim bekleniyor',
        href: own
          ? `/projects/${item.scope}/${encodeURIComponent(item.item_id)}`
          : projectHref(username, item.scope, item.item_id),
        kind: 'project' as const,
      })),
    ...pendingReviews.map((item) => ({
      key: `review-${item.id}`,
      date: item.created_at,
      label: `${item.displayName} · ${item.title}`,
      detail: 'Akran değerlendirmesi bekliyor',
      href: item.sessionId
        ? projectEvaluationHref(item.username, item.scope, item.item_id, item.sessionId)
        : projectHref(item.username, item.scope, item.item_id) +
          '#review-' +
          item.id,
      kind: 'review' as const,
    })),
    ...data.evaluationRequests
      .filter((item) => item.status === 'open')
      .map((item) => ({
        key: `open-review-${item.id}`,
        date: item.createdAt,
        label: `${item.displayName} · ${item.title}`,
        detail:
          item.ownerId === data.viewerId
            ? 'Değerlendirme çağrın açık'
            : 'Değerlendirme açıldı · üstlenebilirsin',
        href: '/evaluations',
        kind: 'review' as const,
        requestId: item.id,
        requestOwnerId: item.ownerId,
      })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  async function claimEvaluation(id: string) {
    if (claiming || data!.viewerPiscineReadOnly) return;
    setClaiming(id);
    try {
      await requestJson(`/api/evaluation-requests/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'claim' }),
      });
      const item = data!.evaluationRequests.find((request) => request.id === id);
      router.push(item
        ? projectEvaluationHref(item.username, item.scope, item.itemId, item.id)
        : `/evaluations/${encodeURIComponent(id)}`);
    } finally {
      setClaiming(null);
    }
  }
  const filteredActivities = activities.filter(
    (item) => agendaFilter === 'all' || item.kind === agendaFilter,
  );
  const visibleReviews = data.reviewHistory.filter(
    (item) => reviewFilter === 'all' || item.status === 'pending',
  );
  const activityDates = [
    ...data.marks.map((item) => item.created_at),
    ...data.enrollments.map((item) => item.created_at),
    ...data.reviewHistory.map(
      (item) => item.completed_at ?? item.created_at,
    ),
  ];
  const cursusPassed = new Set(
    data.marks
      .filter((mark) => mark.scope === 'cursus' && mark.outcome === 'passed')
      .map((mark) => mark.item_id),
  ).size;
  const cursusStarted =
    data.enrollments.some((item) => item.scope === 'cursus') ||
    data.marks.some((item) => item.scope === 'cursus');
  const milestones = [1, 3, 6, 2, 7, 7, 1];
  let milestoneFloor = 0;
  const milestoneStates = milestones.map((count, index) => {
    const passedMilestone = cursusPassed >= milestoneFloor + count;
    const activeMilestone =
      cursusStarted && !passedMilestone && cursusPassed >= milestoneFloor;
    milestoneFloor += count;
    return {
      label: index === 0 ? '0' : `M.${index}`,
      state: passedMilestone ? 'passed' : activeMilestone ? 'active' : 'locked',
    };
  });
  return (
    <Frame fullWidth>
      <div className="profile42-page">
        <section
          className="profile42-hero profile-theme-surface"
          data-profile-theme={data.profile.profileTheme}
          style={
            {
              '--profile-background': data.profile.profileColor,
            } as CSSProperties
          }
        >
          <article className="profile42-identity">
            <span
              className={`profile42-presence ${data.presence.online ? 'online' : 'offline'}`}
            >
              <i />
              {data.presence.online ? 'available' : 'unavailable'}
            </span>
            <div className="profile42-person">
              <MemberAvatar
                className="profile-avatar"
                id={data.profile.id}
                name={data.profile.displayName}
              />
              <div>
                <div className="profile42-name-line">
                  <h1>{data.profile.displayName}</h1>
                  {data.profile.profileStaff ? (
                    <span className="profile-badge profile-badge-staff">
                      <BadgeCheck /> STAFF
                    </span>
                  ) : null}
                  {data.profile.profileAdmin ? (
                    <span className="profile-badge profile-badge-admin">
                      <ShieldAlert /> ADMIN
                    </span>
                  ) : null}
                </div>
                <p>{data.profile.username}</p>
              </div>
            </div>
            <div className="profile42-level">
              <strong>{String(data.experience.level).padStart(2, '0')}</strong>
              <div>
                <span>{data.experience.levelPercent}%</span>
                <Select
                  value={scope}
                  onValueChange={(value) => {
                    if (value === 'piscine' || value === 'cursus')
                      setScope(value);
                  }}
                >
                  <SelectTrigger aria-label="Cursus">
                    <SelectValue>
                      {scope === 'piscine'
                        ? 'Learner at C Piscine'
                        : 'Learner at Common Core'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="piscine">
                      Learner at C Piscine
                    </SelectItem>
                    {hasCursusAccess ? (
                      <SelectItem value="cursus">
                        Learner at Common Core
                      </SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Progress
              value={data.experience.levelPercent}
              aria-label={`Level ${data.experience.level} progress`}
            />
            <div className="profile42-statbar">
              <span>
                <b>♟</b>
                {data.experience.xp}
              </span>
              <span>Rank {Math.max(1, projectTotal - passed + 1)}</span>
              <span>Ev.P {data.profile.evaluationPoints}</span>
            </div>
          </article>
          <article
            className={`profile42-pace${hasCursusAccess ? '' : ' profile42-pace-pool'}${piscineClockLow ? ' profile42-pace-clock-low' : ''}${piscineClockUrgent ? ' profile42-pace-clock-urgent' : ''}${piscineClockStopped ? ' profile42-pace-clock-stopped' : ''}${piscineTimer.expired ? ' profile42-pace-expired' : ''}`}
          >
            {hasCursusAccess ? (
              <div className="profile42-pace-title">
                <strong>
                  Pace
                  <br />
                  53
                </strong>
              </div>
            ) : null}
            <div
              aria-label={
                hasCursusAccess
                  ? 'Common Core temposu'
                  : piscineTimer.running
                  ? `Havuz süresinin yüzde ${Math.round(piscineElapsedRatio * 100)} kadarlık kısmı tamamlandı`
                  : 'Havuz durduruldu, süre sonsuz'
              }
              className="profile42-blackhole"
              role={!hasCursusAccess && piscineTimer.running ? 'progressbar' : 'img'}
              aria-valuemin={!hasCursusAccess && piscineTimer.running ? 0 : undefined}
              aria-valuemax={!hasCursusAccess && piscineTimer.running ? 100 : undefined}
              aria-valuenow={!hasCursusAccess && piscineTimer.running ? Math.round(piscineElapsedRatio * 100) : undefined}
            >
              {!hasCursusAccess ? (
                <svg className="profile42-clock-ring" viewBox="0 0 100 100" aria-hidden="true">
                  <circle className="profile42-clock-track" cx="50" cy="50" r="47" />
                  <circle className="profile42-clock-fill" cx="50" cy="50" r="47" pathLength="100"
                    transform="rotate(-90 50 50)" strokeDasharray="100 100"
                    strokeDashoffset={100 * (1 - (piscineClockStopped ? 1 : piscineElapsedRatio))}
                    opacity={piscineClockStopped || piscineElapsedRatio > 0 ? 1 : 0} />
                </svg>
              ) : null}
              <strong>{piscineDays}</strong>
              <span>days</span>
            </div>
            <div className="profile42-time-left">
              <small>KALAN SÜRE</small>
              <strong>
                {piscineTimer.expired
                  ? 'Süren doldu'
                  : !hasCursusAccess && piscineTimer.running
                    ? `${piscineTimer.remainingDays} gün kaldı`
                    : '∞ gün kaldı'}
              </strong>
              {piscineTimer.expired ? <span>HAVUZ SÜRESİ SONA ERDİ</span> : null}
            </div>
          </article>
          <article className="profile42-contact">
            <div className="profile42-shortcuts">
              <Link
                href={scope === 'piscine' ? '/piscine' : '/cursus'}
                aria-label="Proje haritası"
              >
                <GitBranch />
              </Link>
              <Link href="/profiles" aria-label="Öğrenciler">
                <UsersRound />
              </Link>
            </div>
            <div className="profile42-contact-list">
              <p>
                <UserRound />
                <span>@{data.profile.username}</span>
              </p>
              <p>
                <CalendarDays />
                <span>
                  {new Intl.DateTimeFormat('tr-TR').format(
                    new Date(data.profile.createdAt),
                  )}
                </span>
              </p>
            </div>
          </article>
        </section>
        {hasCursusAccess ? (
          <section className="profile42-timeline">
            <div>
              <span>Common Core</span>
              <strong>{cursusStarted ? 'IN PROGRESS' : 'READY'}</strong>
            </div>
            <div className="profile42-milestones">
              {milestoneStates.map((milestone) => (
                <span className={milestone.state} key={milestone.label}>
                  <i>{milestone.state === 'passed' ? '✓' : '•'}</i>
                  {milestone.label}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        <section className="profile42-widgets">
          <article className="intra-widget agenda-widget">
            <header>
              <span>AGENDA</span>
              <nav aria-label="Agenda filter">
                <Button
                  variant="outline"
                  aria-pressed={agendaFilter === 'all'}
                  onClick={() => setAgendaFilter('all')}
                >
                  ALL EVENTS
                </Button>
                <Button
                  variant="outline"
                  aria-pressed={agendaFilter === 'project'}
                  onClick={() => setAgendaFilter('project')}
                >
                  PROJECTS
                </Button>
                <Button
                  variant="outline"
                  aria-pressed={agendaFilter === 'review'}
                  onClick={() => setAgendaFilter('review')}
                >
                  EVALUATIONS
                </Button>
              </nav>
            </header>
            {!filteredActivities.length ? (
              <div className="widget-empty">
                <CalendarDays />
                <strong>Ajanda boş</strong>
                <p>
                  Kayıt olduğun proje veya bekleyen değerlendirmen burada
                  görünecek.
                </p>
              </div>
            ) : (
              <div className="agenda-list">
                {filteredActivities.slice(0, 4).map((item) => {
                  const itemDate = new Date(item.date);
                  return (
                    <div className="agenda-entry" key={item.key}>
                      <time dateTime={item.date}>
                        <b>{itemDate.getDate()}</b>
                        <span>{monthLabel(itemDate)}</span>
                      </time>
                      <span>
                        <strong>{item.label}</strong>
                        <small>{item.detail}</small>
                      </span>
                      {item.requestId ? (
                        item.requestOwnerId === data.viewerId ? (
                          <span className="agenda-open-state">AÇIK</span>
                        ) : (
                          <Button
                            disabled={claiming !== null || data.viewerPiscineReadOnly}
                            onClick={() =>
                              void claimEvaluation(item.requestId!)
                            }
                          >
                            {claiming === item.requestId ? <Spinner /> : null}{' '}
                            Üstlen
                          </Button>
                        )
                      ) : (
                        <Link href={item.href} aria-label={`${item.label} aç`}>
                          <ChevronRight />
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </article>
          <article className="intra-widget evaluations-widget">
            <header>
              <span>DEĞERLENDİRME GEÇMİŞİ</span>
              <nav aria-label="Evaluation filter">
                <Button
                  variant="outline"
                  aria-pressed={reviewFilter === 'pending'}
                  onClick={() => setReviewFilter('pending')}
                >
                  BEKLEYENLER
                </Button>
                <Button
                  variant="outline"
                  aria-pressed={reviewFilter === 'all'}
                  onClick={() => setReviewFilter('all')}
                >
                  TÜMÜ
                </Button>
              </nav>
            </header>
            {!own ? (
              <div className="widget-empty">
                <MessageSquare />
                <strong>Private area</strong>
                <p>Evaluation tasks are only visible to the profile owner.</p>
              </div>
            ) : !visibleReviews.length ? (
              <div className="widget-empty">
                <span className="evaluation-smile">◡</span>
                <strong>NO EVALUATION YET</strong>
              </div>
            ) : (
              <div className="evaluation-mini-list">
                {visibleReviews.map((item) => (
                  <Link
                    href={
                      item.sessionId
                        ? projectEvaluationHref(
                            item.direction === 'received' ? data.profile.username : item.username,
                            item.scope,
                            item.item_id,
                            item.sessionId,
                          )
                        : projectHref(
                            item.direction === 'received'
                              ? data.profile.username
                              : item.username,
                            item.scope,
                            item.item_id,
                          ) +
                          '#review-' +
                          item.id
                    }
                    key={item.id}
                  >
                    <MessageSquare />
                    <span>
                      <strong>
                        {item.direction === 'received'
                          ? `Sana yapılan · ${item.title}`
                          : `Yaptığın · ${item.title}`}
                      </strong>
                      <small>
                        @{item.username} ·{' '}
                        {date(item.completed_at ?? item.created_at)}
                      </small>
                    </span>
                    <b className={item.status}>
                      {item.status === 'pending'
                        ? 'Bekliyor'
                        : `${item.score ?? '—'}/100`}
                    </b>
                  </Link>
                ))}
              </div>
            )}
          </article>
          <article className="intra-widget logtime-widget profile42-logtime">
            <header>
              <span>LOGTIME</span>
              <small>ONLINE TIME · EVENTS</small>
            </header>
            <ProfileLogtime logtime={data.logtime} dates={activityDates} />
          </article>
        </section>
        {error ? <LoadState error={error} retry={reload} /> : null}
        <section className="profile42-marks">
          <div className="profile42-mark-content">
            <header>
              <Select
                value={scope}
                onValueChange={(value) => {
                  if (value === 'piscine' || value === 'cursus')
                    setScope(value);
                }}
              >
                <SelectTrigger aria-label="Marks cursus">
                  <SelectValue>
                    {scope === 'piscine' ? 'C Piscine' : 'Common Core'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="piscine">C Piscine</SelectItem>
                  {hasCursusAccess ? (
                    <SelectItem value="cursus">Common Core</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            </header>
            {!marks.length && !pendingEnrollments.length ? (
              <div className="profile42-no-marks">
                <Clock3 />
                <span>No marks yet</span>
              </div>
            ) : (
              <div className="profile42-mark-list">
                {pendingEnrollments.map((item) => (
                  <Link
                    className="profile42-mark-row"
                    href={
                      own
                        ? `/projects/${item.scope}/${encodeURIComponent(item.item_id)}`
                        : projectHref(username, item.scope, item.item_id)
                    }
                    key={`pending-${item.scope}-${item.item_id}`}
                  >
                    <span>
                      <strong>{item.title}</strong>
                      <small>
                        {relativeAge(item.created_at)} · kayıtlı · teslim
                        bekleniyor
                      </small>
                    </span>
                    <b className="pending">
                      <Clock3 aria-hidden="true" />
                      <span className="sr-only">Teslim bekleniyor</span>
                    </b>
                  </Link>
                ))}
                {projects.map(({ latest, attempts }) => {
                  const retries = attempts.filter(
                    (attempt) => attempt.outcome === 'revision',
                  ).length;
                  if (attempts.length === 1)
                    return (
                      <Link
                        className="profile42-mark-row"
                        href={
                          (own && latest.scope === 'piscine'
                            ? `/projects/${latest.scope}/${encodeURIComponent(latest.item_id)}`
                            : projectHref(
                                username,
                                latest.scope,
                                latest.item_id,
                              )) +
                          '#attempt-' +
                          latest.id
                        }
                        key={latest.id}
                      >
                        <ProfileMarkIdentity mark={latest} />
                        <ProfileMarkScore mark={latest} />
                      </Link>
                    );
                  return (
                    <details
                      className="profile42-mark-project"
                      key={`${latest.scope}-${latest.item_id}`}
                    >
                      <summary className="profile42-mark-row">
                        <ProfileMarkIdentity
                          mark={latest}
                          retryCount={retries}
                          href={
                            own && latest.scope === 'piscine'
                              ? `/projects/${latest.scope}/${encodeURIComponent(latest.item_id)}`
                              : projectHref(
                                  username,
                                  latest.scope,
                                  latest.item_id,
                                )
                          }
                        />
                        <ChevronDown aria-hidden="true" />
                        <ProfileMarkScore mark={latest} />
                      </summary>
                      <div className="profile42-attempt-list">
                        {[...attempts]
                          .sort((left, right) => Number(right.effective) - Number(left.effective))
                          .map((attempt) => (
                          <Link
                            className="profile42-mark-row"
                            href={
                              (own && attempt.scope === 'piscine'
                                ? `/projects/${attempt.scope}/${encodeURIComponent(attempt.item_id)}`
                                : projectHref(
                                    username,
                                    attempt.scope,
                                    attempt.item_id,
                                  )) +
                              '#attempt-' +
                              attempt.id
                            }
                            key={attempt.id}
                          >
                            <ProfileMarkIdentity
                              mark={attempt}
                              attempt={attempt.attemptNumber}
                            />
                            <ProfileMarkScore mark={attempt} />
                          </Link>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </Frame>
  );
}

function ReviewRequest({
  data,
  evaluationId,
  saved,
}: {
  data: ProjectData;
  evaluationId: string;
  saved: () => void;
}) {
  const [reviewer, setReviewer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const available = data.peers.filter(
    (peer) =>
      !data.reviews.some(
        (review) =>
          review.evaluation_id === evaluationId &&
          review.reviewer_id === peer.id,
      ),
  );
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!reviewer || busy) return;
    setBusy(true);
    setError('');
    try {
      await requestJson('/api/peer-reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ evaluationId, reviewerId: reviewer }),
      });
      setSent(true);
      saved();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'İstek gönderilemedi.',
      );
    } finally {
      setBusy(false);
    }
  }
  if (sent)
    return (
      <output className="form-success">Değerlendirme isteği gönderildi.</output>
    );
  if (!available.length)
    return (
      <p className="people-muted">
        {data.peers.length
          ? 'Bu deneme için mevcut arkadaşlarına zaten istek gönderilmiş.'
          : 'Görüşme için başka bir yerel kullanıcı gerekiyor. Yönetici kullanıcı ekleyebilir.'}
      </p>
    );
  const label = available.find((peer) => peer.id === reviewer)?.displayName;
  return (
    <form className="peer-request" onSubmit={submit}>
      <div>
        <Label htmlFor={'reviewer-' + evaluationId}>
          Değerlendiren arkadaş
        </Label>
        <Select value={reviewer} onValueChange={setReviewer} disabled={busy}>
          <SelectTrigger id={'reviewer-' + evaluationId}>
            <SelectValue>{label ?? 'Bir kişi seç'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {available.map((peer) => (
              <SelectItem value={peer.id} key={peer.id}>
                {peer.displayName} (@{peer.username})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button type="submit" disabled={!reviewer || busy}>
        {busy ? <Spinner /> : <MessageSquare />}Görüşme iste
      </Button>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function ReviewForm({
  review,
  feedback,
  saved,
}: {
  review: PeerReview;
  feedback: boolean;
  saved: () => void;
}) {
  const [text, setText] = useState('');
  const [answers, setAnswers] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      review.rubric.criteria.map((criterion) => [criterion.id, false]),
    ),
  );
  const [rating, setRating] = useState<string | null>(null);
  const [clear, setClear] = useState(false);
  const [respectful, setRespectful] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || sent) return;
    setBusy(true);
    setError('');
    try {
      await requestJson('/api/peer-reviews/' + review.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          feedback
            ? {
                action: 'feedback',
                comment: text,
                rating: Number(rating),
                clear,
                respectful,
              }
            : { action: 'evaluate', comment: text, answers },
        ),
      });
      setSent(true);
      saved();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Geri bildirim kaydedilemedi.',
      );
    } finally {
      setBusy(false);
    }
  }
  if (sent) return <output className="form-success">Kaydedildi.</output>;
  const prefix = review.id + (feedback ? '-feedback' : '-evaluation');
  return (
    <form className="peer-form" onSubmit={submit}>
      <h4>
        {feedback ? 'Proje sahibinin görüşme mesajı' : review.rubric.title}
      </h4>
      {feedback ? (
        <>
          <Label htmlFor={prefix + '-rating'}>
            Görüşme sana ne kadar yardımcı oldu?
          </Label>
          <Select value={rating} onValueChange={setRating} disabled={busy}>
            <SelectTrigger id={prefix + '-rating'}>
              <SelectValue>
                {rating ? rating + ' / 5' : '1–5 arasında seç'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {['1', '2', '3', '4', '5'].map((value) => (
                <SelectItem key={value} value={value}>
                  {value} / 5
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="peer-check">
            <Checkbox
              id={prefix + '-clear'}
              checked={clear}
              onCheckedChange={setClear}
              disabled={busy}
            />
            <Label htmlFor={prefix + '-clear'}>Açıklamalar anlaşılırdı.</Label>
          </div>
          <div className="peer-check">
            <Checkbox
              id={prefix + '-respectful'}
              checked={respectful}
              onCheckedChange={setRespectful}
              disabled={busy}
            />
            <Label htmlFor={prefix + '-respectful'}>
              Görüşme saygılı ve yapıcıydı.
            </Label>
          </div>
        </>
      ) : review.rubric.criteria.length ? (
        <>
          <p className="people-muted">
            Birlikte doğruladığınız maddeleri işaretle. İşaretlenmeyen maddeler
            puan getirmez.
          </p>
          {review.rubric.criteria.map((criterion) => (
            <div className="peer-check" key={criterion.id}>
              <Checkbox
                id={prefix + criterion.id}
                checked={answers[criterion.id]}
                disabled={busy}
                onCheckedChange={(checked) =>
                  setAnswers((current) => ({
                    ...current,
                    [criterion.id]: checked,
                  }))
                }
              />
              <Label htmlFor={prefix + criterion.id}>
                {criterion.label} <small>+{criterion.points}</small>
              </Label>
            </div>
          ))}
          <p>
            Seçimlerin kaydedilir; nihai not proje sahibi de görüşme mesajını
            gönderdikten sonra açıklanır.
          </p>
        </>
      ) : (
        <p className="people-muted">
          Bu basit modülde ayrı kontrol listesi veya akran proje puanı yok.
          Yorumunu paylaşman yeterli.
        </p>
      )}
      <Label htmlFor={prefix + '-comment'}>
        {feedback ? 'Görüşmeyle ilgili yorumun' : 'Değerlendirme notların'}
      </Label>
      <Textarea
        id={prefix + '-comment'}
        value={text}
        onChange={(event) => setText(event.target.value)}
        minLength={3}
        maxLength={2000}
        required
        disabled={busy}
      />
      <p className="people-muted">
        Yorum bu özel oturumun diğer katılımcısına ve yöneticiye görünür.
        Kaydettikten sonra bu görüşmenin yanıtı değiştirilmez.
      </p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        disabled={busy || text.trim().length < 3 || (feedback && !rating)}
      >
        {busy ? <Spinner /> : <Check />}{' '}
        {feedback ? 'Mesajını gönder ve tamamla' : 'Değerlendirmeyi tamamla'}
      </Button>
    </form>
  );
}

function AdminEvaluationActions({
  mark,
  saved,
}: {
  mark: Mark;
  saved: () => void;
}) {
  const { ask, promptDialog } = useTextPromptDialog();
  const [busy, setBusy] = useState<'invalidate' | 'cheating' | null>(null);
  const [error, setError] = useState('');
  async function decide(action: 'invalidate' | 'cheating') {
    const label = action === 'cheating' ? 'Cheating (−53)' : 'Geçersiz (0)';
    const reason = await ask({
      title: `${label} kararı uygulansın mı?`,
      description: 'Bu işlem geçişi ve kazanılan XP’yi geri alır ve yönetici günlüğüne kaydedilir.',
      label: 'Karar gerekçesi',
      placeholder: 'Kararın nedenini yaz…',
      minimumLength: 3,
      confirmLabel: 'Evet, kararı uygula',
      destructive: true,
    });
    if (!reason) return;
    setBusy(action);
    setError('');
    try {
      await requestJson(
        `/api/admin/evaluations/${encodeURIComponent(mark.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, reason }),
        },
      );
      saved();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Yönetici kararı kaydedilemedi.',
      );
    } finally {
      setBusy(null);
    }
  }
  return (
    <section
      className="admin-evaluation-actions"
      aria-label="Yönetici proje kararları"
    >
      {promptDialog}
      <div>
        <ShieldAlert aria-hidden="true" />
        <span>
          <strong>Yönetici kararı</strong>
          <small>Bu işlem geçişi ve kazanılan XP’yi geri alır.</small>
        </span>
      </div>
      <Button
        variant="outline"
        disabled={busy !== null}
        onClick={() => void decide('invalidate')}
      >
        {busy === 'invalidate' ? <Spinner /> : <X />} Geçersiz say · 0
      </Button>
      <Button
        variant="outline"
        disabled={busy !== null}
        onClick={() => void decide('cheating')}
      >
        {busy === 'cheating' ? <Spinner /> : <ShieldAlert />} Cheating · −53
      </Button>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

export function ProjectScreen({
  username,
  scope,
  projectId,
}: {
  username: string;
  scope: string;
  projectId: string;
}) {
  const { data, error, reload } = useProfileData<ProjectData>(
    '/api' + projectHref(username, scope, projectId),
  );
  useEffect(() => {
    if (!data || !window.location.hash.startsWith('#attempt-')) return;
    const target = document.querySelector(window.location.hash);
    if (target instanceof HTMLDetailsElement) {
      target.open = true;
      requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
    }
  }, [data]);
  if (!data)
    return (
      <Frame>
        <LoadState error={error} retry={reload} />
      </Frame>
    );
  const own = data.viewerId === data.profile.id;
  const latest = data.marks[0] ?? null;
  const latestPending = latest ? pendingPeerEvaluation(latest) : false;
  return (
    <Frame>
      <Link
        className="profile-back"
        href={'/profiles/' + encodeURIComponent(username)}
      >
        <ArrowLeft /> {data.profile.displayName} profili
      </Link>
      <div className="people-heading">
        <span className="section-kicker">
          {scope === 'piscine' ? 'PISCINE' : 'COMMON CORE'} / PROJECT
        </span>
        <h1>{data.project.title}</h1>
        <p>
          @{data.profile.username} · {data.marks.length} kayıtlı deneme
          {data.viewerRole === 'owner' && !own
            ? ' · Yönetici inceleme görünümü'
            : ''}
        </p>
        <Button variant="outline" onClick={reload}>
          Görüşmeleri yenile
        </Button>
      </div>
      {error ? <LoadState error={error} retry={reload} /> : null}
      <section className="project-overview">
        <div className={'project-grade ' + (latestPending ? 'waiting' : latest?.outcome ?? 'waiting')}>
          <span>
            {latestPending
              ? 'Değerlendirme bekleniyor'
              : latest
              ? evaluationLabel(latest.outcome, latest.details)
              : 'Bekliyor'}
          </span>
          <strong>
            {latest && !latestPending ? (latest.combinedScore ?? latest.score) : '—'}
            {latest && !latestPending ? <small>/100</small> : null}
          </strong>
          <span>
            {latestPending
              ? 'İki tarafın mesajı bekleniyor'
              : latest?.combinedScore !== null && latest
              ? 'Birleşik not'
              : 'Son kayıtlı proje notu'}
          </span>
        </div>
        <div className="project-context">
          <h2>{data.profile.displayName}</h2>
          <p>
            {latest?.summary ??
              'Bu projeye kayıt olundu; ilk teslim ve değerlendirme bekleniyor.'}
          </p>
          {latest ? (
            <p className="people-muted">
              Kayıt: {latest.reviewer} · {date(latest.created_at)}
            </p>
          ) : null}
          {data.project.subjectUrl ? (
            <a href={data.project.subjectUrl} target="_blank" rel="noreferrer">
              Subject PDF’ini aç <ChevronRight />
            </a>
          ) : null}
          <p className="people-muted">
            Uygun başarısız denemelerde otomatik test ve akran puanının
            ortalaması alınır. Kritik kazanımlar ve geçme koşulları korunur.
            Formlar 53 uyarlamasıdır; resmi 42 ölçeği değildir.
          </p>
          {own && data.enrollment ? (
            <div className="workspace-location">
              <strong>Public GitHub deponu teslim et</strong>
              <p>
                GitHub&apos;da adı <code>{projectId}</code> olan public depoya
                egzersizlerini pushla. Teslim alanına depo bağlantısını
                bıraktığında sistem son commit&apos;i test edip değişmez
                arşivini hesabına kaydeder.
              </p>
              <Link
                className="evaluation-project-link"
                href={
                  scope === 'piscine'
                    ? '/piscine?project=' + encodeURIComponent(projectId)
                    : '/cursus'
                }
              >
                Teslim alanına git <ChevronRight />
              </Link>
            </div>
          ) : null}
        </div>
      </section>
      <section className="project-attempts">
        <h2>Denemeler ve değerlendirmeler</h2>
        {!data.marks.length ? (
          <div className="people-empty enrollment-waiting">
            <Clock3 />
            <h3>İlk teslim bekleniyor</h3>
            <p>
              Bu proje için kayıt oluşturuldu. Teslim ettiğinde değerlendirme
              geçmişi burada görünecek.
            </p>
          </div>
        ) : null}
        {[...data.marks]
          .sort((left, right) => Number(right.effective) - Number(left.effective))
          .map((mark) => (
          <details
            className={`project-attempt${mark.moderationAction ? ' moderated' : ''}`}
            id={'attempt-' + mark.id}
            key={mark.id}
          >
            <summary className="project-attempt-summary">
              <div>
                <span className="section-kicker">
                  {mark.effective && !pendingPeerEvaluation(mark) ? 'GEÇERLİ NOT · ' : ''}DENEME {mark.attemptNumber}
                </span>
                <h3>
                  {pendingPeerEvaluation(mark)
                    ? 'DEĞERLENDİRME BEKLENİYOR'
                    : mark.moderationAction === 'cheating'
                    ? 'CHEATING'
                    : mark.moderationAction === 'invalidated'
                      ? 'GEÇERSİZ'
                      : evaluationLabel(mark.outcome, mark.details)}{' '}
                  {!pendingPeerEvaluation(mark) ? `· ${mark.combinedScore ?? mark.score}/100` : ''}
                </h3>
                <time dateTime={mark.created_at}>{date(mark.created_at)}</time>
              </div>
              <span className="record-reviewer">
                {mark.moderationAction
                  ? 'Yönetici kararı'
                  : mark.combinedScore !== null
                    ? `Otomatik ${mark.score} + akran ${mark.peerScore} = ${mark.combinedScore}`
                    : mark.reviewer}
              </span>
              <ChevronDown
                className="project-attempt-chevron"
                aria-hidden="true"
              />
            </summary>
            <div className="project-attempt-body">
              <p>{mark.summary}</p>
              {mark.moderationAction ? (
                <output className="moderation-decision">
                  <ShieldAlert aria-hidden="true" />
                  <span>
                    <strong>
                      {mark.moderationAction === 'cheating'
                        ? 'Cheating · −53'
                        : 'Proje geçersiz sayıldı · 0'}
                    </strong>
                    <small>{mark.moderationReason}</small>
                  </span>
                </output>
              ) : null}
              {mark.hasArchive && data.viewerRole === 'owner' ? (
                <SubmissionArchive
                  id={mark.id}
                  admin
                />
              ) : !mark.hasArchive ? (
                <p className="people-muted">
                  Bu eski denemenin kaynak dosyaları arşivlenmemiş.
                </p>
              ) : null}
              {mark.details?.results.some(
                (result) => result.status === 'failed',
              ) ? (
                <details className="automatic-details">
                  <summary>Başarısız otomatik testler</summary>
                  {mark.details.results
                    .filter((result) => result.status === 'failed')
                    .map((result) => (
                      <p key={result.id}>
                        <strong>
                          {result.id} ·{' '}
                          {result.stage === 'review'
                            ? 'Kazanım incelemesi bekleniyor'
                            : 'Tekrar dene'}
                        </strong>
                        <br />
                        {result.message}
                      </p>
                    ))}
                </details>
              ) : null}
              <div className="peer-meetings">
                <h4>Akran görüşmeleri</h4>
                {data.reviews.filter(
                  (review) => review.evaluation_id === mark.id,
                ).length === 0 ? (
                  <p className="people-muted">
                    Bu denemede henüz akran görüşmesi yok.
                  </p>
                ) : null}
                {data.reviews
                  .filter((review) => review.evaluation_id === mark.id)
                  .map((review) => (
                    <article
                      className="peer-meeting"
                      key={review.id}
                      id={'review-' + review.id}
                    >
                      <div className="peer-meeting-heading">
                        <Link
                          href={
                            '/profiles/' +
                            encodeURIComponent(review.reviewerUsername)
                          }
                        >
                          {review.reviewerName}{' '}
                          <span>@{review.reviewerUsername}</span>
                        </Link>
                        <strong>
                          {review.status === 'pending'
                            ? 'Değerlendirme bekleniyor'
                            : !review.feedback_at && !review.decisionFinalized && data.viewerRole !== 'owner'
                              ? 'Proje sahibinin mesajı bekleniyor'
                            : review.score === null
                              ? 'Görüşme tamamlandı'
                              : 'Akran kontrolü · ' + review.score + '/100'}
                        </strong>
                      </div>
                      <p className="people-muted">
                        {review.completed_at
                          ? 'Tamamlandı: ' + date(review.completed_at)
                          : 'İstendi: ' + date(review.created_at)}
                      </p>
                      {review.sessionId &&
                      (review.reviewer_id === data.viewerId || own || data.viewerRole === 'owner') ? (
                        <Link
                          className="evaluation-project-link"
                          href={
                            review.sessionId
                              ? projectEvaluationHref(data.profile.username, scope, projectId, review.sessionId)
                              : '/evaluations'
                          }
                        >
                          {review.status === 'completed' && !review.feedback_at && !review.decisionFinalized && own
                            ? 'Mesajını yaz ve değerlendirmeyi tamamla'
                            : 'Özel değerlendirme oturumunu aç'} <ChevronRight />
                        </Link>
                      ) : null}
                      {review.status === 'completed' ? (
                        <>
                          {(review.feedback_at || review.decisionFinalized || data.viewerRole === 'owner') && review.rubric.criteria.length ? (
                            <details className="automatic-details">
                              <summary>İşaretlenen kontrol maddeleri</summary>
                              <div className="evaluation-readonly-checks">
                                {review.rubric.criteria.map((criterion) => <EvaluationCriterionRow key={criterion.id} criterion={criterion} checked={Boolean(review.answers?.[criterion.id])} />)}
                              </div>
                            </details>
                          ) : null}
                          <div className="peer-comment">
                            <span>Değerlendirenin yorumu</span>
                            <p>{review.reviewer_comment}</p>
                          </div>
                          {review.feedback_at ? (
                            <div className="peer-comment student-comment">
                              <span>
                                Proje sahibinin geri bildirimi ·{' '}
                                {review.feedback_rating}/5
                              </span>
                              <p>{review.student_comment}</p>
                              <p className="people-muted">
                                {review.feedback?.clear ? '✓' : '—'} Açıklamalar
                                anlaşılırdı ·{' '}
                                {review.feedback?.respectful ? '✓' : '—'}{' '}
                                Saygılı ve yapıcıydı
                              </p>
                            </div>
                          ) : own ? (
                            <ReviewForm
                              review={review}
                              feedback
                              saved={reload}
                            />
                          ) : (
                            <p className="people-muted">
                              Proje sahibinin geri bildirimi bekleniyor.
                            </p>
                          )}
                        </>
                      ) : null}
                    </article>
                  ))}
                {own && scope === 'cursus' ? (
                  <>
                    <p className="people-muted">
                      Görüşme isteğe bağlı. Teslim kodu arşivini yalnızca
                      yönetici açabilir.
                    </p>
                    <ReviewRequest
                      data={data}
                      evaluationId={mark.id}
                      saved={reload}
                    />
                  </>
                ) : null}
              </div>
              {data.viewerRole === 'owner' && !own ? (
                <AdminEvaluationActions mark={mark} saved={reload} />
              ) : null}
            </div>
          </details>
        ))}
      </section>
    </Frame>
  );
}
