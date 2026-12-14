import TrackPlayer, { Event } from 'react-native-track-player';
import { musicController } from './musicController';

export interface RemoteNotificationHandlers {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (position: number) => void;
}

let remoteHandlers: RemoteNotificationHandlers | null = null;

export function setRemoteNotificationHandlers(
  handlers: RemoteNotificationHandlers | null,
) {
  remoteHandlers = handlers;
}

export async function PlaybackService() {
  TrackPlayer.addEventListener(Event.RemotePlay, () => {
    if (remoteHandlers) {
      remoteHandlers.onPlay();
      return;
    }
    TrackPlayer.play().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemotePause, () => {
    if (remoteHandlers) {
      remoteHandlers.onPause();
      return;
    }
    TrackPlayer.pause().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemoteStop, () => {
    if (remoteHandlers) {
      remoteHandlers.onPause();
      return;
    }
    TrackPlayer.stop().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemoteSeek, ({ position }) => {
    if (remoteHandlers) {
      remoteHandlers.onSeek(position);
      return;
    }
    TrackPlayer.seekTo(position).catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemoteNext, () => {
    if (remoteHandlers) {
      remoteHandlers.onNext();
      return;
    }
    musicController.playNext().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemotePrevious, () => {
    if (remoteHandlers) {
      remoteHandlers.onPrev();
      return;
    }
    musicController.playPrev().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.PlaybackQueueEnded, ({ position }) => {
    if (remoteHandlers) return;
    if (position > 0) {
      musicController.handleTrackEnded().catch(() => {});
    }
  });

  TrackPlayer.addEventListener(Event.RemoteDuck, async ({ paused, permanent }) => {
    if (remoteHandlers) return;
    if (permanent) {
      await TrackPlayer.stop().catch(() => {});
    } else if (paused) {
      await TrackPlayer.pause().catch(() => {});
    } else {
      await TrackPlayer.play().catch(() => {});
    }
  });
}
