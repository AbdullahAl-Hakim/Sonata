import React from 'react';
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatArtists, type Track } from '@music-app/shared';
import type { SonataTheme } from '../themes';

interface TrackActionSheetProps {
  track: Track | null;
  theme: SonataTheme;
  isLiked: boolean;
  isDownloaded: boolean;
  canRemoveFromPlaylist?: boolean;
  onClose: () => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onViewArtist?: (artistName: string) => void;
  onRemoveFromPlaylist?: (track: Track) => void;
  sleepBadge?: string;
  onOpenSleepTimer?: () => void;
}

export function TrackActionSheet({
  track,
  theme,
  isLiked,
  isDownloaded,
  canRemoveFromPlaylist,
  onClose,
  onPlayNext,
  onAddToQueue,
  onAddToPlaylist,
  onToggleLike,
  onDownload,
  onViewArtist,
  onRemoveFromPlaylist,
  sleepBadge,
  onOpenSleepTimer,
}: TrackActionSheetProps) {
  if (!track) return null;

  const primaryArtist = track.artists[0]?.trim();

  const actions: Array<{
    key: string;
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    color?: string;
    onPress: () => void;
  }> = [
    {
      key: 'play_next',
      icon: 'play-skip-forward-outline',
      label: 'Putar Berikutnya',
      onPress: () => {
        onPlayNext(track);
        onClose();
      },
    },
    {
      key: 'queue',
      icon: 'list-outline',
      label: 'Tambah ke Antrean',
      onPress: () => {
        onAddToQueue(track);
        onClose();
      },
    },
    {
      key: 'playlist',
      icon: 'albums-outline',
      label: 'Tambah ke Playlist',
      onPress: () => {
        onClose();
        onAddToPlaylist(track);
      },
    },
    {
      key: 'like',
      icon: isLiked ? 'heart' : 'heart-outline',
      label: isLiked ? 'Hapus dari Favorit' : 'Tambahkan ke Favorit',
      color: isLiked ? theme.accent : undefined,
      onPress: () => {
        onToggleLike(track);
        onClose();
      },
    },
    {
      key: 'download',
      icon: isDownloaded ? 'checkmark-circle' : 'download-outline',
      label: isDownloaded ? 'Sudah Tersimpan Offline' : 'Unduh untuk Offline',
      color: isDownloaded ? theme.accent : undefined,
      onPress: () => {
        if (!isDownloaded) onDownload(track);
        onClose();
      },
    },
  ];

  if (primaryArtist && onViewArtist) {
    actions.push({
      key: 'view_artist',
      icon: 'person-outline',
      label: `Lihat Artis (${primaryArtist})`,
      onPress: () => {
        onClose();
        onViewArtist(primaryArtist);
      },
    });
  }

  if (onOpenSleepTimer) {
    actions.push({
      key: 'sleep_timer',
      icon: 'moon-outline',
      label: sleepBadge ? `Sleep Timer (${sleepBadge})` : 'Sleep Timer',
      color: sleepBadge ? theme.accent : undefined,
      onPress: () => {
        onClose();
        onOpenSleepTimer();
      },
    });
  }

  if (canRemoveFromPlaylist && onRemoveFromPlaylist) {
    actions.push({
      key: 'remove_pl',
      icon: 'trash-outline',
      label: 'Hapus dari Playlist ini',
      color: theme.danger,
      onPress: () => {
        onRemoveFromPlaylist(track);
        onClose();
      },
    });
  }

  return (
    <Modal
      visible={Boolean(track)}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: theme.overlay }]}
        onPress={onClose}
      >
        <Pressable
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />
          <View
            style={[styles.headerRow, { borderBottomColor: theme.border }]}
          >
            <Image source={{ uri: track.thumbnail }} style={styles.thumb} />
            <View style={{ flex: 1 }}>
              <Text
                style={[styles.title, { color: theme.text }]}
                numberOfLines={1}
              >
                {track.title}
              </Text>
              <Text
                style={[styles.artist, { color: theme.textMuted }]}
                numberOfLines={1}
              >
                {formatArtists(track.artists)}
              </Text>
            </View>
          </View>

          {actions.map((item) => (
            <TouchableOpacity
              key={item.key}
              style={styles.actionRow}
              onPress={item.onPress}
            >
              <Ionicons
                name={item.icon}
                size={21}
                color={item.color ?? theme.textSecondary}
              />
              <Text
                style={[
                  styles.actionLabel,
                  { color: item.color ?? theme.text },
                ]}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    paddingBottom: 28,
    paddingTop: 10,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    marginBottom: 6,
  },
  thumb: {
    width: 46,
    height: 46,
    borderRadius: 8,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  artist: {
    fontSize: 12,
    marginTop: 2,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  actionLabel: {
    fontSize: 15,
    fontWeight: '500',
  },
});
