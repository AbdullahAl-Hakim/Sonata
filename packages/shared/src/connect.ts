import type { AlbumSummary, ArtistSummary, Track } from './types';

export type DevicePlatform = 'desktop' | 'mobile';

export interface DeviceInfo {
  deviceId: string;
  name: string;
  platform: DevicePlatform;
  isActivePlayer: boolean;
}

export interface PlaybackSnapshot {
  queue: Track[];
  currentIndex: number;
  positionSec: number;
  durationSec: number;
  isPlaying: boolean;
  volume: number;
  shuffleMode: 'off' | 'shuffle' | 'smart';
  repeatMode: 'off' | 'all' | 'one';
  queueContext: string;
  updatedAt: number;
}

export type RemoteCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'toggle' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'seek'; positionSec: number }
  | { type: 'setVolume'; volume: number }
  | { type: 'playList'; tracks: Track[]; index: number; contextName: string }
  | { type: 'jumpQueue'; index: number }
  | { type: 'removeQueue'; index: number }
  | { type: 'clearQueue' }
  | { type: 'playNextInQueue'; track: Track }
  | { type: 'addToQueue'; track: Track }
  | { type: 'handoff'; targetDeviceId: string; snapshot: PlaybackSnapshot };

export const EQUALIZER_BAND_LABELS = [
  '31',
  '63',
  '125',
  '250',
  '500',
  '1k',
  '2k',
  '4k',
  '8k',
  '16k',
] as const;

export const EQUALIZER_PRESETS = [
  'Flat',
  'Bass',
  'Treble',
  'Vocal',
  'Pop',
  'Rock',
  'Jazz',
  'Classic',
] as const;

export type EqualizerPresetName = (typeof EQUALIZER_PRESETS)[number] | 'Custom';

export interface EqualizerState {
  available: boolean;
  bands: number[];
  preset: EqualizerPresetName | string;
  pending: boolean;
}

export interface SyncedPlaylist {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  tracks: Track[];
}

export interface SyncedPlayStat {
  track: Track;
  count: number;
  lastPlayed: number;
}

export interface SyncedLibraryState {
  likedTracks: Track[];
  playlists: SyncedPlaylist[];
  savedAlbums: AlbumSummary[];
  savedArtists: ArtistSummary[];
  recentTracks: Track[];
  playStats: Record<string, SyncedPlayStat>;
  updatedAt: number;
}

export type ConnectMessage =
  | {
      type: 'devices';
      devices: DeviceInfo[];
      activePlayerId: string | null;
    }
  | {
      type: 'playback_state';
      fromDeviceId: string;
      snapshot: PlaybackSnapshot;
    }
  | {
      type: 'command';
      fromDeviceId: string;
      targetDeviceId?: string;
      command: RemoteCommand;
    }
  | {
      type: 'set_active_player';
      deviceId: string;
    }
  | {
      type: 'kick_device';
      deviceId: string;
    }
  | {
      type: 'library_sync';
      fromDeviceId: string;
      library: SyncedLibraryState;
      replyExpected?: boolean;
    }
  | {
      type: 'eq_state';
      state: EqualizerState;
    }
  | {
      type: 'eq_get';
    }
  | {
      type: 'eq_set_band';
      band: number; // 1..10
      value: number; // -12..12
      apply?: boolean;
    }
  | {
      type: 'eq_apply';
    }
  | {
      type: 'eq_preset';
      preset: string;
    };

export interface ConnectPairingInfo {
  host: string;
  port: number;
  token: string;
  deviceName?: string;
}

export function encodePairingCode(info: ConnectPairingInfo): string {
  const host = info.host.trim();
  const port = info.port || 17890;
  const token = info.token.trim();
  return `sonata://${host}:${port}?token=${encodeURIComponent(token)}`;
}

export function decodePairingCode(raw: string): ConnectPairingInfo | null {
  const clean = raw.trim();
  if (!clean) return null;

  // Support sonata://host:port?token=XYZ or ws://host:port/ws/connect?token=XYZ
  try {
    const normalized = clean.startsWith('sonata://')
      ? clean.replace(/^sonata:\/\//, 'http://')
      : clean.startsWith('ws://') || clean.startsWith('http://')
        ? clean
        : null;

    if (normalized) {
      const url = new URL(normalized);
      const token = url.searchParams.get('token')?.trim() || '';
      const port = Number(url.port) || 17890;
      if (url.hostname && token) {
        return { host: url.hostname, port, token };
      }
    }
  } catch {
    // fall through to whitespace/colon format
  }

  // Support simple "192.168.1.5:17890 TOKEN" or "192.168.1.5 TOKEN"
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    const [hostPart, tokenPart] = parts;
    const [host, portStr] = hostPart.split(':');
    const port = Number(portStr) || 17890;
    if (host && tokenPart) {
      return { host: host.trim(), port, token: tokenPart.trim() };
    }
  }

  return null;
}

export function buildConnectWsUrl(
  pairing: ConnectPairingInfo,
  device: { deviceId: string; name: string; platform: DevicePlatform },
): string {
  const params = new URLSearchParams({
    token: pairing.token,
    deviceId: device.deviceId,
    name: device.name,
    platform: device.platform,
  });
  return `ws://${pairing.host}:${pairing.port}/ws/connect?${params.toString()}`;
}

export function mergeLibraryState(
  local: SyncedLibraryState,
  remote: SyncedLibraryState,
): SyncedLibraryState {
  // Merge Liked Tracks (preserve newer list order, deduplicate by videoId)
  const likedOrder =
    remote.updatedAt > local.updatedAt
      ? [...remote.likedTracks, ...local.likedTracks]
      : [...local.likedTracks, ...remote.likedTracks];
  const seenLiked = new Set<string>();
  const likedTracks: Track[] = [];
  for (const tr of likedOrder) {
    if (!tr?.videoId || seenLiked.has(tr.videoId)) continue;
    seenLiked.add(tr.videoId);
    likedTracks.push(tr);
  }

  // Merge Custom Playlists by id (keep newer updatedAt, union tracks)
  const playlistMap = new Map<string, SyncedPlaylist>();
  for (const pl of [...local.playlists, ...remote.playlists]) {
    if (!pl?.id) continue;
    const existing = playlistMap.get(pl.id);
    if (!existing) {
      playlistMap.set(pl.id, pl);
    } else {
      const primary = pl.updatedAt >= existing.updatedAt ? pl : existing;
      const secondary = pl.updatedAt >= existing.updatedAt ? existing : pl;
      const seenTr = new Set<string>();
      const tracks: Track[] = [];
      for (const tr of [...primary.tracks, ...secondary.tracks]) {
        if (!tr?.videoId || seenTr.has(tr.videoId)) continue;
        seenTr.add(tr.videoId);
        tracks.push(tr);
      }
      playlistMap.set(pl.id, {
        ...primary,
        tracks,
        updatedAt: Math.max(primary.updatedAt, secondary.updatedAt),
      });
    }
  }
  const playlists = Array.from(playlistMap.values()).sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );

  // Merge Saved Albums
  const seenAlbums = new Set<string>();
  const savedAlbums: AlbumSummary[] = [];
  for (const alb of [...local.savedAlbums, ...remote.savedAlbums]) {
    if (!alb?.browseId || seenAlbums.has(alb.browseId)) continue;
    seenAlbums.add(alb.browseId);
    savedAlbums.push(alb);
  }

  // Merge Saved Artists
  const seenArtists = new Set<string>();
  const savedArtists: ArtistSummary[] = [];
  for (const art of [...local.savedArtists, ...remote.savedArtists]) {
    if (!art?.browseId || seenArtists.has(art.browseId)) continue;
    seenArtists.add(art.browseId);
    savedArtists.push(art);
  }

  // Merge Recent Tracks (cap at 20)
  const recentOrder =
    remote.updatedAt > local.updatedAt
      ? [...remote.recentTracks, ...local.recentTracks]
      : [...local.recentTracks, ...remote.recentTracks];
  const seenRecent = new Set<string>();
  const recentTracks: Track[] = [];
  for (const tr of recentOrder) {
    if (!tr?.videoId || seenRecent.has(tr.videoId)) continue;
    seenRecent.add(tr.videoId);
    recentTracks.push(tr);
    if (recentTracks.length >= 20) break;
  }

  // Merge Play Stats (keep max count & latest lastPlayed)
  const playStats: Record<string, SyncedPlayStat> = { ...local.playStats };
  for (const [vid, stat] of Object.entries(remote.playStats || {})) {
    if (!stat?.track?.videoId) continue;
    const existing = playStats[vid];
    if (!existing) {
      playStats[vid] = stat;
    } else {
      playStats[vid] = {
        track: stat.lastPlayed >= existing.lastPlayed ? stat.track : existing.track,
        count: Math.max(existing.count, stat.count),
        lastPlayed: Math.max(existing.lastPlayed, stat.lastPlayed),
      };
    }
  }

  return {
    likedTracks,
    playlists,
    savedAlbums,
    savedArtists,
    recentTracks,
    playStats,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt, Date.now()),
  };
}
