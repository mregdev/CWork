'use client';

import { useState, type ComponentProps } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { AppearanceControls } from '@/components/appearance';
import { requestJson } from '@/lib/client-api';
import { AuthVisual } from '@/components/auth-visual';
import { useAuthTransition } from '@/hooks/use-auth-transition';

export default function RegisterPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const { phase, submitting, begin, complete, fail } = useAuthTransition();
  const [error, setError] = useState('');
  const submit: NonNullable<ComponentProps<'form'>['onSubmit']> = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const form = new FormData(event.currentTarget);
    if (form.get('password') !== form.get('passwordConfirm')) {
      setError('Şifreler aynı olmalı.');
      return;
    }
    if (!begin()) return;
    setError('');
    try {
      await requestJson('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: form.get('username'), displayName: form.get('displayName'), password: form.get('password') }),
      });
      complete(() => router.replace('/login?registered=1'));
    } catch (reason) {
      if (fail()) setError(reason instanceof Error ? reason.message : 'Kayıt oluşturulamadı.');
    }
  };
  return (
    <main className="login-shell">
      <AuthVisual phase={phase} mode="register" />
      <section className="login-form-panel">
        <form className="login-form" onSubmit={submit}>
          <div className="login-form-heading"><span>NEW ACCOUNT</span><h2>Öğrenci hesabı oluştur</h2><p>Kayıt olunca profilin ve kişisel proje alanın otomatik hazırlanır.</p></div>
          <div className="field-stack"><Label htmlFor="displayName">Görünen ad</Label><div className="input-wrap"><UserRound /><Input id="displayName" name="displayName" autoComplete="name" required /></div></div>
          <div className="field-stack"><Label htmlFor="username">Kullanıcı adı</Label><div className="input-wrap"><UserRound /><Input id="username" name="username" autoCapitalize="none" autoComplete="username" pattern="[a-zA-Z0-9._-]{3,24}" required /></div></div>
          <div className="field-stack"><Label htmlFor="password">Şifre</Label><div className="input-wrap"><LockKeyhole /><Input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required /><Button aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'} onClick={() => setShowPassword((value) => !value)} size="icon" type="button" variant="ghost">{showPassword ? <EyeOff /> : <Eye />}</Button></div></div>
          <div className="field-stack"><Label htmlFor="passwordConfirm">Şifreyi tekrar yaz</Label><div className="input-wrap"><LockKeyhole /><Input id="passwordConfirm" name="passwordConfirm" type="password" autoComplete="new-password" minLength={8} required /></div></div>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          <Button className="login-submit" disabled={submitting} type="submit">{submitting ? <Spinner /> : null}Kayıt ol<ArrowRight /></Button>
          <Link className="register-back-link" href="/login" style={submitting ? { visibility: 'hidden' } : undefined}><ArrowLeft /> Zaten hesabım var</Link>
        </form>
        <details className="login-theme-settings"><summary>Görünüm ayarları</summary><AppearanceControls /></details>
        <p className="local-only-note">LOCAL ONLY</p>
      </section>
    </main>
  );
}
