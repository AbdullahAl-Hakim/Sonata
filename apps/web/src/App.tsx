import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import QRCode from 'qrcode';
import {
  MusicApiClient,
  buildConnectWsUrl,
  formatArtists,
  formatSeconds,
  mergeLibraryState,
  type AlbumDetail,
  type AlbumSummary,
  type ArtistDetail,
  type ArtistSummary,
  type ConnectMessage,
  type DeviceInfo,
  type OfflineTrackEntry,
  type PlaybackSnapshot,
  type RemoteCommand,
  type SyncedLibraryState,
  type Track,
} from '@music-app/shared';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  HardDrive,
  Heart,
  Home,
  Laptop,
  Library,
  ListMusic,
  ListPlus,
  Loader2,
  Mic2,
  Moon,
  PanelRight,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  Smartphone,
  Sparkles,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import sonataLogo from './assets/sonata-logo-nobg.png';
import { NowPlayingVisual, type VisualMode } from './components/NowPlayingVisual';
import {
  SONATA_THEMES,
  applyThemeToDocument,
  type ThemeId,
} from './themes';
import {
  localizeText,
  subscribeTextLocalizer,
  type TextDisplayMode,
} from './textLocalizer';

const DEFAULT_API_URL =
  import.meta.env.VITE_API_URL?.trim() || 'http://localhost:8787';

const KEYS = {
  LIKED: 'sonata_liked_tracks_v1',
  ALBUMS: 'sonata_saved_albums_v1',
  ARTISTS: 'sonata_saved_artists_v1',
  PLAYLISTS: 'sonata_playlists_v1',
  RECENT: 'sonata_recent_tracks_v1',
  STATS: 'sonata_play_stats_v1',
  SEARCH_HISTORY: 'sonata_search_history_v1',
  THEME: 'sonata_theme_v1',
  TEXT_MODE: 'sonata_text_mode_v1',
  AUTO_RADIO: 'sonata_auto_radio_v1',
  LAST_PLAYBACK: 'sonata_last_playback_v1',
};

interface PlayStat {
  track: Track;
  count: number;
  lastPlayed: number;
}

interface CustomPlaylist {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  tracks: Track[];
}

interface PersistedPlayback {
  queue: Track[];
  currentIndex: number;
  positionSec: number;
  queueContext: string;
  repeatMode: RepeatMode;
  shuffleMode: ShuffleMode;
}

type MainView =
  | { type: 'home' }
  | { type: 'search'; query: string }
  | { type: 'album'; browseId: string }
  | { type: 'artist'; browseId?: string; name?: string }
  | { type: 'liked' }
  | { type: 'offline' }
  | { type: 'playlist'; id: string };

type FilterTab = 'all' | 'songs' | 'albums' | 'artists';
type RightMode = 'now' | 'lyrics' | 'queue';
type RepeatMode = 'off' | 'all' | 'one';
type ShuffleMode = 'off' | 'shuffle' | 'smart';
type SleepTimerMode = 'off' | 'duration' | 'end_of_track';

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 100 ? `${mb.toFixed(0)} MB` : `${mb.toFixed(1)} MB`;
}

export function App() {
  const runningInTauri = useMemo(() => isTauri(), []);
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(DEFAULT_API_URL);
  const [apiReady, setApiReady] = useState<boolean>(() => !isTauri());
  const api = useMemo(() => new MusicApiClient(apiBaseUrl), [apiBaseUrl]);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const restoredNoAutoplayRef = useRef<boolean>(false);
  const mediaHandlersRef = useRef({
    togglePlay: () => {},
    playNext: () => {},
    playPrev: () => {},
  });

  // Theme & Text localization
  const [themeId, setThemeId] = useState<ThemeId>(() =>
    loadStored<ThemeId>(KEYS.THEME, 'crimson'),
  );
  const [textMode, setTextMode] = useState<TextDisplayMode>(() =>
    loadStored<TextDisplayMode>(KEYS.TEXT_MODE, 'romaji'),
  );
  const [, setLocTick] = useState(0);

  useEffect(() => {
    applyThemeToDocument(themeId);
    localStorage.setItem(KEYS.THEME, JSON.stringify(themeId));
  }, [themeId]);

  useEffect(() => {
    localStorage.setItem(KEYS.TEXT_MODE, JSON.stringify(textMode));
  }, [textMode]);

  useEffect(() => {
    return subscribeTextLocalizer(() => setLocTick((t) => t + 1));
  }, []);

  const loc = (text?: string | null) => localizeText(text, textMode);
  const locArtists = (artists: string[]) => {
    const clean = artists
      .map((a) => a.trim())
      .filter((a) => a && a !== '&' && a !== ',' && a !== '•');
    return clean.length > 0 ? clean.map((a) => loc(a)).join(', ') : 'Unknown Artist';
  };

  // Resolve standalone Rust local API URL in Tauri
  useEffect(() => {
    if (!runningInTauri) return;
    let cancelled = false;
    invoke<string>('get_local_api_url')
      .then((url) => {
        if (!cancelled && url) setApiBaseUrl(url);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setApiReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [runningInTauri]);

  // Navigation history
  const [history, setHistory] = useState<MainView[]>([{ type: 'home' }]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const currentView = history[historyIdx];

  const [libExpanded, setLibExpanded] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightMode, setRightMode] = useState<RightMode>('now');
  const [visualMode, setVisualMode] = useState<VisualMode>('cover');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');

  // Search & history
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>(() =>
    loadStored<string[]>(KEYS.SEARCH_HISTORY, []),
  );
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [searchAlbums, setSearchAlbums] = useState<AlbumSummary[]>([]);
  const [searchArtists, setSearchArtists] = useState<ArtistSummary[]>([]);

  // Home & Detail data
  const [recommendedTracks, setRecommendedTracks] = useState<Track[]>([]);
  const [homeAlbums, setHomeAlbums] = useState<AlbumSummary[]>([]);
  const [activeAlbum, setActiveAlbum] = useState<AlbumDetail | null>(null);
  const [activeArtist, setActiveArtist] = useState<ArtistDetail | null>(null);
  const [collectionFilter, setCollectionFilter] = useState('');

  // Persisted Library
  const [likedTracks, setLikedTracks] = useState<Track[]>(() =>
    loadStored<Track[]>(KEYS.LIKED, []),
  );
  const [savedAlbums, setSavedAlbums] = useState<AlbumSummary[]>(() =>
    loadStored<AlbumSummary[]>(KEYS.ALBUMS, []),
  );
  const [savedArtists, setSavedArtists] = useState<ArtistSummary[]>(() =>
    loadStored<ArtistSummary[]>(KEYS.ARTISTS, []),
  );
  const [playlists, setPlaylists] = useState<CustomPlaylist[]>(() =>
    loadStored<CustomPlaylist[]>(KEYS.PLAYLISTS, []),
  );
  const [recentTracks, setRecentTracks] = useState<Track[]>(() =>
    loadStored<Track[]>(KEYS.RECENT, []),
  );
  const [playStats, setPlayStats] = useState<Record<string, PlayStat>>(() =>
    loadStored<Record<string, PlayStat>>(KEYS.STATS, {}),
  );

  // Offline Downloads (from Rust server)
  const [offlineMap, setOfflineMap] = useState<Record<string, OfflineTrackEntry>>({});
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());

  // Playback State (with auto-restore)
  const restoredState = useMemo(
    () => loadStored<PersistedPlayback | null>(KEYS.LAST_PLAYBACK, null),
    [],
  );

  const [queue, setQueue] = useState<Track[]>(() => restoredState?.queue ?? []);
  const [queueContext, setQueueContext] = useState<string>(
    () => restoredState?.queueContext ?? 'Sonata',
  );
  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    if (restoredState && restoredState.queue.length > 0) {
      pendingSeekRef.current = restoredState.positionSec || 0;
      restoredNoAutoplayRef.current = true;
      return Math.min(restoredState.currentIndex, restoredState.queue.length - 1);
    }
    return -1;
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(
    () => restoredState?.positionSec ?? 0,
  );
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [shuffleMode, setShuffleMode] = useState<ShuffleMode>(
    () => restoredState?.shuffleMode ?? 'off',
  );
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(
    () => restoredState?.repeatMode ?? 'off',
  );
  const [autoRadio, setAutoRadio] = useState<boolean>(() =>
    loadStored<boolean>(KEYS.AUTO_RADIO, true),
  );
  const [smartInjectedIds, setSmartInjectedIds] = useState<Set<string>>(new Set());

  // Sleep Timer
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);

  // UI Status & Modals
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [lyrics, setLyrics] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sleepModalOpen, setSleepModalOpen] = useState(false);
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [renamingPlaylist, setRenamingPlaylist] = useState<CustomPlaylist | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Sonata AI Desktop Modal
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiMode, setAiMode] = useState<'list' | 'mood'>('list');
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResults, setAiResults] = useState<Track[]>([]);
  const [aiSelectedIds, setAiSelectedIds] = useState<Set<string>>(new Set());
  const [aiPlaylistName, setAiPlaylistName] = useState('Sonata AI Mix');

  // Sonata Connect (Remote + Sync 1 Akun)
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [connectInfo, setConnectInfo] = useState<{
    host: string;
    port: number;
    token: string;
    deviceId: string;
    pairingCode: string;
  } | null>(null);
  const [connectQrUrl, setConnectQrUrl] = useState<string>('');
  const [connectDevices, setConnectDevices] = useState<DeviceInfo[]>([]);
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const connectWsRef = useRef<WebSocket | null>(null);
  const applyingSyncRef = useRef<boolean>(false);
  const connectStateRef = useRef<{
    queue: Track[];
    currentIndex: number;
    currentTime: number;
    duration: number;
    isPlaying: boolean;
    volume: number;
    shuffleMode: ShuffleMode;
    repeatMode: RepeatMode;
    queueContext: string;
    likedTracks: Track[];
    playlists: CustomPlaylist[];
    savedAlbums: AlbumSummary[];
    savedArtists: ArtistSummary[];
    recentTracks: Track[];
    playStats: Record<string, PlayStat>;
  } | null>(null);

  const currentTrack = currentIndex >= 0 ? queue[currentIndex] ?? null : null;

  const likedIds = useMemo(
    () => new Set(likedTracks.map((t) => t.videoId)),
    [likedTracks],
  );
  const savedAlbumIds = useMemo(
    () => new Set(savedAlbums.map((a) => a.browseId)),
    [savedAlbums],
  );
  const savedArtistIds = useMemo(
    () => new Set(savedArtists.map((a) => a.browseId)),
    [savedArtists],
  );
  const offlineList = useMemo(
    () =>
      Object.values(offlineMap).sort((a, b) => b.downloadedAt - a.downloadedAt),
    [offlineMap],
  );
  const totalOfflineBytes = useMemo(
    () => offlineList.reduce((acc, e) => acc + (e.sizeBytes || 0), 0),
    [offlineList],
  );

  function showToast(msg: string) {
    setToast(msg);
  }

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // Persist Library to localStorage
  useEffect(() => {
    localStorage.setItem(KEYS.LIKED, JSON.stringify(likedTracks));
  }, [likedTracks]);
  useEffect(() => {
    localStorage.setItem(KEYS.ALBUMS, JSON.stringify(savedAlbums));
  }, [savedAlbums]);
  useEffect(() => {
    localStorage.setItem(KEYS.ARTISTS, JSON.stringify(savedArtists));
  }, [savedArtists]);
  useEffect(() => {
    localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(playlists));
  }, [playlists]);
  useEffect(() => {
    localStorage.setItem(KEYS.RECENT, JSON.stringify(recentTracks));
  }, [recentTracks]);
  useEffect(() => {
    localStorage.setItem(KEYS.STATS, JSON.stringify(playStats));
  }, [playStats]);
  useEffect(() => {
    localStorage.setItem(KEYS.SEARCH_HISTORY, JSON.stringify(searchHistory));
  }, [searchHistory]);
  useEffect(() => {
    localStorage.setItem(KEYS.AUTO_RADIO, JSON.stringify(autoRadio));
  }, [autoRadio]);

  // Persist last playback periodically
  useEffect(() => {
    if (queue.length === 0 || currentIndex < 0) return;
    const payload: PersistedPlayback = {
      queue: queue.slice(0, 80),
      currentIndex: Math.min(currentIndex, 79),
      positionSec: Math.floor(currentTime),
      queueContext,
      repeatMode,
      shuffleMode,
    };
    const timer = setTimeout(() => {
      localStorage.setItem(KEYS.LAST_PLAYBACK, JSON.stringify(payload));
    }, 800);
    return () => clearTimeout(timer);
  }, [queue, currentIndex, Math.floor(currentTime / 5), queueContext, repeatMode, shuffleMode]);

  // Load Offline Downloads list from Rust backend
  useEffect(() => {
    if (!apiReady) return;
    api
      .listOfflineTracks()
      .then((res) => {
        const next: Record<string, OfflineTrackEntry> = {};
        for (const item of res.tracks) {
          next[item.track.videoId] = item;
        }
        setOfflineMap(next);
      })
      .catch(() => {});
  }, [api, apiReady]);

  // Sleep Timer countdown
  useEffect(() => {
    if (sleepTimerMode !== 'duration' || !sleepEndsAt) {
      setSleepRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((sleepEndsAt - Date.now()) / 1000));
      setSleepRemainingSec(rem);
      if (rem <= 0) {
        audioRef.current?.pause();
        setIsPlaying(false);
        setSleepTimerMode('off');
        setSleepEndsAt(null);
        showToast('Sleep Timer selesai — pemutaran dijeda');
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sleepTimerMode, sleepEndsAt]);

  function navigate(view: MainView) {
    setCollectionFilter('');
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIdx + 1);
      return [...sliced, view];
    });
    setHistoryIdx((idx) => idx + 1);
  }

  function goBack() {
    if (historyIdx > 0) {
      setCollectionFilter('');
      setHistoryIdx((i) => i - 1);
    }
  }

  function goForward() {
    if (historyIdx < history.length - 1) {
      setCollectionFilter('');
      setHistoryIdx((i) => i + 1);
    }
  }

  // Taste profile for Home recommendations
  const tasteProfile = useMemo(() => {
    const statList = Object.values(playStats).sort(
      (a, b) => b.count * 2 + b.lastPlayed / 1e12 - (a.count * 2 + a.lastPlayed / 1e12),
    );
    const seedTracks: Track[] = [];
    const seen = new Set<string>();
    for (const s of statList) {
      if (seedTracks.length >= 3) break;
      if (seen.has(s.track.videoId)) continue;
      seen.add(s.track.videoId);
      seedTracks.push(s.track);
    }
    for (const tr of [...likedTracks, ...recentTracks]) {
      if (seedTracks.length >= 3) break;
      if (seen.has(tr.videoId)) continue;
      seen.add(tr.videoId);
      seedTracks.push(tr);
    }
    const seedIds = seedTracks.map((t) => t.videoId);
    const topArtists = Array.from(
      new Set(seedTracks.flatMap((t) => t.artists).filter(Boolean)),
    ).slice(0, 3);
    return { seedKey: seedIds.join(','), seedIds, topArtists };
  }, [playStats, likedTracks, recentTracks]);

  // Load Home recommendations & albums
  useEffect(() => {
    if (!apiReady) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .getRecommendations(tasteProfile.seedIds, 18)
      .then(async (recRes) => {
        if (cancelled) return;
        setRecommendedTracks(recRes.tracks);

        const artistPool: string[] = [];
        const seenArtists = new Set<string>();
        const addArtist = (name: string) => {
          const clean = name.trim();
          const key = clean.toLowerCase();
          if (!clean || seenArtists.has(key)) return;
          seenArtists.add(key);
          artistPool.push(clean);
        };
        tasteProfile.topArtists.forEach(addArtist);
        for (const tr of recRes.tracks) {
          if (artistPool.length >= 4) break;
          if (tr.artists[0]) addArtist(tr.artists[0]);
        }

        const queries =
          artistPool.length > 0
            ? artistPool.slice(0, 4).map((a) => `${a} album`)
            : ['jpop album', 'anime ost album', 'jrock album'];

        const albumBatches = await Promise.all(
          queries.map((q) =>
            api.searchAlbums(q, 4).catch(() => ({ query: q, albums: [] })),
          ),
        );
        if (cancelled) return;

        const merged: AlbumSummary[] = [];
        const seenAlbumIds = new Set<string>();
        const artistCounts = new Map<string, number>();
        const maxLen = Math.max(...albumBatches.map((b) => b.albums.length), 0);
        for (let i = 0; i < maxLen; i++) {
          for (const batch of albumBatches) {
            const alb = batch.albums[i];
            if (!alb || seenAlbumIds.has(alb.browseId)) continue;
            const mainArtist = (alb.artists[0] || 'unknown').toLowerCase();
            const count = artistCounts.get(mainArtist) ?? 0;
            if (count >= 2) continue;
            seenAlbumIds.add(alb.browseId);
            artistCounts.set(mainArtist, count + 1);
            merged.push(alb);
            if (merged.length >= 12) break;
          }
          if (merged.length >= 12) break;
        }
        setHomeAlbums(merged);
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            offlineList.length > 0
              ? 'Sedang offline — kamu tetap bisa memutar lagu di Unduhan Offline.'
              : `Backend tidak terjangkau di ${apiBaseUrl}.`,
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [api, apiBaseUrl, apiReady, tasteProfile.seedKey]);

  // Live Search (debounced 350ms)
  useEffect(() => {
    if (!apiReady) return;
    const trimmed = query.trim();
    if (!trimmed) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (currentView.type !== 'search' || currentView.query !== trimmed) {
        setHistory((prev) => {
          const top = prev[historyIdx];
          if (top?.type === 'search') {
            const copy = prev.slice(0, historyIdx + 1);
            copy[historyIdx] = { type: 'search', query: trimmed };
            return copy;
          }
          return [...prev.slice(0, historyIdx + 1), { type: 'search', query: trimmed }];
        });
        setHistoryIdx((idx) => (history[idx]?.type === 'search' ? idx : idx + 1));
      }

      setLoading(true);
      setError(null);
      try {
        const [songsRes, albumsRes, artistsRes] = await Promise.all([
          api.searchSongs(trimmed, 25, controller.signal),
          api.searchAlbums(trimmed, 12, controller.signal),
          api
            .searchArtists(trimmed, 8, controller.signal)
            .catch(() => ({ query: trimmed, artists: [] })),
        ]);
        if (controller.signal.aborted) return;
        setSearchTracks(songsRes.tracks);
        setSearchAlbums(albumsRes.albums);
        setSearchArtists(artistsRes.artists);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Gagal mencari di Sonata');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, api, apiReady]);

  // Load Album Detail
  useEffect(() => {
    if (!apiReady || currentView.type !== 'album') return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setActiveAlbum(null);

    api
      .getAlbum(currentView.browseId)
      .then((detail) => {
        if (!cancelled) setActiveAlbum(detail);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Gagal memuat album');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [api, apiReady, currentView]);

  // Load Artist Detail
  useEffect(() => {
    if (!apiReady || currentView.type !== 'artist') return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setActiveArtist(null);

    const req = currentView.browseId
      ? api.getArtist(currentView.browseId)
      : api.getArtistByName(currentView.name || '');

    req
      .then((detail) => {
        if (!cancelled) setActiveArtist(detail);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Gagal memuat profil artis');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [api, apiReady, currentView]);

  // Sync Audio Playback
  useEffect(() => {
    const audio = audioRef.current;
    if (!apiReady || !audio || !currentTrack) return;

    let cancelled = false;
    let startTimer: number | null = null;

    // Force a Paused/Stopped -> Playing transition on D-Bus MPRIS when switching tracks
    // so Linux MPRIS widgets reset elapsed time to 00:00 just like on the first song.
    audio.pause();
    setIsPlaying(false);
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = 'paused';
        if (typeof navigator.mediaSession.setPositionState === 'function') {
          navigator.mediaSession.setPositionState();
        }
      } catch {
        // ignore
      }
    }

    if (!restoredNoAutoplayRef.current && !pendingSeekRef.current) {
      setCurrentTime(0);
    }
    setDuration(0);

    const isOffline = Boolean(offlineMap[currentTrack.videoId]);
    audio.src = isOffline
      ? api.getOfflineAudioUrl(currentTrack.videoId)
      : api.getAudioUrl(currentTrack.videoId);
    audio.load();

    if (restoredNoAutoplayRef.current) {
      restoredNoAutoplayRef.current = false;
      setIsPlaying(false);
      return;
    }

    setBuffering(true);
    setError(null);
    startTimer = window.setTimeout(() => {
      if (cancelled) return;
      audio
        .play()
        .then(() => {
          if (cancelled) return;
          setIsPlaying(true);
          setBuffering(false);
        })
        .catch(() => {
          if (cancelled) return;
          setIsPlaying(false);
          setBuffering(false);
        });
    }, 90);

    setRecentTracks((prev) =>
      [currentTrack, ...prev.filter((t) => t.videoId !== currentTrack.videoId)].slice(0, 20),
    );
    setPlayStats((prev) => {
      const existing = prev[currentTrack.videoId];
      return {
        ...prev,
        [currentTrack.videoId]: {
          track: currentTrack,
          count: (existing?.count ?? 0) + 1,
          lastPlayed: Date.now(),
        },
      };
    });

    return () => {
      cancelled = true;
      if (startTimer !== null) window.clearTimeout(startTimer);
    };
  }, [api, apiReady, currentTrack?.videoId]);

  // Sync Volume
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = muted ? 0 : volume;
  }, [volume, muted]);

  // Load Lyrics
  useEffect(() => {
    if (!apiReady || !currentTrack) {
      setLyrics(null);
      return;
    }
    const controller = new AbortController();
    setLyricsLoading(true);
    setLyrics(null);
    api
      .getLyrics(currentTrack.videoId, controller.signal)
      .then((res) => setLyrics(res.lyrics))
      .catch(() => setLyrics(null))
      .finally(() => setLyricsLoading(false));
    return () => controller.abort();
  }, [api, apiReady, currentTrack?.videoId]);

  // Keyboard shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA';
      if (e.key === '/' && !typing) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setSleepModalOpen(false);
        setPlaylistModalTrack(null);
        setCreatePlaylistOpen(false);
        setRenamingPlaylist(null);
        setAiModalOpen(false);
        setSearchFocused(false);
        return;
      }
      if (typing) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Media control refs for System Tray & OS Media Session
  mediaHandlersRef.current = { togglePlay, playNext, playPrev };

  connectStateRef.current = {
    queue,
    currentIndex,
    currentTime,
    duration,
    isPlaying,
    volume,
    shuffleMode,
    repeatMode,
    queueContext,
    likedTracks,
    playlists,
    savedAlbums,
    savedArtists,
    recentTracks,
    playStats,
  };

  function sendConnectMessage(msg: ConnectMessage) {
    const ws = connectWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  function buildLocalLibrary(): SyncedLibraryState {
    const st = connectStateRef.current;
    return {
      likedTracks: st?.likedTracks ?? [],
      playlists: st?.playlists ?? [],
      savedAlbums: st?.savedAlbums ?? [],
      savedArtists: st?.savedArtists ?? [],
      recentTracks: st?.recentTracks ?? [],
      playStats: st?.playStats ?? {},
      updatedAt: Date.now(),
    };
  }

  function buildLocalSnapshot(): PlaybackSnapshot {
    const st = connectStateRef.current;
    return {
      queue: (st?.queue ?? []).slice(0, 80),
      currentIndex: st?.currentIndex ?? -1,
      positionSec: st?.currentTime ?? 0,
      durationSec: st?.duration ?? 0,
      isPlaying: st?.isPlaying ?? false,
      volume: st?.volume ?? 0.85,
      shuffleMode: st?.shuffleMode ?? 'off',
      repeatMode: st?.repeatMode ?? 'off',
      queueContext: st?.queueContext ?? 'Sonata',
      updatedAt: Date.now(),
    };
  }

  function pushLibrarySync(replyExpected = false) {
    if (!connectInfo) return;
    sendConnectMessage({
      type: 'library_sync',
      fromDeviceId: connectInfo.deviceId,
      library: buildLocalLibrary(),
      replyExpected,
    });
  }

  function requestHandoffTo(targetDeviceId: string) {
    if (!connectInfo) return;
    const snap = buildLocalSnapshot();
    if (targetDeviceId !== connectInfo.deviceId) {
      // Handing off from Laptop -> Mobile
      audioRef.current?.pause();
      setIsPlaying(false);
    }
    sendConnectMessage({ type: 'set_active_player', deviceId: targetDeviceId });
    sendConnectMessage({
      type: 'command',
      fromDeviceId: connectInfo.deviceId,
      targetDeviceId,
      command: { type: 'handoff', targetDeviceId, snapshot: snap },
    });
    showToast(
      targetDeviceId === connectInfo.deviceId
        ? 'Pemutaran dipindahkan ke Laptop'
        : 'Pemutaran dipindahkan ke HP',
    );
  }

  // Initialize Sonata Connect Hub connection when running inside Tauri Desktop
  useEffect(() => {
    if (!runningInTauri) return;
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    invoke<{
      host: string;
      port: number;
      token: string;
      deviceId: string;
      pairingCode: string;
    }>('get_connect_info')
      .then((info) => {
        if (disposed || !info) return;
        setConnectInfo(info);
        QRCode.toDataURL(info.pairingCode, { width: 220, margin: 1 })
          .then((url) => {
            if (!disposed) setConnectQrUrl(url);
          })
          .catch(() => {});

        const openSocket = () => {
          if (disposed) return;
          const wsUrl = buildConnectWsUrl(
            { host: '127.0.0.1', port: info.port, token: info.token },
            { deviceId: info.deviceId, name: 'Sonata Desktop', platform: 'desktop' },
          );
          const ws = new WebSocket(wsUrl);
          connectWsRef.current = ws;

          ws.onopen = () => {
            // Broadcast current playback & request library sync
            ws.send(
              JSON.stringify({
                type: 'playback_state',
                fromDeviceId: info.deviceId,
                snapshot: buildLocalSnapshot(),
              } satisfies ConnectMessage),
            );
          };

          ws.onmessage = (evt) => {
            try {
              const msg = JSON.parse(String(evt.data)) as ConnectMessage;
              if (msg.type === 'devices') {
                const hadMobile = connectDevices.some((d) => d.platform === 'mobile');
                const hasMobile = msg.devices.some((d) => d.platform === 'mobile');
                setConnectDevices(msg.devices);
                setActivePlayerId(msg.activePlayerId);
                if (!hadMobile && hasMobile) {
                  // Auto-sync library when mobile connects
                  ws.send(
                    JSON.stringify({
                      type: 'library_sync',
                      fromDeviceId: info.deviceId,
                      library: buildLocalLibrary(),
                      replyExpected: true,
                    } satisfies ConnectMessage),
                  );
                }
              } else if (msg.type === 'library_sync') {
                const merged = mergeLibraryState(buildLocalLibrary(), msg.library);
                applyingSyncRef.current = true;
                setLikedTracks(merged.likedTracks);
                setPlaylists(merged.playlists);
                setSavedAlbums(merged.savedAlbums);
                setSavedArtists(merged.savedArtists);
                setRecentTracks(merged.recentTracks);
                setPlayStats(merged.playStats);
                setLastSyncedAt(Date.now());
                setTimeout(() => {
                  applyingSyncRef.current = false;
                }, 400);
                if (msg.replyExpected) {
                  ws.send(
                    JSON.stringify({
                      type: 'library_sync',
                      fromDeviceId: info.deviceId,
                      library: merged,
                      replyExpected: false,
                    } satisfies ConnectMessage),
                  );
                }
              } else if (msg.type === 'command') {
                const cmd: RemoteCommand = msg.command;
                if (cmd.type === 'play') {
                  if (audioRef.current?.paused) mediaHandlersRef.current.togglePlay();
                } else if (cmd.type === 'pause') {
                  if (audioRef.current && !audioRef.current.paused) {
                    mediaHandlersRef.current.togglePlay();
                  }
                } else if (cmd.type === 'toggle') {
                  mediaHandlersRef.current.togglePlay();
                } else if (cmd.type === 'next') {
                  mediaHandlersRef.current.playNext();
                } else if (cmd.type === 'prev') {
                  mediaHandlersRef.current.playPrev();
                } else if (cmd.type === 'seek') {
                  if (audioRef.current) {
                    audioRef.current.currentTime = cmd.positionSec;
                    setCurrentTime(cmd.positionSec);
                    syncMediaPosition(cmd.positionSec, audioRef.current.duration, true);
                  }
                } else if (cmd.type === 'setVolume') {
                  setMuted(false);
                  setVolume(Math.max(0, Math.min(1, cmd.volume)));
                } else if (cmd.type === 'playList') {
                  if (cmd.tracks.length > 0) {
                    restoredNoAutoplayRef.current = false;
                    pendingSeekRef.current = null;
                    setQueue([...cmd.tracks]);
                    setQueueContext(cmd.contextName || 'Sonata Remote');
                    setCurrentIndex(Math.max(0, Math.min(cmd.index, cmd.tracks.length - 1)));
                    setSmartInjectedIds(new Set());
                  }
                } else if (cmd.type === 'jumpQueue') {
                  setCurrentIndex((prevIdx) => {
                    const qLen = connectStateRef.current?.queue.length ?? 0;
                    if (cmd.index >= 0 && cmd.index < qLen) return cmd.index;
                    return prevIdx;
                  });
                } else if (cmd.type === 'removeQueue') {
                  const idx = cmd.index;
                  const curIdx = connectStateRef.current?.currentIndex ?? -1;
                  const qLen = connectStateRef.current?.queue.length ?? 0;
                  if (idx >= 0 && idx < qLen && idx !== curIdx) {
                    setQueue((prev) => prev.filter((_, i) => i !== idx));
                    if (idx < curIdx) {
                      setCurrentIndex((prev) => Math.max(0, prev - 1));
                    }
                  }
                } else if (cmd.type === 'clearQueue') {
                  const curIdx = connectStateRef.current?.currentIndex ?? -1;
                  const qLen = connectStateRef.current?.queue.length ?? 0;
                  if (curIdx >= 0 && curIdx < qLen) {
                    setQueue((prev) => prev.slice(0, curIdx + 1));
                    setSmartInjectedIds(new Set());
                  }
                } else if (cmd.type === 'playNextInQueue') {
                  const tr = cmd.track;
                  if (tr?.videoId) {
                    const curIdx = connectStateRef.current?.currentIndex ?? -1;
                    const qLen = connectStateRef.current?.queue.length ?? 0;
                    if (qLen === 0 || curIdx < 0) {
                      setQueue([tr]);
                      setQueueContext(tr.title);
                      setCurrentIndex(0);
                    } else {
                      setQueue((prev) => {
                        const next = [...prev];
                        next.splice(curIdx + 1, 0, tr);
                        return next;
                      });
                    }
                  }
                } else if (cmd.type === 'addToQueue') {
                  const tr = cmd.track;
                  if (tr?.videoId) {
                    const curIdx = connectStateRef.current?.currentIndex ?? -1;
                    const qLen = connectStateRef.current?.queue.length ?? 0;
                    if (qLen === 0 || curIdx < 0) {
                      setQueue([tr]);
                      setQueueContext(tr.title);
                      setCurrentIndex(0);
                    } else {
                      setQueue((prev) => [...prev, tr]);
                    }
                  }
                } else if (cmd.type === 'handoff') {
                  const snap = cmd.snapshot;
                  if (snap.queue.length > 0 && snap.currentIndex >= 0) {
                    restoredNoAutoplayRef.current = !snap.isPlaying;
                    pendingSeekRef.current = snap.positionSec || 0;
                    setQueue(snap.queue);
                    setQueueContext(snap.queueContext || 'Sonata Connect');
                    setCurrentIndex(
                      Math.min(snap.currentIndex, snap.queue.length - 1),
                    );
                    setShuffleMode(snap.shuffleMode);
                    setRepeatMode(snap.repeatMode);
                    showToast('Melanjutkan pemutaran dari HP');
                  }
                }
              }
            } catch {
              // ignore malformed message
            }
          };

          ws.onclose = () => {
            if (!disposed) {
              reconnectTimer = setTimeout(openSocket, 3000);
            }
          };
        };

        openSocket();
      })
      .catch(() => {});

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      connectWsRef.current?.close();
    };
  }, [runningInTauri]);

  // Broadcast playback snapshot to connected HP whenever playback changes
  useEffect(() => {
    if (!connectInfo) return;
    const hasPeer = connectDevices.some((d) => d.deviceId !== connectInfo.deviceId);
    if (!hasPeer) return;
    if (activePlayerId && activePlayerId !== connectInfo.deviceId) return;

    sendConnectMessage({
      type: 'playback_state',
      fromDeviceId: connectInfo.deviceId,
      snapshot: buildLocalSnapshot(),
    });
  }, [
    connectInfo,
    connectDevices.length,
    activePlayerId,
    currentTrack?.videoId,
    isPlaying,
    volume,
    shuffleMode,
    repeatMode,
    Math.floor(currentTime / 2),
  ]);

  // Auto-sync library when local library changes while HP is connected
  useEffect(() => {
    if (!connectInfo || applyingSyncRef.current) return;
    const hasPeer = connectDevices.some((d) => d.deviceId !== connectInfo.deviceId);
    if (!hasPeer) return;
    const t = setTimeout(() => pushLibrarySync(false), 600);
    return () => clearTimeout(t);
  }, [likedTracks, playlists, savedAlbums, savedArtists]);

  useEffect(() => {
    if (!runningInTauri) return;
    let unlisten: (() => void) | undefined;
    let active = true;

    listen<string>('sonata://media-control', (event) => {
      if (event.payload === 'toggle') mediaHandlersRef.current.togglePlay();
      else if (event.payload === 'next') mediaHandlersRef.current.playNext();
      else if (event.payload === 'prev') mediaHandlersRef.current.playPrev();
    })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      active = false;
      unlisten?.();
    };
  }, [runningInTauri]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (currentTrack) {
      ms.metadata = new MediaMetadata({
        title: loc(currentTrack.title),
        artist: locArtists(currentTrack.artists),
        album: loc(currentTrack.album) || 'Sonata',
        artwork: currentTrack.thumbnail
          ? [{ src: currentTrack.thumbnail, sizes: '512x512', type: 'image/jpeg' }]
          : [],
      });
    } else {
      ms.metadata = null;
    }
    ms.playbackState = currentTrack ? (isPlaying ? 'playing' : 'paused') : 'none';
    try {
      ms.setActionHandler('play', () => {
        if (audioRef.current?.paused) mediaHandlersRef.current.togglePlay();
      });
      ms.setActionHandler('pause', () => {
        if (audioRef.current && !audioRef.current.paused) mediaHandlersRef.current.togglePlay();
      });
      ms.setActionHandler('previoustrack', () => mediaHandlersRef.current.playPrev());
      ms.setActionHandler('nexttrack', () => mediaHandlersRef.current.playNext());
      ms.setActionHandler('seekto', (details) => {
        if (audioRef.current && typeof details.seekTime === 'number') {
          audioRef.current.currentTime = details.seekTime;
        }
      });
    } catch {
      // ignore unsupported
    }
  }, [currentTrack, isPlaying, textMode]);

  function syncMediaPosition(posSec?: number, durSec?: number, forceNudge = false) {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function'
    ) {
      return;
    }
    const audio = audioRef.current;
    const d = durSec ?? audio?.duration ?? duration;
    const p = posSec ?? audio?.currentTime ?? currentTime;
    if (!Number.isFinite(d) || d <= 0) return;
    try {
      const clampedPos = Math.max(0, Math.min(Number.isFinite(p) ? p : 0, d));
      if (forceNudge && audio && !audio.paused) {
        // Separate playbackState toggle across event-loop ticks so WebKitGTK flushes D-Bus MPRIS
        navigator.mediaSession.playbackState = 'paused';
        navigator.mediaSession.setPositionState({
          duration: d,
          playbackRate: 1,
          position: clampedPos,
        });
        setTimeout(() => {
          const cur = audioRef.current;
          if (!cur || cur.paused) return;
          try {
            navigator.mediaSession.playbackState = 'playing';
            if (Number.isFinite(cur.duration) && cur.duration > 0) {
              navigator.mediaSession.setPositionState({
                duration: cur.duration,
                playbackRate: 1,
                position: Math.max(0, Math.min(cur.currentTime, cur.duration)),
              });
            }
          } catch {
            // ignore
          }
        }, 60);
      } else {
        navigator.mediaSession.setPositionState({
          duration: d,
          playbackRate: 1,
          position: clampedPos,
        });
      }
    } catch {
      // ignore invalid position state
    }
  }

  function recordSearchHistory(term: string) {
    const clean = term.trim();
    if (!clean) return;
    setSearchHistory((prev) =>
      [clean, ...prev.filter((q) => q.toLowerCase() !== clean.toLowerCase())].slice(0, 10),
    );
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    setSearchFocused(false);
    if (!trimmed) {
      navigate({ type: 'home' });
      return;
    }
    recordSearchHistory(trimmed);
    setFilterTab('all');
  }

  function playList(list: Track[], index: number, contextName: string) {
    if (index < 0 || index >= list.length) return;
    const chosen = list[index];
    restoredNoAutoplayRef.current = false;
    pendingSeekRef.current = null;
    if (
      currentTrack?.videoId === chosen.videoId &&
      audioRef.current &&
      queue.length === list.length &&
      queueContext === contextName
    ) {
      togglePlay();
      return;
    }
    setQueue([...list]);
    setQueueContext(contextName);
    setCurrentIndex(index);
    setSmartInjectedIds(new Set());
  }

  function removeFromQueue(idx: number) {
    if (idx < 0 || idx >= queue.length || idx === currentIndex) return;
    setQueue((prev) => prev.filter((_, i) => i !== idx));
    if (idx < currentIndex) {
      setCurrentIndex((prev) => Math.max(0, prev - 1));
    }
  }

  function clearUpcomingQueue() {
    if (currentIndex < 0 || currentIndex >= queue.length - 1) return;
    setQueue((prev) => prev.slice(0, currentIndex + 1));
    setSmartInjectedIds(new Set());
    showToast('Antrean berikutnya dibersihkan');
  }

  function playShuffledList(list: Track[], contextName: string) {
    if (list.length === 0) return;
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setShuffleMode('shuffle');
    playList(copy, 0, contextName);
  }

  function insertTrackNext(track: Track) {
    if (queue.length === 0 || currentIndex < 0) {
      playList([track], 0, track.title);
      return;
    }
    setQueue((prev) => {
      const next = [...prev];
      next.splice(currentIndex + 1, 0, track);
      return next;
    });
    showToast(`"${loc(track.title)}" ditambahkan ke Putar Berikutnya`);
  }

  async function playAlbumDirect(album: AlbumSummary) {
    try {
      const detail = await api.getAlbum(album.browseId);
      if (detail.tracks.length > 0) playList(detail.tracks, 0, detail.title);
    } catch {
      navigate({ type: 'album', browseId: album.browseId });
    }
  }

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      audio.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }

  async function cycleShuffleMode() {
    const nextMode: ShuffleMode =
      shuffleMode === 'off' ? 'shuffle' : shuffleMode === 'shuffle' ? 'smart' : 'off';
    setShuffleMode(nextMode);

    if (nextMode === 'smart' && currentTrack) {
      showToast('Smart Shuffle aktif — menyisipkan rekomendasi serupa...');
      try {
        const rec = await api.getRecommendations([currentTrack.videoId], 8);
        const existing = new Set(queue.map((t) => t.videoId));
        const picks = rec.tracks.filter((t) => !existing.has(t.videoId)).slice(0, 5);
        if (picks.length > 0) {
          setQueue((prev) => {
            const out = [...prev];
            picks.forEach((tr, idx) => {
              const insertAt = Math.min(currentIndex + 2 + idx * 2, out.length);
              out.splice(insertAt, 0, tr);
            });
            return out;
          });
          setSmartInjectedIds((prev) => {
            const s = new Set(prev);
            picks.forEach((p) => s.add(p.videoId));
            return s;
          });
        }
      } catch {
        // ignore if offline
      }
    } else if (nextMode === 'off') {
      if (smartInjectedIds.size > 0) {
        setQueue((prev) =>
          prev.filter(
            (t, idx) => idx === currentIndex || !smartInjectedIds.has(t.videoId),
          ),
        );
        setSmartInjectedIds(new Set());
      }
      showToast('Shuffle dimatikan');
    } else {
      showToast('Shuffle aktif');
    }
  }

  async function playNext(fromEnded = false) {
    if (queue.length === 0) return;

    if (fromEnded && sleepTimerMode === 'end_of_track') {
      setSleepTimerMode('off');
      setSleepEndsAt(null);
      setIsPlaying(false);
      showToast('Sleep Timer (Akhir Lagu) — pemutaran berhenti');
      return;
    }

    if (repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }

    if (shuffleMode === 'shuffle' && queue.length > 1) {
      let nextIdx = currentIndex;
      while (nextIdx === currentIndex) {
        nextIdx = Math.floor(Math.random() * queue.length);
      }
      setCurrentIndex(nextIdx);
      return;
    }

    const nextIdx = currentIndex + 1;
    if (nextIdx >= queue.length) {
      if (repeatMode === 'all') {
        setCurrentIndex(0);
      } else if (autoRadio && currentTrack) {
        try {
          const rec = await api.getRecommendations([currentTrack.videoId], 10);
          const existing = new Set(queue.map((t) => t.videoId));
          const fresh = rec.tracks.filter((t) => !existing.has(t.videoId));
          if (fresh.length > 0) {
            setQueue((prev) => [...prev, ...fresh]);
            setCurrentIndex(nextIdx);
            showToast('Auto-Radio — memutar lagu serupa');
            return;
          }
        } catch {
          // ignore
        }
        setIsPlaying(false);
      } else {
        setIsPlaying(false);
      }
    } else {
      setCurrentIndex(nextIdx);
    }
  }

  function playPrev() {
    if (queue.length === 0) return;
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      return;
    }
    setCurrentIndex((prev) => (prev <= 0 ? queue.length - 1 : prev - 1));
  }

  // Library Actions
  function toggleLike(track: Track) {
    setLikedTracks((prev) =>
      prev.some((t) => t.videoId === track.videoId)
        ? prev.filter((t) => t.videoId !== track.videoId)
        : [track, ...prev],
    );
  }

  function toggleSaveAlbum(album: AlbumDetail | AlbumSummary) {
    const summary: AlbumSummary = {
      browseId: album.browseId,
      title: album.title,
      artists: album.artists,
      year: album.year,
      type: album.type,
      thumbnail: album.thumbnail,
    };
    setSavedAlbums((prev) =>
      prev.some((a) => a.browseId === summary.browseId)
        ? prev.filter((a) => a.browseId !== summary.browseId)
        : [summary, ...prev],
    );
  }

  function toggleSaveArtist(artist: ArtistDetail | ArtistSummary) {
    const summary: ArtistSummary = {
      browseId: artist.browseId,
      name: artist.name,
      subscribers: artist.subscribers,
      thumbnail: artist.thumbnail,
    };
    setSavedArtists((prev) =>
      prev.some((a) => a.browseId === summary.browseId)
        ? prev.filter((a) => a.browseId !== summary.browseId)
        : [summary, ...prev],
    );
  }

  // Custom Playlist CRUD
  function createPlaylist(name: string, initialTracks: Track[] = []): CustomPlaylist | null {
    const clean = name.trim();
    if (!clean) return null;
    const now = Date.now();
    const pl: CustomPlaylist = {
      id: `pl_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      createdAt: now,
      updatedAt: now,
      tracks: initialTracks,
    };
    setPlaylists((prev) => [pl, ...prev]);
    showToast(`Playlist "${clean}" dibuat`);
    return pl;
  }

  function addTrackToPlaylist(playlistId: string, track: Track) {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        if (pl.tracks.some((t) => t.videoId === track.videoId)) return pl;
        return {
          ...pl,
          updatedAt: Date.now(),
          tracks: [...pl.tracks, track],
        };
      }),
    );
    showToast('Lagu ditambahkan ke playlist');
  }

  function removeTrackFromPlaylist(playlistId: string, videoId: string) {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? {
              ...pl,
              updatedAt: Date.now(),
              tracks: pl.tracks.filter((t) => t.videoId !== videoId),
            }
          : pl,
      ),
    );
  }

  function renamePlaylist(playlistId: string, newName: string) {
    const clean = newName.trim();
    if (!clean) return;
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId ? { ...pl, name: clean, updatedAt: Date.now() } : pl,
      ),
    );
    showToast(`Playlist diubah menjadi "${clean}"`);
  }

  function deletePlaylist(playlistId: string) {
    setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
    if (currentView.type === 'playlist' && currentView.id === playlistId) {
      navigate({ type: 'home' });
    }
    showToast('Playlist dihapus');
  }

  // Offline Download Actions
  async function toggleDownloadTrack(track: Track) {
    if (offlineMap[track.videoId]) {
      try {
        await api.deleteOfflineTrack(track.videoId);
        setOfflineMap((prev) => {
          const copy = { ...prev };
          delete copy[track.videoId];
          return copy;
        });
        showToast(`Unduhan "${loc(track.title)}" dihapus`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal menghapus unduhan');
      }
      return;
    }

    if (downloadingIds.has(track.videoId)) return;
    setDownloadingIds((prev) => new Set(prev).add(track.videoId));
    try {
      const entry = await api.downloadOfflineTrack(track);
      setOfflineMap((prev) => ({ ...prev, [track.videoId]: entry }));
      showToast(`"${loc(track.title)}" disimpan offline`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengunduh lagu');
    } finally {
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.delete(track.videoId);
        return next;
      });
    }
  }

  async function downloadAllTracks(tracks: Track[]) {
    const missing = tracks.filter((t) => !offlineMap[t.videoId]);
    if (missing.length === 0) {
      showToast('Semua lagu sudah tersimpan offline');
      return;
    }
    showToast(`Mengunduh ${missing.length} lagu ke penyimpanan lokal...`);
    let done = 0;
    for (const tr of missing) {
      setDownloadingIds((prev) => new Set(prev).add(tr.videoId));
      try {
        const entry = await api.downloadOfflineTrack(tr);
        setOfflineMap((prev) => ({ ...prev, [tr.videoId]: entry }));
        done++;
      } catch {
        // continue with next track
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(tr.videoId);
          return next;
        });
      }
    }
    showToast(`${done}/${missing.length} lagu berhasil diunduh offline`);
  }

  // Sonata AI Desktop Generator
  async function runSonataAi() {
    const raw = aiInput.trim();
    if (!raw) return;
    setAiLoading(true);
    setAiResults([]);

    try {
      const matched: Track[] = [];
      const seen = new Set<string>();

      if (aiMode === 'list') {
        const lines = raw
          .split('\n')
          .map((l) => l.replace(/^\s*[\d.\-*•)]+\s*/, '').trim())
          .filter((l) => l.length >= 2)
          .slice(0, 25);

        for (const line of lines) {
          try {
            const res = await api.searchSongs(line, 1);
            const first = res.tracks[0];
            if (first && !seen.has(first.videoId)) {
              seen.add(first.videoId);
              matched.push(first);
            }
          } catch {
            // skip line
          }
        }
      } else {
        const res = await api.searchSongs(raw, 16);
        for (const tr of res.tracks) {
          if (!seen.has(tr.videoId)) {
            seen.add(tr.videoId);
            matched.push(tr);
          }
        }
      }

      setAiResults(matched);
      setAiSelectedIds(new Set(matched.map((t) => t.videoId)));
      if (matched.length === 0) {
        showToast('Tidak ada lagu yang cocok ditemukan');
      }
    } finally {
      setAiLoading(false);
    }
  }

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPct = (muted ? 0 : volume) * 100;

  const quickCards = useMemo(() => {
    const seenVisuals = new Set<string>();
    const items: Array<{
      id: string;
      title: string;
      thumbnail?: string;
      kind?: 'liked' | 'offline';
      onOpen: () => void;
      onPlay: () => void;
    }> = [
      {
        id: 'liked',
        title: 'Lagu Favorit',
        kind: 'liked',
        onOpen: () => navigate({ type: 'liked' }),
        onPlay: () => {
          if (likedTracks.length > 0) playList(likedTracks, 0, 'Lagu Favorit');
        },
      },
      {
        id: 'offline',
        title: `Unduhan Offline (${offlineList.length})`,
        kind: 'offline',
        onOpen: () => navigate({ type: 'offline' }),
        onPlay: () => {
          if (offlineList.length > 0) {
            playList(
              offlineList.map((e) => e.track),
              0,
              'Unduhan Offline',
            );
          }
        },
      },
    ];

    for (const alb of [...savedAlbums, ...homeAlbums]) {
      if (items.length >= 5) break;
      const key = alb.browseId || alb.thumbnail;
      if (seenVisuals.has(key) || (alb.thumbnail && seenVisuals.has(alb.thumbnail))) continue;
      seenVisuals.add(key);
      if (alb.thumbnail) seenVisuals.add(alb.thumbnail);
      items.push({
        id: `alb-${alb.browseId}`,
        title: loc(alb.title),
        thumbnail: alb.thumbnail,
        onOpen: () => navigate({ type: 'album', browseId: alb.browseId }),
        onPlay: () => playAlbumDirect(alb),
      });
    }

    for (const tr of [...recommendedTracks, ...recentTracks]) {
      if (items.length >= 8) break;
      const visualKey = tr.albumId || tr.thumbnail || tr.videoId;
      if (seenVisuals.has(visualKey) || (tr.thumbnail && seenVisuals.has(tr.thumbnail))) continue;
      seenVisuals.add(visualKey);
      if (tr.thumbnail) seenVisuals.add(tr.thumbnail);
      items.push({
        id: `tr-${tr.videoId}`,
        title: loc(tr.title),
        thumbnail: tr.thumbnail,
        onOpen: () =>
          playList(
            [tr, ...recommendedTracks.filter((c) => c.videoId !== tr.videoId)],
            0,
            loc(tr.title),
          ),
        onPlay: () =>
          playList(
            [tr, ...recommendedTracks.filter((c) => c.videoId !== tr.videoId)],
            0,
            loc(tr.title),
          ),
      });
    }

    return items.slice(0, 8);
  }, [likedTracks, offlineList, savedAlbums, homeAlbums, recentTracks, recommendedTracks, textMode]);

  const activePlaylist =
    currentView.type === 'playlist'
      ? playlists.find((p) => p.id === currentView.id) ?? null
      : null;

  const workspaceClasses = [
    'workspace-grid',
    libExpanded ? 'lib-expanded' : '',
    !rightOpen ? 'right-closed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  function renderTrackTable(
    tracks: Track[],
    contextName: string,
    options?: { playlistId?: string; showAlbumCol?: boolean; singleTrackOnly?: boolean },
  ) {
    const showAlbum = options?.showAlbumCol !== false;
    const singleOnly = Boolean(options?.singleTrackOnly);
    return (
      <>
        <div className="track-table-head">
          <div style={{ textAlign: 'center' }}>#</div>
          <div />
          <div>Judul</div>
          {showAlbum ? <div className="col-album">Album</div> : <div className="col-album" />}
          <div style={{ textAlign: 'right' }}>Aksi</div>
          <div style={{ textAlign: 'right' }}>Durasi</div>
        </div>
        {tracks.map((tr, idx) => {
          const isActive = currentTrack?.videoId === tr.videoId;
          const isOffline = Boolean(offlineMap[tr.videoId]);
          const isDownloading = downloadingIds.has(tr.videoId);
          return (
            <div
              key={`${tr.videoId}-${idx}`}
              className={`track-row ${isActive ? 'active' : ''}`}
              onClick={() =>
                singleOnly
                  ? playList([tr], 0, contextName)
                  : playList(tracks, idx, contextName)
              }
            >
              <div className="track-num">
                {isActive && isPlaying ? (
                  <span className="eq">
                    <span />
                    <span />
                    <span />
                  </span>
                ) : (
                  idx + 1
                )}
              </div>
              <img className="track-thumb" src={tr.thumbnail} alt={tr.title} />
              <div className="track-info">
                <div className="track-name">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {loc(tr.title)}
                  </span>
                  {isOffline && <span className="offline-dot">Offline</span>}
                </div>
                <div className="track-artist">
                  {tr.artists.length > 0 ? (
                    <button
                      type="button"
                      className="artist-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate({ type: 'artist', name: tr.artists[0] });
                      }}
                    >
                      {locArtists(tr.artists)}
                    </button>
                  ) : (
                    'Unknown Artist'
                  )}
                </div>
              </div>
              <div className="col-album">
                {showAlbum && tr.album && tr.albumId ? (
                  <button
                    type="button"
                    className="album-link"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate({ type: 'album', browseId: tr.albumId! });
                    }}
                  >
                    {loc(tr.album)}
                  </button>
                ) : (
                  <span className="track-artist">{showAlbum ? loc(tr.album) || '—' : ''}</span>
                )}
              </div>
              <div className="track-row-actions" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className={`icon-btn ${likedIds.has(tr.videoId) ? 'active' : ''}`}
                  onClick={() => toggleLike(tr)}
                  title="Favorit"
                >
                  <Heart
                    size={15}
                    fill={likedIds.has(tr.videoId) ? 'currentColor' : 'none'}
                  />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setPlaylistModalTrack(tr)}
                  title="Tambah ke Playlist"
                >
                  <ListPlus size={15} />
                </button>
                <button
                  type="button"
                  className={`icon-btn ${isOffline ? 'active' : ''}`}
                  onClick={() => toggleDownloadTrack(tr)}
                  title={isOffline ? 'Hapus Unduhan Offline' : 'Unduh Offline'}
                >
                  {isDownloading ? (
                    <Loader2 size={15} className="spin" />
                  ) : isOffline ? (
                    <Check size={15} />
                  ) : (
                    <Download size={15} />
                  )}
                </button>
                {options?.playlistId ? (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => removeTrackFromPlaylist(options.playlistId!, tr.videoId)}
                    title="Hapus dari Playlist"
                  >
                    <Trash2 size={14} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => insertTrackNext(tr)}
                    title="Putar Berikutnya"
                  >
                    <Plus size={15} />
                  </button>
                )}
              </div>
              <div className="track-dur">{tr.duration || '--:--'}</div>
            </div>
          );
        })}
      </>
    );
  }

  return (
    <div className="sonata-app">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration || 0;
          setDuration(d);
          if (pendingSeekRef.current && pendingSeekRef.current > 0) {
            const target = Math.min(pendingSeekRef.current, d || pendingSeekRef.current);
            e.currentTarget.currentTime = target;
            setCurrentTime(target);
            pendingSeekRef.current = null;
            syncMediaPosition(target, d);
          } else {
            syncMediaPosition(e.currentTarget.currentTime, d);
          }
        }}
        onWaiting={() => setBuffering(true)}
        onCanPlay={() => setBuffering(false)}
        onPlaying={(e) => {
          setBuffering(false);
          setIsPlaying(true);
          syncMediaPosition(e.currentTarget.currentTime, e.currentTarget.duration);
        }}
        onPause={(e) => {
          setIsPlaying(false);
          syncMediaPosition(e.currentTarget.currentTime, e.currentTarget.duration);
        }}
        onSeeked={(e) => {
          syncMediaPosition(e.currentTarget.currentTime, e.currentTarget.duration, true);
        }}
        onEnded={() => playNext(true)}
        onError={(e) => {
          setBuffering(false);
          setIsPlaying(false);
          const mediaErr = e.currentTarget.error;
          const codeMap: Record<number, string> = {
            1: 'MEDIA_ERR_ABORTED',
            2: 'MEDIA_ERR_NETWORK',
            3: 'MEDIA_ERR_DECODE',
            4: 'MEDIA_ERR_SRC_NOT_SUPPORTED',
          };
          const codeName = mediaErr ? codeMap[mediaErr.code] || `CODE_${mediaErr.code}` : 'UNKNOWN';
          const detail = mediaErr?.message ? ` — ${mediaErr.message}` : '';
          setError(`Gagal memutar audio (${codeName}${detail}).`);
        }}
      />

      {/* ===== Top Global Bar ===== */}
      <header className="global-topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="sonata-logo"
            onClick={() => navigate({ type: 'home' })}
          >
            <img className="sonata-logo-img" src={sonataLogo} alt="Sonata" />
            <span className="sonata-logo-text">Sonata</span>
          </button>

          <button
            type="button"
            className="nav-circle-btn"
            onClick={goBack}
            disabled={historyIdx === 0}
            aria-label="Kembali"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="nav-circle-btn"
            onClick={goForward}
            disabled={historyIdx >= history.length - 1}
            aria-label="Maju"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="topbar-center">
          <button
            type="button"
            className={`home-circle-btn ${currentView.type === 'home' ? 'active' : ''}`}
            onClick={() => navigate({ type: 'home' })}
            title="Beranda"
          >
            <Home size={19} />
          </button>

          <form className="global-search" onSubmit={handleSearchSubmit}>
            <Search size={17} color="var(--text-muted)" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Cari lagu, album, atau artis... (tekan /)"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="icon-btn"
                style={{ width: 26, height: 26 }}
                onClick={() => {
                  setQuery('');
                  navigate({ type: 'home' });
                }}
                aria-label="Hapus pencarian"
              >
                <X size={15} />
              </button>
            )}
          </form>

          {searchFocused && !query.trim() && searchHistory.length > 0 && (
            <div className="search-history-popover">
              <div className="search-history-head">
                <span>Riwayat Pencarian</span>
                <button
                  type="button"
                  className="side-card-link"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSearchHistory([]);
                  }}
                >
                  Hapus Semua
                </button>
              </div>
              <div className="search-history-list">
                {searchHistory.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="history-chip"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setQuery(item);
                      setSearchFocused(false);
                    }}
                  >
                    <Clock size={12} />
                    {item}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className="topbar-pill-btn accent"
            onClick={() => setAiModalOpen(true)}
            title="Sonata AI — Buat Playlist dari Teks / Mood"
          >
            <Sparkles size={15} />
            <span>Sonata AI</span>
          </button>
          <button
            type="button"
            className="topbar-pill-btn"
            onClick={() => setSettingsOpen(true)}
            title="Pengaturan, Tema & Mode Teks"
          >
            <Settings size={15} />
            <span>Pengaturan</span>
          </button>
        </div>
      </header>

      {/* ===== 3-Column Workspace ===== */}
      <div className={workspaceClasses}>
        {/* Left Library Rail */}
        <aside className="pane left-pane">
          <div className="lib-header">
            <button
              type="button"
              className="lib-toggle"
              onClick={() => setLibExpanded((e) => !e)}
              title={libExpanded ? 'Ciutkan Koleksi' : 'Perluas Koleksi'}
            >
              <Library size={20} />
              {libExpanded && <span>Koleksi</span>}
            </button>
            {libExpanded && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setNewPlaylistName('');
                  setCreatePlaylistOpen(true);
                }}
                title="Buat Playlist Baru"
              >
                <Plus size={17} />
              </button>
            )}
          </div>

          <div className="lib-list">
            <button
              type="button"
              className={`lib-item ${currentView.type === 'liked' ? 'active' : ''}`}
              onClick={() => navigate({ type: 'liked' })}
              title="Lagu Favorit"
            >
              <div className="lib-thumb liked-grad">
                <Heart size={18} fill="#fff" />
              </div>
              {libExpanded && (
                <div className="lib-meta">
                  <div className="lib-title">Lagu Favorit</div>
                  <div className="lib-sub">{likedTracks.length} lagu</div>
                </div>
              )}
            </button>

            <button
              type="button"
              className={`lib-item ${currentView.type === 'offline' ? 'active' : ''}`}
              onClick={() => navigate({ type: 'offline' })}
              title="Unduhan Offline"
            >
              <div className="lib-thumb offline-grad">
                <HardDrive size={18} />
              </div>
              {libExpanded && (
                <div className="lib-meta">
                  <div className="lib-title">Unduhan Offline</div>
                  <div className="lib-sub">
                    {offlineList.length} lagu • {formatBytes(totalOfflineBytes)}
                  </div>
                </div>
              )}
            </button>

            {playlists.length > 0 && libExpanded && (
              <div className="lib-section-label">Playlist Pribadi</div>
            )}
            {playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                className={`lib-item ${
                  currentView.type === 'playlist' && currentView.id === pl.id ? 'active' : ''
                }`}
                onClick={() => navigate({ type: 'playlist', id: pl.id })}
                title={pl.name}
              >
                {pl.tracks[0]?.thumbnail ? (
                  <img className="lib-thumb" src={pl.tracks[0].thumbnail} alt={pl.name} />
                ) : (
                  <div className="lib-thumb playlist-grad">
                    <ListMusic size={18} />
                  </div>
                )}
                {libExpanded && (
                  <div className="lib-meta">
                    <div className="lib-title">{pl.name}</div>
                    <div className="lib-sub">Playlist • {pl.tracks.length} lagu</div>
                  </div>
                )}
              </button>
            ))}

            {savedArtists.length > 0 && libExpanded && (
              <div className="lib-section-label">Artis Favorit</div>
            )}
            {savedArtists.map((art) => (
              <button
                key={art.browseId}
                type="button"
                className={`lib-item ${
                  currentView.type === 'artist' && currentView.browseId === art.browseId
                    ? 'active'
                    : ''
                }`}
                onClick={() => navigate({ type: 'artist', browseId: art.browseId, name: art.name })}
                title={loc(art.name)}
              >
                {art.thumbnail ? (
                  <img className="lib-thumb round" src={art.thumbnail} alt={art.name} />
                ) : (
                  <div className="lib-thumb round">
                    <User size={18} />
                  </div>
                )}
                {libExpanded && (
                  <div className="lib-meta">
                    <div className="lib-title">{loc(art.name)}</div>
                    <div className="lib-sub">Artis</div>
                  </div>
                )}
              </button>
            ))}

            {savedAlbums.length > 0 && libExpanded && (
              <div className="lib-section-label">Album Tersimpan</div>
            )}
            {savedAlbums.map((alb) => (
              <button
                key={alb.browseId}
                type="button"
                className={`lib-item ${
                  currentView.type === 'album' && currentView.browseId === alb.browseId
                    ? 'active'
                    : ''
                }`}
                onClick={() => navigate({ type: 'album', browseId: alb.browseId })}
                title={loc(alb.title)}
              >
                <img className="lib-thumb" src={alb.thumbnail} alt={alb.title} />
                {libExpanded && (
                  <div className="lib-meta">
                    <div className="lib-title">{loc(alb.title)}</div>
                    <div className="lib-sub">Album • {locArtists(alb.artists)}</div>
                  </div>
                )}
              </button>
            ))}
          </div>
        </aside>

        {/* Center Main Canvas */}
        <main className="pane main-pane">
          <div className="main-inner">
            {error && (
              <div className="error-banner">
                <span>{error}</span>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24, color: 'inherit' }}
                  onClick={() => setError(null)}
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {/* HOME VIEW */}
            {currentView.type === 'home' && (
              <>
                <div className="quick-grid">
                  {quickCards.map((card) => (
                    <div
                      key={card.id}
                      className="quick-card"
                      onClick={card.onOpen}
                    >
                      {card.kind === 'liked' ? (
                        <div className="quick-thumb liked-grad">
                          <Heart size={20} fill="#fff" />
                        </div>
                      ) : card.kind === 'offline' ? (
                        <div className="quick-thumb offline-grad">
                          <HardDrive size={20} />
                        </div>
                      ) : (
                        <img className="quick-thumb" src={card.thumbnail} alt={card.title} />
                      )}
                      <div className="quick-title">{card.title}</div>
                      <div
                        className="quick-play"
                        onClick={(e) => {
                          e.stopPropagation();
                          card.onPlay();
                        }}
                      >
                        <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />
                      </div>
                    </div>
                  ))}
                </div>

                {recentTracks.length > 0 && (
                  <section className="shelf">
                    <div className="shelf-head">
                      <h2 className="shelf-title">Baru Diputar</h2>
                    </div>
                    <div className="shelf-row">
                      {recentTracks.slice(0, 8).map((tr) => (
                        <div
                          key={tr.videoId}
                          className={`media-card ${currentTrack?.videoId === tr.videoId ? 'active' : ''}`}
                          onClick={() => playList([tr], 0, 'Baru Diputar')}
                        >
                          <div className="media-art-wrap">
                            <img className="media-art" src={tr.thumbnail} alt={tr.title} />
                            <div className="media-play-fab">
                              <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                            </div>
                          </div>
                          <div className="media-title">{loc(tr.title)}</div>
                          <div className="media-sub">{locArtists(tr.artists)}</div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <section className="shelf">
                  <div className="shelf-head">
                    <h2 className="shelf-title">Rekomendasi Untukmu</h2>
                  </div>
                  {loading && recommendedTracks.length === 0 ? (
                    <div className="empty-msg">Memuat rekomendasi Sonata...</div>
                  ) : (
                    <div className="shelf-row">
                      {recommendedTracks.slice(0, 12).map((tr, i) => (
                        <div
                          key={tr.videoId}
                          className={`media-card ${currentTrack?.videoId === tr.videoId ? 'active' : ''}`}
                          onClick={() => playList(recommendedTracks, i, 'Rekomendasi')}
                        >
                          <div className="media-art-wrap">
                            <img className="media-art" src={tr.thumbnail} alt={tr.title} />
                            <div className="media-play-fab">
                              <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                            </div>
                          </div>
                          <div className="media-title">{loc(tr.title)}</div>
                          <div className="media-sub">{locArtists(tr.artists)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {homeAlbums.length > 0 && (
                  <section className="shelf">
                    <div className="shelf-head">
                      <h2 className="shelf-title">Album Pilihan</h2>
                    </div>
                    <div className="shelf-row">
                      {homeAlbums.map((alb) => (
                        <div
                          key={alb.browseId}
                          className="media-card"
                          onClick={() => navigate({ type: 'album', browseId: alb.browseId })}
                        >
                          <div className="media-art-wrap">
                            <img className="media-art" src={alb.thumbnail} alt={alb.title} />
                            <div
                              className="media-play-fab"
                              onClick={(e) => {
                                e.stopPropagation();
                                playAlbumDirect(alb);
                              }}
                            >
                              <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                            </div>
                          </div>
                          <div className="media-title">{loc(alb.title)}</div>
                          <div className="media-sub">
                            {locArtists(alb.artists)}
                            {alb.year ? ` • ${alb.year}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            {/* SEARCH VIEW */}
            {currentView.type === 'search' && (
              <>
                <div className="filter-bar">
                  {(
                    [
                      ['all', 'Semua'],
                      ['songs', `Lagu (${searchTracks.length})`],
                      ['albums', `Album (${searchAlbums.length})`],
                      ['artists', `Artis (${searchArtists.length})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`filter-chip ${filterTab === id ? 'active' : ''}`}
                      onClick={() => setFilterTab(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {loading && (
                  <div className="empty-msg">Mencari "{currentView.query}"...</div>
                )}

                {!loading &&
                  (filterTab === 'all' || filterTab === 'artists') &&
                  searchArtists.length > 0 && (
                    <section className="shelf">
                      <div className="shelf-head">
                        <h2 className="shelf-title">Artis</h2>
                      </div>
                      <div className="shelf-row">
                        {searchArtists.map((art) => (
                          <div
                            key={art.browseId}
                            className="media-card"
                            onClick={() =>
                              navigate({ type: 'artist', browseId: art.browseId, name: art.name })
                            }
                          >
                            <div className="media-art-wrap round">
                              <img className="media-art" src={art.thumbnail} alt={art.name} />
                            </div>
                            <div className="media-title">{loc(art.name)}</div>
                            <div className="media-sub">{art.subscribers || 'Artis'}</div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                {!loading &&
                  (filterTab === 'all' || filterTab === 'songs') &&
                  searchTracks.length > 0 && (
                    <section className="shelf">
                      <div className="shelf-head">
                        <h2 className="shelf-title">Lagu</h2>
                      </div>
                      {renderTrackTable(searchTracks, `Pencarian: ${currentView.query}`, {
                        singleTrackOnly: true,
                      })}
                    </section>
                  )}

                {!loading &&
                  (filterTab === 'all' || filterTab === 'albums') &&
                  searchAlbums.length > 0 && (
                    <section className="shelf">
                      <div className="shelf-head">
                        <h2 className="shelf-title">Album</h2>
                      </div>
                      <div className="shelf-row">
                        {searchAlbums.map((alb) => (
                          <div
                            key={alb.browseId}
                            className="media-card"
                            onClick={() => navigate({ type: 'album', browseId: alb.browseId })}
                          >
                            <div className="media-art-wrap">
                              <img className="media-art" src={alb.thumbnail} alt={alb.title} />
                              <div
                                className="media-play-fab"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playAlbumDirect(alb);
                                }}
                              >
                                <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                              </div>
                            </div>
                            <div className="media-title">{loc(alb.title)}</div>
                            <div className="media-sub">
                              {locArtists(alb.artists)}
                              {alb.year ? ` • ${alb.year}` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
              </>
            )}

            {/* ALBUM DETAIL VIEW */}
            {currentView.type === 'album' && (
              <>
                {loading || !activeAlbum ? (
                  <div className="empty-msg">Memuat detail album...</div>
                ) : (
                  <>
                    <div className="detail-hero">
                      <img
                        className="detail-cover"
                        src={activeAlbum.thumbnail}
                        alt={activeAlbum.title}
                      />
                      <div className="detail-meta">
                        <div className="detail-type">{activeAlbum.type || 'Album'}</div>
                        <h1 className="detail-title">{loc(activeAlbum.title)}</h1>
                        <div className="detail-sub">
                          {activeAlbum.artists[0] ? (
                            <button
                              type="button"
                              className="artist-link"
                              style={{ fontWeight: 700, color: 'var(--text-primary)' }}
                              onClick={() =>
                                navigate({ type: 'artist', name: activeAlbum.artists[0] })
                              }
                            >
                              {locArtists(activeAlbum.artists)}
                            </button>
                          ) : (
                            <span>Unknown Artist</span>
                          )}
                          {activeAlbum.year && <span>• {activeAlbum.year}</span>}
                          <span>• {activeAlbum.tracks.length} lagu</span>
                        </div>
                      </div>
                    </div>

                    <div className="detail-actions">
                      <button
                        type="button"
                        className="big-play-btn"
                        onClick={() => playList(activeAlbum.tracks, 0, activeAlbum.title)}
                      >
                        <Play size={17} fill="currentColor" /> Putar
                      </button>
                      <button
                        type="button"
                        className="outline-btn"
                        onClick={() => playShuffledList(activeAlbum.tracks, activeAlbum.title)}
                      >
                        <Shuffle size={16} /> Acak
                      </button>
                      <button
                        type="button"
                        className={`outline-btn ${
                          savedAlbumIds.has(activeAlbum.browseId) ? 'saved' : ''
                        }`}
                        onClick={() => toggleSaveAlbum(activeAlbum)}
                      >
                        {savedAlbumIds.has(activeAlbum.browseId) ? (
                          <>
                            <Check size={16} /> Tersimpan
                          </>
                        ) : (
                          <>
                            <Plus size={16} /> Simpan Album
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        className="outline-btn"
                        onClick={() => downloadAllTracks(activeAlbum.tracks)}
                      >
                        <Download size={16} /> Unduh Semua
                      </button>
                    </div>

                    {renderTrackTable(activeAlbum.tracks, activeAlbum.title, {
                      showAlbumCol: false,
                    })}
                  </>
                )}
              </>
            )}

            {/* ARTIST DETAIL VIEW */}
            {currentView.type === 'artist' && (
              <>
                {loading || !activeArtist ? (
                  <div className="empty-msg">Memuat profil artis...</div>
                ) : (
                  <>
                    <div className="detail-hero">
                      {activeArtist.thumbnail ? (
                        <img
                          className="detail-cover round"
                          src={activeArtist.thumbnail}
                          alt={activeArtist.name}
                        />
                      ) : (
                        <div className="detail-cover round">
                          <User size={56} />
                        </div>
                      )}
                      <div className="detail-meta">
                        <div className="detail-type">Artis</div>
                        <h1 className="detail-title">{loc(activeArtist.name)}</h1>
                        <div className="detail-sub">
                          {activeArtist.subscribers && <span>{activeArtist.subscribers}</span>}
                          <span>• {activeArtist.topTracks.length} lagu populer</span>
                        </div>
                        {activeArtist.description && (
                          <p className="detail-desc">{activeArtist.description}</p>
                        )}
                      </div>
                    </div>

                    <div className="detail-actions">
                      <button
                        type="button"
                        className="big-play-btn"
                        onClick={() => playList(activeArtist.topTracks, 0, activeArtist.name)}
                      >
                        <Play size={17} fill="currentColor" /> Putar Populer
                      </button>
                      <button
                        type="button"
                        className="outline-btn"
                        onClick={() => playShuffledList(activeArtist.topTracks, activeArtist.name)}
                      >
                        <Shuffle size={16} /> Acak
                      </button>
                      <button
                        type="button"
                        className={`outline-btn ${
                          savedArtistIds.has(activeArtist.browseId) ? 'saved' : ''
                        }`}
                        onClick={() => toggleSaveArtist(activeArtist)}
                      >
                        {savedArtistIds.has(activeArtist.browseId) ? (
                          <>
                            <Check size={16} /> Mengikuti
                          </>
                        ) : (
                          <>
                            <Plus size={16} /> Artis Favorit
                          </>
                        )}
                      </button>
                    </div>

                    {activeArtist.topTracks.length > 0 && (
                      <section className="shelf">
                        <div className="shelf-head">
                          <h2 className="shelf-title">Lagu Teratas</h2>
                        </div>
                        {renderTrackTable(activeArtist.topTracks, activeArtist.name)}
                      </section>
                    )}

                    {activeArtist.albums.length > 0 && (
                      <section className="shelf">
                        <div className="shelf-head">
                          <h2 className="shelf-title">Album & Single</h2>
                        </div>
                        <div className="shelf-row">
                          {activeArtist.albums.map((alb) => (
                            <div
                              key={alb.browseId}
                              className="media-card"
                              onClick={() => navigate({ type: 'album', browseId: alb.browseId })}
                            >
                              <div className="media-art-wrap">
                                <img className="media-art" src={alb.thumbnail} alt={alb.title} />
                                <div
                                  className="media-play-fab"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    playAlbumDirect(alb);
                                  }}
                                >
                                  <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
                                </div>
                              </div>
                              <div className="media-title">{loc(alb.title)}</div>
                              <div className="media-sub">
                                {alb.type || 'Album'}
                                {alb.year ? ` • ${alb.year}` : ''}
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </>
            )}

            {/* LIKED SONGS VIEW */}
            {currentView.type === 'liked' && (() => {
              const filtered = collectionFilter.trim()
                ? likedTracks.filter((t) =>
                    `${t.title} ${loc(t.title)} ${t.artists.join(' ')} ${locArtists(t.artists)}`
                      .toLowerCase()
                      .includes(collectionFilter.trim().toLowerCase()),
                  )
                : likedTracks;
              return (
                <>
                  <div className="detail-hero">
                    <div className="detail-cover liked-grad">
                      <Heart size={64} fill="#fff" />
                    </div>
                    <div className="detail-meta">
                      <div className="detail-type">Koleksi</div>
                      <h1 className="detail-title">Lagu Favorit</h1>
                      <div className="detail-sub">{likedTracks.length} lagu disukai</div>
                    </div>
                  </div>
                  <div className="detail-actions">
                    <button
                      type="button"
                      className="big-play-btn"
                      disabled={filtered.length === 0}
                      onClick={() => playList(filtered, 0, 'Lagu Favorit')}
                    >
                      <Play size={17} fill="currentColor" /> Putar
                    </button>
                    <button
                      type="button"
                      className="outline-btn"
                      disabled={filtered.length === 0}
                      onClick={() => playShuffledList(filtered, 'Lagu Favorit')}
                    >
                      <Shuffle size={16} /> Acak
                    </button>
                    <button
                      type="button"
                      className="outline-btn"
                      disabled={filtered.length === 0}
                      onClick={() => downloadAllTracks(filtered)}
                    >
                      <Download size={16} /> Unduh Semua
                    </button>
                    <div className="inline-filter">
                      <Search size={14} color="var(--text-muted)" />
                      <input
                        type="text"
                        placeholder="Filter lagu favorit..."
                        value={collectionFilter}
                        onChange={(e) => setCollectionFilter(e.target.value)}
                      />
                    </div>
                  </div>
                  {filtered.length === 0 ? (
                    <div className="empty-msg">Belum ada lagu favorit.</div>
                  ) : (
                    renderTrackTable(filtered, 'Lagu Favorit')
                  )}
                </>
              );
            })()}

            {/* OFFLINE DOWNLOADS VIEW */}
            {currentView.type === 'offline' && (() => {
              const allOfflineTracks = offlineList.map((e) => e.track);
              const filtered = collectionFilter.trim()
                ? allOfflineTracks.filter((t) =>
                    `${t.title} ${loc(t.title)} ${t.artists.join(' ')} ${locArtists(t.artists)}`
                      .toLowerCase()
                      .includes(collectionFilter.trim().toLowerCase()),
                  )
                : allOfflineTracks;
              return (
                <>
                  <div className="detail-hero">
                    <div className="detail-cover offline-grad">
                      <HardDrive size={60} />
                    </div>
                    <div className="detail-meta">
                      <div className="detail-type">Penyimpanan Lokal</div>
                      <h1 className="detail-title">Unduhan Offline</h1>
                      <div className="detail-sub">
                        {offlineList.length} lagu • {formatBytes(totalOfflineBytes)} • Dapat diputar tanpa internet
                      </div>
                    </div>
                  </div>
                  <div className="detail-actions">
                    <button
                      type="button"
                      className="big-play-btn"
                      disabled={filtered.length === 0}
                      onClick={() => playList(filtered, 0, 'Unduhan Offline')}
                    >
                      <Play size={17} fill="currentColor" /> Putar
                    </button>
                    <button
                      type="button"
                      className="outline-btn"
                      disabled={filtered.length === 0}
                      onClick={() => playShuffledList(filtered, 'Unduhan Offline')}
                    >
                      <Shuffle size={16} /> Acak
                    </button>
                    <div className="inline-filter">
                      <Search size={14} color="var(--text-muted)" />
                      <input
                        type="text"
                        placeholder="Filter unduhan..."
                        value={collectionFilter}
                        onChange={(e) => setCollectionFilter(e.target.value)}
                      />
                    </div>
                  </div>
                  {filtered.length === 0 ? (
                    <div className="empty-msg">
                      Belum ada lagu offline. Klik ikon Unduh (↓) pada lagu mana pun untuk menyimpannya di komputer.
                    </div>
                  ) : (
                    renderTrackTable(filtered, 'Unduhan Offline')
                  )}
                </>
              );
            })()}

            {/* CUSTOM PLAYLIST VIEW */}
            {currentView.type === 'playlist' && activePlaylist && (() => {
              const filtered = collectionFilter.trim()
                ? activePlaylist.tracks.filter((t) =>
                    `${t.title} ${loc(t.title)} ${t.artists.join(' ')} ${locArtists(t.artists)}`
                      .toLowerCase()
                      .includes(collectionFilter.trim().toLowerCase()),
                  )
                : activePlaylist.tracks;
              return (
                <>
                  <div className="detail-hero">
                    {activePlaylist.tracks[0]?.thumbnail ? (
                      <img
                        className="detail-cover"
                        src={activePlaylist.tracks[0].thumbnail}
                        alt={activePlaylist.name}
                      />
                    ) : (
                      <div className="detail-cover playlist-grad">
                        <ListMusic size={60} />
                      </div>
                    )}
                    <div className="detail-meta">
                      <div className="detail-type">Playlist Pribadi</div>
                      <h1 className="detail-title">{activePlaylist.name}</h1>
                      <div className="detail-sub">{activePlaylist.tracks.length} lagu</div>
                    </div>
                  </div>
                  <div className="detail-actions">
                    <button
                      type="button"
                      className="big-play-btn"
                      disabled={filtered.length === 0}
                      onClick={() => playList(filtered, 0, activePlaylist.name)}
                    >
                      <Play size={17} fill="currentColor" /> Putar
                    </button>
                    <button
                      type="button"
                      className="outline-btn"
                      disabled={filtered.length === 0}
                      onClick={() => playShuffledList(filtered, activePlaylist.name)}
                    >
                      <Shuffle size={16} /> Acak
                    </button>
                    <button
                      type="button"
                      className="outline-btn"
                      disabled={filtered.length === 0}
                      onClick={() => downloadAllTracks(filtered)}
                    >
                      <Download size={16} /> Unduh Playlist
                    </button>
                    <button
                      type="button"
                      className="outline-btn"
                      onClick={() => {
                        setRenamingPlaylist(activePlaylist);
                        setRenameValue(activePlaylist.name);
                      }}
                    >
                      <Edit3 size={15} /> Ganti Nama
                    </button>
                    <button
                      type="button"
                      className="outline-btn danger"
                      onClick={() => deletePlaylist(activePlaylist.id)}
                    >
                      <Trash2 size={15} /> Hapus
                    </button>
                    <div className="inline-filter">
                      <Search size={14} color="var(--text-muted)" />
                      <input
                        type="text"
                        placeholder="Filter playlist..."
                        value={collectionFilter}
                        onChange={(e) => setCollectionFilter(e.target.value)}
                      />
                    </div>
                  </div>
                  {filtered.length === 0 ? (
                    <div className="empty-msg">
                      Playlist ini masih kosong. Klik ikon + di samping lagu mana pun untuk menambahkan.
                    </div>
                  ) : (
                    renderTrackTable(filtered, activePlaylist.name, {
                      playlistId: activePlaylist.id,
                    })
                  )}
                </>
              );
            })()}
          </div>
        </main>

        {/* Right Listening Pane (works as slide-over drawer under 1120px!) */}
        {rightOpen && (
          <aside className="pane right-pane">
            <div className="right-head">
              <div className="right-tabs">
                <button
                  type="button"
                  className={`right-tab-btn ${rightMode === 'now' ? 'active' : ''}`}
                  onClick={() => setRightMode('now')}
                >
                  Diputar
                </button>
                <button
                  type="button"
                  className={`right-tab-btn ${rightMode === 'lyrics' ? 'active' : ''}`}
                  onClick={() => setRightMode('lyrics')}
                >
                  Lirik
                </button>
                <button
                  type="button"
                  className={`right-tab-btn ${rightMode === 'queue' ? 'active' : ''}`}
                  onClick={() => setRightMode('queue')}
                >
                  Antrean
                </button>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 28, height: 28 }}
                onClick={() => setRightOpen(false)}
                title="Tutup Panel"
              >
                <X size={15} />
              </button>
            </div>

            {rightMode === 'now' &&
              (currentTrack ? (
                <>
                  <NowPlayingVisual
                    api={api}
                    track={currentTrack}
                    audioRef={audioRef}
                    isPlaying={isPlaying}
                    mode={visualMode}
                    onModeChange={setVisualMode}
                    loc={loc}
                    locArtists={locArtists}
                  />
                  <div className="now-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="now-title">{loc(currentTrack.title)}</div>
                      <div className="now-artist">
                        {currentTrack.artists[0] ? (
                          <button
                            type="button"
                            className="artist-link"
                            onClick={() =>
                              navigate({ type: 'artist', name: currentTrack.artists[0] })
                            }
                          >
                            {locArtists(currentTrack.artists)}
                          </button>
                        ) : (
                          'Unknown Artist'
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 2 }}>
                      <button
                        type="button"
                        className={`icon-btn ${
                          likedIds.has(currentTrack.videoId) ? 'active' : ''
                        }`}
                        onClick={() => toggleLike(currentTrack)}
                        title="Favorit"
                      >
                        <Heart
                          size={17}
                          fill={likedIds.has(currentTrack.videoId) ? 'currentColor' : 'none'}
                        />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setPlaylistModalTrack(currentTrack)}
                        title="Tambah ke Playlist"
                      >
                        <ListPlus size={17} />
                      </button>
                      <button
                        type="button"
                        className={`icon-btn ${
                          offlineMap[currentTrack.videoId] ? 'active' : ''
                        }`}
                        onClick={() => toggleDownloadTrack(currentTrack)}
                        title="Unduh Offline"
                      >
                        {downloadingIds.has(currentTrack.videoId) ? (
                          <Loader2 size={16} className="spin" />
                        ) : offlineMap[currentTrack.videoId] ? (
                          <Check size={16} />
                        ) : (
                          <Download size={16} />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="side-card">
                    <div className="side-card-head">
                      <span>Berikutnya</span>
                      <button
                        type="button"
                        className="side-card-link"
                        onClick={() => setRightMode('queue')}
                      >
                        Lihat Antrean
                      </button>
                    </div>
                    {queue[currentIndex + 1] ? (
                      <button
                        type="button"
                        className="next-track-btn"
                        onClick={() => setCurrentIndex(currentIndex + 1)}
                      >
                        <img
                          className="track-thumb"
                          src={queue[currentIndex + 1].thumbnail}
                          alt={queue[currentIndex + 1].title}
                        />
                        <div className="track-info">
                          <div className="track-name" style={{ fontSize: '0.82rem' }}>
                            {loc(queue[currentIndex + 1].title)}
                          </div>
                          <div className="track-artist">
                            {locArtists(queue[currentIndex + 1].artists)}
                          </div>
                        </div>
                      </button>
                    ) : (
                      <div className="track-artist">
                        {autoRadio ? 'Auto-Radio akan memutar lagu serupa' : 'Akhir antrean'}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="empty-msg">Pilih lagu untuk mulai mendengarkan.</div>
              ))}

            {rightMode === 'lyrics' && (
              <div>
                {lyricsLoading ? (
                  <div className="empty-msg">Memuat lirik...</div>
                ) : lyrics ? (
                  <div className="lyrics-text">{lyrics}</div>
                ) : (
                  <div className="empty-msg">Lirik tidak tersedia untuk lagu ini.</div>
                )}
              </div>
            )}

            {rightMode === 'queue' &&
              (queue.length === 0 || currentIndex < 0 ? (
                <div className="empty-msg">Antrean masih kosong.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="side-card-head" style={{ marginBottom: 2 }}>
                    <span>Sedang Diputar</span>
                    <span style={{ opacity: 0.7 }}>{queueContext}</span>
                  </div>
                  {currentTrack && (
                    <div
                      className="next-track-btn"
                      style={{ background: 'var(--accent-dim)', cursor: 'default' }}
                    >
                      <img
                        className="track-thumb"
                        src={currentTrack.thumbnail}
                        alt={currentTrack.title}
                      />
                      <div className="track-info">
                        <div
                          className="track-name"
                          style={{ fontSize: '0.82rem', color: 'var(--accent)' }}
                        >
                          {loc(currentTrack.title)}
                        </div>
                        <div className="track-artist">{locArtists(currentTrack.artists)}</div>
                      </div>
                    </div>
                  )}

                  <div
                    className="side-card-head"
                    style={{ marginTop: 8, marginBottom: 2, alignItems: 'center' }}
                  >
                    <span>
                      Berikutnya ({Math.max(0, queue.length - currentIndex - 1)})
                    </span>
                    {queue.length - currentIndex - 1 > 0 && (
                      <button
                        type="button"
                        className="artist-link"
                        style={{ fontSize: '0.75rem' }}
                        onClick={clearUpcomingQueue}
                      >
                        Bersihkan
                      </button>
                    )}
                  </div>

                  {queue.length - currentIndex - 1 <= 0 ? (
                    <div className="empty-msg" style={{ padding: '12px 0' }}>
                      Tidak ada lagu berikutnya. Auto-Radio akan memutar lagu serupa.
                    </div>
                  ) : (
                    queue.slice(currentIndex + 1).map((tr, offset) => {
                      const actualIdx = currentIndex + 1 + offset;
                      return (
                        <div
                          key={`${tr.videoId}-${actualIdx}`}
                          style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                        >
                          <button
                            type="button"
                            className="next-track-btn"
                            style={{ flex: 1, minWidth: 0 }}
                            onClick={() => setCurrentIndex(actualIdx)}
                          >
                            <img className="track-thumb" src={tr.thumbnail} alt={tr.title} />
                            <div className="track-info">
                              <div className="track-name" style={{ fontSize: '0.82rem' }}>
                                {loc(tr.title)}
                              </div>
                              <div className="track-artist">{locArtists(tr.artists)}</div>
                            </div>
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Hapus dari antrean"
                            style={{ width: 28, height: 28, flexShrink: 0 }}
                            onClick={() => removeFromQueue(actualIdx)}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              ))}
          </aside>
        )}
      </div>

      {/* ===== Bottom Full-Width Player Bar ===== */}
      <footer className="bottom-player">
        <div className="player-left">
          {currentTrack ? (
            <>
              <img
                className="player-thumb"
                src={currentTrack.thumbnail}
                alt={currentTrack.title}
              />
              <div className="track-info">
                <div className="track-name" style={{ fontSize: '0.86rem' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {loc(currentTrack.title)}
                  </span>
                  {offlineMap[currentTrack.videoId] && (
                    <span className="offline-dot">Offline</span>
                  )}
                </div>
                <div className="track-artist">
                  {currentTrack.artists[0] ? (
                    <button
                      type="button"
                      className="artist-link"
                      onClick={() =>
                        navigate({ type: 'artist', name: currentTrack.artists[0] })
                      }
                    >
                      {locArtists(currentTrack.artists)}
                    </button>
                  ) : (
                    formatArtists(currentTrack.artists)
                  )}
                </div>
              </div>
              <button
                type="button"
                className={`icon-btn ${likedIds.has(currentTrack.videoId) ? 'active' : ''}`}
                onClick={() => toggleLike(currentTrack)}
                title="Favorit"
              >
                <Heart
                  size={16}
                  fill={likedIds.has(currentTrack.videoId) ? 'currentColor' : 'none'}
                />
              </button>
            </>
          ) : (
            <div className="track-artist">Sonata Desktop</div>
          )}
        </div>

        <div className="player-center">
          <div className="player-controls">
            <button
              type="button"
              className={`icon-btn shuffle-badge ${shuffleMode !== 'off' ? 'active' : ''}`}
              onClick={cycleShuffleMode}
              title={
                shuffleMode === 'smart'
                  ? 'Smart Shuffle Aktif'
                  : shuffleMode === 'shuffle'
                    ? 'Shuffle Aktif'
                    : 'Shuffle Mati'
              }
            >
              <Shuffle size={16} />
              {shuffleMode === 'smart' && <span className="smart-dot" />}
            </button>
            <button type="button" className="icon-btn" onClick={playPrev} title="Sebelumnya">
              <SkipBack size={18} fill="currentColor" />
            </button>
            <button
              type="button"
              className="play-circle"
              onClick={togglePlay}
              title={isPlaying ? 'Jeda' : 'Putar'}
            >
              {buffering ? (
                <Loader2 size={17} className="spin" />
              ) : isPlaying ? (
                <Pause size={17} fill="currentColor" />
              ) : (
                <Play size={17} fill="currentColor" style={{ marginLeft: 2 }} />
              )}
            </button>
            <button type="button" className="icon-btn" onClick={() => playNext(false)} title="Berikutnya">
              <SkipForward size={18} fill="currentColor" />
            </button>
            <button
              type="button"
              className={`icon-btn ${repeatMode !== 'off' ? 'active' : ''}`}
              onClick={() =>
                setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))
              }
              title={`Repeat: ${repeatMode}`}
            >
              {repeatMode === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
            </button>
          </div>

          <div className="seek-wrap">
            <span className="time-txt">{formatSeconds(currentTime)}</span>
            <input
              className="bar-slider"
              type="range"
              min={0}
              max={duration || 0}
              step={0.5}
              value={Math.min(currentTime, duration || 0)}
              style={{
                background: `linear-gradient(to right, var(--accent) ${progressPct}%, var(--slider-track) ${progressPct}%)`,
              }}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (audioRef.current) {
                  audioRef.current.currentTime = next;
                  syncMediaPosition(next, audioRef.current.duration, true);
                }
                setCurrentTime(next);
              }}
            />
            <span className="time-txt end">{formatSeconds(duration)}</span>
          </div>
        </div>

        <div className="player-right">
          {runningInTauri && (
            <div className="connect-btn-wrap">
              <button
                type="button"
                className={`icon-btn ${
                  connectDevices.some((d) => d.platform === 'mobile') ? 'active' : ''
                }`}
                onClick={() => {
                  setConnectModalOpen(true);
                  // Refresh LAN IP & QR when opening modal
                  invoke<{
                    host: string;
                    port: number;
                    token: string;
                    deviceId: string;
                    pairingCode: string;
                  }>('get_connect_info')
                    .then((info) => {
                      setConnectInfo(info);
                      QRCode.toDataURL(info.pairingCode, { width: 220, margin: 1 })
                        .then(setConnectQrUrl)
                        .catch(() => {});
                    })
                    .catch(() => {});
                }}
                title="Sonata Connect (Remote HP & Sync 1 Akun)"
              >
                {(() => {
                  const hasMobile = connectDevices.some((d) => d.platform === 'mobile');
                  if (!hasMobile) return <Wifi size={16} />;
                  const activeDev = connectDevices.find((d) => d.deviceId === activePlayerId);
                  return activeDev?.platform === 'mobile' ? (
                    <Smartphone size={16} />
                  ) : (
                    <Laptop size={16} />
                  );
                })()}
              </button>
              {connectDevices.some((d) => d.platform === 'mobile') && (
                <span className="connect-dot" />
              )}
            </div>
          )}
          {sleepTimerMode !== 'off' && (
            <span className="sleep-pill">
              {sleepTimerMode === 'end_of_track'
                ? 'Akhir Lagu'
                : formatSeconds(sleepRemainingSec)}
            </span>
          )}
          <button
            type="button"
            className={`icon-btn ${sleepTimerMode !== 'off' ? 'active' : ''}`}
            onClick={() => setSleepModalOpen(true)}
            title="Sleep Timer"
          >
            <Moon size={16} />
          </button>
          <button
            type="button"
            className={`icon-btn ${autoRadio ? 'active' : ''}`}
            onClick={() => {
              setAutoRadio((v) => !v);
              showToast(!autoRadio ? 'Auto-Radio aktif' : 'Auto-Radio dimatikan');
            }}
            title={`Auto-Radio: ${autoRadio ? 'Aktif' : 'Mati'}`}
          >
            <Radio size={16} />
          </button>
          <button
            type="button"
            className={`icon-btn ${rightOpen && rightMode === 'lyrics' ? 'active' : ''}`}
            onClick={() => {
              if (rightOpen && rightMode === 'lyrics') setRightOpen(false);
              else {
                setRightOpen(true);
                setRightMode('lyrics');
              }
            }}
            title="Lirik"
          >
            <Mic2 size={16} />
          </button>
          <button
            type="button"
            className={`icon-btn ${rightOpen && rightMode === 'queue' ? 'active' : ''}`}
            onClick={() => {
              if (rightOpen && rightMode === 'queue') setRightOpen(false);
              else {
                setRightOpen(true);
                setRightMode('queue');
              }
            }}
            title="Antrean"
          >
            <ListMusic size={17} />
          </button>
          <button
            type="button"
            className={`icon-btn ${rightOpen && rightMode === 'now' ? 'active' : ''}`}
            onClick={() => {
              if (rightOpen && rightMode === 'now') setRightOpen(false);
              else {
                setRightOpen(true);
                setRightMode('now');
              }
            }}
            title="Panel Diputar"
          >
            <PanelRight size={17} />
          </button>

          <div className="vol-box">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setMuted((m) => !m)}
              title="Volume"
            >
              {muted || volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            <input
              className="bar-slider"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              style={{
                background: `linear-gradient(to right, var(--accent) ${volPct}%, var(--slider-track) ${volPct}%)`,
              }}
              onChange={(e) => {
                setMuted(false);
                setVolume(Number(e.target.value));
              }}
            />
          </div>
        </div>
      </footer>

      {/* ===== SETTINGS MODAL (Tema, Mode Teks, Auto-Radio, Storage) ===== */}
      {settingsOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-title">
                <Settings size={18} /> Pengaturan Sonata Desktop
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSettingsOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div>
              <div className="modal-section-title">Tema Warna</div>
              <div className="theme-grid">
                {SONATA_THEMES.map((th) => (
                  <button
                    key={th.id}
                    type="button"
                    className={`theme-card ${themeId === th.id ? 'active' : ''}`}
                    onClick={() => setThemeId(th.id)}
                  >
                    <span
                      className="theme-swatch"
                      style={{
                        background: `linear-gradient(135deg, ${th.bg} 45%, ${th.accent} 45%)`,
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 700 }}>{th.name}</div>
                      <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                        {th.subtitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="modal-section-title">Mode Tampilan Teks (Jepang / Korea)</div>
              <div className="seg-group">
                {(
                  [
                    ['romaji', 'Romaji'],
                    ['id', 'Indonesia'],
                    ['original', 'Asli'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`seg-btn ${textMode === mode ? 'active' : ''}`}
                    onClick={() => setTextMode(mode)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="setting-row">
              <div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>Auto-Radio</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  Lanjutkan lagu serupa otomatis saat antrean habis
                </div>
              </div>
              <button
                type="button"
                className={`outline-btn ${autoRadio ? 'saved' : ''}`}
                style={{ height: 34 }}
                onClick={() => setAutoRadio((v) => !v)}
              >
                {autoRadio ? 'Aktif' : 'Mati'}
              </button>
            </div>

            <div className="setting-row">
              <div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>Unduhan Offline</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  {offlineList.length} lagu tersimpan ({formatBytes(totalOfflineBytes)})
                </div>
              </div>
              <button
                type="button"
                className="outline-btn"
                style={{ height: 34 }}
                onClick={() => {
                  setSettingsOpen(false);
                  navigate({ type: 'offline' });
                }}
              >
                Kelola
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== SLEEP TIMER MODAL ===== */}
      {sleepModalOpen && (
        <div className="modal-backdrop" onClick={() => setSleepModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-title">
                <Moon size={18} /> Sleep Timer
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSleepModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-list">
              {[15, 30, 45, 60].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  className="modal-row-btn"
                  onClick={() => {
                    setSleepTimerMode('duration');
                    setSleepEndsAt(Date.now() + mins * 60 * 1000);
                    setSleepModalOpen(false);
                    showToast(`Sleep Timer diatur: ${mins} menit`);
                  }}
                >
                  <span>{mins} menit</span>
                  <Clock size={15} />
                </button>
              ))}
              <button
                type="button"
                className={`modal-row-btn ${
                  sleepTimerMode === 'end_of_track' ? 'active' : ''
                }`}
                onClick={() => {
                  setSleepTimerMode('end_of_track');
                  setSleepEndsAt(null);
                  setSleepModalOpen(false);
                  showToast('Sleep Timer: berhenti di akhir lagu ini');
                }}
              >
                <span>Akhir lagu ini</span>
                <Check size={15} />
              </button>
              {sleepTimerMode !== 'off' && (
                <button
                  type="button"
                  className="outline-btn danger"
                  onClick={() => {
                    setSleepTimerMode('off');
                    setSleepEndsAt(null);
                    setSleepModalOpen(false);
                    showToast('Sleep Timer dimatikan');
                  }}
                >
                  Matikan Sleep Timer
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===== CREATE PLAYLIST MODAL ===== */}
      {createPlaylistOpen && (
        <div className="modal-backdrop" onClick={() => setCreatePlaylistOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-title">
                <ListPlus size={18} /> Buat Playlist Baru
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setCreatePlaylistOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <input
              className="modal-input"
              placeholder="Nama playlist..."
              value={newPlaylistName}
              autoFocus
              onChange={(e) => setNewPlaylistName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newPlaylistName.trim()) {
                  const pl = createPlaylist(newPlaylistName);
                  setCreatePlaylistOpen(false);
                  if (pl) navigate({ type: 'playlist', id: pl.id });
                }
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="outline-btn"
                onClick={() => setCreatePlaylistOpen(false)}
              >
                Batal
              </button>
              <button
                type="button"
                className="big-play-btn"
                disabled={!newPlaylistName.trim()}
                onClick={() => {
                  const pl = createPlaylist(newPlaylistName);
                  setCreatePlaylistOpen(false);
                  if (pl) navigate({ type: 'playlist', id: pl.id });
                }}
              >
                Buat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== RENAME PLAYLIST MODAL ===== */}
      {renamingPlaylist && (
        <div className="modal-backdrop" onClick={() => setRenamingPlaylist(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-title">
                <Edit3 size={17} /> Ganti Nama Playlist
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setRenamingPlaylist(null)}
              >
                <X size={16} />
              </button>
            </div>
            <input
              className="modal-input"
              value={renameValue}
              autoFocus
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && renameValue.trim()) {
                  renamePlaylist(renamingPlaylist.id, renameValue);
                  setRenamingPlaylist(null);
                }
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="outline-btn"
                onClick={() => setRenamingPlaylist(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="big-play-btn"
                disabled={!renameValue.trim()}
                onClick={() => {
                  renamePlaylist(renamingPlaylist.id, renameValue);
                  setRenamingPlaylist(null);
                }}
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== ADD TRACK TO PLAYLIST MODAL ===== */}
      {playlistModalTrack && (
        <div className="modal-backdrop" onClick={() => setPlaylistModalTrack(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-title">
                <ListPlus size={18} /> Tambah ke Playlist
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPlaylistModalTrack(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {loc(playlistModalTrack.title)} — {locArtists(playlistModalTrack.artists)}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="modal-input"
                placeholder="Buat playlist baru & tambahkan..."
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
              />
              <button
                type="button"
                className="big-play-btn"
                disabled={!newPlaylistName.trim()}
                onClick={() => {
                  createPlaylist(newPlaylistName, [playlistModalTrack]);
                  setNewPlaylistName('');
                  setPlaylistModalTrack(null);
                }}
              >
                Buat
              </button>
            </div>
            <div className="modal-list">
              {playlists.length === 0 ? (
                <div className="empty-msg" style={{ padding: '10px 0' }}>
                  Belum ada playlist. Buat baru di atas!
                </div>
              ) : (
                playlists.map((pl) => {
                  const exists = pl.tracks.some(
                    (t) => t.videoId === playlistModalTrack.videoId,
                  );
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      className={`modal-row-btn ${exists ? 'active' : ''}`}
                      onClick={() => {
                        addTrackToPlaylist(pl.id, playlistModalTrack);
                        setPlaylistModalTrack(null);
                      }}
                    >
                      <span>
                        {pl.name} ({pl.tracks.length} lagu)
                      </span>
                      {exists ? <Check size={15} /> : <Plus size={15} />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===== SONATA AI DESKTOP MODAL ===== */}
      {aiModalOpen && (
        <div className="modal-backdrop" onClick={() => setAiModalOpen(false)}>
          <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-title">
                <Sparkles size={18} color="var(--accent)" /> Sonata AI — Impor & Rekomendasi Playlist
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setAiModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="seg-group" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
              <button
                type="button"
                className={`seg-btn ${aiMode === 'list' ? 'active' : ''}`}
                onClick={() => setAiMode('list')}
              >
                Cocokkan Daftar Lagu (Paste Teks)
              </button>
              <button
                type="button"
                className={`seg-btn ${aiMode === 'mood' ? 'active' : ''}`}
                onClick={() => setAiMode('mood')}
              >
                Rekomendasi Mood / Genre
              </button>
            </div>

            <textarea
              className="modal-textarea"
              placeholder={
                aiMode === 'list'
                  ? 'Tempel daftar lagu (1 lagu per baris), contoh:\nYOASOBI - Idol\nKenshi Yonezu - Lemon\nAdo - Show'
                  : 'Deskripsikan mood atau genre, contoh: jpop malam santai hujan, anime rock semangat olahraga...'
              }
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="big-play-btn"
                disabled={aiLoading || !aiInput.trim()}
                onClick={runSonataAi}
              >
                {aiLoading ? (
                  <>
                    <Loader2 size={16} className="spin" /> Mencari...
                  </>
                ) : (
                  <>
                    <Sparkles size={16} /> Proses dengan Sonata AI
                  </>
                )}
              </button>
            </div>

            {aiResults.length > 0 && (
              <>
                <div className="modal-section-title">
                  Hasil Ditemukan ({aiSelectedIds.size}/{aiResults.length} dipilih)
                </div>
                <div className="modal-list">
                  {aiResults.map((tr) => {
                    const checked = aiSelectedIds.has(tr.videoId);
                    return (
                      <button
                        key={tr.videoId}
                        type="button"
                        className={`modal-row-btn ${checked ? 'active' : ''}`}
                        onClick={() => {
                          setAiSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(tr.videoId)) next.delete(tr.videoId);
                            else next.add(tr.videoId);
                            return next;
                          });
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <img className="track-thumb" src={tr.thumbnail} alt={tr.title} />
                          <div className="track-info">
                            <div className="track-name">{loc(tr.title)}</div>
                            <div className="track-artist">{locArtists(tr.artists)}</div>
                          </div>
                        </div>
                        {checked && <Check size={16} />}
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    className="modal-input"
                    style={{ flex: 1, minWidth: 180 }}
                    value={aiPlaylistName}
                    onChange={(e) => setAiPlaylistName(e.target.value)}
                    placeholder="Nama playlist baru..."
                  />
                  <button
                    type="button"
                    className="outline-btn"
                    disabled={aiSelectedIds.size === 0}
                    onClick={() => {
                      const chosen = aiResults.filter((t) => aiSelectedIds.has(t.videoId));
                      if (chosen.length > 0) {
                        playList(chosen, 0, aiPlaylistName || 'Sonata AI Mix');
                        setAiModalOpen(false);
                      }
                    }}
                  >
                    <Play size={15} /> Putar
                  </button>
                  <button
                    type="button"
                    className="big-play-btn"
                    disabled={aiSelectedIds.size === 0}
                    onClick={() => {
                      const chosen = aiResults.filter((t) => aiSelectedIds.has(t.videoId));
                      const pl = createPlaylist(aiPlaylistName || 'Sonata AI Mix', chosen);
                      setAiModalOpen(false);
                      if (pl) navigate({ type: 'playlist', id: pl.id });
                    }}
                  >
                    <ListPlus size={15} /> Simpan Playlist
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ===== SONATA CONNECT MODAL (Remote HP & Sync 1 Akun) ===== */}
      {connectModalOpen && (
        <div className="modal-backdrop" onClick={() => setConnectModalOpen(false)}>
          <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-title">
                <Wifi size={18} color="var(--accent)" /> Sonata Connect — Remote HP & Sync Akun
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setConnectModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            {connectInfo ? (
              <>
                <div className="connect-qr-row">
                  <div className="connect-qr-box">
                    {connectQrUrl ? (
                      <img src={connectQrUrl} alt="Sonata Connect QR" />
                    ) : (
                      <Loader2 size={24} className="spin" />
                    )}
                  </div>
                  <div className="connect-code-box">
                    <div className="modal-section-title" style={{ marginBottom: 0 }}>
                      Pairing Pertama Kali (1 Wi-Fi yang Sama)
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      Buka <b>Sonata di HP</b> → menu <b>Connect</b> → tempel Kode Pairing atau masukkan alamat di bawah. Setelah tersambung sekali, selanjutnya HP akan <b>auto-reconnect</b> otomatis.
                    </div>
                    <div className="connect-code-pill">{connectInfo.pairingCode}</div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="big-play-btn"
                        style={{ height: 36, padding: '0 14px', fontSize: '0.8rem' }}
                        onClick={() => {
                          navigator.clipboard
                            ?.writeText(connectInfo.pairingCode)
                            .then(() => showToast('Kode pairing disalin'))
                            .catch(() => {});
                        }}
                      >
                        <Copy size={14} /> Salin Kode Pairing
                      </button>
                      <button
                        type="button"
                        className="outline-btn"
                        style={{ height: 36, padding: '0 12px', fontSize: '0.8rem' }}
                        onClick={() => {
                          pushLibrarySync(true);
                          showToast('Permintaan sinkronisasi dikirim');
                        }}
                      >
                        <RefreshCw size={14} /> Sinkronkan Sekarang
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="modal-section-title">
                    Perangkat Terhubung ({connectDevices.length})
                    {lastSyncedAt
                      ? ` • Terakhir sync ${new Date(lastSyncedAt).toLocaleTimeString()}`
                      : ''}
                  </div>
                  <div className="modal-list">
                    {connectDevices.map((dev) => {
                      const isSelf = dev.deviceId === connectInfo.deviceId;
                      const isActive = dev.deviceId === activePlayerId;
                      return (
                        <div key={dev.deviceId} className={`modal-row-btn ${isActive ? 'active' : ''}`}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            {dev.platform === 'desktop' ? (
                              <Laptop size={18} />
                            ) : (
                              <Smartphone size={18} />
                            )}
                            <div>
                              <div style={{ fontSize: '0.85rem', fontWeight: 700 }}>
                                {dev.name} {isSelf ? '(Perangkat ini)' : ''}
                              </div>
                              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                                {isActive ? 'Sedang memutar di perangkat ini' : 'Siap menerima playback'}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {!isActive && (
                              <button
                                type="button"
                                className="outline-btn"
                                style={{ height: 32, padding: '0 10px', fontSize: '0.76rem' }}
                                onClick={() => requestHandoffTo(dev.deviceId)}
                              >
                                Pindah ke sini
                              </button>
                            )}
                            {!isSelf && (
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ color: 'var(--danger)' }}
                                title="Putuskan & Hapus Perangkat"
                                onClick={() => {
                                  sendConnectMessage({
                                    type: 'kick_device',
                                    deviceId: dev.deviceId,
                                  });
                                  showToast(`${dev.name} diputuskan`);
                                }}
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-msg">Menyiapkan Sonata Connect Hub...</div>
            )}
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
