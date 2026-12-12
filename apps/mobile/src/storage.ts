import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Track } from '@music-app/shared';
import type { DownloadedTrack } from './musicController';
import type { ArtistSummary } from './innertube';
import type { ThemeId } from './themes';
import type { TextDisplayMode } from './textLocalizer';
import { DEFAULT_GEMINI_MODEL } from './aiAssistant';

export const STORAGE_KEYS = {
  LIKED: 'sonata_mobile_liked_v1',
  DOWNLOADS: 'sonata_mobile_downloads_v1',
  STATS: 'sonata_mobile_stats_v1',
  PLAYLISTS: 'sonata_mobile_playlists_v1',
  RECENT: 'sonata_mobile_recent_v1',
  SEARCH_HISTORY: 'sonata_mobile_search_history_v1',
  SAVED_ARTISTS: 'sonata_mobile_saved_artists_v1',
  THEME: 'sonata_mobile_theme_v1',
  TEXT_MODE: 'sonata_mobile_text_mode_v1',
  GEMINI_KEY: 'sonata_mobile_gemini_key_v1',
  GEMINI_MODEL: 'sonata_mobile_gemini_model_v1',
};

export interface PlayStat {
  track: Track;
  count: number;
  lastPlayed: number;
}

export interface CustomPlaylist {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  tracks: Track[];
}

export interface PersistedAppData {
  likedTracks: Track[];
  downloads: Record<string, DownloadedTrack>;
  playStats: Record<string, PlayStat>;
  playlists: CustomPlaylist[];
  recentlyPlayed: Track[];
  searchHistory: string[];
  savedArtists: ArtistSummary[];
  themeId: ThemeId;
  textMode: TextDisplayMode;
  geminiApiKey: string;
  geminiModel: string;
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function loadPersistedAppData(): Promise<PersistedAppData> {
  const [
    savedLiked,
    savedDl,
    savedStats,
    savedPlaylists,
    savedRecent,
    savedSearch,
    savedArtists,
    savedTheme,
    savedTextMode,
    savedGeminiKey,
    savedGeminiModel,
  ] = await Promise.all([
    AsyncStorage.getItem(STORAGE_KEYS.LIKED),
    AsyncStorage.getItem(STORAGE_KEYS.DOWNLOADS),
    AsyncStorage.getItem(STORAGE_KEYS.STATS),
    AsyncStorage.getItem(STORAGE_KEYS.PLAYLISTS),
    AsyncStorage.getItem(STORAGE_KEYS.RECENT),
    AsyncStorage.getItem(STORAGE_KEYS.SEARCH_HISTORY),
    AsyncStorage.getItem(STORAGE_KEYS.SAVED_ARTISTS),
    AsyncStorage.getItem(STORAGE_KEYS.THEME),
    AsyncStorage.getItem(STORAGE_KEYS.TEXT_MODE),
    AsyncStorage.getItem(STORAGE_KEYS.GEMINI_KEY),
    AsyncStorage.getItem(STORAGE_KEYS.GEMINI_MODEL),
  ]);

  return {
    likedTracks: safeParse<Track[]>(savedLiked, []),
    downloads: safeParse<Record<string, DownloadedTrack>>(savedDl, {}),
    playStats: safeParse<Record<string, PlayStat>>(savedStats, {}),
    playlists: safeParse<CustomPlaylist[]>(savedPlaylists, []),
    recentlyPlayed: safeParse<Track[]>(savedRecent, []),
    searchHistory: safeParse<string[]>(savedSearch, []),
    savedArtists: safeParse<ArtistSummary[]>(savedArtists, []),
    themeId: (savedTheme as ThemeId) || 'crimson',
    textMode: (savedTextMode as TextDisplayMode) || 'romaji',
    geminiApiKey: savedGeminiKey || '',
    geminiModel: savedGeminiModel || DEFAULT_GEMINI_MODEL,
  };
}

export async function persistLiked(tracks: Track[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.LIKED, JSON.stringify(tracks));
}

export async function persistDownloads(
  downloads: Record<string, DownloadedTrack>,
): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.DOWNLOADS, JSON.stringify(downloads));
}

export async function persistPlayStats(
  stats: Record<string, PlayStat>,
): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.STATS, JSON.stringify(stats));
}

export async function persistPlaylists(
  playlists: CustomPlaylist[],
): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.PLAYLISTS, JSON.stringify(playlists));
}

export async function persistRecentlyPlayed(tracks: Track[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.RECENT, JSON.stringify(tracks));
}

export async function persistSearchHistory(queries: string[]): Promise<void> {
  await AsyncStorage.setItem(
    STORAGE_KEYS.SEARCH_HISTORY,
    JSON.stringify(queries),
  );
}

export async function persistSavedArtists(
  artists: ArtistSummary[],
): Promise<void> {
  await AsyncStorage.setItem(
    STORAGE_KEYS.SAVED_ARTISTS,
    JSON.stringify(artists),
  );
}

export async function persistThemeId(themeId: ThemeId): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.THEME, themeId);
}

export async function persistTextMode(mode: TextDisplayMode): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.TEXT_MODE, mode);
}

export async function persistGeminiApiKey(key: string): Promise<void> {
  if (!key.trim()) {
    await AsyncStorage.removeItem(STORAGE_KEYS.GEMINI_KEY);
  } else {
    await AsyncStorage.setItem(STORAGE_KEYS.GEMINI_KEY, key.trim());
  }
}

export async function persistGeminiModel(model: string): Promise<void> {
  const clean = model.replace(/^models\//, '').trim() || DEFAULT_GEMINI_MODEL;
  await AsyncStorage.setItem(STORAGE_KEYS.GEMINI_MODEL, clean);
}
