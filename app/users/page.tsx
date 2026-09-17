'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  CalendarClock,
  Code2,
  ClipboardCheck,
  Eye,
  EyeOff,
  ListChecks,
  ListPlus,
  LockKeyhole,
  Play,
  ShieldCheck,
  ShieldAlert,
  Square,
  Trophy,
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
import type { PiscineTimer } from '@/lib/server/piscine-clock';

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
  piscineResult: 'passed' | 'failed' | null;
  cursusAccess: number | boolean;
  piscineTimer: PiscineTimer;
  enrollments: EnrollmentItem[];
};
type PiscineControl = {
  active: boolean;
  startedAt: string | null;
  endsAt: string | null;
  durationDays: number | null;
  ended: boolean;
  finalEndsAt: string | null;
  resultsPublishedAt: string | null;
  poolStudentCount: number;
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
  claimedAt: string | null;
  reviewSubmitted: number | boolean;
};
type AdminActivity = { id: string; detail: string; createdAt: string; adminName: string };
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
  const [piscine, setPiscine] = useState<PiscineControl | null>(null);
  const [poolDays, setPoolDays] = useState('');
  const [allPoolDays, setAllPoolDays] = useState('');
  const [dayChanges, setDayChanges] = useState<Record<string, string>>({});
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
  const [poolOperation, setPoolOperation] = useState<string | null>(null);
  const [activity, setActivity] = useState<AdminActivity[]>([]);
  const [reopening, setReopening] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    const response = await fetch('/api/users', {
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 403) {
      router.replace('/');
      return;
    }
    const result = (await response.json()) as {
      adminViewMode: AdminViewMode;
      users: UserItem[];
      piscine: PiscineControl | null;
      evaluationSessions: EvaluationSessionItem[];
      activity: AdminActivity[];
      error?: string;
    };
    if (!response.ok)
      throw new Error(result.error ?? 'Kullanıcılar alınamadı.');
    setViewMode(result.adminViewMode);
    setUsers(result.users);
    setPiscine(result.piscine);
    setEvaluationSessions(result.evaluationSessions ?? []);
    setActivity(result.activity ?? []);
  }, [router]);

  useEffect(() => {
    let active = true;
    loadAdminData()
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
  }, [loadAdminData]);

  async function reopenEvaluation(session: EvaluationSessionItem) {
    if (reopening || !window.confirm(`${session.displayName} · ${session.title} değerlendirmesi yeniden üstlenilebilir olsun mu?`)) return;
    setReopening(session.id);
    setError('');
    try {
      await requestJson(`/api/admin/evaluation-requests/${session.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reopen' }),
      });
      await loadAdminData();
      setMessage('Değerlendirme yeniden öğrencilere açıldı.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Değerlendirme yeniden açılamadı.');
    } finally { setReopening(null); }
  }

  async function startPiscine() {
    if (poolOperation) return;
    const durationDays = Number(poolDays);
    if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3650) {
      setError('Havuz süresini 1 ile 3650 arasında tam gün olarak gir.');
      return;
    }
    const count = piscine?.poolStudentCount ?? 0;
    if (!window.confirm(
      `Havuz ${durationDays} gün için başlatılacak. ${count} havuz öğrencisinin tüm havuz projeleri, teslimleri ve notları kalıcı olarak silinecek. Common Core öğrencileri etkilenmeyecek. Devam edilsin mi?`,
    )) return;
    const confirmation = window.prompt(
      'Bu işlem geri alınamaz. Onaylamak için HAVUZU BAŞLAT yaz:',
    );
    if (confirmation !== 'HAVUZU BAŞLAT') {
      setError('Havuz başlatılmadı; doğrulama metni eşleşmedi.');
      return;
    }
    setPoolOperation('start');
    setError('');
    setMessage('');
    try {
      const result = await requestJson<{ affectedUsers: number }>(
        '/api/admin/piscine',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'start', durationDays, confirmation }),
        },
      );
      await loadAdminData();
      setMessage(
        `Havuz ${durationDays} gün için başlatıldı. ${result.affectedUsers} havuz öğrencisinin eski havuz ilerlemesi temizlendi.`,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Havuz başlatılamadı.');
    } finally {
      setPoolOperation(null);
    }
  }

  async function stopPiscine() {
    if (poolOperation || !piscine?.active) return;
    if (!window.confirm(
      'Havuz durdurulsun mu? Öğrencilerin kayıtları silinmeyecek; kalan süreleri sonsuz görünecek.',
    )) return;
    setPoolOperation('stop');
    setError('');
    setMessage('');
    try {
      await requestJson('/api/admin/piscine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'stop', confirmation: 'HAVUZU DURDUR' }),
      });
      await loadAdminData();
      setMessage('Havuz durduruldu. Havuz öğrencilerinin süresi artık sonsuz görünüyor.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Havuz durdurulamadı.');
    } finally {
      setPoolOperation(null);
    }
  }

  async function changeUserDays(user: UserItem) {
    if (poolOperation || user.cursusAccess || !piscine?.active) return;
    const deltaDays = Number(dayChanges[user.id]);
    if (!Number.isInteger(deltaDays) || deltaDays === 0) {
      setError('Eklenecek gün için pozitif, eksiltilecek gün için negatif tam sayı gir.');
      return;
    }
    const signed = deltaDays > 0 ? `+${deltaDays}` : String(deltaDays);
    if (!window.confirm(`${user.displayName} için havuz süresi ${signed} gün değiştirilsin mi?`))
      return;
    setPoolOperation(`days:${user.id}`);
    setError('');
    setMessage('');
    try {
      const result = await requestJson<{ piscineTimer: PiscineTimer }>(
        `/api/admin/piscine/users/${encodeURIComponent(user.id)}/days`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deltaDays }),
        },
      );
      setUsers((current) => current.map((item) =>
        item.id === user.id ? { ...item, piscineTimer: result.piscineTimer } : item,
      ));
      setDayChanges((current) => ({ ...current, [user.id]: '' }));
      setMessage(`${user.displayName} için havuz süresi ${signed} gün değiştirildi.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Kullanıcının süresi değiştirilemedi.');
    } finally {
      setPoolOperation(null);
    }
  }

  async function changeAllPoolDays() {
    if (poolOperation || !piscine?.active) return;
    const deltaDays = Number(allPoolDays);
    if (!Number.isInteger(deltaDays) || deltaDays === 0) {
      setError('Tüm havuz için pozitif veya negatif, sıfırdan farklı tam gün gir.');
      return;
    }
    const signed = deltaDays > 0 ? `+${deltaDays}` : String(deltaDays);
    if (!window.confirm(
      `${piscine.poolStudentCount} havuz öğrencisinin süresi ${signed} gün değiştirilecek. Common Core öğrencileri etkilenmeyecek. Devam edilsin mi?`,
    )) return;
    setPoolOperation('all-days');
    setError('');
    setMessage('');
    try {
      const result = await requestJson<{ affectedUsers: number }>(
        '/api/admin/piscine',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deltaDays,
            confirmation: 'TÜM HAVUZA UYGULA',
          }),
        },
      );
      setAllPoolDays('');
      await loadAdminData();
      setMessage(`${result.affectedUsers} havuz öğrencisinin süresi ${signed} gün değiştirildi.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Toplu gün değişikliği uygulanamadı.');
    } finally {
      setPoolOperation(null);
    }
  }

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
          <section
            className={`piscine-control-panel${piscine?.active ? ' active' : ''}`}
            aria-label="Havuz zaman yönetimi"
          >
            <header>
              <span>
                <CalendarClock />
                <b>Havuz zaman yönetimi</b>
                <small>
                  Yalnızca Common Core'a geçmemiş havuz öğrencilerine uygulanır.
                </small>
              </span>
              <strong>
                {piscine?.resultsPublishedAt
                  ? 'SONUÇLAR YAYINLANDI'
                  : piscine?.ended
                    ? 'KARAR BEKLİYOR'
                  : piscine?.active
                    ? 'ÇALIŞIYOR'
                    : 'DURDURULDU'}
              </strong>
            </header>
            <div className="piscine-control-body">
              <div className="piscine-control-stats">
                <span>
                  <small>HAVUZ ÖĞRENCİSİ</small>
                  <strong>{piscine?.poolStudentCount ?? 0}</strong>
                </span>
                <span>
                  <small>BAŞLANGIÇ SÜRESİ</small>
                  <strong>{piscine?.durationDays ? `${piscine.durationDays} gün` : '—'}</strong>
                </span>
                <span>
                  <small>BİTİŞ</small>
                  <strong>
                    {piscine?.active && (piscine.finalEndsAt ?? piscine.endsAt)
                      ? new Intl.DateTimeFormat('tr-TR', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }).format(new Date(piscine.finalEndsAt ?? piscine.endsAt!))
                      : 'Sonsuz'}
                  </strong>
                </span>
              </div>
              <div className="piscine-control-actions">
                <label>
                  <span>Süre (gün)</span>
                  <input
                    disabled={poolOperation !== null}
                    min="1"
                    max="3650"
                    step="1"
                    inputMode="numeric"
                    value={poolDays}
                    onChange={(event) => setPoolDays(event.target.value)}
                    placeholder="Örn. 26"
                    type="number"
                  />
                </label>
                <Button
                  disabled={poolOperation !== null}
                  onClick={startPiscine}
                  variant="outline"
                >
                  {poolOperation === 'start' ? <Spinner /> : <Play />}
                  {piscine?.active ? 'Yeni havuz başlat' : 'Havuz başlat'}
                </Button>
                <Button
                  className="piscine-stop-action"
                  disabled={poolOperation !== null || !piscine?.active || piscine.ended || Boolean(piscine.resultsPublishedAt)}
                  onClick={stopPiscine}
                  variant="outline"
                >
                  {poolOperation === 'stop' ? <Spinner /> : <Square />}
                  Havuz durdur
                </Button>
                <label className="piscine-all-days-field">
                  <span>Tüm havuza gün ekle / eksilt</span>
                  <input
                    disabled={!piscine?.active || Boolean(piscine?.resultsPublishedAt)}
                    inputMode="numeric"
                    max="3650"
                    min="-3650"
                    onChange={(event) => setAllPoolDays(event.target.value)}
                    placeholder="+5 veya -2"
                    step="1"
                    type="number"
                    value={allPoolDays}
                  />
                </label>
                <Button
                  disabled={poolOperation !== null || !piscine?.active || Boolean(piscine?.resultsPublishedAt)}
                  onClick={changeAllPoolDays}
                  variant="outline"
                >
                  {poolOperation === 'all-days' ? <Spinner /> : <ListPlus />}
                  Tüm havuza uygula
                </Button>
                {(piscine?.ended || piscine?.resultsPublishedAt) ? (
                  <Link className="piscine-results-link" href="/results">
                    <Trophy />
                    {piscine.resultsPublishedAt ? 'Yayımlanan sonuçlar' : 'Sonuçları düzenle'}
                  </Link>
                ) : null}
              </div>
              <p>
                Yeni havuz başlatmak yalnızca havuz öğrencilerinin proje
                kayıtlarını, teslimlerini, değerlendirmelerini ve notlarını
                temizler. Common Core verileri korunur.
              </p>
            </div>
          </section>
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
                      {!user.cursusAccess ? (
                        <small
                          className={`user-piscine-time${user.piscineTimer.expired ? ' expired' : ''}`}
                        >
                          {user.piscineTimer.expired
                            ? 'Havuz süresi doldu'
                            : user.piscineTimer.running
                              ? `${user.piscineTimer.remainingDays} gün kaldı${user.piscineTimer.extraDays ? ` · fark ${user.piscineTimer.extraDays > 0 ? '+' : ''}${user.piscineTimer.extraDays} gün` : ''}`
                              : 'Havuz süresi sonsuz'}
                        </small>
                      ) : null}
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
                          Boolean(piscine?.active) ||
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
                            ? piscine?.active
                              ? user.piscineResult === 'failed'
                                ? 'Havuz sonucu: kaldı'
                                : 'Sonuç ekranından yönetilir'
                              : unlocking === user.id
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
                      {!user.cursusAccess ? (
                        <div className="piscine-day-control">
                          <label htmlFor={`pool-days-${user.id}`}>
                            Gün ekle / eksilt
                          </label>
                          <input
                            id={`pool-days-${user.id}`}
                            type="number"
                            step="1"
                            placeholder="+5 / -2"
                            disabled={!piscine?.active || poolOperation !== null || Boolean(piscine?.resultsPublishedAt)}
                            value={dayChanges[user.id] ?? ''}
                            onChange={(event) => setDayChanges((current) => ({
                              ...current,
                              [user.id]: event.target.value,
                            }))}
                          />
                          <Button
                            disabled={!piscine?.active || poolOperation !== null || Boolean(piscine?.resultsPublishedAt)}
                            onClick={() => changeUserDays(user)}
                            variant="outline"
                          >
                            {poolOperation === `days:${user.id}` ? <Spinner /> : <ListPlus />}
                            Uygula
                          </Button>
                        </div>
                      ) : null}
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
              <h2>Değerlendirme oturumları</h2>
              <p>Aynı anda en fazla 2 bekleyen görev. 24 saat içinde not verilmeyen görevler yeniden açılır.</p>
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
                        @{session.username} · {{ open: 'Değerlendiren bekliyor', claimed: session.reviewSubmitted ? 'Öğrenci yanıtı bekliyor' : 'Değerlendirme sürüyor', completed: 'Tamamlandı', cancelled: 'İptal edildi' }[session.status]}
                        {session.reviewerUsername
                          ? ` · @${session.reviewerUsername}`
                          : ''}
                      </small>
                    </span>
                    {session.status === 'claimed' && !session.reviewSubmitted && !piscine?.resultsPublishedAt ? (
                      <Button variant="outline" disabled={reopening !== null} onClick={() => void reopenEvaluation(session)}>
                        {reopening === session.id ? <Spinner /> : null} Yeniden aç
                      </Button>
                    ) : null}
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
            <details className="admin-activity">
              <summary>Yönetici işlem geçmişi <span>Son {activity.length} işlem</span></summary>
              {activity.length ? activity.map((item) => (
                <article key={item.id}>
                  <p>{item.detail}</p>
                  <small>{item.adminName} · {new Date(item.createdAt).toLocaleString('tr-TR')}</small>
                </article>
              )) : <p>Henüz kaydedilmiş yönetici işlemi yok.</p>}
            </details>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
