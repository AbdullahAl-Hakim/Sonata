import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Track } from '@music-app/shared';
import type { CustomPlaylist } from '../storage';
import type { SonataTheme } from '../themes';

interface PlaylistModalProps {
  visible: boolean;
  theme: SonataTheme;
  playlists: CustomPlaylist[];
  trackToAdd: Track | null;
  onClose: () => void;
  onCreatePlaylist: (name: string, initialTrack?: Track | null) => void;
  onSelectPlaylist: (playlistId: string, track: Track) => void;
}

export function PlaylistModal({
  visible,
  theme,
  playlists,
  trackToAdd,
  onClose,
  onCreatePlaylist,
  onSelectPlaylist,
}: PlaylistModalProps) {
  const [name, setName] = useState('');

  const handleCreate = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed, trackToAdd);
    setName('');
    onClose();
  };

  return (
    <Modal
      visible={visible}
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
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <Text style={[styles.title, { color: theme.text }]}>
            {trackToAdd ? 'Simpan ke Playlist' : 'Buat Playlist Baru'}
          </Text>
          {trackToAdd && (
            <Text
              style={[styles.subtitle, { color: theme.textMuted }]}
              numberOfLines={1}
            >
              {trackToAdd.title}
            </Text>
          )}

          <View style={styles.inputRow}>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: theme.surfaceAlt,
                  color: theme.text,
                  borderColor: theme.border,
                },
              ]}
              value={name}
              onChangeText={setName}
              placeholder="Nama playlist baru..."
              placeholderTextColor={theme.textMuted}
              returnKeyType="done"
              onSubmitEditing={handleCreate}
            />
            <TouchableOpacity
              style={[styles.createBtn, { backgroundColor: theme.accent }]}
              onPress={handleCreate}
            >
              <Ionicons name="add" size={20} color={theme.onAccent} />
            </TouchableOpacity>
          </View>

          {trackToAdd && playlists.length > 0 && (
            <ScrollView style={styles.list}>
              {playlists.map((pl) => {
                const alreadyIn = pl.tracks.some(
                  (t) => t.videoId === trackToAdd.videoId,
                );
                return (
                  <TouchableOpacity
                    key={pl.id}
                    style={[
                      styles.plRow,
                      { borderBottomColor: theme.border },
                    ]}
                    onPress={() => {
                      onSelectPlaylist(pl.id, trackToAdd);
                      onClose();
                    }}
                  >
                    <View
                      style={[
                        styles.plIcon,
                        { backgroundColor: theme.accentSoft },
                      ]}
                    >
                      <Ionicons
                        name="musical-notes"
                        size={17}
                        color={theme.accent}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[styles.plName, { color: theme.text }]}
                        numberOfLines={1}
                      >
                        {pl.name}
                      </Text>
                      <Text
                        style={[styles.plCount, { color: theme.textMuted }]}
                      >
                        {pl.tracks.length} lagu
                      </Text>
                    </View>
                    {alreadyIn && (
                      <Ionicons
                        name="checkmark-circle"
                        size={19}
                        color={theme.accent}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    maxHeight: '75%',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 3,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    marginBottom: 10,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  createBtn: {
    width: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    marginTop: 4,
  },
  plRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
  },
  plIcon: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plName: {
    fontSize: 14,
    fontWeight: '600',
  },
  plCount: {
    fontSize: 12,
  },
});
