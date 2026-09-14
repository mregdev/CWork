'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { ProfileSettings } from '@/components/profile-settings';
import { Spinner } from '@/components/ui/spinner';
import { requestJson } from '@/lib/client-api';
import type { PublicProfile } from '@/lib/profile-types';

export default function SettingsPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState('');

  const loadProfile = useCallback(async () => {
    try {
      setError('');
      const auth = await requestJson<{ user: { username: string } | null }>(
        '/api/auth/me',
      );
      if (!auth.user) {
        router.replace('/login');
        return;
      }
      const result = await requestJson<{ profile: PublicProfile }>(
        '/api/profiles/' + encodeURIComponent(auth.user.username),
      );
      setProfile(result.profile);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Profil ayarları alınamadı.',
      );
    }
  }, [router]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadProfile(), 0);
    return () => window.clearTimeout(timer);
  }, [loadProfile]);

  return (
    <AppShell>
      <div className="settings-page">
        <Link
          className="settings-back-link"
          href={
            profile ? `/profiles/${encodeURIComponent(profile.username)}` : '/'
          }
        >
          <ArrowLeft /> Profilime dön
        </Link>
        <div className="page-heading settings-heading">
          <span className="section-kicker">ACCOUNT / SETTINGS</span>
          <h1>Kullanıcı ayarları</h1>
          <p>
            Profil fotoğrafını, arka plan temasını ve rengini buradan yönet.
          </p>
        </div>
        {error ? (
          <div className="settings-error" role="alert">
            {error}
            <button type="button" onClick={() => void loadProfile()}>
              Tekrar dene
            </button>
          </div>
        ) : null}
        {!profile && !error ? (
          <div className="settings-loading">
            <Spinner />
            <span>Ayarlar yükleniyor</span>
          </div>
        ) : null}
        {profile ? (
          <ProfileSettings
            id={profile.id}
            displayName={profile.displayName}
            username={profile.username}
            profileTheme={profile.profileTheme}
            profileColor={profile.profileColor}
            saved={() => void loadProfile()}
          />
        ) : null}
      </div>
    </AppShell>
  );
}
