'use client';

import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Code2,
  ClipboardCheck,
  Eye,
  EyeOff,
  ListChecks,
  LockKeyhole,
  ShieldCheck,
  ShieldAlert,
  UnlockKeyhole,
  UserRound,
  XCircle,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

import { MemberAvatar } from '@/components/member-avatar';
import { AppShell } from '@/components/app-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { requestJson } from '@/lib/client-api';
import {
  cursusProjectId,
  mainMilestones,
  piscineModules,
} from '@/lib/curriculum-data';
import { projectEvaluationHref } from '@/lib/project-reviews';

type EnrollmentItem = {
  scope: 'piscine' | 'cursus';
  itemId: string;
  title: string;
  createdAt: string;
};
type UserItem = {
  id: string;
  username: string;
  displayName: string;
  role: 'owner' | 'member';
  profileStaff: number | boolean;
  profileAdmin: number | boolean;
  createdAt: string;
  piscineComplete: number | boolean;
  cursusAccess: number | boolean;
  enrollments: EnrollmentItem[];
};
type EvaluationSessionItem = {
  id: string;
  status: 'open' | 'claimed' | 'completed' | 'cancelled';
  createdAt: string;
  scope: 'piscine' | 'cursus';
  itemId: string;
  title: string;
  ownerId: string;
  username: string;
  displayName: string;
  reviewerUsername: string | null;
  reviewerName: string | null;
};
type AdminViewMode = 'admin' | 'student';

function AdminViewSwitch({
  mode,
  busy,
  change,
}: {
  mode: AdminViewMode;
  busy: boolean;
  change: (mode: AdminViewMode) => void;
}) {
  return (
    <div className="admin-view-switch" aria-label="Yönetici görünüm modu">
      <Button
        disabled={busy || mode === 'student'}
        onClick={() => change('student')}
        variant="outline"
      >
        <UserRound /> Öğrenci görünümüne geç
      </Button>
      <Button
        disabled={busy || mode === 'admin'}
        onClick={() => change('admin')}
        variant="outline"
      >
        {busy ? <Spinner /> : <ShieldCheck />} Yönetici görünümüne geç
      </Button>
    </div>
  );
}

export default function UsersPage() {
  const router = useRouter();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [evaluationSessions, setEvaluationSessions] = useState<
    EvaluationSessionItem[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<AdminViewMode | null>(null);
  const [switchingView, setSwitchingView] = useState(false);
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [assigningBadge, setAssigningBadge] = useState<string | null>(null);
  const [cancellingEnrollment, setCancellingEnrollment] = useState<
    string | null
  >(null);

  useEffect(() => {
    let active = true;
    fetch('/api/users', {
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
      .then(async (response) => {
        if (response.status === 403) {
          router.replace('/');
          return null;
        }
        const result = (await response.json()) as {
          adminViewMode: AdminViewMode;
          users: UserItem[];
          evaluationSessions: EvaluationSessionItem[];
          error?: string;
        };
        if (!response.ok)
          throw new Error(result.error ?? 'Kullanıcılar alınamadı.');
        return result;
      })
      .then((result) => {
        if (active && result) {
          setViewMode(result.adminViewMode);
          setUsers(result.users);
          setEvaluationSessions(result.evaluationSessions ?? []);
        }
      })
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : 'Kullanıcılar alınamadı.',
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function changeViewMode(mode: AdminViewMode) {
    if (switchingView || viewMode === mode) return;
    setSwitchingView(true);
    setError('');
    try {
      await requestJson('/api/auth/view-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      window.location.assign(mode === 'student' ? '/' : '/users');
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Görünüm modu değiştirilemedi.',
      );
      setSwitchingView(false);
    }
  }

  async function unlockCursus(user: UserItem) {
    if (unlocking || !user.piscineComplete || user.cursusAccess) return;
    setUnlocking(user.id);
    setError('');
    setMessage('');
    try {
      await requestJson(
        `/api/users/${encodeURIComponent(user.id)}/cursus-access`,
        { method: 'POST' },
      );
      setUsers((current) =>
        current.map((item) =>
          item.id === user.id ? { ...item, cursusAccess: true } : item,
        ),
      );
      setMessage(`${user.displayName} için Common Core erişimi açıldı.`);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Common Core erişimi açılamadı.',
      );
    } finally {
      setUnlocking(null);
    }
  }

  async function cancelEnrollment(user: UserItem, enrollment: EnrollmentItem) {
    const key = `${user.id}:${enrollment.scope}:${enrollment.itemId}`;
    if (
      cancellingEnrollment ||
      !window.confirm(
        `${user.displayName} kullanıcısının ${enrollment.title} kaydı iptal edilsin mi? Bu işlem retry veya not oluşturmaz.`,
      )
    )
      return;
    setCancellingEnrollment(key);
    setError('');
    setMessage('');
    try {
      await requestJson(
        `/api/users/${encodeURIComponent(user.id)}/enrollments`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scope: enrollment.scope,
            projectId: enrollment.itemId,
          }),
        },
      );
      setUsers((current) =>
        current.map((item) =>
          item.id === user.id
            ? {
                ...item,
                enrollments: item.enrollments.filter(
                  (entry) =>
                    entry.scope !== enrollment.scope ||
                    entry.itemId !== enrollment.itemId,
                ),
              }
            : item,
        ),
      );
      setMessage(
        `${user.displayName} / ${enrollment.title} kaydı retry oluşturmadan iptal edildi.`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Proje kaydı iptal edilemedi.',
      );
    } finally {
      setCancellingEnrollment(null);
    }
  }

  async function setProfileBadge(user: UserItem, badge: 'staff' | 'admin') {
    if (assigningBadge) return;
    const enabled = badge === 'staff' ? !user.profileStaff : !user.profileAdmin;
    setAssigningBadge(`${user.id}:${badge}`);
    setError('');
    setMessage('');
    try {
      await requestJson(
        `/api/users/${encodeURIComponent(user.id)}/profile-badge`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ badge, enabled }),
        },
      );
      setUsers((current) =>
        current.map((item) =>
          item.id === user.id
            ? {
                ...item,
                [badge === 'staff' ? 'profileStaff' : 'profileAdmin']: enabled,
              }
            : item,
        ),
      );
      setMessage(
        enabled
          ? `${user.displayName} profiline ${badge.toUpperCase()} etiketi eklendi.`
          : `${user.displayName} profilindeki ${badge.toUpperCase()} etiketi kaldırıldı.`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Profil etiketi güncellenemedi.',
      );
    } finally {
      setAssigningBadge(null);
    }
  }

  const managedEnrollmentCount = users.reduce(
    (total, user) => total + user.enrollments.length,
    0,
  );

  if (!loading && viewMode === 'student') {
    return (
      <AppShell>
        <div className="users-shell admin-student-view-shell">
          <div className="users-content">
            <div className="users-heading">
              <span>ADMIN / VIEW MODE</span>
              <h1>Öğrenci görünümü etkin</h1>
              <p>
                Yönetici hesabın açık, fakat normal sayfalarda öğrenciye özel
                olmayan notlar, teslim kodları ve yönetim işlemleri gizleniyor.
              </p>
              <AdminViewSwitch
                mode="student"
                busy={switchingView}
                change={changeViewMode}
              />
              {error ? <p className="form-error" role="alert">{error}</p> : null}
            </div>
            <section className="admin-student-view-card">
              <EyeOff />
              <h2>Yönetici verileri kapalı</h2>
              <p>
                Siteyi öğrencilerin gördüğü izinler ve veri sınırlarıyla test
                ediyorsun. Yönetim ekranlarını açmak için yukarıdaki yönetici
                görünümü düğmesini kullan.
              </p>
            </section>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="users-shell">
        <div className="users-content">
          <div className="users-heading">
            <span>ADMIN / LOCAL ACCOUNTS</span>
            <h1>Kullanıcılar</h1>
            <p>
              Kayıt olan herkes kendi C havuzu ve ana eğitim ilerlemesine
              sahiptir. Yönetici yalnızca erişim ve teslim süreçlerini yönetir.
            </p>
            {viewMode === 'admin' ? (
              <AdminViewSwitch
                mode="admin"
                busy={switchingView}
                change={changeViewMode}
              />
            ) : null}
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            {message ? <p className="form-success">{message}</p> : null}
          </div>
          <div className="users-grid">
            <section className="user-list" aria-label="Kayıtlı kullanıcılar">
              <div className="user-list-title">
                <span>ACCOUNTS</span>
                <strong>{users.length.toString().padStart(2, '0')}</strong>
              </div>
              {loading ? (
                <div className="user-loading">
                  <Spinner /> Kullanıcılar yükleniyor
                </div>
              ) : (
                users.map((user) => (
                  <article className="user-row" key={user.id}>
                    <MemberAvatar id={user.id} name={user.displayName} />
                    <div>
                      <strong>
                        <Link
                          href={
                            '/profiles/' + encodeURIComponent(user.username)
                          }
                        >
                          {user.displayName}
                        </Link>
                        {user.profileStaff ? (
                          <span className="profile-badge profile-badge-staff">
                            <BadgeCheck /> STAFF
                          </span>
                        ) : null}
                        {user.profileAdmin ? (
                          <span className="profile-badge profile-badge-admin">
                            <ShieldAlert /> ADMIN
                          </span>
                        ) : null}
                      </strong>
                      <span>@{user.username}</span>
                      <small>
                        {user.piscineComplete
                          ? 'C Havuzu tamamlandı'
                          : 'C Havuzu devam ediyor'}{' '}
                        ·{' '}
                        {user.cursusAccess
                          ? 'Common Core açık'
                          : 'Common Core kilitli'}
                      </small>
                    </div>
                    <Badge variant="outline">
                      {user.role === 'owner' ? <ShieldCheck /> : <UserRound />}
                      {user.role === 'owner' ? 'Yönetici' : 'Öğrenci'}
                    </Badge>
                    <div className="user-admin-actions">
                      <Link
                        className="user-inspect-link"
                        href={'/users/' + encodeURIComponent(user.id)}
                      >
                        <Code2 /> Projeleri, notları ve kodları incele
                      </Link>
                      <Button
                        className="cursus-access-action"
                        disabled={
                          Boolean(user.cursusAccess) ||
                          !user.piscineComplete ||
                          unlocking === user.id
                        }
                        onClick={() => unlockCursus(user)}
                        variant="outline"
                      >
                        {user.cursusAccess ? (
                          <UnlockKeyhole />
                        ) : (
                          <LockKeyhole />
                        )}
                        {user.cursusAccess
                          ? 'Common Core açık'
                          : user.piscineComplete
                            ? unlocking === user.id
                              ? 'Açılıyor'
                              : 'Common Core aç'
                            : 'Havuz tamamlanmadı'}
                      </Button>
                      <Button
                        className={`profile-badge-action staff${user.profileStaff ? ' active' : ''}`}
                        disabled={assigningBadge !== null}
                        onClick={() => setProfileBadge(user, 'staff')}
                        variant="outline"
                      >
                        {assigningBadge === `${user.id}:staff` ? (
                          <Spinner />
                        ) : (
                          <BadgeCheck />
                        )}
                        {user.profileStaff
                          ? 'STAFF etiketini kaldır'
                          : 'STAFF olarak ata'}
                      </Button>
                      <Button
                        className={`profile-badge-action admin${user.profileAdmin ? ' active' : ''}`}
                        disabled={assigningBadge !== null}
                        onClick={() => setProfileBadge(user, 'admin')}
                        variant="outline"
                      >
                        {assigningBadge === `${user.id}:admin` ? (
                          <Spinner />
                        ) : (
                          <ShieldAlert />
                        )}
                        {user.profileAdmin
                          ? 'ADMIN etiketini kaldır'
                          : 'ADMIN etiketi ver'}
                      </Button>
                    </div>
                  </article>
                ))
              )}
            </section>
          </div>
          <section
            className="admin-enrollment-panel"
            aria-label="Öğrenci proje kayıtları"
          >
            <header>
              <span>
                <ListChecks /> <b>Aktif proje kayıtları</b>
                <small>
                  Tüm hesapların aktif kayıtları · yönetici iptali not veya
                  retry oluşturmaz.
                </small>
              </span>
              <strong>
                {managedEnrollmentCount.toString().padStart(2, '0')}
              </strong>
            </header>
            {!managedEnrollmentCount ? (
              <div className="admin-enrollment-empty">
                Aktif proje kaydı bulunmuyor.
              </div>
            ) : (
              <div className="admin-enrollment-list">
                {users.flatMap((user) =>
                  user.enrollments.map((enrollment) => {
                    const key = `${user.id}:${enrollment.scope}:${enrollment.itemId}`;
                    return (
                      <article className="admin-enrollment-row" key={key}>
                        <MemberAvatar id={user.id} name={user.displayName} />
                        <span>
                          <strong>{enrollment.title}</strong>
                          <small>
                            {enrollment.scope === 'piscine'
                              ? 'C Havuzu'
                              : 'Common Core'}{' '}
                            · @{user.username}
                          </small>
                        </span>
                        <Link
                          href={
                            '/profiles/' + encodeURIComponent(user.username)
                          }
                        >
                          {user.displayName}
                        </Link>
                        <Button
                          disabled={cancellingEnrollment !== null}
                          onClick={() => cancelEnrollment(user, enrollment)}
                          variant="outline"
                        >
                          {cancellingEnrollment === key ? (
                            <Spinner />
                          ) : (
                            <XCircle />
                          )}{' '}
                          {cancellingEnrollment === key
                            ? 'İptal ediliyor'
                            : 'Kaydı iptal et'}
                        </Button>
                      </article>
                    );
                  }),
                )}
              </div>
            )}
          </section>
          <section
            className="admin-evaluation-library"
            aria-label="Değerlendirme sayfaları"
          >
            <header>
              <span>
                <ClipboardCheck />
                <b>Değerlendirme sayfaları</b>
                <small>
                  Form şablonları ve oluşmuş özel oturumlar · salt okunur
                  yönetici erişimi
                </small>
              </span>
              <strong>
                {evaluationSessions.length.toString().padStart(2, '0')}
              </strong>
            </header>
            <details open>
              <summary>Havuz form şablonları</summary>
              <div className="admin-evaluation-template-links">
                {piscineModules.map((project) => (
                  <Link
                    key={project.id}
                    href={`/admin/evaluations/piscine/${encodeURIComponent(project.id)}`}
                  >
                    <Eye />
                    {project.title}
                  </Link>
                ))}
              </div>
            </details>
            <details>
              <summary>Common Core form şablonları</summary>
              <div className="admin-evaluation-template-links">
                {mainMilestones
                  .flatMap((milestone) => milestone.projects)
                  .map((title) => {
                    const id = cursusProjectId(title);
                    return (
                      <Link
                        key={id}
                        href={`/admin/evaluations/cursus/${encodeURIComponent(id)}`}
                      >
                        <Eye />
                        {title}
                      </Link>
                    );
                  })}
              </div>
            </details>
            <div className="admin-evaluation-sessions">
              <h2>Oluşmuş öğrenci oturumları</h2>
              {!evaluationSessions.length ? (
                <p>Henüz değerlendirme oturumu yok.</p>
              ) : (
                evaluationSessions.map((session) => (
                  <article key={session.id}>
                    <span>
                      <strong>
                        {session.title} · {session.displayName}
                      </strong>
                      <small>
                        @{session.username} · {session.status}
                        {session.reviewerUsername
                          ? ` · @${session.reviewerUsername}`
                          : ''}
                      </small>
                    </span>
                    <Link
                      href={
                        session.status === 'open'
                          ? `/admin/evaluations/${session.scope}/${encodeURIComponent(session.itemId)}`
                          : projectEvaluationHref(session.username, session.scope, session.itemId, session.id)
                      }
                    >
                      <Eye />{' '}
                      {session.status === 'open'
                        ? 'Şablonu gör'
                        : 'Oturumu gör'}
                    </Link>
                  </article>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
