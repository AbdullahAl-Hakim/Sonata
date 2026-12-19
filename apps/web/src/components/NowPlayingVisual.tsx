import { useEffect, useRef, useState } from 'react';
import { Film, Image, Loader2, Maximize2, Sparkles, X } from 'lucide-react';
import type { MusicApiClient, Track, VideoMatchResponse } from '@music-app/shared';

export type VisualMode = 'cover' | 'canvas' | 'video';

interface NowPlayingVisualProps {
  api: MusicApiClient;
  track: Track;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  mode: VisualMode;
  onModeChange: (mode: VisualMode) => void;
  loc: (text: string) => string;
  locArtists: (artists: string[]) => string;
}

const matchCache = new Map<string, VideoMatchResponse>();

export function NowPlayingVisual({
  api,
  track,
  audioRef,
  isPlaying,
  mode,
  onModeChange,
  loc,
  locArtists,
}: NowPlayingVisualProps) {
  const [match, setMatch] = useState<VideoMatchResponse | null>(
    () => matchCache.get(track.videoId) ?? null,
  );
  const [matching, setMatching] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const modalVideoRef = useRef<HTMLVideoElement | null>(null);

  // Resolve official MV when Canvas or Video mode is selected
  useEffect(() => {
    if (mode === 'cover') return;
    const cached = matchCache.get(track.videoId);
    if (cached) {
      setMatch(cached);
      return;
    }

    let cancelled = false;
    setMatching(true);
    setMatch(null);
    api
      .matchMusicVideo(track.videoId, track.title, track.artists[0] ?? '')
      .then((res) => {
        if (cancelled) return;
        matchCache.set(track.videoId, res);
        setMatch(res);
      })
      .catch(() => {
        if (!cancelled) {
          setMatch({
            sourceVideoId: track.videoId,
            matchedVideoId: null,
            hasVideo: false,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setMatching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [api, mode, track.videoId, track.title, track.artists]);

  const activeVideoId = match?.hasVideo ? match.matchedVideoId : null;
  const videoSrc = activeVideoId ? api.getVideoUrl(activeVideoId) : null;

  // Sync video element(s) for both Canvas (12s loop) and Video (synced with main audio)
  useEffect(() => {
    const targetVideo = expanded ? modalVideoRef.current : videoRef.current;
    if (!targetVideo || !videoSrc || mode === 'cover') {
      setVideoReady(false);
      return;
    }

    let cancelled = false;
    setVideoReady(false);

    const canvasStart = Math.max(
      18,
      Math.min(60, Math.floor((match?.durationSeconds ?? track.durationSeconds ?? 180) * 0.3)),
    );
    const canvasEnd = canvasStart + 12;

    const onLoaded = () => {
      if (cancelled) return;
      try {
        if (mode === 'canvas') {
          const start =
            Number.isFinite(targetVideo.duration) && targetVideo.duration > canvasStart + 6
              ? canvasStart
              : 0;
          targetVideo.currentTime = start;
        } else if (audioRef.current) {
          const t = audioRef.current.currentTime;
          if (Number.isFinite(targetVideo.duration) && t < targetVideo.duration) {
            targetVideo.currentTime = t;
          }
        }
      } catch {
        // ignore seek error
      }
      setVideoReady(true);
      if (isPlaying) {
        void targetVideo.play().catch(() => {});
      }
    };

    const onTimeUpdate = () => {
      if (cancelled) return;
      if (mode === 'canvas') {
        const end = Math.min(
          canvasEnd,
          Number.isFinite(targetVideo.duration) && targetVideo.duration > 0
            ? targetVideo.duration - 0.5
            : canvasEnd,
        );
        if (targetVideo.currentTime >= end) {
          const start =
            Number.isFinite(targetVideo.duration) && targetVideo.duration > canvasStart + 6
              ? canvasStart
              : 0;
          targetVideo.currentTime = start;
        }
      }
    };

    targetVideo.addEventListener('loadedmetadata', onLoaded);
    targetVideo.addEventListener('timeupdate', onTimeUpdate);
    targetVideo.muted = true;
    targetVideo.src = videoSrc;
    targetVideo.load();

    // Sync loop with main audio in Video mode
    const syncInterval = window.setInterval(() => {
      if (cancelled || mode !== 'video' || !audioRef.current) return;
      const a = audioRef.current;
      if (targetVideo.readyState >= 2) {
        const drift = Math.abs(targetVideo.currentTime - a.currentTime);
        if (drift > 1.2 && Number.isFinite(targetVideo.duration) && a.currentTime < targetVideo.duration) {
          try {
            targetVideo.currentTime = a.currentTime;
          } catch {
            // ignore
          }
        }
        if (a.paused && !targetVideo.paused) {
          targetVideo.pause();
        } else if (!a.paused && targetVideo.paused) {
          void targetVideo.play().catch(() => {});
        }
      }
    }, 800);

    return () => {
      cancelled = true;
      window.clearInterval(syncInterval);
      targetVideo.removeEventListener('loadedmetadata', onLoaded);
      targetVideo.removeEventListener('timeupdate', onTimeUpdate);
      targetVideo.pause();
      targetVideo.removeAttribute('src');
    };
  }, [audioRef, expanded, isPlaying, match?.durationSeconds, mode, track.durationSeconds, videoSrc]);

  // Follow play/pause state
  useEffect(() => {
    const targetVideo = expanded ? modalVideoRef.current : videoRef.current;
    if (!targetVideo || mode === 'cover' || !videoSrc) return;
    if (isPlaying) {
      void targetVideo.play().catch(() => {});
    } else {
      targetVideo.pause();
    }
  }, [expanded, isPlaying, mode, videoSrc]);

  return (
    <div className="now-visual-wrap">
      {/* Mode Switcher */}
      <div className="visual-mode-bar">
        <div className="visual-mode-pills">
          <button
            type="button"
            className={`visual-pill ${mode === 'cover' ? 'active' : ''}`}
            onClick={() => onModeChange('cover')}
          >
            <Image size={13} />
            <span>Cover</span>
          </button>
          <button
            type="button"
            className={`visual-pill ${mode === 'canvas' ? 'active' : ''}`}
            onClick={() => onModeChange('canvas')}
          >
            <Sparkles size={13} />
            <span>Canvas</span>
          </button>
          <button
            type="button"
            className={`visual-pill ${mode === 'video' ? 'active' : ''}`}
            onClick={() => onModeChange('video')}
          >
            <Film size={13} />
            <span>Video</span>
          </button>
        </div>

        {mode !== 'cover' && videoSrc && (
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={() => setExpanded(true)}
            title="Perbesar Video / Canvas"
          >
            <Maximize2 size={14} />
          </button>
        )}
      </div>

      {/* Visual Surface */}
      {mode === 'cover' && (
        <img className="now-art" src={track.thumbnail} alt={track.title} />
      )}

      {mode === 'canvas' && (
        <div className="now-canvas-stage">
          <img
            className={`now-canvas-fallback ${isPlaying ? 'ken-burns' : ''}`}
            src={track.thumbnail}
            alt={track.title}
          />
          {videoSrc && !expanded && (
            <video
              ref={videoRef}
              className={`now-canvas-video ${videoReady ? 'ready' : ''}`}
              muted
              playsInline
              preload="auto"
            />
          )}
          <div className="now-canvas-scrim" />
          <div className="now-canvas-badge">
            {matching ? (
              <>
                <Loader2 size={12} className="spin" />
                <span>Mencari MV...</span>
              </>
            ) : videoSrc ? (
              <>
                <Sparkles size={12} />
                <span>Canvas MV</span>
              </>
            ) : (
              <>
                <Sparkles size={12} />
                <span>Motion Cover</span>
              </>
            )}
          </div>
        </div>
      )}

      {mode === 'video' && (
        <div className="now-video-stage">
          <img className="now-video-poster" src={track.thumbnail} alt={track.title} />
          {videoSrc && !expanded && (
            <video
              ref={videoRef}
              className={`now-video-el ${videoReady ? 'ready' : ''}`}
              muted
              playsInline
              preload="auto"
            />
          )}
          {(matching || (videoSrc && !videoReady)) && (
            <div className="now-video-status">
              <Loader2 size={20} className="spin" />
              <span>{matching ? 'Mencari Music Video...' : 'Memuat video...'}</span>
            </div>
          )}
          {!matching && !videoSrc && (
            <div className="now-video-status">
              <Film size={20} />
              <span>MV tidak ditemukan</span>
            </div>
          )}
        </div>
      )}

      {/* Cinema Expand Modal */}
      {expanded && videoSrc && (
        <div className="video-modal-backdrop" onClick={() => setExpanded(false)}>
          <div className="video-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="video-modal-head">
              <div style={{ minWidth: 0 }}>
                <div className="now-title" style={{ fontSize: '1rem' }}>
                  {loc(track.title)}
                </div>
                <div className="now-artist">{locArtists(track.artists)}</div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setExpanded(false)}
                title="Tutup"
              >
                <X size={18} />
              </button>
            </div>
            <div
              className={`video-modal-stage ${mode === 'canvas' ? 'is-canvas' : ''}`}
            >
              <video
                ref={modalVideoRef}
                className="video-modal-player"
                muted
                playsInline
                autoPlay={isPlaying}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
