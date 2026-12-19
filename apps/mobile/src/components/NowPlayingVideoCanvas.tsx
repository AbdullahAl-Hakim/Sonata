import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ResizeMode, Video } from 'expo-av';
import type { Track, VideoMatchResponse } from '@music-app/shared';
import type { StandaloneMusicClient } from '../innertube';
import type { SonataTheme } from '../themes';

export type MobileVisualMode = 'cover' | 'canvas' | 'video';

interface UseMatchedVideoResult {
  videoSource: { uri: string; headers: Record<string, string> } | null;
  loading: boolean;
  hasVideo: boolean;
  canvasStartMs: number;
}

export function useMatchedVideo(
  api: StandaloneMusicClient,
  track: Track | null,
  enabled: boolean,
): UseMatchedVideoResult {
  const [videoSource, setVideoSource] = useState<{
    uri: string;
    headers: Record<string, string>;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  const [canvasStartMs, setCanvasStartMs] = useState(30_000);

  useEffect(() => {
    if (!enabled || !track) {
      setVideoSource(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setVideoSource(null);
    setHasVideo(false);

    (async () => {
      try {
        const match: VideoMatchResponse = await api.matchMusicVideo(
          track.videoId,
          track.title,
          track.artists[0] ?? '',
        );
        if (cancelled) return;
        if (!match.hasVideo || !match.matchedVideoId) {
          setHasVideo(false);
          setLoading(false);
          return;
        }
        const stream = await api.resolveVideoStream(match.matchedVideoId);
        if (cancelled) return;
        const dur = stream.durationSeconds || track.durationSeconds || 180;
        const startSec = Math.max(18, Math.min(60, Math.floor(dur * 0.3)));
        setCanvasStartMs(startSec * 1000);
        setVideoSource({ uri: stream.url, headers: stream.headers });
        setHasVideo(true);
      } catch {
        if (!cancelled) setHasVideo(false);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [api, enabled, track?.videoId, track?.title]);

  return { videoSource, loading, hasVideo, canvasStartMs };
}

export function VisualModeSwitch({
  mode,
  onChange,
  theme,
}: {
  mode: MobileVisualMode;
  onChange: (m: MobileVisualMode) => void;
  theme: SonataTheme;
}) {
  const items: { key: MobileVisualMode; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'cover', label: 'Cover', icon: 'image-outline' },
    { key: 'canvas', label: 'Canvas', icon: 'sparkles-outline' },
    { key: 'video', label: 'Video', icon: 'film-outline' },
  ];

  return (
    <View
      style={[
        styles.switchWrap,
        {
          backgroundColor:
            mode === 'canvas' ? 'rgba(0,0,0,0.48)' : theme.surface,
          borderColor:
            mode === 'canvas' ? 'rgba(255,255,255,0.18)' : theme.border,
        },
      ]}
    >
      {items.map((it) => {
        const active = mode === it.key;
        return (
          <TouchableOpacity
            key={it.key}
            style={[
              styles.switchPill,
              active && { backgroundColor: theme.accent },
            ]}
            onPress={() => onChange(it.key)}
            activeOpacity={0.8}
          >
            <Ionicons
              name={it.icon}
              size={13}
              color={
                active
                  ? theme.onAccent
                  : mode === 'canvas'
                    ? '#e4e4e7'
                    : theme.textSecondary
              }
            />
            <Text
              style={[
                styles.switchLabel,
                {
                  color: active
                    ? theme.onAccent
                    : mode === 'canvas'
                      ? '#e4e4e7'
                      : theme.textSecondary,
                },
              ]}
            >
              {it.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/**
 * Full-bleed Spotify Canvas-style looping MV backdrop behind Now Playing.
 */
export function NowPlayingCanvasBackdrop({
  track,
  videoSource,
  isPlaying,
  canvasStartMs,
}: {
  track: Track;
  videoSource: { uri: string; headers: Record<string, string> } | null;
  isPlaying: boolean;
  canvasStartMs: number;
}) {
  const videoRef = useRef<Video | null>(null);
  const canvasEndMs = canvasStartMs + 12_000;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image
        source={{ uri: track.thumbnail }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        blurRadius={videoSource ? 0 : 12}
      />
      {videoSource ? (
        <Video
          ref={videoRef}
          source={videoSource}
          style={StyleSheet.absoluteFill}
          resizeMode={ResizeMode.COVER}
          isMuted
          shouldPlay={isPlaying}
          isLooping
          progressUpdateIntervalMillis={500}
          onLoad={() => {
            videoRef.current?.setPositionAsync(canvasStartMs).catch(() => {});
          }}
          onPlaybackStatusUpdate={(status) => {
            if (!status.isLoaded) return;
            const pos = status.positionMillis ?? 0;
            const dur = status.durationMillis ?? 0;
            const effectiveStart = dur > canvasStartMs + 6000 ? canvasStartMs : 0;
            const effectiveEnd =
              dur > 0 ? Math.min(canvasEndMs, dur - 500) : canvasEndMs;
            if (pos >= effectiveEnd) {
              videoRef.current?.setPositionAsync(effectiveStart).catch(() => {});
            }
          }}
        />
      ) : null}
      <View style={styles.canvasScrim} />
    </View>
  );
}

/**
 * 16:9 Official Music Video player synced to TrackPlayer position.
 */
export function NowPlayingVideoStage({
  track,
  videoSource,
  loading,
  hasVideo,
  isPlaying,
  positionSec,
  theme,
}: {
  track: Track;
  videoSource: { uri: string; headers: Record<string, string> } | null;
  loading: boolean;
  hasVideo: boolean;
  isPlaying: boolean;
  positionSec: number;
  theme: SonataTheme;
}) {
  const videoRef = useRef<Video | null>(null);
  const lastSyncRef = useRef(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(false);
  }, [videoSource?.uri]);

  // Periodically sync video position to audio player position
  useEffect(() => {
    if (!ready || !videoRef.current || !videoSource) return;
    const now = Date.now();
    if (now - lastSyncRef.current < 1400) return;
    lastSyncRef.current = now;
    videoRef.current
      .getStatusAsync()
      .then((st) => {
        if (!st.isLoaded) return;
        const vidSec = (st.positionMillis ?? 0) / 1000;
        if (Math.abs(vidSec - positionSec) > 1.35) {
          videoRef.current
            ?.setPositionAsync(Math.max(0, Math.floor(positionSec * 1000)))
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, [positionSec, ready, videoSource]);

  return (
    <View style={styles.videoStage}>
      <Image
        source={{ uri: track.thumbnail }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
      />
      {videoSource ? (
        <Video
          ref={videoRef}
          source={videoSource}
          style={[StyleSheet.absoluteFill, !ready && { opacity: 0 }]}
          resizeMode={ResizeMode.CONTAIN}
          isMuted
          shouldPlay={isPlaying}
          onLoad={() => {
            setReady(true);
            videoRef.current
              ?.setPositionAsync(Math.max(0, Math.floor(positionSec * 1000)))
              .catch(() => {});
          }}
        />
      ) : null}

      {loading || (videoSource && !ready) ? (
        <View style={styles.videoStatus}>
          <ActivityIndicator color={theme.accent} />
          <Text style={styles.videoStatusTxt}>
            {loading ? 'Mencari Music Video...' : 'Memuat video...'}
          </Text>
        </View>
      ) : !hasVideo ? (
        <View style={styles.videoStatus}>
          <Ionicons name="film-outline" size={24} color="#fff" />
          <Text style={styles.videoStatusTxt}>MV tidak ditemukan</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  switchWrap: {
    flexDirection: 'row',
    alignSelf: 'center',
    padding: 3,
    borderRadius: 999,
    borderWidth: 1,
    gap: 2,
    marginBottom: 14,
  },
  switchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  switchLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  canvasScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.52)',
  },
  videoStage: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#000',
    marginVertical: 18,
  },
  videoStatus: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  videoStatusTxt: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
});
