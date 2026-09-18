'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  CalendarClock,
  Code2,
  Coins,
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
  Trash2,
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
import { useConfirmationDialog } from '@/components/confirmation-dialog';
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
  role: 'owner' | 'staff' | 'member';
  profileStaff: number | boolean;
  profileAdmin: number | boolean;
  evaluationPoints: number;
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
type EvaluationLogItem = {
  id: string; requestId: string;
  eventType: 'opened' | 'claimed' | 'cancelled_by_reviewer' | 'cancelled_by_owner' | 'cancelled_by_admin' | 'expired' | 'completed' | 'reopened' | 'admin_reopened';
  detail: string; createdAt: string; scope: string; itemId: string; title: string;
  ownerId: string; ownerUsername: string; ownerName: string;
  reviewerId: string | null; reviewerUsername: string | null; reviewerName: string | null;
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
  const { confirm, confirmationDialog } = useConfirmationDialog();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [evaluationSessions, setEvaluationSessions] = useState<
    EvaluationSessionItem[]
  >([]);
  const [piscine, setPiscine] = useState<PiscineControl | null>(null);
  const [poolDays, setPoolDays] = useState('');
  const [allPoolDays, setAllPoolDays] = useState('');
  const [allPoolPoints, setAllPoolPoints] = useState('');
  const [dayChanges, setDayChanges] = useState<Record<string, string>>({});
  const [pointChanges, setPointChanges] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<AdminViewMode | null>(null);
  const [switchingView, setSwitchingView] = useState(false);
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [assigningBadge, setAssigningBadge] = useState<string | null>(null);
  const [deletingUser, setDeletingUser] = useState<string | null>(null);
  const [cancellingEnrollment, setCancellingEnrollment] = useState<
    string | null
  >(null);
  const [poolOperation, setPoolOperation] = useState<string | null>(null);
  const [activity, setActivity] = useState<AdminActivity[]>([]);
  const [reopening, setReopening] = useState<string | null>(null);
  const [evaluationLogs, setEvaluationLogs] = useState<EvaluationLogItem[]>([]);
  const [evaluationLogUser, setEvaluationLogUser] = useState('all');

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
      evaluationLogs: EvaluationLogItem[];
      activity: AdminActivity[];
      error?: string;
    };
    if (!response.ok)
      throw new Error(result.error ?? 'Kullanıcılar alınamadı.');
    setViewMode(result.adminViewMode);
    setUsers(result.users);
    setPiscine(result.piscine);
    setEvaluationSessions(result.evaluationSessions ?? []);
    setEvaluationLogs(result.evaluationLogs ?? []);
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
    if (reopening || !await confirm({
      title: 'Değerlendirme yeniden açılsın mı?',
      description: `${session.displayName} · ${session.title} değerlendirmesi yeniden üstlenilebilir olacak.`,
    })) return;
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
    if (!await confirm({
      title: 'Havuz başlatılsın mı?',
      description: `Havuz ${durationDays} gün için başlatılacak. ${count} havuz öğrencisinin mevcut projeleri, teslimleri, notları ve değerlendirmeleri korunacak.`,
      confirmLabel: 'Evet, başlat',
    })) return;
    const confirmation = 'HAVUZU BAŞLAT';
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
        `Havuz ${durationDays} gün için başlatıldı. ${result.affectedUsers} öğrencinin mevcut verileri korundu.`,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Havuz başlatılamadı.');
    } finally {
      setPoolOperation(null);
    }
  }

  async function stopPiscine() {
    if (poolOperation || !piscine?.active) return;
    if (!await confirm({
      title: 'Havuz durdurulsun mu?',
      description: 'Öğrencilerin kayıtları silinmeyecek; kalan süreleri sonsuz görünecek.',
      confirmLabel: 'Evet, durdur',
      destructive: true,
    })) return;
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
    if (!await confirm({
      title: 'Öğrencinin süresi değiştirilsin mi?',
      description: `${user.displayName} için havuz süresi ${signed} gün değiştirilecek.`,
    }))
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
    if (!await confirm({
      title: 'Tüm havuzun süresi değiştirilsin mi?',
      description: `${piscine.poolStudentCount} havuz öğrencisinin süresi ${signed} gün değiştirilecek. Common Core öğrencileri etkilenmeyecek.`,
    })) return;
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

  async function changeEvaluationPoints(user?: UserItem) {
    if (poolOperation) return;
    const raw = user ? pointChanges[user.id] : allPoolPoints;
    const delta = Number(raw);
    if (!Number.isInteger(delta) || delta === 0 || delta < -100 || delta > 100) {
      setError('Ev.P değişikliği -100 ile 100 arasında, sıfırdan farklı bir tam sayı olmalı.');
      return;
    }
    const signed = delta > 0 ? `+${delta}` : String(delta);
    const target = user ? `${user.displayName} (@${user.username})` : `${piscine?.poolStudentCount ?? 0} güncel havuz öğrencisi`;
    if (!await confirm({
      title: 'Ev.P değişikliği uygulansın mı?',
      description: `${target} için Ev.P ${signed} değiştirilecek. Bakiye -5 ile 100 arasında tutulacak.`,
    })) return;
    const operation = user ? `points:${user.id}` : 'all-points';
    setPoolOperation(operation);
    setError('');
    setMessage('');
    try {
      const result = await requestJson<{ affectedUsers: number; evaluationPoints: number | null }>(
        '/api/admin/evaluation-points', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            operationId: crypto.randomUUID(),
            targetScope: user ? 'user' : 'piscine',
            userId: user?.id,
            delta,
            confirmation: user ? undefined : 'TÜM HAVUZA EV.P UYGULA',
          }),
        },
      );
      if (user) {
        setPointChanges((current) => ({ ...current, [user.id]: '' }));
        setUsers((current) => current.map((item) => item.id === user.id
          ? { ...item, evaluationPoints: result.evaluationPoints ?? item.evaluationPoints }
          : item));
        setMessage(`${user.displayName} için Ev.P ${signed} uygulandı. Yeni bakiye: ${result.evaluationPoints}.`);
      } else {
        setAllPoolPoints('');
        await loadAdminData();
        setMessage(`${result.affectedUsers} havuz öğrencisine Ev.P ${signed} uygulandı.`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Ev.P değişikliği uygulanamadı.');
    } finally { setPoolOperation(null); }
  }

  async function resetPiscineData(kind: 'projects' | 'evaluations') {
    if (poolOperation) return;
    const projects = kind === 'projects';
    const confirmation = projects
      ? 'TÜM HAVUZ PROJELERİNİ SİL'
      : 'TÜM HAVUZ DEĞERLENDİRMELERİNİ SİL';
    const explanation = projects
      ? 'Tüm havuz öğrencilerinin proje kayıtları, ilerlemeleri, teslimleri, notları ve bunlara bağlı değerlendirmeleri kalıcı olarak silinecek.'
      : 'Tüm havuz öğrencilerinin değerlendirme çağrıları, akran formları ve değerlendirme logları silinecek. Otomatik proje teslimleri korunacak.';
    if (!await confirm({
      title: projects ? 'Tüm havuz projeleri silinsin mi?' : 'Tüm havuz değerlendirmeleri silinsin mi?',
      description: `${explanation} Common Core verileri etkilenmeyecek. Bu işlem geri alınamaz.`,
      confirmLabel: 'Evet, kalıcı olarak sil',
      destructive: true,
    })) return;
    setPoolOperation(`reset-${kind}`);
    setError('');
    setMessage('');
    try {
      await requestJson('/api/admin/piscine', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: projects ? 'reset_projects' : 'reset_evaluations', confirmation }),
      });
      await loadAdminData();
      setMessage(projects ? 'Tüm havuz proje verileri temizlendi.' : 'Tüm havuz değerlendirme verileri temizlendi.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Havuz verileri temizlenemedi.');
    } finally { setPoolOperation(null); }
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
    if (cancellingEnrollment || !await confirm({
      title: 'Proje kaydı iptal edilsin mi?',
      description: `${user.displayName} kullanıcısının ${enrollment.title} kaydı iptal edilecek. Bu işlem retry veya not oluşturmaz.`,
      confirmLabel: 'Evet, iptal et',
      destructive: true,
    }))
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
      const result = await requestJson<{ role: UserItem['role'] }>(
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
                role: result.role,
                profileStaff: badge === 'staff' ? enabled : false,
                profileAdmin: badge === 'admin' ? enabled : false,
              }
            : item,
        ),
      );
      setMessage(
        enabled
          ? `${user.displayName} gerçek ${badge.toUpperCase()} rolüne atandı.`
          : `${user.displayName} öğrenci rolüne döndürüldü.`,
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

  async function deleteStudent(user: UserItem) {
    if (deletingUser || user.role !== 'member' || user.profileStaff || user.profileAdmin) return;
    if (!await confirm({
      title: 'Öğrenci hesabı tamamen silinsin mi?',
      description: `${user.displayName} (@${user.username}) hesabı; profil, projeler, notlar, değerlendirmeler, oturumlar ve teslim arşivleriyle birlikte kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
      confirmLabel: 'Evet, hesabı sil',
      destructive: true,
    })) return;
    setDeletingUser(user.id);
    setError('');
    setMessage('');
    try {
      await requestJson(`/api/users/${encodeURIComponent(user.id)}`, { method: 'DELETE' });
      await loadAdminData();
      setMessage(`${user.displayName} hesabı tamamen silindi.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Öğrenci hesabı silinemedi.');
    } finally {
      setDeletingUser(null);
    }
  }

  const managedEnrollmentCount = users.reduce(
    (total, user) => total + user.enrollments.length,
    0,
  );

  if (!loading && viewMode === 'student') {
    return (
      <AppShell>
        {confirmationDialog}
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
      {confirmationDialog}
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
                <label className="piscine-all-points-field">
                  <span>Tüm havuza Ev.P ekle / sil</span>
                  <input
                    disabled={!piscine?.active || Boolean(piscine?.resultsPublishedAt)}
                    inputMode="numeric"
                    max="100"
                    min="-100"
                    onChange={(event) => setAllPoolPoints(event.target.value)}
                    placeholder="+5 veya -2"
                    step="1"
                    type="number"
                    value={allPoolPoints}
                  />
                </label>
                <Button
                  disabled={poolOperation !== null || !piscine?.active || Boolean(piscine?.resultsPublishedAt)}
                  onClick={() => changeEvaluationPoints()}
                  variant="outline"
                >
                  {poolOperation === 'all-points' ? <Spinner /> : <Coins />}
                  Ev.P uygula
                </Button>
                {(piscine?.ended || piscine?.resultsPublishedAt) ? (
                  <Link className="piscine-results-link" href="/results">
                    <Trophy />
                    {piscine.resultsPublishedAt ? 'Yayımlanan sonuçlar' : 'Sonuçları düzenle'}
                  </Link>
                ) : null}
              </div>
              <div className="piscine-destructive-actions">
                <span><ShieldAlert /><b>Havuza özel veri temizleme</b><small>Havuzu başlatmak artık hiçbir proje veya değerlendirmeyi silmez.</small></span>
                <Button disabled={poolOperation !== null} onClick={() => resetPiscineData('evaluations')} variant="outline">
                  {poolOperation === 'reset-evaluations' ? <Spinner /> : <Trash2 />} Tüm değerlendirmeleri sil
                </Button>
                <Button className="danger" disabled={poolOperation !== null} onClick={() => resetPiscineData('projects')} variant="outline">
                  {poolOperation === 'reset-projects' ? <Spinner /> : <Trash2 />} Tüm projeleri sil
                </Button>
              </div>
              <p>
                Yeni havuz başlatmak yalnızca süreyi ve güncel katılımcıları yeniler.
                Proje veya değerlendirme silmek için yukarıdaki ayrı, doğrulama metinli işlemleri kullan.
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
                       <small className="user-evaluation-points">Ev.P {user.evaluationPoints} / 100</small>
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
                      {user.role === 'owner' ? <ShieldCheck /> : user.role === 'staff' ? <BadgeCheck /> : <UserRound />}
                      {user.role === 'owner' ? 'Yönetici' : user.role === 'staff' ? 'Staff' : 'Öğrenci'}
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
                          ? 'STAFF rolünü kaldır'
                          : 'STAFF rolü ver'}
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
                          ? 'ADMIN rolünü kaldır'
                          : 'ADMIN rolü ver'}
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
                      <div className="evaluation-point-control">
                        <label htmlFor={`evaluation-points-${user.id}`}>Ev.P ekle / sil</label>
                        <input
                          id={`evaluation-points-${user.id}`}
                          type="number"
                          min="-100"
                          max="100"
                          step="1"
                          placeholder="+5 / -2"
                          disabled={poolOperation !== null}
                          value={pointChanges[user.id] ?? ''}
                          onChange={(event) => setPointChanges((current) => ({
                            ...current, [user.id]: event.target.value,
                          }))}
                        />
                        <Button disabled={poolOperation !== null} onClick={() => changeEvaluationPoints(user)} variant="outline">
                          {poolOperation === `points:${user.id}` ? <Spinner /> : <Coins />} Uygula
                        </Button>
                      </div>
                      {user.role === 'member' && !user.profileStaff && !user.profileAdmin ? (
                        <Button
                          className="delete-user-action"
                          disabled={deletingUser !== null || poolOperation !== null}
                          onClick={() => deleteStudent(user)}
                          variant="outline"
                        >
                          {deletingUser === user.id ? <Spinner /> : <Trash2 />}
                          Hesabı tamamen sil
                        </Button>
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
              <p>Aynı anda en fazla 2 bekleyen görev. 6 saat içinde iki tarafça tamamlanmayan oturum iptal edilir; proje sahibi yeniden açar.</p>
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
            <section className="admin-evaluation-logs" aria-label="Evaluation logs">
              <header>
                <span><ClipboardCheck /><b>Evaluation logs</b><small>Üstlenme, iptal, süre aşımı ve tamamlanma geçmişi</small></span>
                <label>
                  <span>Kullanıcıya göre filtrele</span>
                  <select value={evaluationLogUser} onChange={(event) => setEvaluationLogUser(event.target.value)}>
                    <option value="all">Tüm kullanıcılar</option>
                    {users.map((item) => <option key={item.id} value={item.id}>{item.displayName} · @{item.username}</option>)}
                  </select>
                </label>
              </header>
              <div>
                {evaluationLogs.filter((item) => evaluationLogUser === 'all' || item.ownerId === evaluationLogUser || item.reviewerId === evaluationLogUser).map((item) => {
                  const cancelled = ['cancelled_by_reviewer', 'cancelled_by_owner', 'cancelled_by_admin', 'expired'].includes(item.eventType);
                  const actor = ['admin_reopened', 'cancelled_by_admin'].includes(item.eventType)
                    ? 'Yönetici'
                    : item.eventType === 'cancelled_by_owner' ? `@${item.ownerUsername}`
                    : item.reviewerUsername ? `@${item.reviewerUsername}` : `@${item.ownerUsername}`;
                  const action = ({
                    opened: 'projeyi değerlendirmeye açtı',
                    claimed: `@${item.ownerUsername} kullanıcısının projesini üstlendi`,
                    cancelled_by_reviewer: 'üstlendiği değerlendirmeyi bıraktı',
                    cancelled_by_owner: 'projeden çıkarak açık değerlendirmeyi kapattı',
                    cancelled_by_admin: 'değerlendirmeyi yönetici kararıyla kapattı',
                    expired: 'süre aşımı nedeniyle değerlendirmeyi kapattı',
                    completed: `@${item.ownerUsername} kullanıcısının değerlendirmesini tamamladı`,
                    reopened: 'değerlendirme çağrısını yeniden açtı',
                    admin_reopened: 'yönetici tarafından yeniden açıldı',
                  })[item.eventType];
                  return <article className={cancelled ? 'cancelled' : item.eventType} key={item.id}>
                    <span><strong>{actor} · {action}</strong><small>{item.title} · {item.detail}</small></span>
                    <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('tr-TR')}</time>
                  </article>;
                })}
                {!evaluationLogs.some((item) => evaluationLogUser === 'all' || item.ownerId === evaluationLogUser || item.reviewerId === evaluationLogUser) ? <p>Bu filtrede evaluation kaydı yok.</p> : null}
              </div>
            </section>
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
