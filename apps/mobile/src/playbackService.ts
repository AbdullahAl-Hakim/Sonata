import TrackPlayer, { Event } from 'react-native-track-player';
import { musicController } from './musicController';

export async function PlaybackService() {
  TrackPlayer.addEventListener(Event.RemotePlay, () => {
    TrackPlayer.play().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemotePause, () => {
    TrackPlayer.pause().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemoteStop, () => {
    TrackPlayer.stop().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemoteSeek, ({ position }) => {
    TrackPlayer.seekTo(position).catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemoteNext, () => {
    musicController.playNext().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.RemotePrevious, () => {
    musicController.playPrev().catch(() => {});
  });

  TrackPlayer.addEventListener(Event.PlaybackQueueEnded, ({ position }) => {
    if (position > 0) {
      musicController.handleTrackEnded().catch(() => {});
    }
  });

  TrackPlayer.addEventListener(Event.RemoteDuck, async ({ paused, permanent }) => {
    if (permanent) {
      await TrackPlayer.stop().catch(() => {});
    } else if (paused) {
      await TrackPlayer.pause().catch(() => {});
    } else {
      await TrackPlayer.play().catch(() => {});
    }
  });
}
