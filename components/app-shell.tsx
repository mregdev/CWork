'use client';

import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard, GitBranch, Network, ClipboardCheck, UsersRound, ShieldCheck, Palette, LogOut, ChevronRight, UserRound, BriefcaseBusiness, Settings, Trophy } from 'lucide-react';
import { Sidebar, SidebarProvider, SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { MemberAvatar } from '@/components/member-avatar';
import { requestJson } from '@/lib/client-api';
import { AppearanceControls } from '@/components/appearance';

type User = {
  id: string;
  username: string;
  displayName: string;
  role: 'owner' | 'staff' | 'member';
  actualRole?: 'owner' | 'staff' | 'member';
  adminViewMode?: 'admin' | 'student';
};
const links = [
  { href: '/', label: 'Genel görünüm', icon: LayoutDashboard, group: 'ÇALIŞMA ALANI' },
  { href: '/projects', label: 'Projeler', icon: BriefcaseBusiness, group: '' },
  { href: '/piscine', label: 'Havuz', icon: GitBranch, group: '' },
  { href: '/cursus', label: 'Ana eğitim', icon: Network, group: '' },
  { href: '/evaluations', label: 'Değerlendirmeler', icon: ClipboardCheck, group: '' },
  { href: '/results', label: 'Sonuçlar', icon: Trophy, group: '' },
  { href: '/profile', label: 'Profilim', icon: UserRound, group: 'TOPLULUK' },
  { href: '/profiles', label: 'Öğrenciler', icon: UsersRound, group: '' },
];

function useOnlineTime(userId: string | undefined) {
  const activeSince = useRef<number | null>(null);
  const sending = useRef(false);
  useEffect(() => {
    if (!userId) return;
    activeSince.current = document.visibilityState === 'visible' ? Date.now() : null;
    const flush = async () => {
      if (sending.current) return;
      const now = Date.now();
      const seconds = activeSince.current === null ? 0 : Math.max(0, Math.min(120, Math.floor((now - activeSince.current) / 1000)));
      activeSince.current = document.visibilityState === 'visible' ? now : null;
      sending.current = true;
      try {
        const response = await fetch('/api/logtime/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ activeSeconds: seconds }),
          keepalive: true,
          cache: 'no-store',
        });
        if (response.ok && seconds > 0) window.dispatchEvent(new CustomEvent('53:logtime-recorded'));
      } catch { /* Çevrimdışı aralıklar logtime'a eklenmez. */ }
      finally { sending.current = false; }
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') void flush();
      else { activeSince.current = Date.now(); void flush(); }
    };
    void flush();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void flush(); }, 30_000);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      if (document.visibilityState === 'visible') void flush();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [userId]);
}

function ShellContent({ children, user, busy, contentClassName }: { children: ReactNode; user: User | null; busy: boolean; contentClassName?: string }) {
  const path = usePathname();
  const router = useRouter();
  const { setOpenMobile } = useSidebar();
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [resultsVisible, setResultsVisible] = useState(false);
  const ownProfile = user ? '/profiles/' + encodeURIComponent(user.username) : '/profile';
  const actualAdmin = user?.actualRole === 'owner' || user?.role === 'owner';
  const actualStaff = user?.actualRole === 'staff' || user?.role === 'staff';
  const testingStudentView = actualAdmin && user?.adminViewMode === 'student';
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const refresh = () => requestJson<{ visible: boolean }>('/api/piscine-results/status', {
      signal: controller.signal,
    }).then((result) => setResultsVisible(result.visible)).catch(() => {});
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [user]);
  const title = path === '/staff' ? 'Staff paneli' : path.startsWith('/admin/evaluations/') ? 'Değerlendirme şablonu' : path.startsWith('/projects/') || /\/profiles\/[^/]+\/projects\//.test(path) ? 'Proje' : path.startsWith('/profiles/') ? 'Öğrenci profili' : path.startsWith('/users/') ? 'Öğrenci inceleme' : path === '/users' ? 'Kullanıcı yönetimi' : path === '/settings' ? 'Kullanıcı ayarları' : links.find((l) => l.href === path)?.label ?? 'Profilim';
  const navigate = (event: React.MouseEvent) => {
    if (busy) { event.preventDefault(); setError('Test sürüyor. Sonuç kaydedilene kadar bu sayfada bekle.'); }
    else { setOpenMobile(false); setError(''); }
  };
  async function logout() {
    if (busy || leaving) return;
    setLeaving(true); setError('');
    try { await requestJson('/api/auth/logout', { method: 'POST' }); router.replace('/login'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Oturum kapatılamadı.'); }
    finally { setLeaving(false); }
  }
  return <>
    <Sidebar className="campus-sidebar">
      <Link className="campus-brand" href="/" onClick={navigate} aria-label="53 ana sayfa" title="53 ana sayfa"><Image className="site-mark" src="/53.png" alt="" width={269} height={152} priority /><span>LOCAL INTRA<small>Birlikte öğreniyoruz.</small></span></Link>
      <nav className="campus-nav" aria-label="Ana menü">
        {links.filter((link) => link.href !== '/results' || resultsVisible).map(({ href, label, icon: Icon, group }) => <div key={href}>{group ? <p>{group}</p> : null}<Link href={href === '/profile' ? ownProfile : href} onClick={navigate} aria-label={label} title={label} aria-current={(href === '/profile' ? path === ownProfile : path === href) ? 'page' : undefined}><Icon /><span>{label}</span>{href === '/cursus' ? <small>02</small> : href === '/piscine' ? <small>01</small> : null}</Link></div>)}
        {actualAdmin ? <Link href="/users" onClick={navigate} aria-label={testingStudentView ? 'Yönetici görünümüne dön' : 'Kullanıcı yönetimi'} title={testingStudentView ? 'Yönetici görünümüne dön' : 'Kullanıcı yönetimi'} aria-current={path === '/users' || path.startsWith('/users/') ? 'page' : undefined}><ShieldCheck /><span>{testingStudentView ? 'Yönetici görünümüne dön' : 'Kullanıcı yönetimi'}</span></Link> : null}
        {(actualAdmin && !testingStudentView) || actualStaff ? <Link href="/staff" onClick={navigate} aria-label="Staff değerlendirme paneli" title="Staff değerlendirme paneli" aria-current={path === '/staff' ? 'page' : undefined}><ClipboardCheck /><span>Staff paneli</span></Link> : null}
      </nav>
      <div className="campus-local"><i /> Yalnızca yerel sunucu<small>Teslimler ve ilerleme kişiye özeldir.</small></div>
    </Sidebar>
    <div className="campus-main">
      <header className="campus-topbar"><div className="campus-breadcrumb"><SidebarTrigger aria-label="Menüyü aç veya kapat" /><span>Intra</span><ChevronRight /><strong>{title}</strong></div><div className="campus-account">{testingStudentView ? <Link className="student-view-indicator" href="/users"><UserRound /> Öğrenci görünümü</Link> : null}<details className="campus-appearance-dropdown"><summary aria-label="Görünüm ayarları"><Palette /></summary><div><span>Görünüm</span><AppearanceControls /></div></details><details className="campus-profile-menu"><summary className="campus-profile" aria-label="Profil menüsünü aç"><MemberAvatar id={user?.id ?? ''} name={user?.displayName ?? '53'} /><span>{user?.displayName ?? 'Profilim'}</span><ChevronRight aria-hidden="true" /></summary><div className="campus-profile-menu-panel"><span>{user?.displayName ?? 'Profilim'}</span><Link href={ownProfile} onClick={navigate}><UserRound /> Profilim</Link><Link href="/settings" onClick={navigate}><Settings /> Kullanıcı ayarları</Link></div></details><Button variant="ghost" size="icon" onClick={logout} disabled={busy || leaving} aria-label="Oturumu kapat"><LogOut /></Button></div></header>
      {error ? <p className="shell-error" role="alert">{error}</p> : null}
      <main id="main-content" className={`campus-content${contentClassName ? ` ${contentClassName}` : ''}`}>{children}</main>
      <footer className="campus-footer"><span>53 · Kendi hızında, sağlam temellerle.</span><span>LOCAL INTRA</span></footer>
    </div>
  </>;
}

export function AppShell({ children, user: suppliedUser, busy = false, contentClassName }: { children: ReactNode; user?: User; busy?: boolean; contentClassName?: string }) {
  const [user, setUser] = useState<User | null>(suppliedUser ?? null);
  const router = useRouter();
  useOnlineTime((suppliedUser ?? user)?.id);
  useEffect(() => {
    if (suppliedUser) return;
    const controller = new AbortController();
    requestJson<{ user: User | null }>('/api/auth/me', { signal: controller.signal }).then((auth) => { if (auth.user) setUser(auth.user); else router.replace('/login'); }).catch(() => { /* Page data loaders expose network errors and retries. */ });
    return () => controller.abort();
  }, [suppliedUser, router]);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);
  return <SidebarProvider className="campus-shell" style={{ '--sidebar-width': '64px' } as CSSProperties}><a className="skip-link" href="#main-content">İçeriğe geç</a><ShellContent user={suppliedUser ?? user} busy={busy} contentClassName={contentClassName}>{children}</ShellContent></SidebarProvider>;
}
