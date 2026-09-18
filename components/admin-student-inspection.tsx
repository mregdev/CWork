'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  Clock3,
  Code2,
  FileWarning,
  FolderGit2,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';

import { AppShell } from '@/components/app-shell';
import { MemberAvatar } from '@/components/member-avatar';
import { SubmissionArchive } from '@/components/submission-archive';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { requestJson } from '@/lib/client-api';
import { useTextPromptDialog } from '@/components/confirmation-dialog';
import type { Experience } from '@/lib/experience';
import type { Enrollment, Mark } from '@/lib/profile-types';
import { projectEvaluationHref } from '@/lib/project-reviews';

type Student = {
  id: string;
  username: string;
  displayName: string;
  role: 'owner' | 'staff' | 'member';
  createdAt: string;
  evaluationPoints: number;
  piscineComplete: boolean;
  cursusAccess: boolean;
};

type EvaluationSession = {
  id: string;
  evaluationId: string;
  status: 'open' | 'claimed' | 'completed' | 'cancelled';
  createdAt: string;
  claimedAt: string | null;
  completedAt: string | null;
  reviewerUsername: string | null;
  reviewerName: string | null;
  reviewId: string | null;
  reviewStatus: 'pending' | 'completed' | null;
  reviewScore: number | null;
  reviewerComment: string | null;
};

type InspectionData = {
  student: Student;
  marks: Mark[];
  enrollments: Enrollment[];
  experience: Experience;
  evaluationSessions: EvaluationSession[];
};

type ProjectGroup = {
  key: string;
  scope: 'piscine' | 'cursus';
  itemId: string;
  title: string;
  marks: Mark[];
  enrollment: Enrollment | null;
};

const sessionLabels: Record<EvaluationSession['status'], string> = {
  open: 'Değerlendirici bekliyor',
  claimed: 'Değerlendirme sürüyor',
  completed: 'Değerlendirme tamamlandı',
  cancelled: 'Değerlendirme kapatıldı',
};

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function attemptScore(mark: Mark) {
  return mark.combinedScore ?? mark.score;
}

export function AdminStudentInspection({ userId }: { userId: string }) {
  const { ask, promptDialog } = useTextPromptDialog();
  const [data, setData] = useState<InspectionData | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [moderating, setModerating] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    requestJson<InspectionData>(
      `/api/users/${encodeURIComponent(userId)}/inspection`,
      { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) },
    )
      .then((result) => {
        setData(result);
        setError('');
      })
      .catch((reason) => {
        setData(null);
        setError(
          reason instanceof Error
            ? reason.message
            : 'Öğrenci inceleme ekranı açılamadı.',
        );
      });
    return () => controller.abort();
  }, [userId, revision]);

  async function moderate(mark: Mark, action: 'invalidate' | 'cheating') {
    if (moderating) return;
    const label = action === 'cheating' ? 'Cheating · -53' : 'Projeyi geçersiz say · 0';
    const reason = await ask({
      title: `${label} kararı uygulansın mı?`,
      description: 'Bu denemenin proje notu ve verdiği XP yeniden hesaplanacak. İşlem günlüğe kaydedilir.',
      label: 'Karar gerekçesi',
      placeholder: 'En az 3 karakterlik açıklama yaz…',
      minimumLength: 3,
      confirmLabel: 'Evet, kararı uygula',
      destructive: true,
    });
    if (!reason) return;
    setModerating(`${mark.id}:${action}`);
    setError('');
    setMessage('');
    try {
      await requestJson(`/api/admin/evaluations/${encodeURIComponent(mark.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason }),
      });
      setMessage(`${mark.title} / Deneme ${mark.attemptNumber}: ${label} kararı kaydedildi.`);
      setRevision((value) => value + 1);
    } catch (reasonValue) {
      setError(
        reasonValue instanceof Error
          ? reasonValue.message
          : 'Yönetici kararı kaydedilemedi.',
      );
    } finally {
      setModerating(null);
    }
  }

  const projects = useMemo<ProjectGroup[]>(() => {
    if (!data) return [];
    const groups = new Map<string, ProjectGroup>();
    for (const enrollment of data.enrollments) {
      const key = `${enrollment.scope}:${enrollment.item_id}`;
      groups.set(key, {
        key,
        scope: enrollment.scope,
        itemId: enrollment.item_id,
        title: enrollment.title,
        marks: [],
        enrollment,
      });
    }
    for (const mark of data.marks) {
      const key = `${mark.scope}:${mark.item_id}`;
      const group = groups.get(key) ?? {
        key,
        scope: mark.scope,
        itemId: mark.item_id,
        title: mark.title,
        marks: [],
        enrollment: null,
      };
      group.marks.push(mark);
      groups.set(key, group);
    }
    return [...groups.values()].sort((left, right) => {
      if (left.enrollment && !right.enrollment) return -1;
      if (!left.enrollment && right.enrollment) return 1;
      return left.title.localeCompare(right.title, 'tr');
    });
  }, [data]);

  if (!data) {
    return (
      <AppShell>
        <main className="admin-inspection-state">
          {error ? <FileWarning /> : <Spinner />}
          <h1>{error || 'Öğrenci dosyası hazırlanıyor'}</h1>
          {error ? (
            <>
              <p>Bu ekran yalnızca yönetici hesabına açıktır.</p>
              <Button onClick={() => setRevision((value) => value + 1)}>
                Tekrar dene
              </Button>
            </>
          ) : null}
        </main>
      </AppShell>
    );
  }

  const sessions = new Map(
    data.evaluationSessions.map((session) => [session.evaluationId, session]),
  );

  return (
    <AppShell>
      {promptDialog}
      <main className="admin-inspection-page">
        <Link className="profile-back" href="/users">
          <ArrowLeft /> Kullanıcılara dön
        </Link>

        <header className="admin-inspection-header">
          <MemberAvatar id={data.student.id} name={data.student.displayName} />
          <div>
            <span className="section-kicker">ADMIN / STUDENT FILE</span>
            <h1>{data.student.displayName}</h1>
            <p>@{data.student.username}</p>
          </div>
          <b><ShieldCheck /> YÖNETİCİ GÖRÜNÜMÜ</b>
        </header>
        {error ? <p className="form-error admin-inspection-message" role="alert">{error}</p> : null}
        {message ? <p className="form-success admin-inspection-message">{message}</p> : null}

        <section className="admin-inspection-stats" aria-label="Öğrenci özeti">
          <div><span>Level</span><strong>{data.experience.level}</strong></div>
          <div><span>XP</span><strong>{data.experience.xp}</strong></div>
          <div><span>Ev.P</span><strong>{data.student.evaluationPoints}</strong></div>
          <div><span>Proje denemesi</span><strong>{data.marks.length}</strong></div>
          <div><span>Aktif kayıt</span><strong>{data.enrollments.length}</strong></div>
          <div><span>Ana eğitim</span><strong>{data.student.cursusAccess ? 'Açık' : 'Kilitli'}</strong></div>
        </section>

        <section className="admin-inspection-projects">
          <header>
            <div>
              <span className="section-kicker">PROJECTS / GRADES / SOURCE</span>
              <h2>Projeler, notlar ve teslim kodları</h2>
            </div>
            <strong>{projects.length.toString().padStart(2, '0')}</strong>
          </header>

          {!projects.length ? (
            <div className="admin-inspection-empty">
              Bu öğrencinin henüz proje kaydı veya teslimi yok.
            </div>
          ) : (
            projects.map((project) => {
              const latest = project.marks[0];
              return (
                <details className="admin-project-file" key={project.key} open>
                  <summary>
                    <span>
                      <small>{project.scope === 'piscine' ? 'C HAVUZU' : 'COMMON CORE'}</small>
                      <strong>{project.title}</strong>
                    </span>
                    <span className="admin-project-file-status">
                      {project.enrollment ? <><Clock3 /> Kayıtlı</> : latest ? latest.outcome === 'passed' ? <><Check /> Geçti</> : <><X /> Başarısız</> : null}
                    </span>
                    <b>{latest ? `${attemptScore(latest)}/100` : '—'}</b>
                  </summary>

                  {project.enrollment ? (
                    <div className="admin-active-enrollment">
                      <FolderGit2 />
                      <span>
                        <strong>Aktif proje kaydı</strong>
                        <small>Kayıt: {formatDate(project.enrollment.created_at)} · Son teslim: {formatDate(project.enrollment.deadline_at)}</small>
                      </span>
                    </div>
                  ) : null}

                  {!project.marks.length ? (
                    <p className="admin-no-attempt">Henüz teslim ve not bulunmuyor.</p>
                  ) : (
                    <div className="admin-attempt-list">
                      {project.marks.map((mark, index) => {
                        const session = sessions.get(mark.id);
                        const failedTests = mark.details?.results.filter((result) => result.status === 'failed') ?? [];
                        return (
                          <article className="admin-attempt" key={mark.id}>
                            <header>
                              <span>
                                <small>DENEME {project.marks.length - index}</small>
                                <strong>{formatDate(mark.created_at)}</strong>
                              </span>
                              <div className="admin-attempt-scores">
                                <span>Otomatik <b>{mark.score}</b></span>
                                <span>İnsan <b>{mark.peerScore ?? '—'}</b></span>
                                <span>Sonuç <b className={mark.outcome === 'passed' ? 'passed' : 'failed'}>{attemptScore(mark)}</b></span>
                              </div>
                            </header>

                            <p className="admin-attempt-summary">{mark.summary}</p>
                            {mark.moderationAction ? (
                              <p className="admin-moderation-note">
                                <ShieldCheck /> {mark.moderationAction === 'cheating' ? 'Cheating · -53' : 'Geçersiz · 0'} — {mark.moderationReason}
                              </p>
                            ) : mark.decisionReason ? (
                              <p className="admin-decision-note">{mark.decisionReason}</p>
                            ) : null}

                            <div className="admin-attempt-moderation" aria-label="Yönetici proje kararı">
                              <span>
                                <ShieldAlert />
                                <strong>Yönetici kararı</strong>
                                <small>Not ve bu projeden gelen XP yeniden hesaplanır.</small>
                              </span>
                              <Button
                                disabled={moderating !== null || mark.moderationAction === 'invalidated'}
                                onClick={() => moderate(mark, 'invalidate')}
                                variant="outline"
                              >
                                {moderating === `${mark.id}:invalidate` ? <Spinner /> : <XCircle />}
                                {mark.moderationAction === 'invalidated' ? 'Geçersiz · 0 uygulandı' : 'Projeyi geçersiz say · 0'}
                              </Button>
                              <Button
                                className="cheating"
                                disabled={moderating !== null || mark.moderationAction === 'cheating'}
                                onClick={() => moderate(mark, 'cheating')}
                                variant="outline"
                              >
                                {moderating === `${mark.id}:cheating` ? <Spinner /> : <ShieldAlert />}
                                {mark.moderationAction === 'cheating' ? 'Cheating · -53 uygulandı' : 'Cheating olarak işaretle · -53'}
                              </Button>
                            </div>

                            {failedTests.length ? (
                              <div className="admin-failed-tests">
                                <strong>Geçemediği testler</strong>
                                {failedTests.map((test) => (
                                  <p key={test.id}><X /><span><b>{test.id} · {test.title}</b><small>{test.stage} · {test.message}</small></span></p>
                                ))}
                              </div>
                            ) : null}

                            <div className="admin-attempt-evaluation">
                              <ClipboardStatus session={session} username={data.student.username} scope={mark.scope} itemId={mark.item_id} />
                            </div>
                            {mark.hasArchive ? (
                              <SubmissionArchive id={mark.id} admin />
                            ) : (
                              <p className="admin-no-archive"><Code2 /> Bu eski deneme için teslim kodu arşivi bulunmuyor.</p>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </details>
              );
            })
          )}
        </section>
      </main>
    </AppShell>
  );
}

function ClipboardStatus({ session, username, scope, itemId }: {
  session: EvaluationSession | undefined;
  username: string;
  scope: string;
  itemId: string;
}) {
  if (!session) return <span><Clock3 /> İnsan değerlendirmesi açılmadı</span>;
  return (
    <>
      <span>
        {session.status === 'completed' ? <Check /> : session.status === 'cancelled' ? <X /> : <Clock3 />}
        {sessionLabels[session.status]}
        {session.reviewerUsername ? ` · @${session.reviewerUsername}` : ''}
        {session.reviewScore !== null ? ` · ${session.reviewScore}/100` : ''}
      </span>
      {session.status !== 'open' ? (
        <Link href={projectEvaluationHref(username, scope, itemId, session.id)}>
          Proje detayında değerlendirmeyi gör
        </Link>
      ) : null}
    </>
  );
}
