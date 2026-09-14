'use client';

import { useState, type CSSProperties } from 'react';
import { Save } from 'lucide-react';
import { AvatarUpload } from '@/components/avatar-upload';
import { MemberAvatar } from '@/components/member-avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { requestJson } from '@/lib/client-api';
import {
  PROFILE_THEMES,
  isProfileColor,
  type ProfileTheme,
} from '@/lib/profile-appearance';

function appearanceStyle(color: string): CSSProperties {
  return { '--profile-background': color } as CSSProperties;
}

export function ProfileSettings({
  id,
  displayName,
  username,
  profileTheme: initialTheme,
  profileColor: initialColor,
  saved,
}: {
  id: string;
  displayName: string;
  username: string;
  profileTheme: ProfileTheme;
  profileColor: string;
  saved: () => void;
}) {
  const [profileTheme, setProfileTheme] = useState<ProfileTheme>(initialTheme);
  const [profileColor, setProfileColor] = useState(initialColor);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (busy) return;
    if (!isProfileColor(profileColor)) {
      setMessage('Geçerli bir arka plan rengi seç.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await requestJson('/api/profile/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileTheme, profileColor }),
      });
      setMessage('Profil görünümü kaydedildi.');
      saved();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Profil görünümü kaydedilemedi.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="profile-self-settings" aria-label="Profil ayarları">
      <div className="profile-photo-settings">
        <span className="section-kicker">PROFİLİM</span>
        <h2>Profil fotoğrafı</h2>
        <p>
          JPG, PNG veya JPEG yükleyebilirsin. Dosya boyutu en fazla 2 MB
          olabilir.
        </p>
        <AvatarUpload id={id} saved={saved} />
      </div>

      <form className="profile-appearance-settings" onSubmit={submit}>
        <div>
          <span className="section-kicker">PROFİL ARKA PLANI</span>
          <h2>Tema ve renk</h2>
          <p>Seçimin profilini ziyaret eden herkese aynı şekilde gösterilir.</p>
        </div>

        <div
          className="profile-theme-preview profile-theme-surface"
          data-profile-theme={profileTheme}
          style={appearanceStyle(profileColor)}
          aria-label="Profil arka planı canlı önizlemesi"
        >
          <span>CANLI ÖNİZLEME</span>
          <div>
            <MemberAvatar id={id} name={displayName} />
            <p>
              <strong>{displayName}</strong>
              <small>@{username}</small>
            </p>
          </div>
        </div>

        <fieldset className="profile-theme-fieldset">
          <legend>Tema</legend>
          <RadioGroup
            className="profile-theme-options"
            value={profileTheme}
            onValueChange={(value) => setProfileTheme(value as ProfileTheme)}
          >
            {PROFILE_THEMES.map((theme) => {
              const controlId = `profile-theme-${theme.id}`;
              return (
                <label
                  className="profile-theme-option"
                  htmlFor={controlId}
                  key={theme.id}
                >
                  <span
                    className="profile-theme-option-swatch profile-theme-surface"
                    data-profile-theme={theme.id}
                    style={appearanceStyle(profileColor)}
                    aria-hidden="true"
                  />
                  <span>
                    <strong>{theme.label}</strong>
                    <small>{theme.description}</small>
                  </span>
                  <RadioGroupItem
                    id={controlId}
                    value={theme.id}
                    aria-label={theme.label}
                  />
                </label>
              );
            })}
          </RadioGroup>
        </fieldset>

        <div className="profile-color-field">
          <Label htmlFor="profile-background-color">Arka plan rengi</Label>
          <div>
            <Input
              id="profile-background-color"
              type="color"
              value={profileColor}
              onChange={(event) => setProfileColor(event.target.value)}
            />
            <output htmlFor="profile-background-color">
              {profileColor.toUpperCase()}
            </output>
          </div>
        </div>

        <div className="profile-settings-actions">
          <Button type="submit" variant="outline" disabled={busy}>
            {busy ? (
              'Kaydediliyor…'
            ) : (
              <>
                <Save /> Görünümü kaydet
              </>
            )}
          </Button>
          {message ? <output aria-live="polite">{message}</output> : null}
        </div>
      </form>
    </section>
  );
}
