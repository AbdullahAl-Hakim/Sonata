import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ConnectPairingInfo, Track } from '@music-app/shared';
import type {
  DownloadedTrack,
  RepeatMode,
  ShuffleMode,
} from './musicController';
import type { ArtistSummary } from './innertube';
import type { ThemeId } from './themes';
import type { TextDisplayMode } from './textLocalizer';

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
  LAST_PLAYBACK: 'sonata_mobile_last_playback_v1',
  CONNECT_PAIRING: 'sonata_connect_pairing_v1',
  CONNECT_DEVICE_ID: 'sonata_connect_device_id_v1',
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

export interface PersistedPlaybackState {
  queue: Track[];
  currentIndex: number;
  positionSec: number;
  repeatMode: RepeatMode;
  shuffleMode: ShuffleMode;
  autoRadio: boolean;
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
  lastPlayback: PersistedPlaybackState | null;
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
    savedLastPlayback,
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
    AsyncStorage.getItem(STORAGE_KEYS.LAST_PLAYBACK),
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
    lastPlayback: safeParse<PersistedPlaybackState | null>(
      savedLastPlayback,
      null,
    ),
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

export async function persistLastPlayback(
  state: PersistedPlaybackState | null,
): Promise<void> {
  if (!state || state.queue.length === 0) {
    await AsyncStorage.removeItem(STORAGE_KEYS.LAST_PLAYBACK);
    return;
  }
  await AsyncStorage.setItem(
    STORAGE_KEYS.LAST_PLAYBACK,
    JSON.stringify(state),
  );
}

export async function loadConnectPairing(): Promise<ConnectPairingInfo | null> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.CONNECT_PAIRING);
  return safeParse<ConnectPairingInfo | null>(raw, null);
}

export async function persistConnectPairing(
  info: ConnectPairingInfo | null,
): Promise<void> {
  if (!info) {
    await AsyncStorage.removeItem(STORAGE_KEYS.CONNECT_PAIRING);
    return;
  }
  await AsyncStorage.setItem(STORAGE_KEYS.CONNECT_PAIRING, JSON.stringify(info));
}

export async function getOrCreateMobileDeviceId(): Promise<string> {
  const existing = await AsyncStorage.getItem(STORAGE_KEYS.CONNECT_DEVICE_ID);
  if (existing) return existing;
  const created = `mobile-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  await AsyncStorage.setItem(STORAGE_KEYS.CONNECT_DEVICE_ID, created);
  return created;
}
