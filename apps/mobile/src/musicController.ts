import TrackPlayer, {
  AppKilledPlaybackBehavior,
  Capability,
  State,
} from 'react-native-track-player';
import * as FileSystem from 'expo-file-system';
import { formatArtists, type Track } from '@music-app/shared';
import { StandaloneMusicClient } from './innertube';
import {
  persistLastPlayback,
  type PersistedPlaybackState,
} from './storage';

export interface DownloadedTrack {
  track: Track;
  localUri: string;
  sizeBytes: number;
  downloadedAt: number;
}

export type RepeatMode = 'off' | 'all' | 'one';
export type ShuffleMode = 'off' | 'shuffle' | 'smart';
export type SleepTimerMode = 'off' | 'duration' | 'end_of_track';

export interface PlayerSnapshot {
  queue: Track[];
  currentIndex: number;
  currentTrack: Track | null;
  playingOffline: boolean;
  buffering: boolean;
  error: string | null;
  shuffle: boolean;
  shuffleMode: ShuffleMode;
  smartLoading: boolean;
  smartInjectedIds: string[];
  repeatMode: RepeatMode;
  autoRadio: boolean;
  radioLoading: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepTimerEndsAt: number | null;
  restoredPositionSec: number;
  restoredPendingLoad: boolean;
}

function shuffleWithCurrentFirst(list: Track[], currentIndex: number): Track[] {
  if (list.length <= 1) return [...list];
  const current = list[currentIndex];
  const rest = list.filter((_, i) => i !== currentIndex);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return current ? [current, ...rest] : rest;
}

class MusicController {
  private api = new StandaloneMusicClient();
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  private originalQueue: Track[] = [];
  private queue: Track[] = [];
  private currentIndex = -1;
  private playingOffline = false;
  private buffering = false;
  private error: string | null = null;
  private downloads: Record<string, DownloadedTrack> = {};
  private playRequestId = 0;

  private shuffleMode: ShuffleMode = 'off';
  private smartLoading = false;
  private smartInjectedIds = new Set<string>();
  private repeatMode: RepeatMode = 'off';
  private autoRadio = true;
  private radioLoading = false;

  private sleepTimerMode: SleepTimerMode = 'off';
  private sleepTimerEndsAt: number | null = null;
  private sleepTimerHandle: ReturnType<typeof setTimeout> | null = null;

  private restoredPendingLoad = false;
  private restoredPositionSec = 0;

  private listeners = new Set<() => void>();
  private onRecordPlay?: (track: Track) => void;

  getApi(): StandaloneMusicClient {
    return this.api;
  }

  setDownloads(downloads: Record<string, DownloadedTrack>) {
    this.downloads = downloads;
  }

  setOnRecordPlay(cb: (track: Track) => void) {
    this.onRecordPlay = cb;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  getSnapshot(): PlayerSnapshot {
    return {
      queue: this.queue,
      currentIndex: this.currentIndex,
      currentTrack:
        this.currentIndex >= 0 ? this.queue[this.currentIndex] ?? null : null,
      playingOffline: this.playingOffline,
      buffering: this.buffering,
      error: this.error,
      shuffle: this.shuffleMode !== 'off',
      shuffleMode: this.shuffleMode,
      smartLoading: this.smartLoading,
      smartInjectedIds: Array.from(this.smartInjectedIds),
      repeatMode: this.repeatMode,
      autoRadio: this.autoRadio,
      radioLoading: this.radioLoading,
      sleepTimerMode: this.sleepTimerMode,
      sleepTimerEndsAt: this.sleepTimerEndsAt,
      restoredPositionSec: this.restoredPositionSec,
      restoredPendingLoad: this.restoredPendingLoad,
    };
  }

  async savePlaybackSnapshot(positionOverrideSec?: number): Promise<void> {
    if (this.queue.length === 0 || this.currentIndex < 0) return;

    let positionSec =
      positionOverrideSec !== undefined
        ? positionOverrideSec
        : this.restoredPendingLoad
          ? this.restoredPositionSec
          : 0;

    if (positionOverrideSec === undefined && !this.restoredPendingLoad) {
      try {
        const prog = await TrackPlayer.getProgress();
        if (Number.isFinite(prog.position)) {
          positionSec = Math.max(0, Math.floor(prog.position));
        }
      } catch {
        // ignore if player not ready
      }
    }

    // Cap persisted queue to 100 tracks centered around currentIndex
    let persistedQueue = this.queue;
    let persistedIndex = this.currentIndex;
    if (this.queue.length > 100) {
      const start = Math.max(
        0,
        Math.min(this.currentIndex - 20, this.queue.length - 100),
      );
      persistedQueue = this.queue.slice(start, start + 100);
      persistedIndex = this.currentIndex - start;
    }

    await persistLastPlayback({
      queue: persistedQueue,
      currentIndex: persistedIndex,
      positionSec,
      repeatMode: this.repeatMode,
      shuffleMode: this.shuffleMode,
      autoRadio: this.autoRadio,
    }).catch(() => {});
  }

  async restorePlaybackState(
    saved: PersistedPlaybackState | null,
  ): Promise<void> {
    if (!saved || !Array.isArray(saved.queue) || saved.queue.length === 0) {
      return;
    }
    // Do not overwrite if a track is already loaded in memory
    if (this.queue.length > 0 && this.currentIndex >= 0) return;

    const safeIndex = Math.max(
      0,
      Math.min(saved.currentIndex ?? 0, saved.queue.length - 1),
    );
    const current = saved.queue[safeIndex];
    if (!current) return;

    this.queue = [...saved.queue];
    this.originalQueue = [...saved.queue];
    this.currentIndex = safeIndex;
    this.repeatMode = saved.repeatMode || 'off';
    this.shuffleMode = saved.shuffleMode || 'off';
    this.autoRadio = saved.autoRadio ?? true;
    this.playingOffline = Boolean(this.downloads[current.videoId]);

    // Check if TrackPlayer is already playing this track in the background
    let alreadyActiveInPlayer = false;
    try {
      await this.ensureSetup();
      const active = await TrackPlayer.getActiveTrack();
      if (active && active.id === current.videoId) {
        alreadyActiveInPlayer = true;
      }
    } catch {
      // ignore
    }

    if (alreadyActiveInPlayer) {
      this.restoredPendingLoad = false;
      this.restoredPositionSec = 0;
    } else {
      this.restoredPendingLoad = true;
      this.restoredPositionSec = Math.max(0, saved.positionSec || 0);
    }
    this.emit();
  }

  clearError() {
    if (this.error !== null) {
      this.error = null;
      this.emit();
    }
  }

  async ensureSetup(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        await TrackPlayer.setupPlayer({
          autoHandleInterruptions: true,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.toLowerCase().includes('already been initialized')) {
          throw err;
        }
      }

      await TrackPlayer.updateOptions({
        android: {
          appKilledPlaybackBehavior:
            AppKilledPlaybackBehavior.ContinuePlayback,
          alwaysPauseOnInterruption: true,
        },
        capabilities: [
          Capability.Play,
          Capability.Pause,
          Capability.SkipToNext,
          Capability.SkipToPrevious,
          Capability.SeekTo,
          Capability.Stop,
        ],
        compactCapabilities: [
          Capability.Play,
          Capability.Pause,
          Capability.SkipToNext,
          Capability.SkipToPrevious,
        ],
        notificationCapabilities: [
          Capability.Play,
          Capability.Pause,
          Capability.SkipToNext,
          Capability.SkipToPrevious,
          Capability.SeekTo,
        ],
        progressUpdateEventInterval: 1,
      });

      this.initialized = true;
    })().finally(() => {
      this.initPromise = null;
    });

    return this.initPromise;
  }

  private async loadAndPlayIndex(
    index: number,
    initialPositionSec = 0,
  ): Promise<void> {
    if (index < 0 || index >= this.queue.length) return;
    const target = this.queue[index];

    const reqId = ++this.playRequestId;
    this.error = null;
    this.buffering = true;
    this.currentIndex = index;
    this.restoredPendingLoad = false;
    this.restoredPositionSec = 0;
    this.emit();

    try {
      let url: string;
      let headers: Record<string, string> | undefined;
      let isLocal = false;

      const dl = this.downloads[target.videoId];
      if (dl) {
        const info = await FileSystem.getInfoAsync(dl.localUri);
        if (info.exists) {
          url = dl.localUri;
          isLocal = true;
        } else {
          const stream = await this.api.resolveAudioStream(target.videoId);
          url = stream.url;
          headers = stream.headers;
        }
      } else {
        const stream = await this.api.resolveAudioStream(target.videoId);
        url = stream.url;
        headers = stream.headers;
      }

      if (reqId !== this.playRequestId) return;

      this.playingOffline = isLocal;
      this.emit();

      await TrackPlayer.reset();
      await TrackPlayer.add({
        id: target.videoId,
        url,
        headers,
        title: target.title,
        artist: formatArtists(target.artists),
        album: target.album || 'Sonata',
        artwork: target.thumbnail || undefined,
        duration: target.durationSeconds || undefined,
      });
      if (initialPositionSec > 1) {
        await TrackPlayer.seekTo(initialPositionSec).catch(() => {});
      }
      await TrackPlayer.play();

      this.onRecordPlay?.(target);
      this.savePlaybackSnapshot(Math.floor(initialPositionSec)).catch(() => {});
    } catch (err) {
      if (reqId !== this.playRequestId) return;
      this.error =
        err instanceof Error
          ? err.message
          : 'Gagal memutar audio. Coba lagu lain atau periksa koneksi.';
      this.emit();
    } finally {
      if (reqId === this.playRequestId) {
        this.buffering = false;
        this.emit();
      }
    }
  }

  async playFromList(
    list: Track[],
    index: number,
    options?: { force?: boolean; shuffleNow?: boolean },
  ): Promise<void> {
    if (list.length === 0) return;
    const startIndex = options?.shuffleNow
      ? Math.floor(Math.random() * list.length)
      : index;
    if (startIndex < 0 || startIndex >= list.length) return;
    const target = list[startIndex];

    await this.ensureSetup();

    const activeTrack =
      this.currentIndex >= 0 ? this.queue[this.currentIndex] : null;
    const sameQueueContext =
      this.originalQueue.length === list.length &&
      this.originalQueue[startIndex]?.videoId === target.videoId;
    if (
      !options?.force &&
      !options?.shuffleNow &&
      activeTrack?.videoId === target.videoId &&
      sameQueueContext
    ) {
      await this.togglePlay();
      return;
    }

    this.originalQueue = [...list];
    this.smartInjectedIds.clear();
    if (options?.shuffleNow && this.shuffleMode === 'off') {
      this.shuffleMode = 'shuffle';
    }

    if (this.shuffleMode !== 'off') {
      this.queue = shuffleWithCurrentFirst(this.originalQueue, startIndex);
      await this.loadAndPlayIndex(0);
      if (this.shuffleMode === 'smart') {
        this.applySmartRecommendations().catch(() => {});
      }
    } else {
      this.queue = [...this.originalQueue];
      await this.loadAndPlayIndex(startIndex);
    }
  }

  async jumpToQueueIndex(index: number): Promise<void> {
    if (index < 0 || index >= this.queue.length) return;
    await this.ensureSetup();
    if (index === this.currentIndex) {
      await this.togglePlay();
      return;
    }
    await this.loadAndPlayIndex(index);
  }

  playNextInQueue(track: Track): void {
    if (this.queue.length === 0 || this.currentIndex < 0) {
      this.playFromList([track], 0).catch(() => {});
      return;
    }
    const insertAt = this.currentIndex + 1;
    this.queue = [
      ...this.queue.slice(0, insertAt),
      track,
      ...this.queue.slice(insertAt),
    ];
    this.originalQueue = [...this.originalQueue, track];
    this.emit();
    this.savePlaybackSnapshot().catch(() => {});
  }

  addToQueue(track: Track): void {
    if (this.queue.length === 0 || this.currentIndex < 0) {
      this.playFromList([track], 0).catch(() => {});
      return;
    }
    this.queue = [...this.queue, track];
    this.originalQueue = [...this.originalQueue, track];
    this.emit();
    this.savePlaybackSnapshot().catch(() => {});
  }

  removeFromQueue(index: number): void {
    if (index < 0 || index >= this.queue.length) return;
    if (index === this.currentIndex) return; // keep currently playing track safe

    const removed = this.queue[index];
    this.queue = this.queue.filter((_, i) => i !== index);
    if (index < this.currentIndex) {
      this.currentIndex -= 1;
    }
    const origIdx = this.originalQueue.findIndex(
      (t) => t.videoId === removed.videoId,
    );
    if (origIdx >= 0) {
      this.originalQueue = this.originalQueue.filter((_, i) => i !== origIdx);
    }
    this.emit();
    this.savePlaybackSnapshot().catch(() => {});
  }

  clearUpcomingQueue(): void {
    if (this.currentIndex < 0 || this.currentIndex >= this.queue.length - 1) {
      return;
    }
    const current = this.queue[this.currentIndex];
    this.queue = this.queue.slice(0, this.currentIndex + 1);
    this.originalQueue = current ? [current] : [];
    this.smartInjectedIds.clear();
    this.emit();
    this.savePlaybackSnapshot().catch(() => {});
  }

  async toggleShuffle(): Promise<ShuffleMode> {
    const current =
      this.currentIndex >= 0 ? this.queue[this.currentIndex] : null;

    if (this.shuffleMode === 'off') {
      this.shuffleMode = 'shuffle';
      this.smartInjectedIds.clear();
      if (this.queue.length > 1) {
        this.queue = shuffleWithCurrentFirst(this.queue, this.currentIndex);
        this.currentIndex = 0;
      }
      this.emit();
      return this.shuffleMode;
    }

    if (this.shuffleMode === 'shuffle') {
      this.shuffleMode = 'smart';
      this.emit();
      await this.applySmartRecommendations();
      return this.shuffleMode;
    }

    // smart -> off: remove injected tracks & restore original order
    this.shuffleMode = 'off';
    this.smartInjectedIds.clear();
    const restored =
      this.originalQueue.length > 0
        ? [...this.originalQueue]
        : this.queue.filter((t) => !this.smartInjectedIds.has(t.videoId));

    if (current) {
      const idx = restored.findIndex((t) => t.videoId === current.videoId);
      if (idx >= 0) {
        this.queue = restored;
        this.currentIndex = idx;
      } else {
        // Currently playing a smart-injected track: keep it at 0 so playback continues smoothly
        this.queue = [current, ...restored];
        this.currentIndex = 0;
      }
    } else {
      this.queue = restored;
      this.currentIndex = restored.length > 0 ? 0 : -1;
    }
    this.emit();
    return this.shuffleMode;
  }

  private async applySmartRecommendations(): Promise<void> {
    if (this.queue.length === 0 || this.smartLoading) return;
    this.smartLoading = true;
    this.emit();

    try {
      const basePool =
        this.originalQueue.length > 0 ? this.originalQueue : this.queue;
      // Pick up to 3 seeds from current track + random tracks in original queue
      const seedIds: string[] = [];
      const current =
        this.currentIndex >= 0 ? this.queue[this.currentIndex] : null;
      if (current) seedIds.push(current.videoId);
      for (const tr of basePool) {
        if (seedIds.length >= 3) break;
        if (!seedIds.includes(tr.videoId)) seedIds.push(tr.videoId);
      }

      const res = await this.api.getRecommendations(seedIds, 12);
      if (this.shuffleMode !== 'smart') return;

      const existingIds = new Set(basePool.map((t) => t.videoId));
      const candidates = res.tracks
        .filter((t) => !existingIds.has(t.videoId))
        .slice(0, Math.max(3, Math.min(8, Math.ceil(basePool.length / 2))));

      if (candidates.length === 0) return;

      // Keep played tracks (0..currentIndex) untouched, weave recommendations into upcoming tracks
      const played = this.queue.slice(0, this.currentIndex + 1);
      const upcoming = this.queue
        .slice(this.currentIndex + 1)
        .filter((t) => !this.smartInjectedIds.has(t.videoId));

      const woven: Track[] = [];
      let candIdx = 0;
      const interval = upcoming.length <= 2 ? 1 : 2;

      for (let i = 0; i < upcoming.length; i++) {
        woven.push(upcoming[i]);
        if ((i + 1) % interval === 0 && candIdx < candidates.length) {
          const rec = candidates[candIdx++];
          this.smartInjectedIds.add(rec.videoId);
          woven.push(rec);
        }
      }
      // If upcoming was short, append remaining smart picks
      while (candIdx < Math.min(candidates.length, 3)) {
        const rec = candidates[candIdx++];
        this.smartInjectedIds.add(rec.videoId);
        woven.push(rec);
      }

      this.queue = [...played, ...woven];
      this.emit();
    } catch {
      // keep normal shuffle if offline
    } finally {
      this.smartLoading = false;
      this.emit();
    }
  }

  cycleRepeatMode(): RepeatMode {
    const order: RepeatMode[] = ['off', 'all', 'one'];
    const nextIdx = (order.indexOf(this.repeatMode) + 1) % order.length;
    this.repeatMode = order[nextIdx];
    this.emit();
    return this.repeatMode;
  }

  toggleAutoRadio(): void {
    this.autoRadio = !this.autoRadio;
    this.emit();
  }

  setSleepTimerMinutes(minutes: number): void {
    this.clearSleepTimerInternal();
    if (minutes <= 0) {
      this.emit();
      return;
    }
    const ms = minutes * 60 * 1000;
    this.sleepTimerMode = 'duration';
    this.sleepTimerEndsAt = Date.now() + ms;
    this.sleepTimerHandle = setTimeout(() => {
      this.clearSleepTimerInternal();
      TrackPlayer.pause().catch(() => {});
      this.emit();
    }, ms);
    this.emit();
  }

  setSleepTimerEndOfTrack(): void {
    this.clearSleepTimerInternal();
    this.sleepTimerMode = 'end_of_track';
    this.sleepTimerEndsAt = null;
    this.emit();
  }

  cancelSleepTimer(): void {
    this.clearSleepTimerInternal();
    this.emit();
  }

  private clearSleepTimerInternal() {
    if (this.sleepTimerHandle) {
      clearTimeout(this.sleepTimerHandle);
      this.sleepTimerHandle = null;
    }
    this.sleepTimerMode = 'off';
    this.sleepTimerEndsAt = null;
  }

  async togglePlay(): Promise<void> {
    await this.ensureSetup();
    if (
      this.restoredPendingLoad &&
      this.currentIndex >= 0 &&
      this.queue[this.currentIndex]
    ) {
      await this.loadAndPlayIndex(this.currentIndex, this.restoredPositionSec);
      return;
    }
    const { state } = await TrackPlayer.getPlaybackState();
    if (state === State.Playing) {
      await TrackPlayer.pause();
      this.savePlaybackSnapshot().catch(() => {});
    } else if (
      (state === State.None || state === State.Stopped) &&
      this.currentIndex >= 0 &&
      this.queue[this.currentIndex]
    ) {
      await this.loadAndPlayIndex(this.currentIndex, this.restoredPositionSec);
    } else {
      await TrackPlayer.play();
    }
  }

  async playNext(): Promise<void> {
    if (this.queue.length === 0) return;

    if (this.currentIndex + 1 < this.queue.length) {
      await this.loadAndPlayIndex(this.currentIndex + 1);
      return;
    }

    if (this.repeatMode === 'all') {
      await this.loadAndPlayIndex(0);
      return;
    }

    if (this.autoRadio) {
      const appended = await this.appendAutoRadioTracks();
      if (appended) {
        await this.loadAndPlayIndex(this.currentIndex + 1);
        return;
      }
    }

    // Fallback wrap around when user explicitly taps Next
    await this.loadAndPlayIndex(0);
  }

  async playPrev(): Promise<void> {
    if (this.queue.length === 0) return;
    await this.ensureSetup();
    const { position } = await TrackPlayer.getProgress();
    if (position > 4) {
      await TrackPlayer.seekTo(0);
      return;
    }
    const prevIdx =
      this.currentIndex <= 0 ? this.queue.length - 1 : this.currentIndex - 1;
    await this.loadAndPlayIndex(prevIdx);
  }

  async handleTrackEnded(): Promise<void> {
    if (this.sleepTimerMode === 'end_of_track') {
      this.clearSleepTimerInternal();
      await TrackPlayer.pause().catch(() => {});
      this.emit();
      return;
    }

    if (this.repeatMode === 'one') {
      await TrackPlayer.seekTo(0).catch(() => {});
      await TrackPlayer.play().catch(() => {});
      return;
    }

    if (this.currentIndex + 1 < this.queue.length) {
      await this.loadAndPlayIndex(this.currentIndex + 1);
      return;
    }

    if (this.repeatMode === 'all' && this.queue.length > 0) {
      await this.loadAndPlayIndex(0);
      return;
    }

    if (this.autoRadio) {
      const appended = await this.appendAutoRadioTracks();
      if (appended) {
        await this.loadAndPlayIndex(this.currentIndex + 1);
      }
    }
  }

  private async appendAutoRadioTracks(): Promise<boolean> {
    const current = this.queue[this.currentIndex];
    if (!current || this.radioLoading) return false;
    this.radioLoading = true;
    this.emit();
    try {
      const res = await this.api.getRecommendations([current.videoId], 10);
      const existing = new Set(this.queue.map((t) => t.videoId));
      const fresh = res.tracks.filter((t) => !existing.has(t.videoId));
      if (fresh.length === 0) return false;
      this.queue = [...this.queue, ...fresh];
      this.originalQueue = [...this.originalQueue, ...fresh];
      this.emit();
      return true;
    } catch {
      return false;
    } finally {
      this.radioLoading = false;
      this.emit();
    }
  }

  async seekTo(seconds: number): Promise<void> {
    const safeSec = Math.max(0, seconds);
    if (this.restoredPendingLoad) {
      this.restoredPositionSec = Math.floor(safeSec);
      this.emit();
      this.savePlaybackSnapshot(this.restoredPositionSec).catch(() => {});
      return;
    }
    await this.ensureSetup();
    await TrackPlayer.seekTo(safeSec);
    this.savePlaybackSnapshot(Math.floor(safeSec)).catch(() => {});
  }
}

export const musicController = new MusicController();
