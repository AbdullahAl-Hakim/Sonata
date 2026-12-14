export type ThemeId =
  | 'crimson'
  | 'violet'
  | 'emerald'
  | 'ocean'
  | 'amber'
  | 'light';

export interface SonataTheme {
  id: ThemeId;
  name: string;
  subtitle: string;
  isLight: boolean;
  bg: string;
  headerBg: string;
  surface: string;
  surfaceAlt: string;
  surfaceHighlight: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentBorder: string;
  danger: string;
  dangerBg: string;
  dangerText: string;
  onAccent: string;
  overlay: string;
}

export const SONATA_THEMES: SonataTheme[] = [
  {
    id: 'crimson',
    name: 'Crimson Night',
    subtitle: 'Obsidian gelap + aksen coral merah',
    isLight: false,
    bg: '#0a0b10',
    headerBg: '#0d0f16',
    surface: '#131620',
    surfaceAlt: '#1b1f2d',
    surfaceHighlight: '#1e161d',
    border: 'rgba(255, 255, 255, 0.07)',
    borderStrong: 'rgba(255, 255, 255, 0.14)',
    text: '#f5f4f0',
    textSecondary: '#989eb0',
    textMuted: '#62687a',
    accent: '#ff5c57',
    accentHover: '#ff7470',
    accentSoft: 'rgba(255, 92, 87, 0.14)',
    accentBorder: 'rgba(255, 92, 87, 0.38)',
    danger: '#f87171',
    dangerBg: 'rgba(248, 113, 113, 0.14)',
    dangerText: '#fecaca',
    onAccent: '#ffffff',
    overlay: 'rgba(0, 0, 0, 0.72)',
  },
  {
    id: 'violet',
    name: 'Sonata Violet',
    subtitle: 'Midnight indigo + ungu neon',
    isLight: false,
    bg: '#0b0d14',
    headerBg: '#0f121d',
    surface: '#161a29',
    surfaceAlt: '#20263b',
    surfaceHighlight: '#1d1830',
    border: 'rgba(255, 255, 255, 0.08)',
    borderStrong: 'rgba(255, 255, 255, 0.16)',
    text: '#f5f4ff',
    textSecondary: '#b4b8d0',
    textMuted: '#787e9e',
    accent: '#9b6dff',
    accentHover: '#b08aff',
    accentSoft: 'rgba(155, 109, 255, 0.16)',
    accentBorder: 'rgba(155, 109, 255, 0.40)',
    danger: '#f87171',
    dangerBg: 'rgba(248, 113, 113, 0.14)',
    dangerText: '#fecaca',
    onAccent: '#ffffff',
    overlay: 'rgba(5, 6, 14, 0.76)',
  },
  {
    id: 'emerald',
    name: 'Emerald Pulse',
    subtitle: 'Gelap modern + hijau zamrud',
    isLight: false,
    bg: '#080e0b',
    headerBg: '#0c1410',
    surface: '#121d18',
    surfaceAlt: '#1a2922',
    surfaceHighlight: '#12261c',
    border: 'rgba(255, 255, 255, 0.07)',
    borderStrong: 'rgba(255, 255, 255, 0.15)',
    text: '#f1f7f4',
    textSecondary: '#9ab6a7',
    textMuted: '#688576',
    accent: '#1db954',
    accentHover: '#24d462',
    accentSoft: 'rgba(29, 185, 84, 0.15)',
    accentBorder: 'rgba(29, 185, 84, 0.40)',
    danger: '#f87171',
    dangerBg: 'rgba(248, 113, 113, 0.14)',
    dangerText: '#fecaca',
    onAccent: '#041208',
    overlay: 'rgba(4, 10, 7, 0.76)',
  },
  {
    id: 'ocean',
    name: 'Ocean Cyan',
    subtitle: 'Deep navy + cyan elektrik',
    isLight: false,
    bg: '#070f17',
    headerBg: '#0b1622',
    surface: '#111f2e',
    surfaceAlt: '#182b40',
    surfaceHighlight: '#102638',
    border: 'rgba(255, 255, 255, 0.08)',
    borderStrong: 'rgba(255, 255, 255, 0.15)',
    text: '#f0f7ff',
    textSecondary: '#9bb8d4',
    textMuted: '#6887a6',
    accent: '#22d3ee',
    accentHover: '#3de0f7',
    accentSoft: 'rgba(34, 211, 238, 0.15)',
    accentBorder: 'rgba(34, 211, 238, 0.40)',
    danger: '#f87171',
    dangerBg: 'rgba(248, 113, 113, 0.14)',
    dangerText: '#fecaca',
    onAccent: '#04151a',
    overlay: 'rgba(3, 8, 16, 0.76)',
  },
  {
    id: 'amber',
    name: 'Warm Amber',
    subtitle: 'Espresso gelap + emas hangat',
    isLight: false,
    bg: '#100d09',
    headerBg: '#16120c',
    surface: '#1f1912',
    surfaceAlt: '#2b2319',
    surfaceHighlight: '#2b2012',
    border: 'rgba(255, 240, 220, 0.08)',
    borderStrong: 'rgba(255, 240, 220, 0.16)',
    text: '#fbf6ee',
    textSecondary: '#c7b59e',
    textMuted: '#8f7e68',
    accent: '#f59e0b',
    accentHover: '#fbbf24',
    accentSoft: 'rgba(245, 158, 11, 0.16)',
    accentBorder: 'rgba(245, 158, 11, 0.42)',
    danger: '#f87171',
    dangerBg: 'rgba(248, 113, 113, 0.14)',
    dangerText: '#fecaca',
    onAccent: '#1a1002',
    overlay: 'rgba(10, 7, 3, 0.76)',
  },
  {
    id: 'light',
    name: 'Paper Light',
    subtitle: 'Mode terang bersih untuk siang hari',
    isLight: true,
    bg: '#f4f6fa',
    headerBg: '#ffffff',
    surface: '#ffffff',
    surfaceAlt: '#eaedf5',
    surfaceHighlight: '#fff0f0',
    border: 'rgba(15, 23, 42, 0.09)',
    borderStrong: 'rgba(15, 23, 42, 0.18)',
    text: '#131620',
    textSecondary: '#4b5368',
    textMuted: '#788299',
    accent: '#e5484d',
    accentHover: '#f0595e',
    accentSoft: 'rgba(229, 72, 77, 0.12)',
    accentBorder: 'rgba(229, 72, 77, 0.36)',
    danger: '#dc2626',
    dangerBg: '#fee2e2',
    dangerText: '#991b1b',
    onAccent: '#ffffff',
    overlay: 'rgba(15, 18, 28, 0.45)',
  },
];

export function getThemeById(id?: string | null): SonataTheme {
  return SONATA_THEMES.find((t) => t.id === id) ?? SONATA_THEMES[0];
}

export function applyThemeToDocument(themeId: ThemeId): SonataTheme {
  const theme = getThemeById(themeId);
  const root = document.documentElement;
  root.style.colorScheme = theme.isLight ? 'light' : 'dark';
  root.style.setProperty('--bg-canvas', theme.bg);
  root.style.setProperty('--bg-rail', theme.headerBg);
  root.style.setProperty('--bg-surface', theme.surface);
  root.style.setProperty('--bg-surface-hover', theme.surfaceAlt);
  root.style.setProperty('--bg-surface-highlight', theme.surfaceHighlight);
  root.style.setProperty('--bg-player', theme.headerBg);
  root.style.setProperty('--border', theme.border);
  root.style.setProperty('--border-strong', theme.borderStrong);
  root.style.setProperty('--text-primary', theme.text);
  root.style.setProperty('--text-secondary', theme.textSecondary);
  root.style.setProperty('--text-muted', theme.textMuted);
  root.style.setProperty('--accent', theme.accent);
  root.style.setProperty('--accent-hover', theme.accentHover);
  root.style.setProperty('--accent-dim', theme.accentSoft);
  root.style.setProperty('--accent-border', theme.accentBorder);
  root.style.setProperty('--on-accent', theme.onAccent);
  root.style.setProperty('--danger', theme.danger);
  root.style.setProperty('--danger-bg', theme.dangerBg);
  root.style.setProperty('--danger-text', theme.dangerText);
  root.style.setProperty('--overlay', theme.overlay);
  root.style.setProperty(
    '--slider-track',
    theme.isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.14)',
  );
  root.style.setProperty(
    '--scrollbar-thumb',
    theme.isLight ? 'rgba(15, 23, 42, 0.18)' : 'rgba(255, 255, 255, 0.14)',
  );
  return theme;
}
