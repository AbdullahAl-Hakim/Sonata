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
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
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
    surface: '#141722',
    surfaceAlt: '#1b1f2e',
    surfaceHighlight: '#1e161d',
    border: '#1d2230',
    text: '#f5f4f0',
    textSecondary: '#c7ccd8',
    textMuted: '#7d859b',
    accent: '#ff5c57',
    accentSoft: 'rgba(255, 92, 87, 0.14)',
    accentBorder: 'rgba(255, 92, 87, 0.35)',
    danger: '#f87171',
    dangerBg: '#3a161a',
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
    border: '#232940',
    text: '#f5f4ff',
    textSecondary: '#cbcce0',
    textMuted: '#8389a6',
    accent: '#9b6dff',
    accentSoft: 'rgba(155, 109, 255, 0.16)',
    accentBorder: 'rgba(155, 109, 255, 0.38)',
    danger: '#f87171',
    dangerBg: '#3a1622',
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
    border: '#1d2e26',
    text: '#f1f7f4',
    textSecondary: '#bfd4c8',
    textMuted: '#789485',
    accent: '#1db954',
    accentSoft: 'rgba(29, 185, 84, 0.15)',
    accentBorder: 'rgba(29, 185, 84, 0.38)',
    danger: '#f87171',
    dangerBg: '#38171a',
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
    border: '#1c3047',
    text: '#f0f7ff',
    textSecondary: '#bdd3e8',
    textMuted: '#7593b0',
    accent: '#22d3ee',
    accentSoft: 'rgba(34, 211, 238, 0.15)',
    accentBorder: 'rgba(34, 211, 238, 0.38)',
    danger: '#f87171',
    dangerBg: '#3a161e',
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
    border: '#30261b',
    text: '#fbf6ee',
    textSecondary: '#d9cbb8',
    textMuted: '#998973',
    accent: '#f59e0b',
    accentSoft: 'rgba(245, 158, 11, 0.16)',
    accentBorder: 'rgba(245, 158, 11, 0.40)',
    danger: '#f87171',
    dangerBg: '#3a1816',
    dangerText: '#fecaca',
    onAccent: '#1a1002',
    overlay: 'rgba(10, 7, 3, 0.76)',
  },
  {
    id: 'light',
    name: 'Paper Light',
    subtitle: 'Mode terang bersih untuk siang hari',
    isLight: true,
    bg: '#f5f6fa',
    headerBg: '#ffffff',
    surface: '#ffffff',
    surfaceAlt: '#eceff5',
    surfaceHighlight: '#fff0f0',
    border: '#dfe3ec',
    text: '#131620',
    textSecondary: '#444b5e',
    textMuted: '#767f96',
    accent: '#e5484d',
    accentSoft: 'rgba(229, 72, 77, 0.12)',
    accentBorder: 'rgba(229, 72, 77, 0.35)',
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
