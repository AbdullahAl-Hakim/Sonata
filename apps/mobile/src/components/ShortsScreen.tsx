import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type LayoutChangeEvent,
  type ViewToken,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Audio, ResizeMode, Video, type AVPlaybackStatus } from 'expo-av';
import {
  SHORTS_GENRES,
  type ShortClip,
  type ShortsGenreId,
  type Track,
} from '@music-app/shared';
import type { StandaloneMusicClient } from '../innertube';
import type { SonataTheme } from '../themes';

interface ShortsScreenProps {
  api: StandaloneMusicClient;
  theme: SonataTheme;
  isFocused: boolean;
  topInset?: number;
  seeds: string[];
  likedIds: Set<string>;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onPlayFullTrack: (track: Track) => void;
  onOpenArtist: (artistName: string) => void;
  dTitle: (text: string) => string;
  dArtists: (artists: string[]) => string;
}

interface ShortItemProps {
  clip: ShortClip;
  height: number;
  isActive: boolean;
  muted: boolean;
  isLiked: boolean;
  api: StandaloneMusicClient;
  theme: SonataTheme;
  onToggleMute: () => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onPlayFullTrack: (track: Track) => void;
  onOpenArtist: (artistName: string) => void;
  dTitle: (text: string) => string;
  dArtists: (artists: string[]) => string;
}

const ShortItem = React.memo(function ShortItem({
  clip,
  height,
  isActive,
  muted,
  isLiked,
  api,
  theme,
  onToggleMute,
  onToggleLike,
  onAddToPlaylist,
  onPlayFullTrack,
  onOpenArtist,
  dTitle,
  dArtists,
}: ShortItemProps) {
  const [videoUri, setVideoUri] = useState<{
    uri: string;
    headers: Record<string, string>;
  } | null>(null);
  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [progress, setProgress] = useState(0);
  const [heartFlash, setHeartFlash] = useState(false);

  const videoRef = useRef<Video | null>(null);
  const soundRef = useRef<Audio.Sound | null>(null);
  const lastTapRef = useRef(0);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const startMs = (clip.clipStartSeconds ?? 30) * 1000;
  const durMs = Math.max(12, clip.clipDurationSeconds ?? 25) * 1000;
  const endMs = startMs + durMs;

  // Load & play synced video + audio only when this slide is active
  useEffect(() => {
    if (!isActive) {
      setPaused(false);
      setProgress(0);
      setVideoUri(null);
      if (soundRef.current) {
        soundRef.current.unloadAsync().catch(() => {});
        soundRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setBuffering(true);
    setProgress(0);

    (async () => {
      try {
        await Audio.setAudioModeAsync({
          playsInSilentModeIOS: true,
          staysActiveInBackground: false,
          shouldDuckAndroid: true,
        });

        // Pre-fetched in cache when user swipes -> resolves in ~0ms!
        const vid = await api.resolveVideoStream(clip.videoId);
        const aud = await api.resolveAudioStream(clip.videoId);
        if (cancelled) return;

        setVideoUri({ uri: vid.url, headers: vid.headers });

        const { sound } = await Audio.Sound.createAsync(
          { uri: aud.url, headers: aud.headers },
          {
            shouldPlay: !pausedRef.current,
            isMuted: muted,
            positionMillis: startMs,
            progressUpdateIntervalMillis: 250,
          },
          (status: AVPlaybackStatus) => {
            if (cancelled || !status.isLoaded) return;
            const pos = status.positionMillis ?? 0;
            const totalDur = status.durationMillis ?? 0;
            const effectiveStart = totalDur > startMs + 5000 ? startMs : 0;
            const effectiveEnd =
              totalDur > 0
                ? Math.min(effectiveStart + durMs, totalDur - 500)
                : endMs;
            const span = Math.max(1000, effectiveEnd - effectiveStart);
            const pct = Math.max(
              0,
              Math.min(1, (pos - effectiveStart) / span),
            );
            setProgress(pct);
            setBuffering(status.isBuffering && !status.isPlaying);

            if (pos >= effectiveEnd) {
              sound.setPositionAsync(effectiveStart).catch(() => {});
              videoRef.current?.setPositionAsync(effectiveStart).catch(() => {});
            }
          },
        );

        if (cancelled) {
          sound.unloadAsync().catch(() => {});
          return;
        }
        soundRef.current = sound;
      } catch {
        if (!cancelled) setBuffering(false);
      }
    })();

    return () => {
      cancelled = true;
      if (soundRef.current) {
        soundRef.current.unloadAsync().catch(() => {});
        soundRef.current = null;
      }
    };
  }, [api, clip.videoId, durMs, endMs, isActive, startMs]);

  // Sync mute state
  useEffect(() => {
    if (soundRef.current) {
      soundRef.current.setIsMutedAsync(muted).catch(() => {});
    }
  }, [muted]);

  // Sync pause/resume
  useEffect(() => {
    if (!isActive) return;
    if (paused) {
      soundRef.current?.pauseAsync().catch(() => {});
      videoRef.current?.pauseAsync().catch(() => {});
    } else {
      soundRef.current?.playAsync().catch(() => {});
      videoRef.current?.playAsync().catch(() => {});
    }
  }, [isActive, paused]);

  const handleTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      if (!isLiked) onToggleLike(clip);
      setHeartFlash(true);
      setTimeout(() => setHeartFlash(false), 650);
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;
    setPaused((p) => !p);
  };

  return (
    <View style={[styles.slide, { height }]}>
      <Image
        source={{ uri: clip.thumbnail }}
        style={styles.poster}
        resizeMode="cover"
      />

      {isActive && videoUri ? (
        <Video
          ref={videoRef}
          source={videoUri}
          style={styles.video}
          resizeMode={ResizeMode.COVER}
          isMuted
          shouldPlay={!paused}
          isLooping
          onLoad={() => {
            videoRef.current?.setPositionAsync(startMs).catch(() => {});
          }}
        />
      ) : null}

      {/* Ultra-soft bottom-only whisper fade so video stays clean edge-to-edge */}
      <View style={styles.softFade1} pointerEvents="none" />
      <View style={styles.softFade2} pointerEvents="none" />

      {/* Tap surface for Play/Pause & Double-tap Like */}
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={handleTap}
      />

      {/* Center Status Feedback */}
      {isActive && buffering && !paused ? (
        <View style={styles.centerOverlay} pointerEvents="none">
          <ActivityIndicator size="large" color={theme.accent} />
        </View>
      ) : null}

      {paused ? (
        <View style={styles.centerOverlay} pointerEvents="none">
          <View style={styles.pauseCircle}>
            <Ionicons name="play" size={34} color="#fff" />
          </View>
        </View>
      ) : null}

      {heartFlash ? (
        <View style={styles.centerOverlay} pointerEvents="none">
          <Ionicons name="heart" size={76} color={theme.accent} />
        </View>
      ) : null}

      {/* Right Action Rail */}
      <View style={styles.rail}>
        <TouchableOpacity
          style={styles.railBtn}
          onPress={() => onToggleLike(clip)}
        >
          <View style={styles.railIconWrap}>
            <Ionicons
              name={isLiked ? 'heart' : 'heart-outline'}
              size={24}
              color={isLiked ? theme.accent : '#fff'}
            />
          </View>
          <Text style={styles.railLabel}>{isLiked ? 'Disukai' : 'Suka'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.railBtn}
          onPress={() => onAddToPlaylist(clip)}
        >
          <View style={styles.railIconWrap}>
            <Ionicons name="add-circle-outline" size={24} color="#fff" />
          </View>
          <Text style={styles.railLabel}>Playlist</Text>
        </TouchableOpacity>

        {clip.artists[0] ? (
          <TouchableOpacity
            style={styles.railBtn}
            onPress={() => onOpenArtist(clip.artists[0])}
          >
            <View style={styles.railIconWrap}>
              <Ionicons name="person-outline" size={22} color="#fff" />
            </View>
            <Text style={styles.railLabel}>Artis</Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity style={styles.railBtn} onPress={onToggleMute}>
          <View style={styles.railIconWrap}>
            <Ionicons
              name={muted ? 'volume-mute' : 'volume-high'}
              size={22}
              color="#fff"
            />
          </View>
          <Text style={styles.railLabel}>{muted ? 'Bisu' : 'Suara'}</Text>
        </TouchableOpacity>
      </View>

      {/* Bottom Track Info & Play Full Song CTA */}
      <View style={styles.bottomInfo}>
        <View style={styles.metaRow}>
          <Image source={{ uri: clip.thumbnail }} style={styles.miniThumb} />
          <View style={{ flex: 1 }}>
            <Text style={styles.trackTitle} numberOfLines={1}>
              {dTitle(clip.title)}
            </Text>
            <TouchableOpacity
              onPress={() => {
                if (clip.artists[0]) onOpenArtist(clip.artists[0]);
              }}
            >
              <Text style={styles.trackArtist} numberOfLines={1}>
                {dArtists(clip.artists)}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.playFullBtn, { backgroundColor: theme.accent }]}
          activeOpacity={0.85}
          onPress={() => onPlayFullTrack(clip)}
        >
          <Ionicons name="play" size={15} color={theme.onAccent} />
          <Text style={[styles.playFullTxt, { color: theme.onAccent }]}>
            Putar Lagu Penuh
          </Text>
        </TouchableOpacity>
      </View>

      {/* Progress Bar */}
      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            {
              width: `${Math.round(progress * 100)}%`,
              backgroundColor: theme.accent,
            },
          ]}
        />
      </View>
    </View>
  );
});

export function ShortsScreen({
  api,
  theme,
  isFocused,
  topInset = 0,
  seeds,
  likedIds,
  onToggleLike,
  onAddToPlaylist,
  onPlayFullTrack,
  onOpenArtist,
  dTitle,
  dArtists,
}: ShortsScreenProps) {
  const [genre, setGenre] = useState<ShortsGenreId>('foryou');
  const [clips, setClips] = useState<ShortClip[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [pageHeight, setPageHeight] = useState(600);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const seedsRef = useRef(seeds);
  seedsRef.current = seeds;

  const loadFeed = useCallback(
    async (targetGenre: ShortsGenreId, append = false) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const exclude = Array.from(seenIdsRef.current);
        let list = await api.getShortsFeed(
          seedsRef.current.slice(0, 4),
          18,
          targetGenre,
          exclude,
        );
        if (!append && list.length === 0 && exclude.length > 0) {
          seenIdsRef.current.clear();
          list = await api.getShortsFeed(
            seedsRef.current.slice(0, 4),
            18,
            targetGenre,
            [],
          );
        }
        for (const c of list) seenIdsRef.current.add(c.videoId);

        if (append) {
          setClips((prev) => {
            const existing = new Set(prev.map((x) => x.videoId));
            const unique = list.filter((x) => !existing.has(x.videoId));
            return unique.length > 0 ? [...prev, ...unique] : prev;
          });
        } else {
          setClips(list);
          setActiveIndex(0);
        }
      } catch (err) {
        if (!append) {
          setError(
            err instanceof Error ? err.message : 'Gagal memuat Shorts musik',
          );
        }
      } finally {
        if (append) setLoadingMore(false);
        else setLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void loadFeed(genre, false);
  }, [genre, loadFeed]);

  // Auto load-more when within 3 clips of end
  useEffect(() => {
    if (
      !loading &&
      !loadingMore &&
      clips.length > 0 &&
      activeIndex >= clips.length - 3
    ) {
      void loadFeed(genre, true);
    }
  }, [activeIndex, clips.length, genre, loadFeed, loading, loadingMore]);

  // Pre-fetch next 2 clips' video+audio stream URLs in background for instant swipe!
  useEffect(() => {
    if (!isFocused || clips.length === 0) return;
    const upcoming = [clips[activeIndex + 1], clips[activeIndex + 2]].filter(
      Boolean,
    ) as ShortClip[];
    if (upcoming.length === 0) return;
    const timer = setTimeout(() => {
      for (const next of upcoming) {
        api.resolveVideoStream(next.videoId).catch(() => {});
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [activeIndex, api, clips, isFocused]);

  const onLayout = (e: LayoutChangeEvent) => {
    const h = Math.floor(e.nativeEvent.layout.height);
    if (h > 100 && Math.abs(h - pageHeight) > 2) {
      setPageHeight(h);
    }
  };

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 75,
  }).current;

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const first = viewableItems[0];
      if (first && typeof first.index === 'number') {
        setActiveIndex(first.index);
      }
    },
  ).current;

  return (
    <View style={styles.root} onLayout={onLayout}>
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={theme.accent} />
          <Text style={styles.stateTxt}>Menyiapkan feed Shorts musik...</Text>
        </View>
      ) : error || clips.length === 0 ? (
        <View style={styles.centerBox}>
          <Ionicons name="film-outline" size={34} color={theme.textMuted} />
          <Text style={styles.stateTxt}>
            {error || 'Belum ada video musik untuk genre ini.'}
          </Text>
          <TouchableOpacity
            style={[styles.retryBtn, { backgroundColor: theme.accent }]}
            onPress={() => void loadFeed(genre, false)}
          >
            <Text style={{ color: theme.onAccent, fontWeight: '700' }}>
              Muat Ulang
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={clips}
          keyExtractor={(item, idx) => `${item.videoId}-${idx}`}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={pageHeight}
          snapToAlignment="start"
          disableIntervalMomentum
          windowSize={3}
          maxToRenderPerBatch={2}
          removeClippedSubviews
          viewabilityConfig={viewabilityConfig}
          onViewableItemsChanged={onViewableItemsChanged}
          getItemLayout={(_, index) => ({
            length: pageHeight,
            offset: pageHeight * index,
            index,
          })}
          renderItem={({ item, index }) => (
            <ShortItem
              clip={item}
              height={pageHeight}
              isActive={isFocused && index === activeIndex}
              muted={muted}
              isLiked={likedIds.has(item.videoId)}
              api={api}
              theme={theme}
              onToggleMute={() => setMuted((m) => !m)}
              onToggleLike={onToggleLike}
              onAddToPlaylist={onAddToPlaylist}
              onPlayFullTrack={onPlayFullTrack}
              onOpenArtist={onOpenArtist}
              dTitle={dTitle}
              dArtists={dArtists}
            />
          )}
        />
      )}

      {/* Floating Horizontal Genre Bar + Refresh (no dark top box!) */}
      <View
        style={[styles.genreOverlay, { top: topInset + 6 }]}
        pointerEvents="box-none"
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.genreScroll}
        >
          {SHORTS_GENRES.map((g) => {
            const active = g.id === genre;
            return (
              <TouchableOpacity
                key={g.id}
                style={[
                  styles.genreChip,
                  active && {
                    backgroundColor: theme.accent,
                    borderColor: theme.accent,
                  },
                ]}
                activeOpacity={0.82}
                onPress={() => {
                  if (g.id === genre) {
                    void loadFeed(g.id, false);
                  } else {
                    setGenre(g.id);
                  }
                }}
              >
                <Text
                  style={[
                    styles.genreTxt,
                    active && { color: theme.onAccent },
                  ]}
                >
                  {g.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <TouchableOpacity
          style={styles.refreshBtn}
          onPress={() => void loadFeed(genre, false)}
        >
          <Ionicons name="refresh" size={16} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  genreOverlay: {
    position: 'absolute',
    top: 10,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 10,
    gap: 6,
  },
  genreScroll: {
    paddingLeft: 12,
    paddingRight: 6,
    gap: 7,
    alignItems: 'center',
  },
  genreChip: {
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(12,12,16,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  genreTxt: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  refreshBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(12,12,16,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 28,
  },
  stateTxt: {
    color: '#d4d4d8',
    fontSize: 14,
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    marginTop: 4,
  },
  slide: {
    width: '100%',
    position: 'relative',
    backgroundColor: '#000',
    overflow: 'hidden',
  },
  poster: {
    ...StyleSheet.absoluteFillObject,
  },
  video: {
    ...StyleSheet.absoluteFillObject,
  },
  softFade1: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 140,
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  softFade2: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 75,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  centerOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 4,
  },
  rail: {
    position: 'absolute',
    right: 12,
    bottom: 132,
    alignItems: 'center',
    gap: 16,
  },
  railBtn: {
    alignItems: 'center',
    gap: 4,
  },
  railIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.34)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  railLabel: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  bottomInfo: {
    position: 'absolute',
    left: 14,
    right: 76,
    bottom: 18,
    gap: 10,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  miniThumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  trackTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  trackArtist: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    marginTop: 2,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  playFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  playFullTxt: {
    fontSize: 13,
    fontWeight: '700',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  progressFill: {
    height: '100%',
  },
});
