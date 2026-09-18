'use client';

import { useEffect, useState, type ComponentProps } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';

import { requestJson } from '@/lib/client-api';
import { AppearanceControls } from '@/components/appearance';
import { AuthVisual } from '@/components/auth-visual';
import { useAuthTransition } from '@/hooks/use-auth-transition';

export default function LoginPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [canSetup, setCanSetup] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const { phase, submitting, begin, complete, fail } = useAuthTransition();
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    requestJson<{ user: { id: string } | null; setupRequired: boolean; canSetup: boolean }>('/api/auth/me', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) })
      .then((result) => {
        if (!active) return;
        if (result.user) {
          router.replace('/');
          return;
        }
        setSetupRequired(Boolean(result.setupRequired));
        setCanSetup(Boolean(result.canSetup));
        setChecking(false);
      })
      .catch(() => {
        if (!active) return;
        setError('Yerel veritabanına ulaşılamadı. Siteyi yeniden başlatmayı dene.');
        setChecking(false);
      });
    return () => { active = false; controller.abort(); };
  }, [router]);

  const submit: NonNullable<ComponentProps<'form'>['onSubmit']> = async (event) => {
    event.preventDefault();
    if (checking || !begin()) return;
    setError('');
    const form = new FormData(event.currentTarget);
    const body = {
      username: form.get('username'),
      password: form.get('password'),
      ...(setupRequired ? {
        displayName: form.get('displayName'),
        setupToken: form.get('setupToken'),
      } : {}),
    };
    try {
      await requestJson(setupRequired ? '/api/auth/setup' : '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      complete(() => router.replace('/'));
    } catch (reason) {
      if (fail()) setError(reason instanceof Error ? reason.message : 'Giriş yapılamadı.');
    }
  };

  return (
    <main className="login-shell">
      <AuthVisual phase={checking ? 'checking' : phase} />
      <section className="login-form-panel">
        <form className="login-form" onSubmit={submit}>
          <div className="login-form-heading">
            <span>{setupRequired ? 'INITIAL SETUP' : 'AUTHENTICATION'}</span>
            <h2>{setupRequired ? 'Yönetici hesabını oluştur' : 'Tekrar hoş geldin'}</h2>
            <p>{setupRequired ? 'Bu ilk hesap kullanıcı ekleme yetkisine sahip olacak.' : 'Kendi ilerleme haritana ulaşmak için giriş yap.'}</p>
          </div>
          {checking ? <div className="login-checking"><Spinner /><span>Sistem kontrol ediliyor</span></div> : setupRequired && !canSetup ? (
            <p className="setup-remote-note">İlk yönetici hesabı henüz oluşturulmamış. Siteyi site.cmd ile yeniden başlatıp kurulum kodunu konsoldan al.</p>
          ) : (
            <>
              {setupRequired ? <div className="field-stack"><Label htmlFor="displayName">Görünen ad</Label><div className="input-wrap"><UserRound /><Input id="displayName" name="displayName" autoComplete="name" required /></div></div> : null}
              {setupRequired ? <div className="field-stack"><Label htmlFor="setupToken">Sunucu kurulum kodu</Label><div className="input-wrap"><LockKeyhole /><Input id="setupToken" name="setupToken" autoComplete="off" minLength={24} required /></div></div> : null}
              <div className="field-stack"><Label htmlFor="username">Kullanıcı adı</Label><div className="input-wrap"><UserRound /><Input id="username" name="username" autoCapitalize="none" autoComplete="username" required /></div></div>
              <div className="field-stack"><Label htmlFor="password">Şifre</Label><div className="input-wrap"><LockKeyhole /><Input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={setupRequired ? 'new-password' : 'current-password'} minLength={8} required /><Button aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'} onClick={() => setShowPassword((value) => !value)} size="icon" type="button" variant="ghost">{showPassword ? <EyeOff /> : <Eye />}</Button></div></div>
              {error ? <p className="form-error" role="alert">{error}</p> : null}
              <Button className="login-submit" disabled={submitting} type="submit">{submitting ? <Spinner /> : null}{setupRequired ? 'Hesabı oluştur' : 'Giriş yap'}<ArrowRight /></Button>
            </>
          )}
          {!checking && !setupRequired ? <Link className="register-link" href="/register" style={submitting ? { visibility: 'hidden' } : undefined}>İlk kez mi geliyorsun? Öğrenci hesabı oluştur</Link> : null}
        </form>
        <details className="login-theme-settings"><summary>Görünüm ayarları</summary><AppearanceControls /></details>
        <p className="local-only-note">LOCAL ONLY</p>
      </section>
    </main>
  );
}
