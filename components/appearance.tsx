'use client';

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Theme = 'light' | 'dark' | 'system';
type Background = 'plain' | 'grid' | 'soft';
const key = '53-appearance';
const defaults = { theme: 'light' as Theme, background: 'plain' as Background };
const Context = createContext({ ...defaults, setTheme: (_: Theme) => {}, setBackground: (_: Background) => {} });
const defaultSnapshot = JSON.stringify(defaults);
let memorySnapshot = defaultSnapshot;
let storageUnavailable = false;
function snapshot() { if (storageUnavailable) return memorySnapshot; try { return localStorage.getItem(key) ?? defaultSnapshot; } catch { return memorySnapshot; } }
function subscribe(notify: () => void) {
  window.addEventListener('storage', notify); window.addEventListener('53-appearance-change', notify);
  return () => { window.removeEventListener('storage', notify); window.removeEventListener('53-appearance-change', notify); };
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => defaultSnapshot);
  const prefs = useMemo(() => {
    try {
      const saved = JSON.parse(raw);
      return { theme: (['light', 'dark', 'system'].includes(saved?.theme) ? saved.theme : 'light') as Theme, background: (['plain', 'grid', 'soft'].includes(saved?.background) ? saved.background : 'plain') as Background };
    } catch { return defaults; }
  }, [raw]);
  function save(next: typeof defaults) {
    memorySnapshot = JSON.stringify(next);
    try { localStorage.setItem(key, memorySnapshot); storageUnavailable = false; } catch { storageUnavailable = true; }
    window.dispatchEvent(new Event('53-appearance-change'));
  }
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.classList.toggle('dark', prefs.theme === 'dark' || (prefs.theme === 'system' && media.matches)); document.documentElement.dataset.background = prefs.background; };
    apply(); media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [prefs]);
  return <Context.Provider value={{ ...prefs, setTheme: (theme) => save({ ...prefs, theme }), setBackground: (background) => save({ ...prefs, background }) }}>{children}</Context.Provider>;
}

export function AppearanceControls() {
  const { theme, background, setTheme, setBackground } = useContext(Context);
  return <div className="appearance-controls">
    <div><label htmlFor="appearance-theme">Renk modu</label><Select value={theme} onValueChange={(v) => { if (v === 'light' || v === 'dark' || v === 'system') setTheme(v); }}><SelectTrigger id="appearance-theme"><SelectValue>{({ light: 'Açık', dark: 'Koyu', system: 'Sistemle aynı' })[theme]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="light">Açık</SelectItem><SelectItem value="dark">Koyu</SelectItem><SelectItem value="system">Sistemle aynı</SelectItem></SelectContent></Select></div>
    <div><label htmlFor="appearance-background">Sayfa arka planı</label><Select value={background} onValueChange={(v) => { if (v === 'plain' || v === 'grid' || v === 'soft') setBackground(v); }}><SelectTrigger id="appearance-background"><SelectValue>{({ plain: 'Düz', grid: 'İnce ızgara', soft: 'Yumuşak ton' })[background]}</SelectValue></SelectTrigger><SelectContent><SelectItem value="plain">Düz</SelectItem><SelectItem value="grid">İnce ızgara</SelectItem><SelectItem value="soft">Yumuşak ton</SelectItem></SelectContent></Select></div>
  </div>;
}
