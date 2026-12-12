import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  MusicApiClient,
  formatArtists,
  formatSeconds,
  type AlbumDetail,
  type AlbumSummary,
  type Track,
} from '@music-app/shared';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  Home,
  Library,
  ListMusic,
  Mic2,
  PanelRight,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

const API_BASE_URL =
  import.meta.env.VITE_API_URL?.trim() || 'http://localhost:8787';

const LIKED_KEY = 'sonata_liked_tracks_v1';
const SAVED_ALBUMS_KEY = 'sonata_saved_albums_v1';
const RECENT_TRACKS_KEY = 'sonata_recent_tracks_v1';
const PLAY_STATS_KEY = 'sonata_play_stats_v1';

interface PlayStat {
  track: Track;
  count: number;
  lastPlayed: number;
}

type MainView =
  | { type: 'home' }
  | { type: 'search'; query: string }
  | { type: 'album'; browseId: string }
  | { type: 'liked' };

type FilterTab = 'all' | 'songs' | 'albums';
type RightMode = 'now' | 'lyrics' | 'queue';
type RepeatMode = 'off' | 'all' | 'one';

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function App() {
  const api = useMemo(() => new MusicApiClient(API_BASE_URL), []);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Navigation history stack (for < and > buttons like Spotify)
  const [history, setHistory] = useState<MainView[]>([{ type: 'home' }]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const currentView = history[historyIdx];

  const [libExpanded, setLibExpanded] = useState(false);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightMode, setRightMode] = useState<RightMode>('now');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');

  const [query, setQuery] = useState('');
  const [recommendedTracks, setRecommendedTracks] = useState<Track[]>([]);
  const [homeAlbums, setHomeAlbums] = useState<AlbumSummary[]>([]);
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [searchAlbums, setSearchAlbums] = useState<AlbumSummary[]>([]);
  const [activeAlbum, setActiveAlbum] = useState<AlbumDetail | null>(null);

  const [likedTracks, setLikedTracks] = useState<Track[]>(() =>
    loadStored<Track[]>(LIKED_KEY, []),
  );
  const [savedAlbums, setSavedAlbums] = useState<AlbumSummary[]>(() =>
    loadStored<AlbumSummary[]>(SAVED_ALBUMS_KEY, []),
  );
  const [recentTracks, setRecentTracks] = useState<Track[]>(() =>
    loadStored<Track[]>(RECENT_TRACKS_KEY, []),
  );
  const [playStats, setPlayStats] = useState<Record<string, PlayStat>>(() =>
    loadStored<Record<string, PlayStat>>(PLAY_STATS_KEY, {}),
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Playback state
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueContext, setQueueContext] = useState('Sonata');
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');

  const [lyrics, setLyrics] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  const currentTrack = currentIndex >= 0 ? queue[currentIndex] ?? null : null;
  const nextTrack =
    queue.length > 0 && currentIndex >= 0
      ? queue[(currentIndex + 1) % queue.length]
      : null;

  const likedIds = useMemo(
    () => new Set(likedTracks.map((t) => t.videoId)),
    [likedTracks],
  );
  const savedAlbumIds = useMemo(
    () => new Set(savedAlbums.map((a) => a.browseId)),
    [savedAlbums],
  );

  function navigate(view: MainView) {
    setHistory((prev) => [...prev.slice(0, historyIdx + 1), view]);
    setHistoryIdx((idx) => idx + 1);
  }

  function goBack() {
    if (historyIdx > 0) setHistoryIdx((i) => i - 1);
  }

  function goForward() {
    if (historyIdx < history.length - 1) setHistoryIdx((i) => i + 1);
  }

  // Persist local library
  useEffect(() => {
    localStorage.setItem(LIKED_KEY, JSON.stringify(likedTracks));
  }, [likedTracks]);

  useEffect(() => {
    localStorage.setItem(SAVED_ALBUMS_KEY, JSON.stringify(savedAlbums));
  }, [savedAlbums]);

  useEffect(() => {
    localStorage.setItem(RECENT_TRACKS_KEY, JSON.stringify(recentTracks));
  }, [recentTracks]);

  useEffect(() => {
    localStorage.setItem(PLAY_STATS_KEY, JSON.stringify(playStats));
  }, [playStats]);

  // Compute top seed tracks & artists based on play count, liked, and recent history
  const tasteProfile = useMemo(() => {
    const ranked = Object.values(playStats).sort(
      (a, b) => b.count - a.count || b.lastPlayed - a.lastPlayed,
    );
    const seedTracks: Track[] = [];
    const seen = new Set<string>();

    for (const entry of ranked) {
      if (seen.has(entry.track.videoId)) continue;
      seen.add(entry.track.videoId);
      seedTracks.push(entry.track);
      if (seedTracks.length >= 3) break;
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

    return {
      seedKey: seedIds.join(','),
      seedIds,
      topArtists,
    };
  }, [playStats, likedTracks, recentTracks]);

  // Load personalized Recommended Stations + diverse Albums from multiple related artists
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .getRecommendations(tasteProfile.seedIds, 18)
      .then(async (recRes) => {
        if (cancelled) return;
        setRecommendedTracks(recRes.tracks);

        // Build a diverse list of up to 4 distinct artists from taste + radio recommendations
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

        // Interleave & cap at max 2 albums per artist so one artist never dominates
        const merged: AlbumSummary[] = [];
        const seenAlbumIds = new Set<string>();
        const artistCounts = new Map<string, number>();

        const maxLen = Math.max(
          ...albumBatches.map((b) => b.albums.length),
          0,
        );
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
        if (!cancelled) setError(`Backend tidak terjangkau di ${API_BASE_URL}.`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [api, tasteProfile.seedKey]);

  // Load Album detail whenever view changes to album
  useEffect(() => {
    if (currentView.type !== 'album') return;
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
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat album');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [api, currentView]);

  // Sync audio playback
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;

    audio.src = api.getAudioUrl(currentTrack.videoId);
    audio.load();
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));

    setRecentTracks((prev) =>
      [currentTrack, ...prev.filter((t) => t.videoId !== currentTrack.videoId)].slice(
        0,
        16,
      ),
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
  }, [api, currentTrack?.videoId]);

  // Sync volume
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = muted ? 0 : volume;
  }, [volume, muted]);

  // Load lyrics when track changes
  useEffect(() => {
    if (!currentTrack) {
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
  }, [api, currentTrack?.videoId]);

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
      if (typing) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      navigate({ type: 'home' });
      return;
    }

    navigate({ type: 'search', query: trimmed });
    setFilterTab('all');
    setLoading(true);
    setError(null);

    try {
      const [songsRes, albumsRes] = await Promise.all([
        api.searchSongs(trimmed, 25),
        api.searchAlbums(trimmed, 12),
      ]);
      setSearchTracks(songsRes.tracks);
      setSearchAlbums(albumsRes.albums);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencari di Sonata');
    } finally {
      setLoading(false);
    }
  }

  function playList(list: Track[], index: number, contextName: string) {
    if (index < 0 || index >= list.length) return;
    const chosen = list[index];
    if (currentTrack?.videoId === chosen.videoId && audioRef.current) {
      togglePlay();
      return;
    }
    setQueue(list);
    setQueueContext(contextName);
    setCurrentIndex(index);
  }

  async function playAlbumDirect(album: AlbumSummary) {
    try {
      const detail = await api.getAlbum(album.browseId);
      if (detail.tracks.length > 0) {
        playList(detail.tracks, 0, detail.title);
      }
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

  function playNext() {
    if (queue.length === 0) return;
    if (repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }
    if (shuffle && queue.length > 1) {
      let nextIdx = currentIndex;
      while (nextIdx === currentIndex) {
        nextIdx = Math.floor(Math.random() * queue.length);
      }
      setCurrentIndex(nextIdx);
      return;
    }
    const nextIdx = currentIndex + 1;
    if (nextIdx >= queue.length) {
      if (repeatMode === 'all') setCurrentIndex(0);
      else setIsPlaying(false);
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

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPct = (muted ? 0 : volume) * 100;

  // Quick-access 2x4 cards on Home (deduplicated by cover/album so no duplicate spam)
  const quickCards = useMemo(() => {
    const seenVisuals = new Set<string>();
    const items: Array<{
      id: string;
      title: string;
      thumbnail?: string;
      isLiked?: boolean;
      onOpen: () => void;
      onPlay: () => void;
    }> = [
      {
        id: 'liked',
        title: 'Favorit',
        isLiked: true,
        onOpen: () => navigate({ type: 'liked' }),
        onPlay: () => {
          if (likedTracks.length > 0) playList(likedTracks, 0, 'Favorit');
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
        title: alb.title,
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
        title: tr.title,
        thumbnail: tr.thumbnail,
        onOpen: () => playList([tr, ...recommendedTracks.filter((c) => c.videoId !== tr.videoId)], 0, tr.title),
        onPlay: () => playList([tr, ...recommendedTracks.filter((c) => c.videoId !== tr.videoId)], 0, tr.title),
      });
    }

    return items.slice(0, 8);
  }, [likedTracks, savedAlbums, homeAlbums, recentTracks, recommendedTracks]);

  const workspaceClasses = [
    'workspace-grid',
    libExpanded ? 'lib-expanded' : '',
    !rightOpen ? 'right-closed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="sonata-app">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={playNext}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />

      {/* ===== Top Global Bar ===== */}
      <header className="global-topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="sonata-logo"
            onClick={() => navigate({ type: 'home' })}
          >
            <span className="sonata-logo-mark">
              <Disc3 size={18} />
            </span>
            <span className="sonata-logo-text">Sonata</span>
          </button>

          <button
            type="button"
            className="nav-circle-btn"
            onClick={goBack}
            disabled={historyIdx === 0}
            aria-label="Kembali"
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            className="nav-circle-btn"
            onClick={goForward}
            disabled={historyIdx >= history.length - 1}
            aria-label="Maju"
          >
            <ChevronRight size={20} />
          </button>
        </div>

        <div className="topbar-center">
          <button
            type="button"
            className={`home-circle-btn ${currentView.type === 'home' ? 'active' : ''}`}
            onClick={() => navigate({ type: 'home' })}
            title="Beranda"
            aria-label="Beranda"
          >
            <Home size={20} />
          </button>

          <form className="global-search" onSubmit={handleSearch}>
            <Search size={18} color="#b3b3b3" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Cari lagu, album, atau artis di Sonata..."
              value={query}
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
        </div>

        <div className="topbar-right">
          <div className="avatar-badge" title="Sonata Personal">
            SONATA
          </div>
        </div>
      </header>

      {/* ===== 3-Pane Workspace ===== */}
      <div className={workspaceClasses}>
        {/* Left Library Rail */}
        <aside className="pane left-pane">
          <div className="lib-header">
            <button
              type="button"
              className="lib-toggle"
              onClick={() => setLibExpanded((v) => !v)}
              title="Your Library"
            >
              <Library size={22} />
              {libExpanded && <span>Koleksi</span>}
            </button>
          </div>

          <div className="lib-list">
            {/* Liked Songs */}
            <button
              type="button"
              className={`lib-item ${currentView.type === 'liked' ? 'active' : ''}`}
              onClick={() => navigate({ type: 'liked' })}
              title="Favorit"
            >
              <div className="lib-thumb liked-grad">
                <Heart size={20} fill="#ffffff" />
              </div>
              {libExpanded && (
                <div className="lib-meta">
                  <div className="lib-title">Favorit</div>
                  <div className="lib-sub">Koleksi • {likedTracks.length} lagu</div>
                </div>
              )}
            </button>

            {/* Saved Albums */}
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
                title={alb.title}
              >
                <img className="lib-thumb" src={alb.thumbnail} alt={alb.title} />
                {libExpanded && (
                  <div className="lib-meta">
                    <div className="lib-title">{alb.title}</div>
                    <div className="lib-sub">Album • {formatArtists(alb.artists)}</div>
                  </div>
                )}
              </button>
            ))}
          </div>
        </aside>

        {/* Center Main Canvas */}
        <main className="pane main-pane">
          <div className="main-inner">
            {error && <div className="error-banner">{error}</div>}

            {/* ===== HOME VIEW ===== */}
            {currentView.type === 'home' && (
              <>
                <div className="filter-bar">
                  {(['all', 'songs', 'albums'] as FilterTab[]).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={`filter-chip ${filterTab === tab ? 'active' : ''}`}
                      onClick={() => setFilterTab(tab)}
                    >
                      {tab === 'all' ? 'All' : tab === 'songs' ? 'Songs' : 'Albums'}
                    </button>
                  ))}
                </div>

                {/* Quick Access 2x4 Grid */}
                <div className="quick-grid">
                  {quickCards.map((card) => (
                    <div
                      key={card.id}
                      role="button"
                      tabIndex={0}
                      className="quick-card"
                      onClick={card.onOpen}
                      onKeyDown={(e) => e.key === 'Enter' && card.onOpen()}
                    >
                      {card.isLiked ? (
                        <div className="quick-thumb liked-grad">
                          <Heart size={22} fill="#ffffff" />
                        </div>
                      ) : (
                        <img
                          className="quick-thumb"
                          src={card.thumbnail}
                          alt={card.title}
                        />
                      )}
                      <span className="quick-title">{card.title}</span>
                      <span
                        className="quick-play"
                        onClick={(e) => {
                          e.stopPropagation();
                          card.onPlay();
                        }}
                      >
                        <Play size={16} fill="#fff" style={{ marginLeft: 2 }} />
                      </span>
                    </div>
                  ))}
                </div>

                {/* Albums Shelf */}
                {(filterTab === 'all' || filterTab === 'albums') &&
                  homeAlbums.length > 0 && (
                    <section className="shelf">
                      <div className="shelf-head">
                        <h2 className="shelf-title">Pilihan Album</h2>
                      </div>
                      <div className="shelf-row">
                        {homeAlbums.slice(0, 7).map((alb) => (
                          <div
                            key={alb.browseId}
                            role="button"
                            tabIndex={0}
                            className="media-card"
                            onClick={() =>
                              navigate({ type: 'album', browseId: alb.browseId })
                            }
                            onKeyDown={(e) =>
                              e.key === 'Enter' &&
                              navigate({ type: 'album', browseId: alb.browseId })
                            }
                          >
                            <div className="media-art-wrap">
                              <img
                                className="media-art"
                                src={alb.thumbnail}
                                alt={alb.title}
                                loading="lazy"
                              />
                              <span
                                className="media-play-fab"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playAlbumDirect(alb);
                                }}
                              >
                                <Play size={18} fill="#fff" style={{ marginLeft: 2 }} />
                              </span>
                            </div>
                            <div className="media-title">{alb.title}</div>
                            <div className="media-sub">
                              {alb.year ? `${alb.year} • ` : ''}
                              {formatArtists(alb.artists)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                {/* Personalized Recommended Stations Shelf */}
                {(filterTab === 'all' || filterTab === 'songs') && (
                  <section className="shelf">
                    <div className="shelf-head">
                      <div>
                        <h2 className="shelf-title">Recommended Stations</h2>
                        <div className="track-artist" style={{ marginTop: 3 }}>
                          {tasteProfile.topArtists.length > 0
                            ? `Berdasarkan lagu yang sering kamu dengar (${tasteProfile.topArtists.join(', ')})`
                            : 'Putar beberapa lagu agar Sonata menyesuaikan seleramu'}
                        </div>
                      </div>
                    </div>
                    {loading && recommendedTracks.length === 0 ? (
                      <div className="empty-msg">Menyiapkan rekomendasi untukmu...</div>
                    ) : (
                      <div className="shelf-row">
                        {recommendedTracks.slice(0, 14).map((tr, idx) => {
                          const active = currentTrack?.videoId === tr.videoId;
                          return (
                            <div
                              key={`${tr.videoId}-${idx}`}
                              role="button"
                              tabIndex={0}
                              className={`media-card ${active ? 'active' : ''}`}
                              onClick={() =>
                                playList(recommendedTracks, idx, 'Recommended Stations')
                              }
                              onKeyDown={(e) =>
                                e.key === 'Enter' &&
                                playList(recommendedTracks, idx, 'Recommended Stations')
                              }
                            >
                              <div className="media-art-wrap">
                                <img
                                  className="media-art"
                                  src={tr.thumbnail}
                                  alt={tr.title}
                                  loading="lazy"
                                />
                                <span className="media-play-fab">
                                  {active && isPlaying ? (
                                    <Pause size={18} fill="#fff" />
                                  ) : (
                                    <Play size={18} fill="#fff" style={{ marginLeft: 2 }} />
                                  )}
                                </span>
                              </div>
                              <div className="media-title">{tr.title}</div>
                              <div className="media-sub">{formatArtists(tr.artists)}</div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                {/* Recently Played Shelf */}
                {(filterTab === 'all' || filterTab === 'songs') &&
                  recentTracks.length > 0 && (
                    <section className="shelf">
                      <div className="shelf-head">
                        <h2 className="shelf-title">Baru Diputar</h2>
                      </div>
                      <div className="shelf-row">
                        {recentTracks.slice(0, 7).map((tr, idx) => {
                          const active = currentTrack?.videoId === tr.videoId;
                          return (
                            <div
                              key={`rec-${tr.videoId}`}
                              role="button"
                              tabIndex={0}
                              className={`media-card ${active ? 'active' : ''}`}
                              onClick={() => playList(recentTracks, idx, 'Recently Played')}
                              onKeyDown={(e) =>
                                e.key === 'Enter' &&
                                playList(recentTracks, idx, 'Recently Played')
                              }
                            >
                              <div className="media-art-wrap">
                                <img
                                  className="media-art"
                                  src={tr.thumbnail}
                                  alt={tr.title}
                                  loading="lazy"
                                />
                                <span className="media-play-fab">
                                  {active && isPlaying ? (
                                    <Pause size={18} fill="#fff" />
                                  ) : (
                                    <Play size={18} fill="#fff" style={{ marginLeft: 2 }} />
                                  )}
                                </span>
                              </div>
                              <div className="media-title">{tr.title}</div>
                              <div className="media-sub">{formatArtists(tr.artists)}</div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
              </>
            )}

            {/* ===== SEARCH VIEW ===== */}
            {currentView.type === 'search' && (
              <>
                <div className="filter-bar">
                  {(['all', 'songs', 'albums'] as FilterTab[]).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={`filter-chip ${filterTab === tab ? 'active' : ''}`}
                      onClick={() => setFilterTab(tab)}
                    >
                      {tab === 'all' ? 'All' : tab === 'songs' ? 'Songs' : 'Albums'}
                    </button>
                  ))}
                </div>

                {loading ? (
                  <div className="empty-msg">Mencari "{currentView.query}"...</div>
                ) : (
                  <>
                    {(filterTab === 'all' || filterTab === 'albums') &&
                      searchAlbums.length > 0 && (
                        <section className="shelf">
                          <div className="shelf-head">
                            <h2 className="shelf-title">Albums</h2>
                          </div>
                          <div className="shelf-row">
                            {searchAlbums.map((alb) => (
                              <div
                                key={alb.browseId}
                                role="button"
                                tabIndex={0}
                                className="media-card"
                                onClick={() =>
                                  navigate({ type: 'album', browseId: alb.browseId })
                                }
                                onKeyDown={(e) =>
                                  e.key === 'Enter' &&
                                  navigate({ type: 'album', browseId: alb.browseId })
                                }
                              >
                                <div className="media-art-wrap">
                                  <img
                                    className="media-art"
                                    src={alb.thumbnail}
                                    alt={alb.title}
                                    loading="lazy"
                                  />
                                  <span
                                    className="media-play-fab"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      playAlbumDirect(alb);
                                    }}
                                  >
                                    <Play size={18} fill="#fff" style={{ marginLeft: 2 }} />
                                  </span>
                                </div>
                                <div className="media-title">{alb.title}</div>
                                <div className="media-sub">
                                  {alb.year ? `${alb.year} • ` : ''}
                                  {formatArtists(alb.artists)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </section>
                      )}

                    {(filterTab === 'all' || filterTab === 'songs') && (
                      <section className="shelf">
                        <div className="shelf-head">
                          <h2 className="shelf-title">Songs</h2>
                        </div>
                        {searchTracks.length === 0 ? (
                          <div className="empty-msg">Tidak ada lagu ditemukan.</div>
                        ) : (
                          <>
                            <div className="track-table-head">
                              <span style={{ textAlign: 'center' }}>#</span>
                              <span />
                              <span>Title</span>
                              <span className="col-album">Album</span>
                              <span />
                              <span style={{ textAlign: 'right' }}>Time</span>
                            </div>
                            {searchTracks.map((tr, idx) => {
                              const active = currentTrack?.videoId === tr.videoId;
                              const liked = likedIds.has(tr.videoId);
                              return (
                                <div
                                  key={`${tr.videoId}-${idx}`}
                                  className={`track-row ${active ? 'active' : ''}`}
                                  onClick={() =>
                                    playList(
                                      searchTracks,
                                      idx,
                                      `Search: ${currentView.query}`,
                                    )
                                  }
                                >
                                  <div className="track-num">
                                    {active && isPlaying ? (
                                      <span className="eq">
                                        <span />
                                        <span />
                                        <span />
                                      </span>
                                    ) : (
                                      idx + 1
                                    )}
                                  </div>
                                  <img
                                    className="track-thumb"
                                    src={tr.thumbnail}
                                    alt={tr.title}
                                  />
                                  <div className="track-info">
                                    <div className="track-name">{tr.title}</div>
                                    <div className="track-artist">
                                      {formatArtists(tr.artists)}
                                    </div>
                                  </div>
                                  <div className="col-album">
                                    {tr.album && tr.albumId ? (
                                      <button
                                        type="button"
                                        className="album-link"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          navigate({
                                            type: 'album',
                                            browseId: tr.albumId!,
                                          });
                                        }}
                                      >
                                        {tr.album}
                                      </button>
                                    ) : (
                                      <span className="track-artist">
                                        {tr.album ?? '—'}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    className={`icon-btn ${liked ? 'active' : ''}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleLike(tr);
                                    }}
                                  >
                                    <Heart
                                      size={15}
                                      fill={liked ? 'currentColor' : 'none'}
                                    />
                                  </button>
                                  <span className="track-dur">{tr.duration ?? ''}</span>
                                </div>
                              );
                            })}
                          </>
                        )}
                      </section>
                    )}
                  </>
                )}
              </>
            )}

            {/* ===== ALBUM DETAIL VIEW ===== */}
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
                        <div className="detail-type">{activeAlbum.type ?? 'Album'}</div>
                        <h1 className="detail-title">{activeAlbum.title}</h1>
                        <div className="detail-sub">
                          <strong style={{ color: '#fff' }}>
                            {formatArtists(activeAlbum.artists)}
                          </strong>
                          {activeAlbum.year && <span>• {activeAlbum.year}</span>}
                          <span>• {activeAlbum.tracks.length} songs</span>
                          {activeAlbum.duration && <span>• {activeAlbum.duration}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="detail-actions">
                      <button
                        type="button"
                        className="big-play-btn"
                        onClick={() =>
                          playList(activeAlbum.tracks, 0, activeAlbum.title)
                        }
                        aria-label="Putar Album"
                      >
                        <Play size={17} fill="#fff" /> Putar Album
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
                            <Check size={15} /> Saved in Library
                          </>
                        ) : (
                          <>
                            <Plus size={15} /> Save Album
                          </>
                        )}
                      </button>
                    </div>

                    <div className="track-table-head">
                      <span style={{ textAlign: 'center' }}>#</span>
                      <span />
                      <span>Title</span>
                      <span className="col-album">Album</span>
                      <span />
                      <span style={{ textAlign: 'right' }}>Time</span>
                    </div>

                    {activeAlbum.tracks.map((tr, idx) => {
                      const active = currentTrack?.videoId === tr.videoId;
                      const liked = likedIds.has(tr.videoId);
                      return (
                        <div
                          key={`${tr.videoId}-${idx}`}
                          className={`track-row ${active ? 'active' : ''}`}
                          onClick={() =>
                            playList(activeAlbum.tracks, idx, activeAlbum.title)
                          }
                        >
                          <div className="track-num">
                            {active && isPlaying ? (
                              <span className="eq">
                                <span />
                                <span />
                                <span />
                              </span>
                            ) : (
                              idx + 1
                            )}
                          </div>
                          <img
                            className="track-thumb"
                            src={tr.thumbnail}
                            alt={tr.title}
                          />
                          <div className="track-info">
                            <div className="track-name">{tr.title}</div>
                            <div className="track-artist">
                              {formatArtists(tr.artists)}
                            </div>
                          </div>
                          <div className="col-album track-artist">
                            {activeAlbum.title}
                          </div>
                          <button
                            type="button"
                            className={`icon-btn ${liked ? 'active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLike(tr);
                            }}
                          >
                            <Heart size={15} fill={liked ? 'currentColor' : 'none'} />
                          </button>
                          <span className="track-dur">{tr.duration ?? ''}</span>
                        </div>
                      );
                    })}
                  </>
                )}
              </>
            )}

            {/* ===== LIKED SONGS VIEW ===== */}
            {currentView.type === 'liked' && (
              <>
                <div className="detail-hero">
                  <div className="detail-cover liked-grad">
                    <Heart size={64} fill="#ffffff" />
                  </div>
                  <div className="detail-meta">
                    <div className="detail-type">Koleksi</div>
                    <h1 className="detail-title">Lagu Favorit</h1>
                    <div className="detail-sub">
                      <strong style={{ color: '#fff' }}>Sonata</strong>
                      <span>• {likedTracks.length} lagu</span>
                    </div>
                  </div>
                </div>

                {likedTracks.length > 0 && (
                  <div className="detail-actions">
                    <button
                      type="button"
                      className="big-play-btn"
                      onClick={() => playList(likedTracks, 0, 'Favorit')}
                    >
                      <Play size={17} fill="#fff" /> Putar Semua
                    </button>
                  </div>
                )}

                {likedTracks.length === 0 ? (
                  <div className="empty-msg">
                    Belum ada lagu yang disukai. Klik ikon hati pada lagu mana pun.
                  </div>
                ) : (
                  <>
                    <div className="track-table-head">
                      <span style={{ textAlign: 'center' }}>#</span>
                      <span />
                      <span>Title</span>
                      <span className="col-album">Album</span>
                      <span />
                      <span style={{ textAlign: 'right' }}>Time</span>
                    </div>
                    {likedTracks.map((tr, idx) => {
                      const active = currentTrack?.videoId === tr.videoId;
                      return (
                        <div
                          key={`${tr.videoId}-${idx}`}
                          className={`track-row ${active ? 'active' : ''}`}
                          onClick={() => playList(likedTracks, idx, 'Liked Songs')}
                        >
                          <div className="track-num">
                            {active && isPlaying ? (
                              <span className="eq">
                                <span />
                                <span />
                                <span />
                              </span>
                            ) : (
                              idx + 1
                            )}
                          </div>
                          <img
                            className="track-thumb"
                            src={tr.thumbnail}
                            alt={tr.title}
                          />
                          <div className="track-info">
                            <div className="track-name">{tr.title}</div>
                            <div className="track-artist">
                              {formatArtists(tr.artists)}
                            </div>
                          </div>
                          <div className="col-album">
                            {tr.album && tr.albumId ? (
                              <button
                                type="button"
                                className="album-link"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate({ type: 'album', browseId: tr.albumId! });
                                }}
                              >
                                {tr.album}
                              </button>
                            ) : (
                              <span className="track-artist">{tr.album ?? '—'}</span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="icon-btn active"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLike(tr);
                            }}
                          >
                            <Heart size={15} fill="currentColor" />
                          </button>
                          <span className="track-dur">{tr.duration ?? ''}</span>
                        </div>
                      );
                    })}
                  </>
                )}
              </>
            )}
          </div>
        </main>

        {/* ===== Right Now Playing / Queue / Lyrics Pane ===== */}
        {rightOpen && (
          <aside className="pane right-pane">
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

            {rightMode === 'now' && (
              currentTrack ? (
                <>
                  <img
                    className="now-art"
                    src={currentTrack.thumbnail}
                    alt={currentTrack.title}
                  />
                  <div className="now-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="now-title">{currentTrack.title}</div>
                      <div className="now-artist">
                        {formatArtists(currentTrack.artists)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`icon-btn ${
                        likedIds.has(currentTrack.videoId) ? 'active' : ''
                      }`}
                      onClick={() => toggleLike(currentTrack)}
                    >
                      <Heart
                        size={18}
                        fill={
                          likedIds.has(currentTrack.videoId)
                            ? 'currentColor'
                            : 'none'
                        }
                      />
                    </button>
                  </div>

                  {/* Credits / Album Card */}
                  <div className="side-card">
                    <div className="side-card-head">
                      <span>Detail Lagu</span>
                      {currentTrack.albumId && (
                        <button
                          type="button"
                          className="side-card-link"
                          onClick={() =>
                            navigate({
                              type: 'album',
                              browseId: currentTrack.albumId!,
                            })
                          }
                        >
                          Buka Album
                        </button>
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700 }}>
                        {formatArtists(currentTrack.artists)}
                      </div>
                      <div className="track-artist">
                        Main Artist{currentTrack.album ? ` • ${currentTrack.album}` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Next in Queue Card */}
                  {nextTrack && (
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
                      <button
                        type="button"
                        className="next-track-btn"
                        onClick={playNext}
                      >
                        <img
                          className="track-thumb"
                          src={nextTrack.thumbnail}
                          alt={nextTrack.title}
                        />
                        <div className="track-info">
                          <div className="track-name" style={{ fontSize: '0.84rem' }}>
                            {nextTrack.title}
                          </div>
                          <div className="track-artist">
                            {formatArtists(nextTrack.artists)}
                          </div>
                        </div>
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="empty-msg">
                  Putar lagu atau buka album untuk melihat detail di sini.
                </div>
              )
            )}

            {rightMode === 'lyrics' && (
              !currentTrack ? (
                <div className="empty-msg">Putar lagu untuk melihat lirik.</div>
              ) : lyricsLoading ? (
                <div className="empty-msg">Mengambil lirik...</div>
              ) : lyrics ? (
                <pre className="lyrics-text">{lyrics}</pre>
              ) : (
                <div className="empty-msg">Lirik tidak tersedia untuk lagu ini.</div>
              )
            )}

            {rightMode === 'queue' && (
              queue.length === 0 ? (
                <div className="empty-msg">Antrean kosong.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {queue.map((tr, idx) => (
                    <button
                      key={`q-${tr.videoId}-${idx}`}
                      type="button"
                      className="next-track-btn"
                      style={{
                        background:
                          idx === currentIndex ? 'rgba(255,255,255,0.1)' : undefined,
                      }}
                      onClick={() => setCurrentIndex(idx)}
                    >
                      <img
                        className="track-thumb"
                        src={tr.thumbnail}
                        alt={tr.title}
                      />
                      <div className="track-info">
                        <div
                          className="track-name"
                          style={{
                            fontSize: '0.83rem',
                            color: idx === currentIndex ? 'var(--accent)' : undefined,
                          }}
                        >
                          {tr.title}
                        </div>
                        <div className="track-artist">{formatArtists(tr.artists)}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )
            )}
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
                  {currentTrack.title}
                </div>
                <div className="track-artist">
                  {formatArtists(currentTrack.artists)}
                </div>
              </div>
              <button
                type="button"
                className={`icon-btn ${
                  likedIds.has(currentTrack.videoId) ? 'active' : ''
                }`}
                onClick={() => toggleLike(currentTrack)}
              >
                <Heart
                  size={16}
                  fill={
                    likedIds.has(currentTrack.videoId) ? 'currentColor' : 'none'
                  }
                />
              </button>
            </>
          ) : (
            <div className="track-artist">Sonata</div>
          )}
        </div>

        <div className="player-center">
          <div className="player-controls">
            <button
              type="button"
              className={`icon-btn ${shuffle ? 'active' : ''}`}
              onClick={() => setShuffle((s) => !s)}
              title="Shuffle"
            >
              <Shuffle size={16} />
            </button>
            <button type="button" className="icon-btn" onClick={playPrev} title="Previous">
              <SkipBack size={18} fill="currentColor" />
            </button>
            <button
              type="button"
              className="play-circle"
              onClick={togglePlay}
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause size={17} fill="#fff" />
              ) : (
                <Play size={17} fill="#fff" style={{ marginLeft: 2 }} />
              )}
            </button>
            <button type="button" className="icon-btn" onClick={playNext} title="Next">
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
                background: `linear-gradient(to right, var(--accent) ${progressPct}%, rgba(255,255,255,0.14) ${progressPct}%)`,
              }}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (audioRef.current) audioRef.current.currentTime = next;
                setCurrentTime(next);
              }}
            />
            <span className="time-txt end">{formatSeconds(duration)}</span>
          </div>
        </div>

        <div className="player-right">
          <button
            type="button"
            className={`icon-btn ${rightOpen && rightMode === 'lyrics' ? 'active' : ''}`}
            onClick={() => {
              if (rightOpen && rightMode === 'lyrics') setRightMode('now');
              else {
                setRightOpen(true);
                setRightMode('lyrics');
              }
            }}
            title="Lyrics"
          >
            <Mic2 size={16} />
          </button>
          <button
            type="button"
            className={`icon-btn ${rightOpen && rightMode === 'queue' ? 'active' : ''}`}
            onClick={() => {
              if (rightOpen && rightMode === 'queue') setRightMode('now');
              else {
                setRightOpen(true);
                setRightMode('queue');
              }
            }}
            title="Queue"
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
            title="Now Playing View"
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
                background: `linear-gradient(to right, #ffffff ${volPct}%, #4d4d4d ${volPct}%)`,
              }}
              onChange={(e) => {
                setMuted(false);
                setVolume(Number(e.target.value));
              }}
            />
          </div>
        </div>
      </footer>
    </div>
  );
}
