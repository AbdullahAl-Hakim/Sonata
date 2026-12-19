import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  FlatList,
  Image,
  Modal,
  PermissionsAndroid,
  Platform,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import TrackPlayer, {
  RepeatMode as TPRepeatMode,
  State,
  usePlaybackState,
  useProgress,
} from 'react-native-track-player';
import * as FileSystem from 'expo-file-system';
import { VolumeManager } from 'react-native-volume-manager';
import { setRemoteNotificationHandlers } from './src/playbackService';
import {
  buildConnectWsUrl,
  mergeLibraryState,
  type AlbumDetail,
  type AlbumSummary,
  type ConnectMessage,
  type ConnectPairingInfo,
  type DeviceInfo,
  type EqualizerState,
  type PlaybackSnapshot,
  type RemoteCommand,
  type SyncedLibraryState,
  type Track,
} from '@music-app/shared';
import { musicController, type DownloadedTrack } from './src/musicController';
import type { ArtistDetail, ArtistSummary } from './src/innertube';
import {
  getOrCreateMobileDeviceId,
  loadConnectPairing,
  loadPersistedAppData,
  persistConnectPairing,
  persistDownloads,
  persistLiked,
  persistPlaylists,
  persistPlayStats,
  persistRecentlyPlayed,
  persistSavedArtists,
  persistSearchHistory,
  persistTextMode,
  persistThemeId,
  type CustomPlaylist,
  type PlayStat,
} from './src/storage';
import { getThemeById, type SonataTheme, type ThemeId } from './src/themes';
import { textLocalizer, type TextDisplayMode } from './src/textLocalizer';
import { SeekBar } from './src/components/SeekBar';
import { TrackActionSheet } from './src/components/TrackActionSheet';
import {
  formatRemainingMs,
  SleepTimerModal,
} from './src/components/SleepTimerModal';
import { PlaylistModal } from './src/components/PlaylistModal';
import { SettingsModal } from './src/components/SettingsModal';
import { AiAssistantModal } from './src/components/AiAssistantModal';
import { OfflinePlaylistModal } from './src/components/OfflinePlaylistModal';
import { ConnectModal } from './src/components/ConnectModal';
import { EqualizerModal, type EqualizerTarget } from './src/components/EqualizerModal';
import {
  applyLocalEqualizer,
  DEFAULT_LOCAL_EQ,
  initLocalEqualizer,
  LOCAL_EQ_PRESET_BANDS,
  openAndroidSystemEqualizer,
  type LocalEqualizerState,
} from './src/localEqualizer';
import { ShortsScreen } from './src/components/ShortsScreen';
import {
  NowPlayingCanvasBackdrop,
  NowPlayingVideoStage,
  VisualModeSwitch,
  useMatchedVideo,
  type MobileVisualMode,
} from './src/components/NowPlayingVideoCanvas';

const ANDROID_TOP_INSET =
  Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 32) : 0;

const DOWNLOAD_DIR = `${FileSystem.documentDirectory ?? ''}sonata_downloads/`;

type TabKey = 'home' | 'shorts' | 'search' | 'offline' | 'library';
type NowPlayingView = 'cover' | 'lyrics' | 'queue';
type NavEntry =
  | { kind: 'tab'; tab: TabKey }
  | { kind: 'favorites' }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'album'; album: AlbumDetail }
  | { kind: 'artist'; artist: ArtistDetail };

const MAX_NAV_HISTORY = 30;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export default function App() {
  const api = useMemo(() => musicController.getApi(), []);

  const [themeId, setThemeId] = useState<ThemeId>('crimson');
  const [textMode, setTextMode] = useState<TextDisplayMode>('romaji');
  const [, setLocTick] = useState(0);
  const theme = useMemo(() => getThemeById(themeId), [themeId]);
  const styles = useMemo(() => createStyles(theme), [theme]);

  const dTitle = (txt?: string | null) =>
    textLocalizer.localize(txt, textMode, 'title');
  const dArtist = (txt?: string | null) =>
    textLocalizer.localize(txt, textMode, 'artist');
  const dArtists = (list: string[]) =>
    textLocalizer.localizeArtists(list, textMode);

  const [tab, setTab] = useState<TabKey>('home');
  const [query, setQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const searchRequestIdRef = useRef(0);
  const navHistoryRef = useRef<NavEntry[]>([]);
  const navRequestIdRef = useRef(0);
  const lastBackPressRef = useRef(0);

  const [recommendedTracks, setRecommendedTracks] = useState<Track[]>([]);
  const [homeAlbums, setHomeAlbums] = useState<AlbumSummary[]>([]);
  const [searchArtists, setSearchArtists] = useState<ArtistSummary[]>([]);
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [searchAlbums, setSearchAlbums] = useState<AlbumSummary[]>([]);

  const [activeAlbum, setActiveAlbum] = useState<AlbumDetail | null>(null);
  const [albumLoading, setAlbumLoading] = useState(false);
  const [activeArtist, setActiveArtist] = useState<ArtistDetail | null>(null);
  const [artistLoading, setArtistLoading] = useState(false);

  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [downloads, setDownloads] = useState<Record<string, DownloadedTrack>>({});
  const downloadsRef = useRef<Record<string, DownloadedTrack>>({});
  downloadsRef.current = downloads;

  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [playStats, setPlayStats] = useState<Record<string, PlayStat>>({});
  const [playlists, setPlaylists] = useState<CustomPlaylist[]>([]);
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>([]);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [savedArtists, setSavedArtists] = useState<ArtistSummary[]>([]);

  // Library sub-views
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [viewingFavorites, setViewingFavorites] = useState(false);
  const [offlineFilter, setOfflineFilter] = useState('');
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [homeRefreshTick, setHomeRefreshTick] = useState(0);
  const [refreshingHome, setRefreshingHome] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Modals & sheets
  const [actionTrack, setActionTrack] = useState<{
    track: Track;
    playlistId?: string;
  } | null>(null);
  const [playlistModalState, setPlaylistModalState] = useState<{
    visible: boolean;
    track: Track | null;
  }>({ visible: false, track: null });
  const [sleepModalOpen, setSleepModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [offlinePlaylistOpen, setOfflinePlaylistOpen] = useState(false);

  // Playback state synced with background TrackPlayer service
  const [playerSnap, setPlayerSnap] = useState(() =>
    musicController.getSnapshot(),
  );
  const playbackState = usePlaybackState();
  const progress = useProgress(500);

  // Fullscreen Now Playing modal
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [nowView, setNowView] = useState<NowPlayingView>('cover');
  const [visualMode, setVisualMode] = useState<MobileVisualMode>('cover');
  const [lyrics, setLyrics] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [, setSleepTick] = useState(0);

  // Sonata Connect (Remote Control + Sync 1 Akun)
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectPairing, setConnectPairing] =
    useState<ConnectPairingInfo | null>(null);
  const [mobileDeviceId, setMobileDeviceId] = useState<string>('');
  const [connectOnline, setConnectOnline] = useState(false);
  const [connectDevices, setConnectDevices] = useState<DeviceInfo[]>([]);
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);
  const [remotePlayback, setRemotePlayback] =
    useState<PlaybackSnapshot | null>(null);
  const [remoteEq, setRemoteEq] = useState<EqualizerState | null>(null);
  const [localEq, setLocalEq] = useState<LocalEqualizerState>(DEFAULT_LOCAL_EQ);
  const [eqTarget, setEqTarget] = useState<EqualizerTarget>('local');
  const [eqModalOpen, setEqModalOpen] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const connectWsRef = useRef<WebSocket | null>(null);
  const applyingSyncRef = useRef<boolean>(false);
  const mobileLibRef = useRef<{
    likedTracks: Track[];
    playlists: CustomPlaylist[];
    savedArtists: ArtistSummary[];
    recentlyPlayed: Track[];
    playStats: Record<string, PlayStat>;
  }>({
    likedTracks: [],
    playlists: [],
    savedArtists: [],
    recentlyPlayed: [],
    playStats: {},
  });

  mobileLibRef.current = {
    likedTracks,
    playlists,
    savedArtists,
    recentlyPlayed,
    playStats,
  };

  useEffect(() => {
    Promise.all([loadConnectPairing(), getOrCreateMobileDeviceId()])
      .then(([pair, id]) => {
        setConnectPairing(pair);
        setMobileDeviceId(id);
      })
      .catch(() => {});
    initLocalEqualizer()
      .then((st) => setLocalEq(st))
      .catch(() => {});
  }, []);

  function openEqualizerModal(preferred?: EqualizerTarget) {
    const canRemote = Boolean(connectOnline && remoteEq?.available);
    if (preferred === 'remote' && canRemote) {
      setEqTarget('remote');
    } else if (preferred === 'local') {
      setEqTarget('local');
    } else {
      setEqTarget(isRemoteDesktopActive && canRemote ? 'remote' : 'local');
    }
    setEqModalOpen(true);
  }

  function handleLocalEqSetBand(band: number, value: number) {
    const idx = band - 1;
    if (idx < 0 || idx >= 10) return;
    setLocalEq((prev) => {
      const nextBands = [...prev.bands];
      nextBands[idx] = value;
      const nextEnabled = true;
      void applyLocalEqualizer(nextBands, 'Custom', nextEnabled);
      return { ...prev, bands: nextBands, preset: 'Custom', enabled: nextEnabled };
    });
  }

  function handleLocalEqSelectPreset(preset: string) {
    const curve = LOCAL_EQ_PRESET_BANDS[preset] ?? LOCAL_EQ_PRESET_BANDS.Flat;
    const nextEnabled = preset !== 'Flat' ? true : localEq.enabled;
    setLocalEq((prev) => ({
      ...prev,
      bands: [...curve],
      preset,
      enabled: nextEnabled,
    }));
    void applyLocalEqualizer(curve, preset, nextEnabled);
  }

  function handleToggleLocalEqEnabled() {
    setLocalEq((prev) => {
      const nextEnabled = !prev.enabled;
      void applyLocalEqualizer(prev.bands, prev.preset, nextEnabled);
      return { ...prev, enabled: nextEnabled };
    });
  }

  function sendConnectMsg(msg: ConnectMessage) {
    const ws = connectWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  function buildMobileLibrary(): SyncedLibraryState {
    const st = mobileLibRef.current;
    return {
      likedTracks: st.likedTracks,
      playlists: st.playlists,
      savedAlbums: [],
      savedArtists: st.savedArtists,
      recentTracks: st.recentlyPlayed,
      playStats: st.playStats,
      updatedAt: Date.now(),
    };
  }

  // Auto-reconnect WebSocket to Desktop Sonata Connect Hub
  useEffect(() => {
    if (!connectPairing || !mobileDeviceId) {
      setConnectOnline(false);
      setConnectDevices([]);
      return;
    }
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const openWs = () => {
      if (disposed) return;
      const wsUrl = buildConnectWsUrl(connectPairing, {
        deviceId: mobileDeviceId,
        name: 'Sonata Android',
        platform: 'mobile',
      });
      const ws = new WebSocket(wsUrl);
      connectWsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        setConnectOnline(true);
        ws.send(
          JSON.stringify({
            type: 'library_sync',
            fromDeviceId: mobileDeviceId,
            library: buildMobileLibrary(),
            replyExpected: true,
          } satisfies ConnectMessage),
        );
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as ConnectMessage;
          if (msg.type === 'devices') {
            setConnectDevices(msg.devices);
            setActivePlayerId(msg.activePlayerId);
          } else if (msg.type === 'playback_state') {
            setRemotePlayback(msg.snapshot);
          } else if (msg.type === 'eq_state') {
            setRemoteEq(msg.state);
          } else if (msg.type === 'library_sync') {
            const merged = mergeLibraryState(buildMobileLibrary(), msg.library);
            applyingSyncRef.current = true;
            setLikedTracks(merged.likedTracks);
            setPlaylists(merged.playlists);
            setSavedArtists(merged.savedArtists);
            setRecentlyPlayed(merged.recentTracks);
            setPlayStats(merged.playStats);
            persistLiked(merged.likedTracks).catch(() => {});
            persistPlaylists(merged.playlists).catch(() => {});
            persistSavedArtists(merged.savedArtists).catch(() => {});
            persistRecentlyPlayed(merged.recentTracks).catch(() => {});
            persistPlayStats(merged.playStats).catch(() => {});
            setLastSyncedAt(Date.now());
            setTimeout(() => {
              applyingSyncRef.current = false;
            }, 400);
            if (msg.replyExpected) {
              ws.send(
                JSON.stringify({
                  type: 'library_sync',
                  fromDeviceId: mobileDeviceId,
                  library: merged,
                  replyExpected: false,
                } satisfies ConnectMessage),
              );
            }
          } else if (msg.type === 'command') {
            const cmd = msg.command;
            if (cmd.type === 'handoff') {
              const snap = cmd.snapshot;
              if (snap.queue.length > 0 && snap.currentIndex >= 0) {
                const idx = Math.min(snap.currentIndex, snap.queue.length - 1);
                musicController
                  .playFromList(snap.queue, idx)
                  .then(() => {
                    if (snap.positionSec > 1) {
                      musicController.seekTo(snap.positionSec).catch(() => {});
                    }
                  })
                  .catch(() => {});
                showToast('Melanjutkan pemutaran dari Laptop');
              }
            } else if (cmd.type === 'toggle') {
              musicController.togglePlay().catch(() => {});
            } else if (cmd.type === 'next') {
              musicController.playNext().catch(() => {});
            } else if (cmd.type === 'prev') {
              musicController.playPrev().catch(() => {});
            }
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          setConnectOnline(false);
          setRemoteEq(null);
          reconnectTimer = setTimeout(openWs, 4000);
        }
      };
      ws.onerror = () => {
        ws.close();
      };
    };

    openWs();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      connectWsRef.current?.close();
    };
  }, [connectPairing, mobileDeviceId]);

  // Auto-sync library to Laptop when mobile library changes while connected
  useEffect(() => {
    if (!connectOnline || applyingSyncRef.current) return;
    const t = setTimeout(() => {
      sendConnectMsg({
        type: 'library_sync',
        fromDeviceId: mobileDeviceId,
        library: buildMobileLibrary(),
        replyExpected: false,
      });
    }, 600);
    return () => clearTimeout(t);
  }, [likedTracks, playlists, savedArtists, connectOnline]);

  const remoteDesktop =
    connectDevices.find((d) => d.platform === 'desktop') ?? null;
  const isRemoteDesktopActive = Boolean(
    connectOnline &&
      remoteDesktop &&
      activePlayerId &&
      activePlayerId !== mobileDeviceId,
  );
  const remoteTrack =
    remotePlayback && remotePlayback.currentIndex >= 0
      ? remotePlayback.queue[remotePlayback.currentIndex] ?? null
      : null;

  // Keep Android media notification synced when remoting Sonata Desktop
  const lastRemoteNotifKeyRef = useRef<string>('');
  const wasRemoteNotifRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isRemoteDesktopActive || !remoteDesktop) {
      setRemoteNotificationHandlers(null);
      if (wasRemoteNotifRef.current) {
        wasRemoteNotifRef.current = false;
        lastRemoteNotifKeyRef.current = '';
        TrackPlayer.setVolume(1).catch(() => {});
        TrackPlayer.setRepeatMode(TPRepeatMode.Off).catch(() => {});
        TrackPlayer.reset().catch(() => {});
      }
      return;
    }

    setRemoteNotificationHandlers({
      onPlay: () =>
        sendConnectMsg({
          type: 'command',
          fromDeviceId: mobileDeviceId,
          targetDeviceId: remoteDesktop.deviceId,
          command: { type: 'play' },
        }),
      onPause: () =>
        sendConnectMsg({
          type: 'command',
          fromDeviceId: mobileDeviceId,
          targetDeviceId: remoteDesktop.deviceId,
          command: { type: 'pause' },
        }),
      onNext: () =>
        sendConnectMsg({
          type: 'command',
          fromDeviceId: mobileDeviceId,
          targetDeviceId: remoteDesktop.deviceId,
          command: { type: 'next' },
        }),
      onPrev: () =>
        sendConnectMsg({
          type: 'command',
          fromDeviceId: mobileDeviceId,
          targetDeviceId: remoteDesktop.deviceId,
          command: { type: 'prev' },
        }),
      onSeek: (pos: number) => {
        TrackPlayer.seekTo(pos).catch(() => {});
        sendConnectMsg({
          type: 'command',
          fromDeviceId: mobileDeviceId,
          targetDeviceId: remoteDesktop.deviceId,
          command: { type: 'seek', positionSec: pos },
        });
      },
    });

    if (!remoteTrack || !connectPairing) return;
    const remoteDur = Math.floor(
      remotePlayback?.durationSec || remoteTrack.durationSeconds || 0,
    );
    if (remoteDur <= 0) return;
    wasRemoteNotifRef.current = true;
    const remotePos = Math.max(0, Math.min(Math.floor(remotePlayback?.positionSec ?? 0), remoteDur));
    const notifKey = `${remoteTrack.videoId}::${remoteTrack.title}::${remoteDur}`;
    const shouldPlay = Boolean(remotePlayback?.isPlaying);
    const silentUrl = `http://${connectPairing.host}:${connectPairing.port}/api/connect/silent?duration=${remoteDur}&token=${encodeURIComponent(connectPairing.token)}`;

    (async () => {
      try {
        await musicController.ensureSetup();
        if (lastRemoteNotifKeyRef.current !== notifKey) {
          lastRemoteNotifKeyRef.current = notifKey;
          await TrackPlayer.reset();
          await TrackPlayer.setVolume(0);
          await TrackPlayer.add({
            id: `remote_${remoteTrack.videoId}_${remoteDur}`,
            url: silentUrl,
            title: `${remoteTrack.title}`,
            artist: `${remoteTrack.artists.join(', ') || 'Unknown Artist'} • ${remoteDesktop.name}`,
            artwork: remoteTrack.thumbnail || undefined,
            duration: remoteDur,
          });
          await TrackPlayer.setRepeatMode(TPRepeatMode.Off);
          if (remotePos > 0) {
            await TrackPlayer.seekTo(remotePos);
          }
        } else {
          const cur = await TrackPlayer.getProgress().catch(() => null);
          if (cur && Math.abs(cur.position - remotePos) > 3) {
            await TrackPlayer.seekTo(remotePos);
          }
        }
        if (shouldPlay) {
          await TrackPlayer.play();
        } else {
          await TrackPlayer.pause();
        }
      } catch {
        // ignore TrackPlayer notification errors
      }
    })();
  }, [
    isRemoteDesktopActive,
    connectPairing?.host,
    connectPairing?.port,
    connectPairing?.token,
    remoteDesktop?.deviceId,
    remoteTrack?.videoId,
    remotePlayback?.isPlaying,
    Math.floor(remotePlayback?.durationSec ?? 0),
    Math.floor((remotePlayback?.positionSec ?? 0) / 3),
  ]);

  // Control Laptop volume directly using phone hardware Volume Up / Down buttons!
  useEffect(() => {
    if (!isRemoteDesktopActive || !remoteDesktop) return;
    let lastSent = -1;
    const sub = VolumeManager.addVolumeListener((result) => {
      const vol = Math.max(0, Math.min(1, Number(result?.volume ?? 0.5)));
      if (Math.abs(vol - lastSent) < 0.01) return;
      lastSent = vol;
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: { type: 'setVolume', volume: vol },
      });
    });
    return () => {
      sub.remove();
    };
  }, [isRemoteDesktopActive, remoteDesktop?.deviceId, mobileDeviceId]);

  const currentTrack =
    isRemoteDesktopActive && remoteTrack ? remoteTrack : playerSnap.currentTrack;
  const playingOffline = isRemoteDesktopActive ? false : playerSnap.playingOffline;
  const isPlaying = isRemoteDesktopActive
    ? Boolean(remotePlayback?.isPlaying)
    : playbackState.state === State.Playing;
  const buffering = isRemoteDesktopActive
    ? false
    : playerSnap.buffering ||
      playbackState.state === State.Buffering ||
      playbackState.state === State.Loading;
  const positionSec = isRemoteDesktopActive
    ? Math.floor(remotePlayback?.positionSec ?? 0)
    : Math.floor(
        playerSnap.restoredPendingLoad
          ? playerSnap.restoredPositionSec
          : progress.position || 0,
      );

  const isShortsFocused =
    tab === 'shorts' && !activeAlbum && !activeArtist && !nowPlayingOpen;

  // Pause main TrackPlayer when user enters Shorts tab so audio never overlaps
  useEffect(() => {
    if (isShortsFocused) {
      TrackPlayer.pause().catch(() => {});
    }
  }, [isShortsFocused]);

  const shortsSeeds = useMemo(() => {
    const out: string[] = [];
    for (const a of savedArtists) {
      if (a.name && !out.includes(a.name)) out.push(a.name);
      if (out.length >= 3) break;
    }
    for (const t of likedTracks) {
      const a = t.artists[0];
      if (a && !out.includes(a)) out.push(a);
      if (out.length >= 3) break;
    }
    for (const t of recentlyPlayed) {
      const a = t.artists[0];
      if (a && !out.includes(a)) out.push(a);
      if (out.length >= 3) break;
    }
    return out;
  }, [savedArtists, likedTracks, recentlyPlayed]);

  const matchedVideo = useMatchedVideo(
    api,
    currentTrack ?? null,
    nowPlayingOpen && nowView === 'cover' && visualMode !== 'cover',
  );
  const durationSec = isRemoteDesktopActive
    ? Math.floor(
        remotePlayback?.durationSec || remoteTrack?.durationSeconds || 0,
      )
    : Math.floor(progress.duration || playerSnap.currentTrack?.durationSeconds || 0);
  const activeQueue = isRemoteDesktopActive
    ? remotePlayback?.queue ?? []
    : playerSnap.queue;
  const activeQueueIndex = isRemoteDesktopActive
    ? remotePlayback?.currentIndex ?? -1
    : playerSnap.currentIndex;
  const upcomingQueue =
    activeQueueIndex >= 0 ? activeQueue.slice(activeQueueIndex + 1) : [];

  function handleJumpQueue(index: number) {
    if (isRemoteDesktopActive && remoteDesktop) {
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: { type: 'jumpQueue', index },
      });
      return;
    }
    musicController.jumpToQueueIndex(index).catch(() => {});
  }

  function handleRemoveFromQueue(index: number) {
    if (isRemoteDesktopActive && remoteDesktop) {
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: { type: 'removeQueue', index },
      });
      return;
    }
    musicController.removeFromQueue(index);
  }

  function handleClearUpcomingQueue() {
    if (isRemoteDesktopActive && remoteDesktop) {
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: { type: 'clearQueue' },
      });
      showToast('Antrean Laptop dibersihkan');
      return;
    }
    musicController.clearUpcomingQueue();
    showToast('Antrean berikutnya dibersihkan');
  }

  function handlePlayNextInQueue(tr: Track) {
    if (isRemoteDesktopActive && remoteDesktop) {
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: { type: 'playNextInQueue', track: tr },
      });
      showToast('Akan diputar berikutnya di Laptop');
      return;
    }
    musicController.playNextInQueue(tr);
    showToast('Akan diputar berikutnya');
  }

  function handleAddToQueue(tr: Track) {
    if (isRemoteDesktopActive && remoteDesktop) {
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: { type: 'addToQueue', track: tr },
      });
      showToast('Ditambahkan ke antrean Laptop');
      return;
    }
    musicController.addToQueue(tr);
    showToast('Ditambahkan ke antrean');
  }

  function sendEqSetBand(band: number, value: number, apply = true) {
    sendConnectMsg({ type: 'eq_set_band', band, value, apply });
  }

  function sendEqPreset(preset: string) {
    sendConnectMsg({ type: 'eq_preset', preset });
  }

  function sendEqApply() {
    sendConnectMsg({ type: 'eq_apply' });
  }

  function sendEqRefresh() {
    sendConnectMsg({ type: 'eq_get' });
  }
  const displayError = error || playerSnap.error;

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === activePlaylistId) ?? null,
    [playlists, activePlaylistId],
  );

  const likedIds = useMemo(
    () => new Set(likedTracks.map((t) => t.videoId)),
    [likedTracks],
  );
  const savedArtistIds = useMemo(
    () => new Set(savedArtists.map((a) => a.browseId)),
    [savedArtists],
  );
  const downloadedList = useMemo(
    () =>
      Object.values(downloads).sort((a, b) => b.downloadedAt - a.downloadedAt),
    [downloads],
  );

  const filteredDownloadedList = useMemo(() => {
    const q = offlineFilter.trim().toLowerCase();
    if (!q) return downloadedList;
    return downloadedList.filter((item) => {
      const t = item.track;
      const hay = `${t.title} ${dTitle(t.title)} ${t.artists.join(' ')} ${dArtists(t.artists)}`.toLowerCase();
      return hay.includes(q);
    });
  }, [downloadedList, offlineFilter, textMode]);

  const filteredPlaylistTracks = useMemo(() => {
    if (!activePlaylist) return [];
    const q = playlistFilter.trim().toLowerCase();
    if (!q) return activePlaylist.tracks;
    return activePlaylist.tracks.filter((t) => {
      const hay = `${t.title} ${dTitle(t.title)} ${t.artists.join(' ')} ${dArtists(t.artists)}`.toLowerCase();
      return hay.includes(q);
    });
  }, [activePlaylist, playlistFilter, textMode]);

  useEffect(() => {
    setPlaylistFilter('');
  }, [activePlaylistId]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }

  function isSameNavEntry(a: NavEntry, b: NavEntry): boolean {
    if (a.kind !== b.kind) return false;
    switch (a.kind) {
      case 'tab':
        return a.tab === (b as { kind: 'tab'; tab: TabKey }).tab;
      case 'favorites':
        return true;
      case 'playlist':
        return (
          a.playlistId ===
          (b as { kind: 'playlist'; playlistId: string }).playlistId
        );
      case 'album':
        return (
          a.album.browseId ===
          (b as { kind: 'album'; album: AlbumDetail }).album.browseId
        );
      case 'artist':
        return (
          a.artist.browseId ===
          (b as { kind: 'artist'; artist: ArtistDetail }).artist.browseId
        );
    }
  }

  function getCurrentNavEntry(): NavEntry {
    if (activeAlbum) return { kind: 'album', album: activeAlbum };
    if (activeArtist) return { kind: 'artist', artist: activeArtist };
    if (tab === 'library' && activePlaylistId) {
      return { kind: 'playlist', playlistId: activePlaylistId };
    }
    if (tab === 'library' && viewingFavorites) {
      return { kind: 'favorites' };
    }
    return { kind: 'tab', tab };
  }

  function pushHistory(entry?: NavEntry) {
    const snap = entry ?? getCurrentNavEntry();
    const stack = navHistoryRef.current;
    const last = stack[stack.length - 1];
    if (last && isSameNavEntry(last, snap)) return;
    stack.push(snap);
    if (stack.length > MAX_NAV_HISTORY) {
      stack.splice(0, stack.length - MAX_NAV_HISTORY);
    }
  }

  function applyNavEntry(entry: NavEntry) {
    navRequestIdRef.current += 1;
    setAlbumLoading(false);
    setArtistLoading(false);
    switch (entry.kind) {
      case 'album':
        setActiveAlbum(entry.album);
        setActiveArtist(null);
        break;
      case 'artist':
        setActiveArtist(entry.artist);
        setActiveAlbum(null);
        break;
      case 'playlist':
        setActiveAlbum(null);
        setActiveArtist(null);
        setViewingFavorites(false);
        setTab('library');
        setActivePlaylistId(entry.playlistId);
        break;
      case 'favorites':
        setActiveAlbum(null);
        setActiveArtist(null);
        setActivePlaylistId(null);
        setTab('library');
        setViewingFavorites(true);
        break;
      case 'tab':
        setActiveAlbum(null);
        setActiveArtist(null);
        setActivePlaylistId(null);
        setViewingFavorites(false);
        setTab(entry.tab);
        break;
    }
  }

  function navigateToTab(nextTab: TabKey) {
    const inSubView = Boolean(
      activeAlbum ||
        activeArtist ||
        albumLoading ||
        artistLoading ||
        activePlaylistId ||
        viewingFavorites,
    );
    if (tab === nextTab && !inSubView) return;
    if (!albumLoading && !artistLoading) {
      pushHistory();
    }
    navRequestIdRef.current += 1;
    setAlbumLoading(false);
    setArtistLoading(false);
    setActiveAlbum(null);
    setActiveArtist(null);
    setActivePlaylistId(null);
    setViewingFavorites(false);
    setTab(nextTab);
  }

  function openPlaylistView(playlistId: string) {
    if (!albumLoading && !artistLoading) {
      pushHistory();
    }
    navRequestIdRef.current += 1;
    setAlbumLoading(false);
    setArtistLoading(false);
    setActiveAlbum(null);
    setActiveArtist(null);
    setViewingFavorites(false);
    setTab('library');
    setActivePlaylistId(playlistId);
  }

  function openFavoritesView() {
    if (!albumLoading && !artistLoading) {
      pushHistory();
    }
    navRequestIdRef.current += 1;
    setAlbumLoading(false);
    setArtistLoading(false);
    setActiveAlbum(null);
    setActiveArtist(null);
    setActivePlaylistId(null);
    setTab('library');
    setViewingFavorites(true);
  }

  function goBack(fromHardwareBack = false): boolean {
    if (fromHardwareBack) {
      if (renameTarget) {
        setRenameTarget(null);
        return true;
      }
      if (actionTrack) {
        setActionTrack(null);
        return true;
      }
      if (playlistModalState.visible) {
        setPlaylistModalState({ visible: false, track: null });
        return true;
      }
      if (sleepModalOpen) {
        setSleepModalOpen(false);
        return true;
      }
      if (aiModalOpen) {
        setAiModalOpen(false);
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (nowPlayingOpen) {
        if (nowView !== 'cover') {
          setNowView('cover');
        } else {
          setNowPlayingOpen(false);
        }
        return true;
      }
    }

    while (navHistoryRef.current.length > 0) {
      const prev = navHistoryRef.current.pop()!;
      if (
        prev.kind === 'playlist' &&
        !playlists.some((p) => p.id === prev.playlistId)
      ) {
        continue;
      }
      applyNavEntry(prev);
      return true;
    }

    if (
      albumLoading ||
      artistLoading ||
      activeAlbum ||
      activeArtist ||
      activePlaylistId ||
      viewingFavorites
    ) {
      applyNavEntry({ kind: 'tab', tab });
      return true;
    }

    if (tab !== 'home') {
      applyNavEntry({ kind: 'tab', tab: 'home' });
      return true;
    }

    if (fromHardwareBack) {
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        return false;
      }
      lastBackPressRef.current = now;
      showToast('Tekan sekali lagi untuk keluar');
      return true;
    }

    return false;
  }

  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () =>
      goBackRef.current(true),
    );
    return () => sub.remove();
  }, []);

  // Sync downloads map with background controller
  useEffect(() => {
    musicController.setDownloads(downloads);
  }, [downloads]);

  // Tick sleep timer countdown badge while Now Playing is open
  useEffect(() => {
    if (!nowPlayingOpen || playerSnap.sleepTimerMode !== 'duration') return;
    const id = setInterval(() => setSleepTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [nowPlayingOpen, playerSnap.sleepTimerMode]);

  function recordPlay(track: Track) {
    setPlayStats((prev) => {
      const next = {
        ...prev,
        [track.videoId]: {
          track,
          count: (prev[track.videoId]?.count ?? 0) + 1,
          lastPlayed: Date.now(),
        },
      };
      persistPlayStats(next).catch(() => {});
      return next;
    });

    setRecentlyPlayed((prev) => {
      const next = [
        track,
        ...prev.filter((t) => t.videoId !== track.videoId),
      ].slice(0, 20);
      persistRecentlyPlayed(next).catch(() => {});
      return next;
    });
  }

  // Configure background TrackPlayer service, request Android 13+ notification permission, & load persisted state
  useEffect(() => {
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      ).catch(() => {});
    }

    musicController.ensureSetup().catch(() => {});
    musicController.setOnRecordPlay(recordPlay);
    const unsub = musicController.subscribe(() => {
      setPlayerSnap(musicController.getSnapshot());
    });

    textLocalizer.init().catch(() => {});
    const unsubLoc = textLocalizer.subscribe(() => {
      setLocTick((n) => n + 1);
    });

    loadPersistedAppData()
      .then((data) => {
        setLikedTracks(data.likedTracks);
        setDownloads(data.downloads);
        musicController.setDownloads(data.downloads);
        setPlayStats(data.playStats);
        setPlaylists(data.playlists);
        setRecentlyPlayed(data.recentlyPlayed);
        setSearchHistory(data.searchHistory);
        setSavedArtists(data.savedArtists);
        setThemeId(data.themeId);
        setTextMode(data.textMode);
        musicController.restorePlaybackState(data.lastPlayback).catch(() => {});
      })
      .catch(() => {});

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        musicController.savePlaybackSnapshot().catch(() => {});
      }
    });

    return () => {
      unsub();
      unsubLoc();
      appStateSub.remove();
    };
  }, []);

  // Periodically save playback position while playing so force-close preserves progress
  useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => {
      musicController.savePlaybackSnapshot().catch(() => {});
    }, 10000);
    return () => clearInterval(id);
  }, [isPlaying]);

  // Debounced live search while typing (like Spotify)
  useEffect(() => {
    if (tab !== 'search') return;
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      searchRequestIdRef.current += 1;
      setSearchLoading(false);
      setSearchTracks([]);
      setSearchAlbums([]);
      setSearchArtists([]);
      return;
    }
    if (trimmed.length < 2) return;

    const timer = setTimeout(() => {
      handleSearch(trimmed, { saveHistory: false });
    }, 350);
    return () => clearTimeout(timer);
  }, [query, tab]);

  // Taste seeds for personalized recommendations
  const seedKey = useMemo(() => {
    const ranked = Object.values(playStats)
      .sort((a, b) => b.count - a.count || b.lastPlayed - a.lastPlayed)
      .map((s) => s.track.videoId);
    const merged = Array.from(
      new Set([...ranked, ...likedTracks.map((t) => t.videoId)]),
    ).slice(0, 3);
    return merged.join(',');
  }, [playStats, likedTracks]);

  // Load Home recommendations + diverse albums
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const seedIds = seedKey ? seedKey.split(',').filter(Boolean) : [];

    api
      .getRecommendations(seedIds, 16)
      .then(async (recRes) => {
        if (cancelled) return;
        setRecommendedTracks(recRes.tracks);

        const artists: string[] = [];
        const seen = new Set<string>();
        for (const tr of recRes.tracks) {
          const a = tr.artists[0]?.trim();
          if (a && !seen.has(a.toLowerCase())) {
            seen.add(a.toLowerCase());
            artists.push(a);
          }
          if (artists.length >= 3) break;
        }
        const queries =
          artists.length > 0
            ? artists.map((a) => `${a} album`)
            : ['jpop album', 'anime ost album'];

        const batches = await Promise.all(
          queries.map((q) =>
            api.searchAlbums(q, 4).catch(() => ({ query: q, albums: [] })),
          ),
        );
        if (cancelled) return;

        const merged: AlbumSummary[] = [];
        const seenAlb = new Set<string>();
        const artistCount = new Map<string, number>();

        for (let i = 0; i < 4; i++) {
          for (const b of batches) {
            const alb = b.albums[i];
            if (!alb || seenAlb.has(alb.browseId)) continue;
            const mainArtist = (alb.artists[0] || 'other').toLowerCase();
            if ((artistCount.get(mainArtist) ?? 0) >= 2) continue;
            seenAlb.add(alb.browseId);
            artistCount.set(mainArtist, (artistCount.get(mainArtist) ?? 0) + 1);
            merged.push(alb);
          }
        }
        setHomeAlbums(merged);
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            'Mode Offline — tidak ada koneksi internet. Kamu tetap bisa memutar lagu di tab Unduhan.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setRefreshingHome(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [api, seedKey, homeRefreshTick]);

  // Fetch lyrics when lyrics view is toggled on
  useEffect(() => {
    if (nowView !== 'lyrics' || !currentTrack) return;
    setLyricsLoading(true);
    setLyrics(null);
    api
      .getLyrics(currentTrack.videoId)
      .then((res) => setLyrics(res.lyrics))
      .catch(() => setLyrics(null))
      .finally(() => setLyricsLoading(false));
  }, [api, currentTrack?.videoId, nowView]);

  async function selectTheme(nextId: ThemeId) {
    setThemeId(nextId);
    await persistThemeId(nextId).catch(() => {});
  }

  async function selectTextMode(mode: TextDisplayMode) {
    setTextMode(mode);
    await persistTextMode(mode).catch(() => {});
  }

  function createPlaylistWithTracks(name: string, tracks: Track[]) {
    const now = Date.now();
    const newPl: CustomPlaylist = {
      id: `pl_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      createdAt: now,
      updatedAt: now,
      tracks,
    };
    const next = [newPl, ...playlists];
    setPlaylists(next);
    persistPlaylists(next).catch(() => {});
    openPlaylistView(newPl.id);
    showToast(`Playlist "${name}" dibuat (${tracks.length} lagu)`);
  }

  function addTracksToPlaylist(playlistId: string, tracks: Track[]) {
    const next = playlists.map((pl) => {
      if (pl.id !== playlistId) return pl;
      const existing = new Set(pl.tracks.map((t) => t.videoId));
      const fresh = tracks.filter((t) => !existing.has(t.videoId));
      return {
        ...pl,
        updatedAt: Date.now(),
        tracks: [...pl.tracks, ...fresh],
      };
    });
    setPlaylists(next);
    persistPlaylists(next).catch(() => {});
    const target = playlists.find((p) => p.id === playlistId);
    showToast(`Ditambahkan ke "${target?.name ?? 'Playlist'}"`);
  }

  function addTracksToQueue(tracks: Track[]) {
    for (const tr of tracks) {
      musicController.addToQueue(tr);
    }
    showToast(`${tracks.length} lagu ditambahkan ke antrean`);
  }

  async function toggleLike(track: Track) {
    const exists = likedTracks.some((t) => t.videoId === track.videoId);
    const next = exists
      ? likedTracks.filter((t) => t.videoId !== track.videoId)
      : [track, ...likedTracks];
    setLikedTracks(next);
    await persistLiked(next).catch(() => {});
    showToast(exists ? 'Dihapus dari Favorit' : 'Ditambahkan ke Favorit');
  }

  async function toggleSaveArtist(artist: ArtistDetail | ArtistSummary) {
    const exists = savedArtists.some((a) => a.browseId === artist.browseId);
    const summary: ArtistSummary = {
      browseId: artist.browseId,
      name: artist.name,
      subscribers: artist.subscribers ?? null,
      thumbnail: artist.thumbnail,
    };
    const next = exists
      ? savedArtists.filter((a) => a.browseId !== artist.browseId)
      : [summary, ...savedArtists];
    setSavedArtists(next);
    await persistSavedArtists(next).catch(() => {});
    showToast(
      exists
        ? `${dArtist(artist.name)} dihapus dari Artis Favorit`
        : `${dArtist(artist.name)} disimpan ke Artis Favorit`,
    );
  }

  // Playlist management
  function createPlaylist(name: string, initialTrack?: Track | null) {
    const now = Date.now();
    const newPl: CustomPlaylist = {
      id: `pl_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      createdAt: now,
      updatedAt: now,
      tracks: initialTrack ? [initialTrack] : [],
    };
    const next = [newPl, ...playlists];
    setPlaylists(next);
    persistPlaylists(next).catch(() => {});
    showToast(
      initialTrack
        ? `Playlist "${name}" dibuat & lagu ditambahkan`
        : `Playlist "${name}" dibuat`,
    );
  }

  function addTrackToPlaylist(playlistId: string, track: Track) {
    const next = playlists.map((pl) => {
      if (pl.id !== playlistId) return pl;
      if (pl.tracks.some((t) => t.videoId === track.videoId)) return pl;
      return {
        ...pl,
        updatedAt: Date.now(),
        tracks: [...pl.tracks, track],
      };
    });
    setPlaylists(next);
    persistPlaylists(next).catch(() => {});
    const target = playlists.find((p) => p.id === playlistId);
    showToast(`Disimpan ke "${target?.name ?? 'Playlist'}"`);
  }

  function removeTrackFromPlaylist(playlistId: string, videoId: string) {
    const next = playlists.map((pl) => {
      if (pl.id !== playlistId) return pl;
      return {
        ...pl,
        updatedAt: Date.now(),
        tracks: pl.tracks.filter((t) => t.videoId !== videoId),
      };
    });
    setPlaylists(next);
    persistPlaylists(next).catch(() => {});
    showToast('Lagu dihapus dari playlist');
  }

  function renamePlaylist(playlistId: string, newName: string) {
    const clean = newName.trim();
    if (!clean) return;
    const next = playlists.map((pl) =>
      pl.id === playlistId ? { ...pl, name: clean, updatedAt: Date.now() } : pl,
    );
    setPlaylists(next);
    persistPlaylists(next).catch(() => {});
    setRenameTarget(null);
    showToast('Nama playlist diperbarui');
  }

  function deletePlaylist(playlistId: string) {
    const target = playlists.find((p) => p.id === playlistId);
    Alert.alert(
      'Hapus Playlist?',
      `Playlist "${target?.name ?? ''}" akan dihapus permanen.`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => {
            const next = playlists.filter((p) => p.id !== playlistId);
            setPlaylists(next);
            persistPlaylists(next).catch(() => {});
            if (activePlaylistId === playlistId) setActivePlaylistId(null);
            showToast('Playlist dihapus');
          },
        },
      ],
    );
  }

  async function playFromList(
    list: Track[],
    index: number,
    options?: { shuffleNow?: boolean },
  ) {
    setError(null);
    if (isRemoteDesktopActive && remoteDesktop) {
      let targetList = list;
      let targetIdx = index;
      if (options?.shuffleNow && list.length > 1) {
        targetList = [...list];
        for (let i = targetList.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [targetList[i], targetList[j]] = [targetList[j], targetList[i]];
        }
        targetIdx = 0;
      }
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: {
          type: 'playList',
          tracks: targetList.slice(0, 80),
          index: targetIdx,
          contextName: 'Sonata Android',
        },
      });
      return;
    }
    await musicController.playFromList(list, index, options);
  }

  async function togglePlay() {
    if (isRemoteDesktopActive && remoteDesktop) {
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: { type: 'toggle' },
      });
      return;
    }
    await musicController.togglePlay();
  }

  async function playNext() {
    if (isRemoteDesktopActive && remoteDesktop) {
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: { type: 'next' },
      });
      return;
    }
    await musicController.playNext();
  }

  async function playPrev() {
    if (isRemoteDesktopActive && remoteDesktop) {
      sendConnectMsg({
        type: 'command',
        fromDeviceId: mobileDeviceId,
        targetDeviceId: remoteDesktop.deviceId,
        command: { type: 'prev' },
      });
      return;
    }
    await musicController.playPrev();
  }

  async function downloadTrack(track: Track, silent = false) {
    if (
      downloadsRef.current[track.videoId] ||
      downloadProgress[track.videoId] !== undefined
    ) {
      return;
    }

    try {
      await FileSystem.makeDirectoryAsync(DOWNLOAD_DIR, { intermediates: true });
      const safeId = track.videoId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const localUri = `${DOWNLOAD_DIR}${safeId}.m4a`;

      setDownloadProgress((p) => ({ ...p, [track.videoId]: 0.05 }));

      const stream = await api.resolveAudioStream(track.videoId);
      const resumable = FileSystem.createDownloadResumable(
        stream.url,
        localUri,
        { headers: stream.headers },
        (prog) => {
          if (prog.totalBytesExpectedToWrite > 0) {
            const pct = prog.totalBytesWritten / prog.totalBytesExpectedToWrite;
            setDownloadProgress((p) => ({ ...p, [track.videoId]: pct }));
          }
        },
      );

      const res = await resumable.downloadAsync();
      if (!res || res.status >= 400) {
        throw new Error(`Download gagal (${res?.status ?? 'network'})`);
      }

      const info = await FileSystem.getInfoAsync(res.uri);
      const sizeBytes = info.exists && 'size' in info ? info.size : 0;

      const nextDownloads: Record<string, DownloadedTrack> = {
        ...downloadsRef.current,
        [track.videoId]: {
          track,
          localUri: res.uri,
          sizeBytes,
          downloadedAt: Date.now(),
        },
      };

      downloadsRef.current = nextDownloads;
      setDownloads(nextDownloads);
      await persistDownloads(nextDownloads);
    } catch (err) {
      if (!silent) {
        Alert.alert(
          'Gagal Unduh',
          err instanceof Error ? err.message : 'Tidak dapat mengunduh lagu.',
        );
      }
    } finally {
      setDownloadProgress((p) => {
        const copy = { ...p };
        delete copy[track.videoId];
        return copy;
      });
    }
  }

  async function downloadPlaylistAll(pl: CustomPlaylist) {
    const pending = pl.tracks.filter((t) => !downloadsRef.current[t.videoId]);
    if (pending.length === 0) {
      showToast('Semua lagu sudah tersimpan offline');
      return;
    }
    showToast(`Mengunduh ${pending.length} lagu...`);
    for (const tr of pending) {
      await downloadTrack(tr, true);
    }
    showToast(`Unduhan playlist "${pl.name}" selesai`);
  }

  async function deleteDownload(videoId: string) {
    const item = downloads[videoId];
    if (!item) return;
    try {
      await FileSystem.deleteAsync(item.localUri, { idempotent: true });
    } catch {
      // ignore
    }
    const next = { ...downloads };
    delete next[videoId];
    setDownloads(next);
    await persistDownloads(next).catch(() => {});
  }

  async function handleSearch(
    overrideQuery?: string,
    options?: { saveHistory?: boolean },
  ) {
    const trimmed = (overrideQuery ?? query).trim();
    if (!trimmed) return;
    if (overrideQuery !== undefined && overrideQuery !== query) {
      setQuery(trimmed);
    }

    if (options?.saveHistory !== false) {
      const nextHist = [
        trimmed,
        ...searchHistory.filter(
          (q) => q.toLowerCase() !== trimmed.toLowerCase(),
        ),
      ].slice(0, 10);
      setSearchHistory(nextHist);
      persistSearchHistory(nextHist).catch(() => {});
    }

    const reqId = ++searchRequestIdRef.current;
    setSearchLoading(true);
    setError(null);
    try {
      const [artistsRes, songsRes, albumsRes] = await Promise.all([
        api
          .searchArtists(trimmed, 8)
          .catch(() => ({ query: trimmed, artists: [] })),
        api.searchSongs(trimmed, 25),
        api.searchAlbums(trimmed, 10),
      ]);
      if (reqId !== searchRequestIdRef.current) return;
      setSearchArtists(artistsRes.artists);
      setSearchTracks(songsRes.tracks);
      setSearchAlbums(albumsRes.albums);
    } catch (err) {
      if (reqId !== searchRequestIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Gagal mencari lagu');
    } finally {
      if (reqId === searchRequestIdRef.current) {
        setSearchLoading(false);
      }
    }
  }

  function removeSearchHistoryItem(item: string) {
    const next = searchHistory.filter((q) => q !== item);
    setSearchHistory(next);
    persistSearchHistory(next).catch(() => {});
  }

  function clearSearchHistory() {
    setSearchHistory([]);
    persistSearchHistory([]).catch(() => {});
  }

  async function openAlbum(browseId: string) {
    if (!albumLoading && !artistLoading) {
      pushHistory();
    }
    const reqId = ++navRequestIdRef.current;
    setArtistLoading(false);
    setActiveArtist(null);
    setAlbumLoading(true);
    setActiveAlbum(null);
    try {
      const detail = await api.getAlbum(browseId);
      if (reqId !== navRequestIdRef.current) return;
      setActiveAlbum(detail);
    } catch (err) {
      if (reqId !== navRequestIdRef.current) return;
      Alert.alert(
        'Gagal membuka album',
        err instanceof Error ? err.message : 'Periksa koneksi internet',
      );
      const prev = navHistoryRef.current.pop();
      if (prev) applyNavEntry(prev);
    } finally {
      if (reqId === navRequestIdRef.current) {
        setAlbumLoading(false);
      }
    }
  }

  async function openArtistById(browseId: string) {
    setNowPlayingOpen(false);
    if (!albumLoading && !artistLoading) {
      pushHistory();
    }
    const reqId = ++navRequestIdRef.current;
    setAlbumLoading(false);
    setActiveAlbum(null);
    setArtistLoading(true);
    setActiveArtist(null);
    try {
      const detail = await api.getArtist(browseId);
      if (reqId !== navRequestIdRef.current) return;
      setActiveArtist(detail);
    } catch (err) {
      if (reqId !== navRequestIdRef.current) return;
      Alert.alert(
        'Gagal membuka artis',
        err instanceof Error ? err.message : 'Periksa koneksi internet',
      );
      const prev = navHistoryRef.current.pop();
      if (prev) applyNavEntry(prev);
    } finally {
      if (reqId === navRequestIdRef.current) {
        setArtistLoading(false);
      }
    }
  }

  async function openArtistByName(artistName?: string | null) {
    const clean = artistName?.trim();
    if (!clean) return;
    setNowPlayingOpen(false);
    if (!albumLoading && !artistLoading) {
      pushHistory();
    }
    const reqId = ++navRequestIdRef.current;
    setAlbumLoading(false);
    setActiveAlbum(null);
    setArtistLoading(true);
    setActiveArtist(null);
    try {
      const detail = await api.getArtistByName(clean);
      if (reqId !== navRequestIdRef.current) return;
      setActiveArtist(detail);
    } catch (err) {
      if (reqId !== navRequestIdRef.current) return;
      Alert.alert(
        'Gagal membuka artis',
        err instanceof Error ? err.message : 'Periksa koneksi internet',
      );
      const prev = navHistoryRef.current.pop();
      if (prev) applyNavEntry(prev);
    } finally {
      if (reqId === navRequestIdRef.current) {
        setArtistLoading(false);
      }
    }
  }

  function renderTrackItem(
    track: Track,
    list: Track[],
    index: number,
    options?: { showDelete?: boolean; playlistId?: string },
  ) {
    const active = currentTrack?.videoId === track.videoId;
    const isDownloaded = Boolean(downloads[track.videoId]);
    const prog = downloadProgress[track.videoId];

    return (
      <TouchableOpacity
        key={`${track.videoId}-${index}`}
        style={[styles.trackRow, active && styles.trackRowActive]}
        activeOpacity={0.75}
        onPress={() => playFromList(list, index)}
      >
        <Image source={{ uri: track.thumbnail }} style={styles.thumb} />
        <View style={styles.meta}>
          <Text
            style={[styles.title, active && styles.titleActive]}
            numberOfLines={1}
          >
            {dTitle(track.title)}
          </Text>
          <Text style={styles.artist} numberOfLines={1}>
            {dArtists(track.artists)}
            {isDownloaded ? ' • Offline' : ''}
          </Text>
        </View>

        {options?.showDelete ? (
          <TouchableOpacity
            style={styles.iconActionBtn}
            onPress={() => deleteDownload(track.videoId)}
          >
            <Ionicons name="trash-outline" size={18} color={theme.danger} />
          </TouchableOpacity>
        ) : prog !== undefined ? (
          <View style={styles.iconActionBtn}>
            <Text style={styles.dlProgressTxt}>{Math.round(prog * 100)}%</Text>
          </View>
        ) : isDownloaded ? (
          <View style={styles.iconActionBtn}>
            <Ionicons name="checkmark-circle" size={18} color={theme.accent} />
          </View>
        ) : (
          <TouchableOpacity
            style={styles.iconActionBtn}
            onPress={() => downloadTrack(track)}
          >
            <Ionicons
              name="download-outline"
              size={18}
              color={theme.textSecondary}
            />
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.moreBtn}
          onPress={() =>
            setActionTrack({ track, playlistId: options?.playlistId })
          }
        >
          <Ionicons
            name="ellipsis-vertical"
            size={17}
            color={theme.textMuted}
          />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  }

  const progressRatio =
    durationSec > 0 ? Math.min(1, positionSec / durationSec) : 0;

  const sleepBadge =
    playerSnap.sleepTimerMode === 'end_of_track'
      ? '1 lagu'
      : playerSnap.sleepTimerMode === 'duration'
        ? formatRemainingMs(playerSnap.sleepTimerEndsAt)
        : '';

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar
        style={isShortsFocused ? 'light' : theme.isLight ? 'dark' : 'light'}
        backgroundColor={isShortsFocused ? 'transparent' : theme.headerBg}
        translucent
      />

      {/* Top Header (hidden during Shorts for full-screen immersion) */}
      {!isShortsFocused && (
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <Image
              source={require('./assets/sonata-logo-nobg.png')}
              style={styles.brandLogo}
              resizeMode="contain"
            />
            <Text style={styles.brand}>Sonata</Text>
          </View>

          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() => setConnectOpen(true)}
            >
              <Ionicons
                name={isRemoteDesktopActive ? 'laptop-outline' : 'wifi'}
                size={19}
                color={connectOnline ? '#10b981' : theme.textSecondary}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() => setAiModalOpen(true)}
            >
              <Ionicons
                name="sparkles-outline"
                size={19}
                color={theme.accent}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={() => setSettingsOpen(true)}
            >
              <Ionicons
                name="settings-outline"
                size={20}
                color={theme.textSecondary}
              />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {displayError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorTxt}>{displayError}</Text>
          <TouchableOpacity
            onPress={() => {
              setError(null);
              musicController.clearError();
            }}
          >
            <Ionicons name="close" size={16} color={theme.dangerText} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Main Content */}
      <View style={styles.body}>
        {activeAlbum || albumLoading ? (
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <TouchableOpacity
              style={styles.backBtn}
              onPress={() => goBack()}
            >
              <Ionicons name="arrow-back" size={18} color={theme.accent} />
              <Text style={styles.backBtnTxt}>Kembali</Text>
            </TouchableOpacity>

            {albumLoading || !activeAlbum ? (
              <ActivityIndicator
                size="large"
                color={theme.accent}
                style={{ marginTop: 40 }}
              />
            ) : (
              <>
                <View style={styles.albumHero}>
                  <Image
                    source={{ uri: activeAlbum.thumbnail }}
                    style={styles.albumHeroCover}
                  />
                  <Text style={styles.albumHeroTitle}>
                    {dTitle(activeAlbum.title)}
                  </Text>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => openArtistByName(activeAlbum.artists[0])}
                  >
                    <Text style={[styles.albumHeroSub, styles.clickableArtist]}>
                      {dArtists(activeAlbum.artists)}
                      {activeAlbum.year ? ` • ${activeAlbum.year}` : ''}
                      {` • ${activeAlbum.tracks.length} lagu`}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.heroBtnRow}>
                    <TouchableOpacity
                      style={styles.primaryBtn}
                      onPress={() => playFromList(activeAlbum.tracks, 0)}
                    >
                      <Ionicons name="play" size={16} color={theme.onAccent} />
                      <Text style={styles.primaryBtnTxt}>Putar</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.secondaryBtn}
                      onPress={() =>
                        playFromList(activeAlbum.tracks, 0, {
                          shuffleNow: true,
                        })
                      }
                    >
                      <Ionicons
                        name="shuffle"
                        size={16}
                        color={theme.accent}
                      />
                      <Text style={styles.secondaryBtnTxt}>Acak</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {activeAlbum.tracks.map((tr, idx) =>
                  renderTrackItem(tr, activeAlbum.tracks, idx),
                )}
              </>
            )}
          </ScrollView>
        ) : activeArtist || artistLoading ? (
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <TouchableOpacity
              style={styles.backBtn}
              onPress={() => goBack()}
            >
              <Ionicons name="arrow-back" size={18} color={theme.accent} />
              <Text style={styles.backBtnTxt}>Kembali</Text>
            </TouchableOpacity>

            {artistLoading || !activeArtist ? (
              <ActivityIndicator
                size="large"
                color={theme.accent}
                style={{ marginTop: 40 }}
              />
            ) : (
              <>
                <View style={styles.albumHero}>
                  {activeArtist.thumbnail ? (
                    <Image
                      source={{ uri: activeArtist.thumbnail }}
                      style={styles.artistHeroAvatar}
                    />
                  ) : (
                    <View
                      style={[styles.artistHeroAvatar, styles.plCoverFallback]}
                    >
                      <Ionicons
                        name="person"
                        size={54}
                        color={theme.accent}
                      />
                    </View>
                  )}
                  <Text style={styles.albumHeroTitle}>
                    {dArtist(activeArtist.name)}
                  </Text>
                  {activeArtist.subscribers ? (
                    <Text style={styles.albumHeroSub}>
                      {activeArtist.subscribers}
                    </Text>
                  ) : null}

                  <View style={styles.heroBtnRow}>
                    {activeArtist.topTracks.length > 0 && (
                      <>
                        <TouchableOpacity
                          style={styles.primaryBtn}
                          onPress={() => playFromList(activeArtist.topTracks, 0)}
                        >
                          <Ionicons
                            name="play"
                            size={16}
                            color={theme.onAccent}
                          />
                          <Text style={styles.primaryBtnTxt}>Putar</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.secondaryBtn}
                          onPress={() =>
                            playFromList(activeArtist.topTracks, 0, {
                              shuffleNow: true,
                            })
                          }
                        >
                          <Ionicons
                            name="shuffle"
                            size={16}
                            color={theme.accent}
                          />
                          <Text style={styles.secondaryBtnTxt}>Acak</Text>
                        </TouchableOpacity>
                      </>
                    )}
                    <TouchableOpacity
                      style={[
                        styles.secondaryBtn,
                        savedArtistIds.has(activeArtist.browseId) && {
                          backgroundColor: theme.accentSoft,
                          borderColor: theme.accentBorder,
                        },
                      ]}
                      onPress={() => toggleSaveArtist(activeArtist)}
                    >
                      <Ionicons
                        name={
                          savedArtistIds.has(activeArtist.browseId)
                            ? 'heart'
                            : 'heart-outline'
                        }
                        size={16}
                        color={theme.accent}
                      />
                      <Text
                        style={[
                          styles.secondaryBtnTxt,
                          savedArtistIds.has(activeArtist.browseId) && {
                            color: theme.accent,
                          },
                        ]}
                      >
                        {savedArtistIds.has(activeArtist.browseId)
                          ? 'Disukai'
                          : 'Sukai'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {activeArtist.topTracks.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Lagu Populer</Text>
                    {activeArtist.topTracks.map((tr, idx) =>
                      renderTrackItem(tr, activeArtist.topTracks, idx),
                    )}
                  </View>
                )}

                {activeArtist.albums.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Album & Single</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.albumScroll}
                    >
                      {activeArtist.albums.map((alb) => (
                        <TouchableOpacity
                          key={alb.browseId}
                          style={styles.albumCard}
                          activeOpacity={0.8}
                          onPress={() => openAlbum(alb.browseId)}
                        >
                          <Image
                            source={{ uri: alb.thumbnail }}
                            style={styles.albumThumb}
                          />
                          <Text style={styles.albumTitle} numberOfLines={1}>
                            {dTitle(alb.title)}
                          </Text>
                          <Text style={styles.albumArtist} numberOfLines={1}>
                            {alb.year
                              ? `${alb.type || 'Album'} • ${alb.year}`
                              : alb.type || 'Album'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}
              </>
            )}
          </ScrollView>
        ) : tab === 'shorts' ? (
          <ShortsScreen
            api={api}
            theme={theme}
            isFocused={isShortsFocused}
            topInset={ANDROID_TOP_INSET}
            seeds={shortsSeeds}
            likedIds={likedIds}
            onToggleLike={toggleLike}
            onAddToPlaylist={(tr) =>
              setPlaylistModalState({ visible: true, track: tr })
            }
            onPlayFullTrack={(tr) => {
              playFromList([tr], 0);
              setVisualMode('video');
              setNowView('cover');
              setNowPlayingOpen(true);
            }}
            onOpenArtist={(artistName) => openArtistByName(artistName)}
            dTitle={dTitle}
            dArtists={dArtists}
          />
        ) : tab === 'home' ? (
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              <RefreshControl
                refreshing={refreshingHome}
                onRefresh={() => {
                  setRefreshingHome(true);
                  setHomeRefreshTick((n) => n + 1);
                }}
                tintColor={theme.accent}
                colors={[theme.accent]}
                progressBackgroundColor={theme.surface}
              />
            }
          >
            {recentlyPlayed.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Baru Diputar</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.albumScroll}
                >
                  {recentlyPlayed.slice(0, 12).map((tr, idx) => (
                    <TouchableOpacity
                      key={`recent-${tr.videoId}-${idx}`}
                      style={styles.recentCard}
                      activeOpacity={0.8}
                      onPress={() => playFromList([tr], 0)}
                    >
                      <Image
                        source={{ uri: tr.thumbnail }}
                        style={styles.recentThumb}
                      />
                      <Text style={styles.albumTitle} numberOfLines={1}>
                        {dTitle(tr.title)}
                      </Text>
                      <Text style={styles.albumArtist} numberOfLines={1}>
                        {dArtists(tr.artists)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {homeAlbums.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Pilihan Album</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.albumScroll}
                >
                  {homeAlbums.map((alb) => (
                    <TouchableOpacity
                      key={alb.browseId}
                      style={styles.albumCard}
                      activeOpacity={0.8}
                      onPress={() => openAlbum(alb.browseId)}
                    >
                      <Image
                        source={{ uri: alb.thumbnail }}
                        style={styles.albumThumb}
                      />
                      <Text style={styles.albumTitle} numberOfLines={1}>
                        {dTitle(alb.title)}
                      </Text>
                      <Text style={styles.albumArtist} numberOfLines={1}>
                        {dArtists(alb.artists)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Rekomendasi Untukmu</Text>
              {loading && recommendedTracks.length === 0 ? (
                <ActivityIndicator
                  size="large"
                  color={theme.accent}
                  style={{ marginTop: 24 }}
                />
              ) : (
                recommendedTracks.map((tr, idx) =>
                  renderTrackItem(tr, recommendedTracks, idx),
                )
              )}
            </View>
          </ScrollView>
        ) : tab === 'search' ? (
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.searchRow}>
              <View style={styles.searchBox}>
                <Ionicons name="search" size={17} color={theme.textMuted} />
                <TextInput
                  style={styles.searchInput}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Cari lagu, album, atau artis..."
                  placeholderTextColor={theme.textMuted}
                  returnKeyType="search"
                  onSubmitEditing={() =>
                    handleSearch(query, { saveHistory: true })
                  }
                />
                {searchLoading && (
                  <ActivityIndicator size="small" color={theme.accent} />
                )}
                {query.length > 0 && (
                  <TouchableOpacity
                    onPress={() => {
                      searchRequestIdRef.current += 1;
                      setQuery('');
                      setSearchLoading(false);
                      setSearchTracks([]);
                      setSearchAlbums([]);
                      setSearchArtists([]);
                    }}
                  >
                    <Ionicons
                      name="close-circle"
                      size={17}
                      color={theme.textMuted}
                    />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {searchHistory.length > 0 &&
              !searchLoading &&
              query.trim().length === 0 && (
                <View style={styles.section}>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.sectionTitle}>Riwayat Pencarian</Text>
                    <TouchableOpacity onPress={clearSearchHistory}>
                      <Text style={styles.linkTxt}>Hapus semua</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.chipWrap}>
                    {searchHistory.map((item) => (
                      <View key={item} style={styles.historyChip}>
                        <TouchableOpacity
                          style={styles.historyChipMain}
                          onPress={() =>
                            handleSearch(item, { saveHistory: true })
                          }
                        >
                          <Ionicons
                            name="time-outline"
                            size={14}
                            color={theme.textMuted}
                          />
                          <Text style={styles.historyChipTxt}>{item}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => removeSearchHistoryItem(item)}
                        >
                          <Ionicons
                            name="close"
                            size={14}
                            color={theme.textMuted}
                          />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </View>
              )}

            {searchLoading &&
            searchTracks.length === 0 &&
            searchAlbums.length === 0 &&
            searchArtists.length === 0 ? (
              <ActivityIndicator
                size="large"
                color={theme.accent}
                style={{ marginTop: 28 }}
              />
            ) : (
              <>
                {searchArtists.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Artis</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.albumScroll}
                    >
                      {searchArtists.map((art) => (
                        <TouchableOpacity
                          key={art.browseId}
                          style={styles.artistCard}
                          activeOpacity={0.8}
                          onPress={() => openArtistById(art.browseId)}
                        >
                          {art.thumbnail ? (
                            <Image
                              source={{ uri: art.thumbnail }}
                              style={styles.artistAvatar}
                            />
                          ) : (
                            <View
                              style={[
                                styles.artistAvatar,
                                styles.plCoverFallback,
                              ]}
                            >
                              <Ionicons
                                name="person"
                                size={32}
                                color={theme.accent}
                              />
                            </View>
                          )}
                          <Text
                            style={[styles.albumTitle, { textAlign: 'center' }]}
                            numberOfLines={1}
                          >
                            {dArtist(art.name)}
                          </Text>
                          {art.subscribers ? (
                            <Text
                              style={[
                                styles.albumArtist,
                                { textAlign: 'center' },
                              ]}
                              numberOfLines={1}
                            >
                              {art.subscribers}
                            </Text>
                          ) : null}
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}

                {searchAlbums.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Album</Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.albumScroll}
                    >
                      {searchAlbums.map((alb) => (
                        <TouchableOpacity
                          key={alb.browseId}
                          style={styles.albumCard}
                          onPress={() => openAlbum(alb.browseId)}
                        >
                          <Image
                            source={{ uri: alb.thumbnail }}
                            style={styles.albumThumb}
                          />
                          <Text style={styles.albumTitle} numberOfLines={1}>
                            {dTitle(alb.title)}
                          </Text>
                          <Text style={styles.albumArtist} numberOfLines={1}>
                            {dArtists(alb.artists)}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}

                {searchTracks.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Lagu</Text>
                    {searchTracks.map((tr) =>
                      renderTrackItem(tr, [tr], 0),
                    )}
                  </View>
                )}
              </>
            )}
          </ScrollView>
        ) : tab === 'offline' ? (
          <View style={{ flex: 1 }}>
            <View style={{ paddingHorizontal: 14, paddingTop: 14, paddingBottom: 4 }}>
              <TouchableOpacity
                style={styles.backBtn}
                onPress={() => navigateToTab('library')}
              >
                <Ionicons name="arrow-back" size={18} color={theme.accent} />
                <Text style={styles.backBtnTxt}>Koleksi</Text>
              </TouchableOpacity>
              <Text style={styles.sectionTitle}>
                Unduhan Offline ({downloadedList.length})
              </Text>
              <Text style={styles.helperTxt}>
                Tersimpan di penyimpanan HP dan dapat diputar tanpa internet.
              </Text>
              {downloadedList.length > 0 && (
                <View style={[styles.heroBtnRow, { marginTop: 12, marginBottom: 10 }]}>
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={() =>
                      playFromList(
                        filteredDownloadedList.map((d) => d.track),
                        0,
                      )
                    }
                  >
                    <Ionicons name="play" size={16} color={theme.onAccent} />
                    <Text style={styles.primaryBtnTxt}>Putar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() =>
                      playFromList(
                        filteredDownloadedList.map((d) => d.track),
                        0,
                        { shuffleNow: true },
                      )
                    }
                  >
                    <Ionicons name="shuffle" size={16} color={theme.accent} />
                    <Text style={styles.secondaryBtnTxt}>Acak</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => setOfflinePlaylistOpen(true)}
                  >
                    <Ionicons
                      name="add-circle-outline"
                      size={16}
                      color={theme.accent}
                    />
                    <Text style={styles.secondaryBtnTxt}>Playlist</Text>
                  </TouchableOpacity>
                </View>
              )}
              {(downloadedList.length > 3 || offlineFilter.length > 0) && (
                <View style={styles.filterBox}>
                  <Ionicons name="search" size={15} color={theme.textMuted} />
                  <TextInput
                    style={styles.filterInput}
                    value={offlineFilter}
                    onChangeText={setOfflineFilter}
                    placeholder="Filter lagu offline..."
                    placeholderTextColor={theme.textMuted}
                  />
                  {offlineFilter.length > 0 && (
                    <TouchableOpacity onPress={() => setOfflineFilter('')}>
                      <Ionicons
                        name="close-circle"
                        size={16}
                        color={theme.textMuted}
                      />
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
            <FlatList
              data={filteredDownloadedList}
              keyExtractor={(item) => item.track.videoId}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 32 }}
              ListEmptyComponent={
                <Text style={styles.emptyTxt}>
                  {offlineFilter.trim()
                    ? 'Tidak ada lagu offline yang cocok dengan filter.'
                    : 'Belum ada lagu diunduh. Tekan ikon unduh pada lagu mana pun untuk menyimpannya secara offline.'}
                </Text>
              }
              renderItem={({ item, index }) => (
                <View>
                  {renderTrackItem(
                    item.track,
                    filteredDownloadedList.map((d) => d.track),
                    index,
                    { showDelete: true },
                  )}
                  {item.sizeBytes > 0 && (
                    <Text style={styles.sizeHint}>
                      Tersimpan lokal • {formatBytes(item.sizeBytes)}
                    </Text>
                  )}
                </View>
              )}
            />
          </View>
        ) : activePlaylist ? (
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.sectionHeaderRow}>
              <TouchableOpacity
                style={styles.backBtn}
                onPress={() => goBack()}
              >
                <Ionicons name="arrow-back" size={18} color={theme.accent} />
                <Text style={styles.backBtnTxt}>Kembali</Text>
              </TouchableOpacity>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
                <TouchableOpacity
                  onPress={() =>
                    setRenameTarget({
                      id: activePlaylist.id,
                      name: activePlaylist.name,
                    })
                  }
                >
                  <Ionicons
                    name="create-outline"
                    size={21}
                    color={theme.textSecondary}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => deletePlaylist(activePlaylist.id)}
                >
                  <Ionicons
                    name="trash-outline"
                    size={20}
                    color={theme.danger}
                  />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.albumHero}>
              {activePlaylist.tracks[0]?.thumbnail ? (
                <Image
                  source={{ uri: activePlaylist.tracks[0].thumbnail }}
                  style={styles.albumHeroCover}
                />
              ) : (
                <View style={[styles.albumHeroCover, styles.plCoverFallback]}>
                  <Ionicons
                    name="musical-notes"
                    size={54}
                    color={theme.accent}
                  />
                </View>
              )}
              <Text style={styles.albumHeroTitle}>{activePlaylist.name}</Text>
              <Text style={styles.albumHeroSub}>
                {activePlaylist.tracks.length} lagu
              </Text>

              {activePlaylist.tracks.length > 0 && (
                <View style={styles.heroBtnRow}>
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={() => playFromList(activePlaylist.tracks, 0)}
                  >
                    <Ionicons name="play" size={16} color={theme.onAccent} />
                    <Text style={styles.primaryBtnTxt}>Putar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() =>
                      playFromList(activePlaylist.tracks, 0, {
                        shuffleNow: true,
                      })
                    }
                  >
                    <Ionicons name="shuffle" size={16} color={theme.accent} />
                    <Text style={styles.secondaryBtnTxt}>Acak</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => downloadPlaylistAll(activePlaylist)}
                  >
                    <Ionicons
                      name="download-outline"
                      size={16}
                      color={theme.accent}
                    />
                    <Text style={styles.secondaryBtnTxt}>Unduh</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {(activePlaylist.tracks.length > 3 || playlistFilter.length > 0) && (
              <View style={[styles.filterBox, { marginBottom: 12 }]}>
                <Ionicons name="search" size={15} color={theme.textMuted} />
                <TextInput
                  style={styles.filterInput}
                  value={playlistFilter}
                  onChangeText={setPlaylistFilter}
                  placeholder="Filter lagu di playlist..."
                  placeholderTextColor={theme.textMuted}
                />
                {playlistFilter.length > 0 && (
                  <TouchableOpacity onPress={() => setPlaylistFilter('')}>
                    <Ionicons
                      name="close-circle"
                      size={16}
                      color={theme.textMuted}
                    />
                  </TouchableOpacity>
                )}
              </View>
            )}

            {activePlaylist.tracks.length === 0 ? (
              <Text style={styles.emptyTxt}>
                Playlist masih kosong. Tekan ikon titik tiga (⋮) di lagu mana
                pun lalu pilih "Tambah ke Playlist".
              </Text>
            ) : filteredPlaylistTracks.length === 0 ? (
              <Text style={styles.emptyTxt}>
                Tidak ada lagu yang cocok dengan filter.
              </Text>
            ) : (
              filteredPlaylistTracks.map((tr, idx) =>
                renderTrackItem(tr, filteredPlaylistTracks, idx, {
                  playlistId: activePlaylist.id,
                }),
              )
            )}
          </ScrollView>
        ) : viewingFavorites ? (
          <FlatList
            data={likedTracks}
            keyExtractor={(item) => item.videoId}
            contentContainerStyle={styles.scrollContent}
            ListHeaderComponent={
              <View>
                <TouchableOpacity
                  style={styles.backBtn}
                  onPress={() => goBack()}
                >
                  <Ionicons name="arrow-back" size={18} color={theme.accent} />
                  <Text style={styles.backBtnTxt}>Kembali</Text>
                </TouchableOpacity>
                <Text style={[styles.sectionTitle, { marginBottom: 12 }]}>
                  Lagu Favorit ({likedTracks.length})
                </Text>
                {likedTracks.length > 0 && (
                  <View style={[styles.heroBtnRow, { marginTop: 0, marginBottom: 14 }]}>
                    <TouchableOpacity
                      style={styles.primaryBtn}
                      onPress={() => playFromList(likedTracks, 0)}
                    >
                      <Ionicons name="play" size={16} color={theme.onAccent} />
                      <Text style={styles.primaryBtnTxt}>Putar</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.secondaryBtn}
                      onPress={() =>
                        playFromList(likedTracks, 0, { shuffleNow: true })
                      }
                    >
                      <Ionicons name="shuffle" size={16} color={theme.accent} />
                      <Text style={styles.secondaryBtnTxt}>Acak</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            }
            ListEmptyComponent={
              <Text style={styles.emptyTxt}>
                Belum ada lagu favorit. Buka layar Diputar lalu tekan ikon hati.
              </Text>
            }
            renderItem={({ item, index }) =>
              renderTrackItem(item, likedTracks, index)
            }
          />
        ) : (
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Koleksi Kamu</Text>
              <TouchableOpacity
                style={styles.smallAccentBtn}
                onPress={() =>
                  setPlaylistModalState({ visible: true, track: null })
                }
              >
                <Ionicons name="add" size={16} color={theme.onAccent} />
                <Text style={styles.smallAccentBtnTxt}>Buat Playlist</Text>
              </TouchableOpacity>
            </View>

            {/* Favorites Shortcut Card */}
            <TouchableOpacity
              style={styles.libraryCard}
              activeOpacity={0.8}
              onPress={() => openFavoritesView()}
            >
              <View style={[styles.libraryIconBox, { backgroundColor: theme.accentSoft }]}>
                <Ionicons name="heart" size={24} color={theme.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Lagu Favorit</Text>
                <Text style={styles.artist}>{likedTracks.length} lagu</Text>
              </View>
              {likedTracks.length > 0 && (
                <TouchableOpacity
                  style={styles.cardShuffleBtn}
                  activeOpacity={0.75}
                  onPress={(e) => {
                    e.stopPropagation();
                    playFromList(likedTracks, 0, { shuffleNow: true });
                  }}
                >
                  <Ionicons name="shuffle" size={18} color={theme.accent} />
                </TouchableOpacity>
              )}
              <Ionicons
                name="chevron-forward"
                size={18}
                color={theme.textMuted}
              />
            </TouchableOpacity>

            {/* Offline Downloads Shortcut Card (consolidated inside Koleksi) */}
            <TouchableOpacity
              style={[styles.libraryCard, { marginTop: 10 }]}
              activeOpacity={0.8}
              onPress={() => navigateToTab('offline')}
            >
              <View style={[styles.libraryIconBox, { backgroundColor: theme.surfaceAlt }]}>
                <Ionicons name="cloud-download" size={23} color={theme.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Unduhan Offline</Text>
                <Text style={styles.artist}>
                  {downloadedList.length > 0
                    ? `${downloadedList.length} lagu tersimpan`
                    : 'Belum ada unduhan'}
                </Text>
              </View>
              {downloadedList.length > 0 && (
                <TouchableOpacity
                  style={styles.cardShuffleBtn}
                  activeOpacity={0.75}
                  onPress={(e) => {
                    e.stopPropagation();
                    playFromList(
                      downloadedList.map((d) => d.track),
                      0,
                      { shuffleNow: true },
                    );
                  }}
                >
                  <Ionicons name="shuffle" size={18} color={theme.accent} />
                </TouchableOpacity>
              )}
              <Ionicons
                name="chevron-forward"
                size={18}
                color={theme.textMuted}
              />
            </TouchableOpacity>

            {/* Favorite Artists Section */}
            {savedArtists.length > 0 && (
              <View style={{ marginTop: 14, marginBottom: 4 }}>
                <Text style={styles.subSectionTitle}>
                  Artis Favorit ({savedArtists.length})
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.albumScroll}
                >
                  {savedArtists.map((art) => (
                    <TouchableOpacity
                      key={art.browseId}
                      style={styles.artistCard}
                      activeOpacity={0.8}
                      onPress={() =>
                        art.browseId.startsWith('search_')
                          ? openArtistByName(art.name)
                          : openArtistById(art.browseId)
                      }
                    >
                      {art.thumbnail ? (
                        <Image
                          source={{ uri: art.thumbnail }}
                          style={styles.artistAvatar}
                        />
                      ) : (
                        <View
                          style={[
                            styles.artistAvatar,
                            styles.plCoverFallback,
                          ]}
                        >
                          <Ionicons
                            name="person"
                            size={32}
                            color={theme.accent}
                          />
                        </View>
                      )}
                      <Text
                        style={[styles.albumTitle, { textAlign: 'center' }]}
                        numberOfLines={1}
                      >
                        {dArtist(art.name)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            <Text style={[styles.subSectionTitle, { marginTop: 18 }]}>
              Playlist Pribadi ({playlists.length})
            </Text>

            {playlists.length === 0 ? (
              <Text style={styles.emptyTxt}>
                Belum ada playlist pribadi. Tekan "Buat Playlist" di atas untuk
                mulai mengelompokkan lagu favoritmu.
              </Text>
            ) : (
              playlists.map((pl) => (
                <TouchableOpacity
                  key={pl.id}
                  style={styles.libraryCard}
                  activeOpacity={0.8}
                  onPress={() => openPlaylistView(pl.id)}
                >
                  {pl.tracks[0]?.thumbnail ? (
                    <Image
                      source={{ uri: pl.tracks[0].thumbnail }}
                      style={styles.libraryThumb}
                    />
                  ) : (
                    <View
                      style={[
                        styles.libraryIconBox,
                        { backgroundColor: theme.surfaceAlt },
                      ]}
                    >
                      <Ionicons
                        name="musical-notes"
                        size={22}
                        color={theme.accent}
                      />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title} numberOfLines={1}>
                      {pl.name}
                    </Text>
                    <Text style={styles.artist}>{pl.tracks.length} lagu</Text>
                  </View>
                  {pl.tracks.length > 0 && (
                    <TouchableOpacity
                      style={styles.cardShuffleBtn}
                      activeOpacity={0.75}
                      onPress={(e) => {
                        e.stopPropagation();
                        playFromList(pl.tracks, 0, { shuffleNow: true });
                      }}
                    >
                      <Ionicons name="shuffle" size={18} color={theme.accent} />
                    </TouchableOpacity>
                  )}
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={theme.textMuted}
                  />
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
        )}
      </View>

      {/* Toast Feedback */}
      {toast ? (
        <View style={styles.toastBox} pointerEvents="none">
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
      ) : null}

      {/* Mini Player */}
      {currentTrack && !isShortsFocused ? (
        <TouchableOpacity
          style={styles.miniPlayer}
          activeOpacity={0.92}
          onPress={() => setNowPlayingOpen(true)}
        >
          <View style={styles.miniProgressTrack}>
            <View
              style={[
                styles.miniProgressFill,
                { width: `${Math.round(progressRatio * 100)}%` },
              ]}
            />
          </View>
          <View style={styles.miniRow}>
            <Image
              source={{ uri: currentTrack.thumbnail }}
              style={styles.miniThumb}
            />
            <View style={styles.meta}>
              <Text style={styles.title} numberOfLines={1}>
                {dTitle(currentTrack.title)}
              </Text>
              <Text style={styles.artist} numberOfLines={1}>
                {dArtists(currentTrack.artists)}
                {playingOffline ? ' • Offline' : ''}
              </Text>
            </View>
            {isRemoteDesktopActive ? (
              <TouchableOpacity
                style={styles.miniNextBtn}
                onPress={(e) => {
                  e.stopPropagation();
                  setConnectOpen(true);
                }}
              >
                <Ionicons name="laptop-outline" size={19} color="#10b981" />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={styles.miniPlayBtn}
              onPress={(e) => {
                e.stopPropagation();
                togglePlay();
              }}
            >
              {buffering ? (
                <ActivityIndicator size="small" color={theme.onAccent} />
              ) : (
                <Ionicons
                  name={isPlaying ? 'pause' : 'play'}
                  size={18}
                  color={theme.onAccent}
                  style={!isPlaying ? { marginLeft: 2 } : undefined}
                />
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.miniNextBtn}
              onPress={(e) => {
                e.stopPropagation();
                playNext();
              }}
            >
              <Ionicons
                name="play-skip-forward"
                size={18}
                color={theme.text}
              />
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      ) : null}

      {/* Bottom Tab Navigation (4 spacious tabs) */}
      <View style={styles.tabBar}>
        {(
          [
            {
              key: 'home',
              label: 'Beranda',
              icon: 'home',
              iconOff: 'home-outline',
            },
            {
              key: 'shorts',
              label: 'Shorts',
              icon: 'film',
              iconOff: 'film-outline',
            },
            {
              key: 'search',
              label: 'Cari',
              icon: 'search',
              iconOff: 'search-outline',
            },
            {
              key: 'library',
              label: 'Koleksi',
              icon: 'library',
              iconOff: 'library-outline',
            },
          ] as const
        ).map((item) => {
          const isActive =
            (tab === item.key || (item.key === 'library' && tab === 'offline')) &&
            !activeAlbum &&
            !activeArtist;
          return (
            <TouchableOpacity
              key={item.key}
              style={styles.tabItem}
              onPress={() => navigateToTab(item.key)}
            >
              <Ionicons
                name={isActive ? item.icon : item.iconOff}
                size={21}
                color={isActive ? theme.accent : theme.textMuted}
              />
              <Text
                style={[styles.tabLabel, isActive && styles.tabLabelActive]}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Fullscreen Now Playing Modal */}
      <Modal
        visible={nowPlayingOpen && Boolean(currentTrack)}
        animationType="slide"
        onRequestClose={() => {
          if (nowView !== 'cover') {
            setNowView('cover');
          } else {
            setNowPlayingOpen(false);
          }
        }}
      >
        {currentTrack && (
          <View style={{ flex: 1, backgroundColor: theme.bg }}>
            {nowView === 'cover' && visualMode === 'canvas' && (
              <NowPlayingCanvasBackdrop
                track={currentTrack}
                videoSource={matchedVideo.videoSource}
                isPlaying={isPlaying}
                canvasStartMs={matchedVideo.canvasStartMs}
              />
            )}
            <SafeAreaView
              style={[
                styles.modalContainer,
                nowView === 'cover' &&
                  visualMode === 'canvas' && { backgroundColor: 'transparent' },
              ]}
            >
            <View style={styles.modalHeader}>
              <TouchableOpacity
                style={styles.modalIconBtn}
                onPress={() => setNowPlayingOpen(false)}
              >
                <Ionicons name="chevron-down" size={24} color={theme.text} />
              </TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>
                {isRemoteDesktopActive && remoteDesktop
                  ? `Remote • ${remoteDesktop.name}`
                  : playingOffline
                    ? 'Memutar Offline'
                    : 'Sedang Diputar'}
              </Text>
              <TouchableOpacity
                style={styles.modalIconBtn}
                onPress={() => setActionTrack({ track: currentTrack })}
              >
                <Ionicons
                  name="ellipsis-horizontal"
                  size={22}
                  color={theme.text}
                />
              </TouchableOpacity>
            </View>

            {nowView === 'lyrics' ? (
              <ScrollView contentContainerStyle={styles.lyricsBox}>
                {lyricsLoading ? (
                  <ActivityIndicator color={theme.accent} />
                ) : lyrics ? (
                  <Text style={styles.lyricsTxt}>{lyrics}</Text>
                ) : (
                  <Text style={styles.emptyTxt}>
                    Lirik tidak tersedia untuk lagu ini.
                  </Text>
                )}
              </ScrollView>
            ) : nowView === 'queue' ? (
              <View style={styles.queueWrap}>
                <View style={styles.queueHeader}>
                  <Text style={styles.sectionTitle}>
                    Antrean{isRemoteDesktopActive ? ' Laptop' : ''} ({upcomingQueue.length})
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {upcomingQueue.length > 0 && (
                      <TouchableOpacity
                        style={styles.radioPill}
                        onPress={handleClearUpcomingQueue}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={13}
                          color={theme.textSecondary}
                        />
                        <Text style={styles.radioPillTxt}>Bersihkan</Text>
                      </TouchableOpacity>
                    )}
                    {!isRemoteDesktopActive && (
                      <TouchableOpacity
                        style={[
                          styles.radioPill,
                          playerSnap.autoRadio && styles.radioPillActive,
                        ]}
                        onPress={() => musicController.toggleAutoRadio()}
                      >
                        <Ionicons
                          name="radio-outline"
                          size={14}
                          color={
                            playerSnap.autoRadio ? theme.accent : theme.textMuted
                          }
                        />
                        <Text
                          style={[
                            styles.radioPillTxt,
                            playerSnap.autoRadio && { color: theme.accent },
                          ]}
                        >
                          Radio {playerSnap.autoRadio ? 'ON' : 'OFF'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
                  {activeQueueIndex >= 0 && activeQueue[activeQueueIndex] && (
                    <>
                      <Text
                        style={[
                          styles.artist,
                          { fontWeight: '700', marginBottom: 6, marginTop: 2 },
                        ]}
                      >
                        SEDANG DIPUTAR
                      </Text>
                      <View style={[styles.queueRow, styles.trackRowActive]}>
                        <Image
                          source={{ uri: activeQueue[activeQueueIndex].thumbnail }}
                          style={styles.queueThumb}
                        />
                        <View style={styles.meta}>
                          <Text
                            style={[styles.title, styles.titleActive]}
                            numberOfLines={1}
                          >
                            {dTitle(activeQueue[activeQueueIndex].title)}
                          </Text>
                          <Text style={styles.artist} numberOfLines={1}>
                            {dArtists(activeQueue[activeQueueIndex].artists)}
                          </Text>
                        </View>
                        <Ionicons
                          name="volume-high"
                          size={18}
                          color={theme.accent}
                        />
                      </View>
                    </>
                  )}

                  <Text
                    style={[
                      styles.artist,
                      { fontWeight: '700', marginTop: 14, marginBottom: 6 },
                    ]}
                  >
                    BERIKUTNYA ({upcomingQueue.length})
                  </Text>

                  {upcomingQueue.length === 0 ? (
                    <Text style={[styles.artist, { paddingVertical: 12 }]}>
                      Tidak ada lagu berikutnya. Auto-Radio akan memutar lagu serupa.
                    </Text>
                  ) : (
                    upcomingQueue.map((tr, offset) => {
                      const actualIdx = activeQueueIndex + 1 + offset;
                      const isSmartPick =
                        !isRemoteDesktopActive &&
                        playerSnap.smartInjectedIds.includes(tr.videoId);
                      return (
                        <TouchableOpacity
                          key={`q-${tr.videoId}-${actualIdx}`}
                          style={styles.queueRow}
                          onPress={() => handleJumpQueue(actualIdx)}
                        >
                          <Image
                            source={{ uri: tr.thumbnail }}
                            style={styles.queueThumb}
                          />
                          <View style={styles.meta}>
                            <Text style={styles.title} numberOfLines={1}>
                              {dTitle(tr.title)}
                            </Text>
                            <View style={styles.queueSubRow}>
                              <Text style={styles.artist} numberOfLines={1}>
                                {dArtists(tr.artists)}
                              </Text>
                              {isSmartPick && (
                                <View style={styles.smartPill}>
                                  <Ionicons
                                    name="sparkles"
                                    size={10}
                                    color={theme.accent}
                                  />
                                  <Text style={styles.smartPillTxt}>Smart</Text>
                                </View>
                              )}
                            </View>
                          </View>
                          <TouchableOpacity
                            style={styles.moreBtn}
                            onPress={() => handleRemoveFromQueue(actualIdx)}
                          >
                            <Ionicons
                              name="close"
                              size={18}
                              color={theme.textMuted}
                            />
                          </TouchableOpacity>
                        </TouchableOpacity>
                      );
                    })
                  )}
                  {playerSnap.radioLoading && (
                    <ActivityIndicator
                      color={theme.accent}
                      style={{ marginTop: 12 }}
                    />
                  )}
                </ScrollView>
              </View>
            ) : (
              <View style={styles.nowBody}>
                <VisualModeSwitch
                  mode={visualMode}
                  onChange={setVisualMode}
                  theme={theme}
                />
                {visualMode === 'cover' ? (
                  <Image
                    source={{ uri: currentTrack.thumbnail }}
                    style={styles.nowCover}
                  />
                ) : visualMode === 'video' ? (
                  <NowPlayingVideoStage
                    track={currentTrack}
                    videoSource={matchedVideo.videoSource}
                    loading={matchedVideo.loading}
                    hasVideo={matchedVideo.hasVideo}
                    isPlaying={isPlaying}
                    positionSec={positionSec}
                    theme={theme}
                  />
                ) : (
                  <View style={{ flex: 1 }} />
                )}
                <View style={styles.nowMetaRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.nowTitle} numberOfLines={2}>
                      {dTitle(currentTrack.title)}
                    </Text>
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => openArtistByName(currentTrack.artists[0])}
                    >
                      <Text
                        style={[styles.nowArtist, styles.clickableArtist]}
                        numberOfLines={1}
                      >
                        {dArtists(currentTrack.artists)}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={styles.ctrlBtn}
                    onPress={() => toggleLike(currentTrack)}
                  >
                    <Ionicons
                      name={
                        likedIds.has(currentTrack.videoId)
                          ? 'heart'
                          : 'heart-outline'
                      }
                      size={25}
                      color={
                        likedIds.has(currentTrack.videoId)
                          ? theme.accent
                          : theme.textSecondary
                      }
                    />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.nowFooter}>
              <SeekBar
                positionSec={positionSec}
                durationSec={durationSec}
                onSeek={(sec) => {
                  if (isRemoteDesktopActive && remoteDesktop) {
                    sendConnectMsg({
                      type: 'command',
                      fromDeviceId: mobileDeviceId,
                      targetDeviceId: remoteDesktop.deviceId,
                      command: { type: 'seek', positionSec: sec },
                    });
                    return;
                  }
                  musicController.seekTo(sec);
                }}
                theme={theme}
              />

              {/* Primary Playback Controls: Shuffle/Smart Shuffle, Prev, Play/Pause, Next, Repeat */}
              <View style={styles.nowControls}>
                <TouchableOpacity
                  style={styles.ctrlBtn}
                  onPress={async () => {
                    const mode = await musicController.toggleShuffle();
                    if (mode === 'shuffle') showToast('Shuffle aktif');
                    else if (mode === 'smart')
                      showToast('Smart Shuffle aktif ✨');
                    else showToast('Shuffle dimatikan');
                  }}
                >
                  {playerSnap.smartLoading ? (
                    <ActivityIndicator size="small" color={theme.accent} />
                  ) : (
                    <View style={styles.repeatWrap}>
                      <Ionicons
                        name="shuffle"
                        size={22}
                        color={
                          playerSnap.shuffleMode !== 'off'
                            ? theme.accent
                            : theme.textMuted
                        }
                      />
                      {playerSnap.shuffleMode === 'smart' && (
                        <View
                          style={[
                            styles.repeatOneBadge,
                            { backgroundColor: theme.accent },
                          ]}
                        >
                          <Ionicons
                            name="sparkles"
                            size={8}
                            color={theme.onAccent}
                          />
                        </View>
                      )}
                    </View>
                  )}
                </TouchableOpacity>

                <TouchableOpacity style={styles.ctrlBtn} onPress={playPrev}>
                  <Ionicons
                    name="play-skip-back"
                    size={28}
                    color={theme.text}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.bigPlayBtn}
                  onPress={togglePlay}
                >
                  {buffering ? (
                    <ActivityIndicator color={theme.onAccent} />
                  ) : (
                    <Ionicons
                      name={isPlaying ? 'pause' : 'play'}
                      size={28}
                      color={theme.onAccent}
                      style={!isPlaying ? { marginLeft: 3 } : undefined}
                    />
                  )}
                </TouchableOpacity>

                <TouchableOpacity style={styles.ctrlBtn} onPress={playNext}>
                  <Ionicons
                    name="play-skip-forward"
                    size={28}
                    color={theme.text}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.ctrlBtn}
                  onPress={() => {
                    const mode = musicController.cycleRepeatMode();
                    if (mode === 'all') showToast('Repeat semua lagu');
                    else if (mode === 'one') showToast('Repeat 1 lagu');
                    else showToast('Repeat dimatikan');
                  }}
                >
                  <View style={styles.repeatWrap}>
                    <Ionicons
                      name="repeat"
                      size={22}
                      color={
                        playerSnap.repeatMode !== 'off'
                          ? theme.accent
                          : theme.textMuted
                      }
                    />
                    {playerSnap.repeatMode === 'one' && (
                      <View
                        style={[
                          styles.repeatOneBadge,
                          { backgroundColor: theme.accent },
                        ]}
                      >
                        <Text
                          style={[
                            styles.repeatOneTxt,
                            { color: theme.onAccent },
                          ]}
                        >
                          1
                        </Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              </View>

              {/* Secondary Now Playing Bar: Lyrics, Queue, Sleep Timer, Download */}
              <View style={styles.nowBottomActions}>
                <TouchableOpacity
                  style={styles.bottomActionPill}
                  onPress={() =>
                    setNowView((v) => (v === 'lyrics' ? 'cover' : 'lyrics'))
                  }
                >
                  <Ionicons
                    name="document-text-outline"
                    size={18}
                    color={
                      nowView === 'lyrics' ? theme.accent : theme.textSecondary
                    }
                  />
                  <Text
                    style={[
                      styles.bottomActionTxt,
                      nowView === 'lyrics' && { color: theme.accent },
                    ]}
                  >
                    Lirik
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.bottomActionPill}
                  onPress={() =>
                    setNowView((v) => (v === 'queue' ? 'cover' : 'queue'))
                  }
                >
                  <Ionicons
                    name="list-outline"
                    size={19}
                    color={
                      nowView === 'queue' ? theme.accent : theme.textSecondary
                    }
                  />
                  <Text
                    style={[
                      styles.bottomActionTxt,
                      nowView === 'queue' && { color: theme.accent },
                    ]}
                  >
                    Antrean
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.bottomActionPill}
                  onPress={() => openEqualizerModal()}
                >
                  <Ionicons
                    name="options-outline"
                    size={18}
                    color={
                      (isRemoteDesktopActive
                        ? remoteEq?.preset && remoteEq.preset !== 'Flat'
                        : localEq.enabled && localEq.preset !== 'Flat')
                        ? theme.accent
                        : theme.textSecondary
                    }
                  />
                  <Text
                    style={[
                      styles.bottomActionTxt,
                      (isRemoteDesktopActive
                        ? remoteEq?.preset && remoteEq.preset !== 'Flat'
                        : localEq.enabled && localEq.preset !== 'Flat') && {
                        color: theme.accent,
                      },
                    ]}
                  >
                    EQ
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.bottomActionPill}
                  onPress={() => downloadTrack(currentTrack)}
                >
                  {downloadProgress[currentTrack.videoId] !== undefined ? (
                    <Text style={styles.dlProgressTxt}>
                      {Math.round(downloadProgress[currentTrack.videoId] * 100)}%
                    </Text>
                  ) : (
                    <>
                      <Ionicons
                        name={
                          downloads[currentTrack.videoId]
                            ? 'checkmark-circle'
                            : 'download-outline'
                        }
                        size={18}
                        color={
                          downloads[currentTrack.videoId]
                            ? theme.accent
                            : theme.textSecondary
                        }
                      />
                      <Text
                        style={[
                          styles.bottomActionTxt,
                          downloads[currentTrack.videoId] && {
                            color: theme.accent,
                          },
                        ]}
                      >
                        {downloads[currentTrack.videoId] ? 'Offline' : 'Unduh'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {toast ? (
              <View style={styles.toastBox} pointerEvents="none">
                <Text style={styles.toastTxt}>{toast}</Text>
              </View>
            ) : null}
            </SafeAreaView>
          </View>
        )}
      </Modal>

      {/* Rename Playlist Modal */}
      <Modal
        visible={Boolean(renameTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameTarget(null)}
      >
        <View style={styles.renameBackdrop}>
          <View style={styles.renameCard}>
            <Text style={styles.renameTitle}>Ganti Nama Playlist</Text>
            <TextInput
              style={styles.renameInput}
              value={renameTarget?.name ?? ''}
              onChangeText={(txt) =>
                setRenameTarget((prev) => (prev ? { ...prev, name: txt } : null))
              }
              placeholder="Nama playlist baru..."
              placeholderTextColor={theme.textMuted}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => {
                if (renameTarget) {
                  renamePlaylist(renameTarget.id, renameTarget.name);
                }
              }}
            />
            <View style={styles.renameBtnRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => setRenameTarget(null)}
              >
                <Text style={styles.secondaryBtnTxt}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => {
                  if (renameTarget) {
                    renamePlaylist(renameTarget.id, renameTarget.name);
                  }
                }}
              >
                <Text style={styles.primaryBtnTxt}>Simpan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modals & Action Sheets */}
      <TrackActionSheet
        track={actionTrack?.track ?? null}
        theme={theme}
        isLiked={
          actionTrack ? likedIds.has(actionTrack.track.videoId) : false
        }
        isDownloaded={
          actionTrack ? Boolean(downloads[actionTrack.track.videoId]) : false
        }
        canRemoveFromPlaylist={Boolean(actionTrack?.playlistId)}
        onClose={() => setActionTrack(null)}
        onPlayNext={(tr) => handlePlayNextInQueue(tr)}
        onAddToQueue={(tr) => handleAddToQueue(tr)}
        onAddToPlaylist={(tr) =>
          setPlaylistModalState({ visible: true, track: tr })
        }
        onToggleLike={toggleLike}
        onDownload={(tr) => downloadTrack(tr)}
        onViewArtist={(artistName) => openArtistByName(artistName)}
        sleepBadge={sleepBadge || undefined}
        onOpenSleepTimer={() => setSleepModalOpen(true)}
        onRemoveFromPlaylist={(tr) => {
          if (actionTrack?.playlistId) {
            removeTrackFromPlaylist(actionTrack.playlistId, tr.videoId);
          }
        }}
      />

      <PlaylistModal
        visible={playlistModalState.visible}
        theme={theme}
        playlists={playlists}
        trackToAdd={playlistModalState.track}
        onClose={() => setPlaylistModalState({ visible: false, track: null })}
        onCreatePlaylist={createPlaylist}
        onSelectPlaylist={addTrackToPlaylist}
      />

      <SleepTimerModal
        visible={sleepModalOpen}
        theme={theme}
        mode={playerSnap.sleepTimerMode}
        endsAt={playerSnap.sleepTimerEndsAt}
        onClose={() => setSleepModalOpen(false)}
        onSelectMinutes={(mins) => {
          musicController.setSleepTimerMinutes(mins);
          showToast(`Sleep timer aktif: ${mins} menit`);
        }}
        onSelectEndOfTrack={() => {
          musicController.setSleepTimerEndOfTrack();
          showToast('Musik berhenti setelah lagu ini');
        }}
        onCancel={() => {
          musicController.cancelSleepTimer();
          showToast('Sleep timer dimatikan');
        }}
      />

      <SettingsModal
        visible={settingsOpen}
        currentTheme={theme}
        textMode={textMode}
        autoRadio={playerSnap.autoRadio}
        offlineCount={downloadedList.length}
        offlineSizeText={
          formatBytes(
            downloadedList.reduce((acc, d) => acc + (d.sizeBytes || 0), 0),
          ) || '0 MB'
        }
        onClose={() => setSettingsOpen(false)}
        onSelectTheme={selectTheme}
        onSelectTextMode={selectTextMode}
        onClearTranslationCache={() => {
          textLocalizer.clearCache().catch(() => {});
          showToast('Cache terjemahan dibersihkan');
        }}
        onToggleAutoRadio={() => musicController.toggleAutoRadio()}
        onClearSearchHistory={() => {
          clearSearchHistory();
          showToast('Riwayat pencarian dihapus');
        }}
      />

      <OfflinePlaylistModal
        visible={offlinePlaylistOpen}
        theme={theme}
        tracks={downloadedList.map((d) => d.track)}
        onClose={() => setOfflinePlaylistOpen(false)}
        onCreatePlaylist={createPlaylistWithTracks}
      />

      <AiAssistantModal
        visible={aiModalOpen}
        theme={theme}
        api={api}
        playlists={playlists}
        onClose={() => setAiModalOpen(false)}
        onCreatePlaylistWithTracks={createPlaylistWithTracks}
        onAddTracksToPlaylist={addTracksToPlaylist}
        onPlayTracksNow={(tracks) => {
          if (tracks.length > 0) {
            playFromList(tracks, 0);
            showToast(`Memutar ${tracks.length} lagu dari Sonata AI`);
          }
        }}
        onAddTracksToQueue={addTracksToQueue}
      />

      <ConnectModal
        visible={connectOpen}
        theme={theme}
        pairing={connectPairing}
        connected={connectOnline}
        deviceId={mobileDeviceId}
        devices={connectDevices}
        activePlayerId={activePlayerId}
        remotePlayback={remotePlayback}
        lastSyncedAt={lastSyncedAt}
        eqAvailable={Boolean(remoteEq?.available)}
        eqPreset={remoteEq?.preset}
        onOpenEqualizer={() => openEqualizerModal('remote')}
        onClose={() => setConnectOpen(false)}
        onSavePairing={(info) => {
          setConnectPairing(info);
          persistConnectPairing(info).catch(() => {});
          showToast('Menyambungkan ke Sonata Desktop...');
        }}
        onClearPairing={() => {
          setConnectPairing(null);
          persistConnectPairing(null).catch(() => {});
          showToast('Pairing diputuskan');
        }}
        onSendCommand={(cmd: RemoteCommand, targetDeviceId?: string) => {
          sendConnectMsg({
            type: 'command',
            fromDeviceId: mobileDeviceId,
            targetDeviceId,
            command: cmd,
          });
        }}
        onHandoffTo={(targetDeviceId) => {
          if (targetDeviceId === mobileDeviceId) {
            // Switch output to Mobile (always update active player even if Desktop has no track)
            const desktopDev = connectDevices.find(
              (d) => d.platform === 'desktop',
            );
            if (desktopDev) {
              sendConnectMsg({
                type: 'command',
                fromDeviceId: mobileDeviceId,
                targetDeviceId: desktopDev.deviceId,
                command: { type: 'pause' },
              });
            }
            setRemoteNotificationHandlers(null);
            wasRemoteNotifRef.current = false;
            lastRemoteNotifKeyRef.current = '';
            setActivePlayerId(mobileDeviceId);
            sendConnectMsg({
              type: 'set_active_player',
              deviceId: mobileDeviceId,
            });

            if (
              remotePlayback &&
              remotePlayback.queue.length > 0 &&
              remotePlayback.currentIndex >= 0
            ) {
              const idx = Math.min(
                remotePlayback.currentIndex,
                remotePlayback.queue.length - 1,
              );
              TrackPlayer.setVolume(1)
                .catch(() => {})
                .finally(() => {
                  musicController
                    .playFromList(remotePlayback.queue, idx)
                    .then(() => {
                      TrackPlayer.setVolume(1).catch(() => {});
                      if (remotePlayback.positionSec > 1) {
                        musicController
                          .seekTo(remotePlayback.positionSec)
                          .catch(() => {});
                      }
                    })
                    .catch(() => {});
                });
            } else {
              TrackPlayer.setVolume(1).catch(() => {});
            }
            showToast('Suara dipindahkan ke HP');
          } else {
            // Switch output to Desktop
            if (isPlaying) {
              musicController.togglePlay().catch(() => {});
            }
            setActivePlayerId(targetDeviceId);
            sendConnectMsg({
              type: 'set_active_player',
              deviceId: targetDeviceId,
            });
            if (playerSnap.queue.length > 0 && playerSnap.currentIndex >= 0) {
              const snap: PlaybackSnapshot = {
                queue: playerSnap.queue.slice(0, 80),
                currentIndex: playerSnap.currentIndex,
                positionSec,
                durationSec,
                isPlaying: true,
                volume: remotePlayback?.volume ?? 0.85,
                shuffleMode: playerSnap.shuffleMode,
                repeatMode: playerSnap.repeatMode,
                queueContext: 'Sonata Android',
                updatedAt: Date.now(),
              };
              sendConnectMsg({
                type: 'command',
                fromDeviceId: mobileDeviceId,
                targetDeviceId,
                command: { type: 'handoff', targetDeviceId, snapshot: snap },
              });
            }
            showToast('Suara dipindahkan ke Laptop');
          }
        }}
        onSyncNow={() => {
          sendConnectMsg({
            type: 'library_sync',
            fromDeviceId: mobileDeviceId,
            library: buildMobileLibrary(),
            replyExpected: true,
          });
          showToast('Menyinkronkan akun...');
        }}
      />

      <EqualizerModal
        visible={eqModalOpen}
        theme={theme}
        target={eqTarget}
        onChangeTarget={setEqTarget}
        remoteAvailable={Boolean(connectOnline && remoteEq?.available)}
        connected={connectOnline}
        eqState={eqTarget === 'remote' ? remoteEq : localEq}
        localEnabled={localEq.enabled}
        localEngine={localEq.engine}
        onToggleLocalEnabled={handleToggleLocalEqEnabled}
        onOpenSystemEq={async () => {
          const opened = await openAndroidSystemEqualizer();
          if (!opened) {
            showToast('Panel EQ sistem tidak tersedia di perangkat ini');
          }
        }}
        onClose={() => setEqModalOpen(false)}
        onSetBand={
          eqTarget === 'remote' ? sendEqSetBand : handleLocalEqSetBand
        }
        onSelectPreset={
          eqTarget === 'remote' ? sendEqPreset : handleLocalEqSelectPreset
        }
        onApply={sendEqApply}
        onRefresh={sendEqRefresh}
      />
    </SafeAreaView>
  );
}

function createStyles(t: SonataTheme) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: t.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: ANDROID_TOP_INSET + 12,
      paddingBottom: 12,
      backgroundColor: t.headerBg,
      borderBottomWidth: 1,
      borderBottomColor: t.border,
    },
    brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    brandLogo: {
      width: 32,
      height: 32,
    },
    brandBadge: {
      width: 32,
      height: 32,
      borderRadius: 10,
      backgroundColor: t.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    brand: {
      color: t.text,
      fontSize: 21,
      fontWeight: '800',
      letterSpacing: -0.4,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    headerIconBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: t.dangerBg,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    errorTxt: { color: t.dangerText, fontSize: 12, flex: 1, marginRight: 8 },
    body: { flex: 1 },
    scrollContent: { padding: 14, paddingBottom: 32 },
    section: { marginBottom: 22 },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    sectionTitle: {
      color: t.text,
      fontSize: 17,
      fontWeight: '800',
      marginBottom: 10,
    },
    subSectionTitle: {
      color: t.textSecondary,
      fontSize: 14,
      fontWeight: '700',
      marginBottom: 10,
    },
    linkTxt: {
      color: t.accent,
      fontSize: 12,
      fontWeight: '600',
    },
    helperTxt: { color: t.textMuted, fontSize: 12, marginTop: -6 },
    emptyTxt: {
      color: t.textMuted,
      textAlign: 'center',
      marginTop: 28,
      lineHeight: 20,
      paddingHorizontal: 16,
    },
    albumScroll: { gap: 12, paddingRight: 10 },
    recentCard: { width: 122 },
    recentThumb: {
      width: 122,
      height: 122,
      borderRadius: 12,
      backgroundColor: t.surfaceAlt,
      marginBottom: 6,
    },
    albumCard: { width: 136 },
    albumThumb: {
      width: 136,
      height: 136,
      borderRadius: 12,
      backgroundColor: t.surfaceAlt,
      marginBottom: 6,
    },
    artistCard: {
      width: 108,
      alignItems: 'center',
    },
    artistAvatar: {
      width: 96,
      height: 96,
      borderRadius: 48,
      backgroundColor: t.surfaceAlt,
      marginBottom: 6,
    },
    artistHeroAvatar: {
      width: 156,
      height: 156,
      borderRadius: 78,
      backgroundColor: t.surfaceAlt,
      marginBottom: 12,
    },
    clickableArtist: {
      textDecorationLine: 'underline',
    },
    albumTitle: { color: t.text, fontSize: 13, fontWeight: '700' },
    albumArtist: { color: t.textMuted, fontSize: 11, marginTop: 2 },
    trackRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 8,
      paddingHorizontal: 8,
      borderRadius: 10,
      gap: 10,
    },
    trackRowActive: { backgroundColor: t.surfaceHighlight },
    thumb: {
      width: 48,
      height: 48,
      borderRadius: 8,
      backgroundColor: t.surfaceAlt,
    },
    meta: { flex: 1 },
    title: { color: t.text, fontSize: 14, fontWeight: '600' },
    titleActive: { color: t.accent },
    artist: { color: t.textMuted, fontSize: 12, marginTop: 2 },
    iconActionBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    moreBtn: {
      width: 28,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dlProgressTxt: { color: t.accent, fontSize: 11, fontWeight: '700' },
    sizeHint: {
      color: t.textMuted,
      fontSize: 11,
      marginLeft: 66,
      marginTop: -4,
      marginBottom: 6,
    },
    searchRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
    searchBox: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.surface,
      borderRadius: 12,
      paddingHorizontal: 12,
      borderWidth: 1,
      borderColor: t.border,
    },
    searchInput: {
      flex: 1,
      color: t.text,
      paddingVertical: 11,
      fontSize: 14,
    },
    searchBtn: {
      backgroundColor: t.accent,
      paddingHorizontal: 18,
      borderRadius: 12,
      justifyContent: 'center',
    },
    searchBtnTxt: { color: t.onAccent, fontWeight: '700' },
    chipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    historyChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: t.surface,
      borderColor: t.border,
      borderWidth: 1,
      borderRadius: 99,
      paddingLeft: 12,
      paddingRight: 9,
      paddingVertical: 7,
    },
    historyChipMain: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    historyChipTxt: {
      color: t.textSecondary,
      fontSize: 13,
    },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 12,
    },
    backBtnTxt: { color: t.accent, fontSize: 14, fontWeight: '700' },
    albumHero: { alignItems: 'center', marginBottom: 18 },
    albumHeroCover: {
      width: 184,
      height: 184,
      borderRadius: 16,
      backgroundColor: t.surfaceAlt,
      marginBottom: 12,
    },
    plCoverFallback: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    albumHeroTitle: {
      color: t.text,
      fontSize: 20,
      fontWeight: '800',
      textAlign: 'center',
    },
    albumHeroSub: {
      color: t.textMuted,
      fontSize: 13,
      marginTop: 4,
      textAlign: 'center',
    },
    heroBtnRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 14,
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: t.accent,
      paddingHorizontal: 20,
      paddingVertical: 10,
      borderRadius: 99,
    },
    primaryBtnTxt: { color: t.onAccent, fontWeight: '700', fontSize: 13 },
    secondaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 99,
    },
    secondaryBtnTxt: { color: t.text, fontWeight: '700', fontSize: 13 },
    smallAccentBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: t.accent,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 99,
    },
    smallAccentBtnTxt: { color: t.onAccent, fontSize: 12, fontWeight: '700' },
    libraryCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 14,
      padding: 12,
      marginBottom: 10,
    },
    libraryIconBox: {
      width: 50,
      height: 50,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    libraryThumb: {
      width: 50,
      height: 50,
      borderRadius: 12,
      backgroundColor: t.surfaceAlt,
    },
    cardShuffleBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: t.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filterBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      height: 40,
      marginBottom: 8,
    },
    filterInput: {
      flex: 1,
      color: t.text,
      fontSize: 13,
      paddingVertical: 0,
    },
    renameBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'center',
      padding: 24,
    },
    renameCard: {
      backgroundColor: t.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: t.border,
      padding: 18,
    },
    renameTitle: {
      color: t.text,
      fontSize: 16,
      fontWeight: '700',
      marginBottom: 12,
    },
    renameInput: {
      backgroundColor: t.bg,
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: t.text,
      fontSize: 14,
      marginBottom: 16,
    },
    renameBtnRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
    },
    toastBox: {
      position: 'absolute',
      bottom: 130,
      alignSelf: 'center',
      backgroundColor: t.surfaceAlt,
      borderWidth: 1,
      borderColor: t.accentBorder,
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: 99,
    },
    toastTxt: {
      color: t.text,
      fontSize: 13,
      fontWeight: '600',
    },
    remoteBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: '#10b981',
      paddingVertical: 5,
      paddingHorizontal: 12,
    },
    remoteVolRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 6,
      marginBottom: 4,
    },
    remoteVolBtn: {
      padding: 4,
    },
    remoteVolTrack: {
      flex: 1,
      height: 5,
      borderRadius: 3,
      backgroundColor: t.surfaceAlt,
      overflow: 'hidden',
    },
    remoteVolFill: {
      height: '100%',
      backgroundColor: t.accent,
      borderRadius: 3,
    },
    remoteVolPct: {
      color: t.textMuted,
      fontSize: 11,
      fontWeight: '600',
      minWidth: 32,
      textAlign: 'right',
    },
    remoteBannerTxt: {
      color: '#041208',
      fontSize: 11.5,
      fontWeight: '700',
    },
    miniPlayer: {
      backgroundColor: t.surface,
      borderTopWidth: 1,
      borderTopColor: t.border,
    },
    miniProgressTrack: { height: 2.5, backgroundColor: t.surfaceAlt },
    miniProgressFill: { height: '100%', backgroundColor: t.accent },
    miniRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 9,
      gap: 10,
    },
    miniThumb: { width: 42, height: 42, borderRadius: 8 },
    miniPlayBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: t.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    miniNextBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tabBar: {
      flexDirection: 'row',
      backgroundColor: t.headerBg,
      borderTopWidth: 1,
      borderTopColor: t.border,
      paddingTop: 8,
      paddingBottom: Platform.OS === 'android' ? 16 : 20,
    },
    tabItem: { flex: 1, alignItems: 'center', gap: 4 },
    tabLabel: { color: t.textMuted, fontSize: 11, fontWeight: '600' },
    tabLabelActive: { color: t.accent },
    modalContainer: { flex: 1, backgroundColor: t.bg },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: ANDROID_TOP_INSET + 12,
      paddingBottom: 10,
    },
    modalIconBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modalHeaderTitle: {
      color: t.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    nowBody: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 26,
    },
    nowCover: {
      width: 280,
      height: 280,
      borderRadius: 20,
      backgroundColor: t.surfaceAlt,
      marginBottom: 24,
    },
    nowMetaRow: {
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    nowTitle: {
      color: t.text,
      fontSize: 21,
      fontWeight: '800',
    },
    nowArtist: { color: t.textMuted, fontSize: 14, marginTop: 4 },
    lyricsBox: { padding: 24, paddingBottom: 40 },
    lyricsTxt: { color: t.text, fontSize: 16, lineHeight: 28 },
    queueWrap: {
      flex: 1,
      paddingHorizontal: 16,
      paddingTop: 6,
    },
    queueHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    radioPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 99,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
    },
    radioPillActive: {
      backgroundColor: t.accentSoft,
      borderColor: t.accentBorder,
    },
    radioPillTxt: {
      color: t.textMuted,
      fontSize: 11,
      fontWeight: '700',
    },
    queueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 8,
      paddingHorizontal: 8,
      borderRadius: 10,
      gap: 10,
    },
    queueThumb: {
      width: 42,
      height: 42,
      borderRadius: 7,
      backgroundColor: t.surfaceAlt,
    },
    queueSubRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 2,
    },
    smartPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: t.accentSoft,
      paddingHorizontal: 6,
      paddingVertical: 1.5,
      borderRadius: 99,
    },
    smartPillTxt: {
      color: t.accent,
      fontSize: 10,
      fontWeight: '700',
    },
    nowFooter: {
      paddingHorizontal: 24,
      paddingBottom: Platform.OS === 'android' ? 24 : 30,
    },
    nowControls: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 12,
    },
    ctrlBtn: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bigPlayBtn: {
      width: 66,
      height: 66,
      borderRadius: 33,
      backgroundColor: t.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    repeatWrap: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    repeatOneBadge: {
      position: 'absolute',
      top: -4,
      right: -6,
      width: 14,
      height: 14,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
    },
    repeatOneTxt: {
      fontSize: 9,
      fontWeight: '900',
    },
    nowBottomActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 18,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: t.border,
    },
    bottomActionPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 10,
    },
    bottomActionTxt: {
      color: t.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
  });
}
