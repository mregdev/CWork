'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Clock3, Trophy, Upload, X } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { MemberAvatar } from '@/components/member-avatar';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { requestJson } from '@/lib/client-api';
import { useConfirmationDialog } from '@/components/confirmation-dialog';

type ResultMember = {
  id: string;
  username: string;
  displayName: string;
  decision: 'passed' | 'failed' | null;
  level: number;
  xp: number;
};
type ResultsData = {
  available: boolean;
  ended: boolean;
  published: boolean;
  publishedAt?: string | null;
  finalEndsAt: string | null;
  canManage: boolean;
  passed: ResultMember[];
  failed: ResultMember[];
  pending: ResultMember[];
};

function ResultList({
  title,
  tone,
  members,
  canManage,
  decide,
  busy,
}: {
  title: string;
  tone: 'passed' | 'failed' | 'pending';
  members: ResultMember[];
  canManage: boolean;
  decide: (member: ResultMember, decision: 'passed' | 'failed') => void;
  busy: string | null;
}) {
  return (
    <section className={`piscine-result-list ${tone}`}>
      <header>
        <span>
          {tone === 'passed' ? <Check /> : tone === 'failed' ? <X /> : <Clock3 />}
          <strong>{title}</strong>
        </span>
        <b>{String(members.length).padStart(2, '0')}</b>
      </header>
      {!members.length ? (
        <p className="piscine-results-empty">Bu listede henüz öğrenci yok.</p>
      ) : members.map((member, index) => (
        <article key={member.id}>
          <span className="piscine-result-rank">{String(index + 1).padStart(2, '0')}</span>
          <MemberAvatar id={member.id} name={member.displayName} />
          <Link href={`/profiles/${encodeURIComponent(member.username)}`}>
            <strong>{member.displayName}</strong>
            <small>@{member.username}</small>
          </Link>
          <span className="piscine-result-score">
            <b>Level {member.level}</b>
            <small>{member.xp} XP</small>
          </span>
          {canManage ? (
            <div className="piscine-result-actions">
              <Button
                disabled={busy !== null || member.decision === 'passed'}
                onClick={() => decide(member, 'passed')}
                size="sm"
                variant="outline"
              >
                {busy === `${member.id}:passed` ? <Spinner /> : <Check />} Geçti
              </Button>
              <Button
                disabled={busy !== null || member.decision === 'failed'}
                onClick={() => decide(member, 'failed')}
                size="sm"
                variant="outline"
              >
                {busy === `${member.id}:failed` ? <Spinner /> : <X />} Kaldı
              </Button>
            </div>
          ) : null}
        </article>
      ))}
    </section>
  );
}

export default function ResultsPage() {
  const { confirm, confirmationDialog } = useConfirmationDialog();
  const [data, setData] = useState<ResultsData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await requestJson<ResultsData>('/api/piscine-results'));
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Havuz sonuçları alınamadı.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function decide(member: ResultMember, decision: 'passed' | 'failed') {
    if (busy || !data?.canManage) return;
    setBusy(`${member.id}:${decision}`);
    setError('');
    try {
      await requestJson('/api/piscine-results', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: member.id, decision }),
      });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Karar kaydedilemedi.');
    } finally {
      setBusy(null);
    }
  }

  async function publish() {
    if (busy || !data?.canManage || data.pending.length) return;
    if (!await confirm({
      title: 'Havuz sonuçları yayınlansın mı?',
      description: 'Sonuçlar bütün öğrencilere açılacak ve geçenlerin Common Core erişimi başlatılacak. Yayınlandıktan sonra kararlar değiştirilemez.',
      confirmLabel: 'Evet, sonuçları yayınla',
      destructive: true,
    })) return;
    const confirmation = 'SONUÇLARI YAYINLA';
    setBusy('publish');
    setError('');
    try {
      await requestJson('/api/piscine-results', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation }),
      });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sonuçlar yayınlanamadı.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppShell>
      {confirmationDialog}
      <main className="piscine-results-page">
        <header className="piscine-results-heading">
          <span className="section-kicker">C PISCINE / RESULTS</span>
          <h1>Havuz sonuçları</h1>
          <p>
            Sonuçlar Level ve XP sırasına göre listelenir. Eşitlikte yüksek XP öne geçer.
          </p>
          {data?.published ? <b className="piscine-results-published"><Check /> Yayımlandı</b> : null}
        </header>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {!data ? (
          <div className="piscine-results-state"><Spinner /> Sonuçlar hazırlanıyor</div>
        ) : !data.available ? (
          <div className="piscine-results-state">
            <Clock3 />
            <h2>{data.ended ? 'Sonuçlar hazırlanıyor' : 'Havuz henüz tamamlanmadı'}</h2>
            <p>
              {data.ended
                ? 'Yönetici kararları tamamlayıp yayımladığında sonuçlar burada görünecek.'
                : 'Sonuç ekranı, bütün havuz öğrencilerinin süresi dolduktan sonra açılır.'}
            </p>
          </div>
        ) : (
          <>
            {data.canManage ? (
              <section className="piscine-results-admin-note">
                <Trophy />
                <div>
                  <strong>Yönetici karar alanı</strong>
                  <p>Kararlar yayınlanana kadar yalnızca sana görünür.</p>
                </div>
                <Button disabled={busy !== null || data.pending.length > 0} onClick={publish}>
                  {busy === 'publish' ? <Spinner /> : <Upload />} Sonuçları yayınla
                </Button>
              </section>
            ) : null}
            {data.canManage ? (
              <ResultList title="Karar bekleyenler" tone="pending" members={data.pending} canManage decide={decide} busy={busy} />
            ) : null}
            <div className="piscine-results-columns">
              <ResultList title="Geçen öğrenciler" tone="passed" members={data.passed} canManage={data.canManage} decide={decide} busy={busy} />
              <ResultList title="Geçemeyen öğrenciler" tone="failed" members={data.failed} canManage={data.canManage} decide={decide} busy={busy} />
            </div>
          </>
        )}
      </main>
    </AppShell>
  );
}
