export const PROFILE_THEMES = [
  {
    id: 'geometric',
    label: 'Geometrik',
    description: 'Mevcut çapraz geometrik desen.',
  },
  {
    id: 'matrix',
    label: 'Matrix',
    description: 'Dikey dijital akış görünümü.',
  },
  {
    id: 'lines',
    label: 'Düz çizgiler',
    description: 'Sade, paralel çizgiler.',
  },
  {
    id: 'grid',
    label: 'Izgara',
    description: 'Düzenli teknik ızgara.',
  },
  {
    id: 'dots',
    label: 'Noktalar',
    description: 'Minimal nokta dokusu.',
  },
] as const;

export type ProfileTheme = (typeof PROFILE_THEMES)[number]['id'];

export const DEFAULT_PROFILE_THEME: ProfileTheme = 'geometric';
export const DEFAULT_PROFILE_COLOR = '#087fa3';

export function isProfileTheme(value: unknown): value is ProfileTheme {
  return PROFILE_THEMES.some((theme) => theme.id === value);
}

export function normalizeProfileTheme(value: unknown): ProfileTheme {
  return isProfileTheme(value) ? value : DEFAULT_PROFILE_THEME;
}

export function isProfileColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function normalizeProfileColor(value: unknown): string {
  return isProfileColor(value) ? value.toLowerCase() : DEFAULT_PROFILE_COLOR;
}
