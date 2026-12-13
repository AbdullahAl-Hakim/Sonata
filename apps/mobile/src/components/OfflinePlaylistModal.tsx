import React, { useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  Image,
  Keyboard,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatArtists, type Track } from '@music-app/shared';
import type { SonataTheme } from '../themes';

const ANDROID_TOP_INSET =
  Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 32) : 0;

interface OfflinePlaylistModalProps {
  visible: boolean;
  theme: SonataTheme;
  tracks: Track[];
  onClose: () => void;
  onCreatePlaylist: (name: string, tracks: Track[]) => void;
}

export function OfflinePlaylistModal({
  visible,
  theme,
  tracks,
  onClose,
  onCreatePlaylist,
}: OfflinePlaylistModalProps) {
  const t = theme;
  const [nameDraft, setNameDraft] = useState('Playlist Offline');
  const [filter, setFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!visible) return;
    setNameDraft('Playlist Offline');
    setFilter('');
    setSelectedIds(new Set(tracks.map((tr) => tr.videoId)));
  }, [visible, tracks]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  const filteredTracks = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (tr) =>
        tr.title.toLowerCase().includes(q) ||
        formatArtists(tr.artists).toLowerCase().includes(q),
    );
  }, [tracks, filter]);

  const chosenTracks = useMemo(
    () => tracks.filter((tr) => selectedIds.has(tr.videoId)),
    [tracks, selectedIds],
  );

  if (!visible) return null;

  const allSelected = tracks.length > 0 && selectedIds.size === tracks.length;

  function toggleTrack(videoId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(tracks.map((tr) => tr.videoId)));
    }
  }

  function handleCreate() {
    if (chosenTracks.length === 0) return;
    const cleanName = nameDraft.trim() || 'Playlist Offline';
    onCreatePlaylist(cleanName, chosenTracks);
    onClose();
  }

  return (
    <View style={[styles.overlay, { backgroundColor: t.bg }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: t.bg }]}>
        <View
          style={[
            styles.header,
            { backgroundColor: t.headerBg, borderBottomColor: t.border },
          ]}
        >
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: t.surface }]}
            onPress={onClose}
          >
            <Ionicons name="close" size={21} color={t.text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: t.text }]}>
            Buat Playlist Offline
          </Text>
          <View style={{ width: 38 }} />
        </View>

        <View style={styles.topControls}>
          <Text style={[styles.label, { color: t.textSecondary }]}>
            Nama Playlist
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: t.surface,
                borderColor: t.border,
                color: t.text,
              },
            ]}
            value={nameDraft}
            onChangeText={setNameDraft}
            placeholder="Contoh: Lagu Offline Favorit"
            placeholderTextColor={t.textMuted}
            returnKeyType="done"
            blurOnSubmit
            onSubmitEditing={() => Keyboard.dismiss()}
          />

          <View style={styles.filterRow}>
            <View
              style={[
                styles.filterBox,
                { backgroundColor: t.surface, borderColor: t.border },
              ]}
            >
              <Ionicons name="search" size={15} color={t.textMuted} />
              <TextInput
                style={[styles.filterInput, { color: t.text }]}
                value={filter}
                onChangeText={setFilter}
                placeholder="Cari lagu offline..."
                placeholderTextColor={t.textMuted}
                returnKeyType="done"
                blurOnSubmit
                onSubmitEditing={() => Keyboard.dismiss()}
              />
              {filter.length > 0 && (
                <TouchableOpacity onPress={() => setFilter('')}>
                  <Ionicons name="close-circle" size={16} color={t.textMuted} />
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              style={[
                styles.selectAllBtn,
                { backgroundColor: t.surfaceAlt, borderColor: t.border },
              ]}
              onPress={toggleSelectAll}
            >
              <Text style={[styles.selectAllTxt, { color: t.accent }]}>
                {allSelected ? 'Batal Semua' : 'Pilih Semua'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.countTxt, { color: t.textMuted }]}>
            {chosenTracks.length} dari {tracks.length} lagu dipilih
          </Text>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
        >
          {filteredTracks.map((tr) => {
            const checked = selectedIds.has(tr.videoId);
            return (
              <TouchableOpacity
                key={tr.videoId}
                style={[styles.trackRow, { borderBottomColor: t.border }]}
                onPress={() => toggleTrack(tr.videoId)}
              >
                <Ionicons
                  name={checked ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={checked ? t.accent : t.textMuted}
                />
                <Image source={{ uri: tr.thumbnail }} style={styles.thumb} />
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.trackTitle, { color: t.text }]}
                    numberOfLines={1}
                  >
                    {tr.title}
                  </Text>
                  <Text
                    style={[styles.trackArtist, { color: t.textMuted }]}
                    numberOfLines={1}
                  >
                    {formatArtists(tr.artists)}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View
          style={[
            styles.footer,
            { backgroundColor: t.headerBg, borderTopColor: t.border },
          ]}
        >
          <TouchableOpacity
            style={[
              styles.createBtn,
              {
                backgroundColor: t.accent,
                opacity: chosenTracks.length === 0 ? 0.45 : 1,
              },
            ]}
            disabled={chosenTracks.length === 0}
            onPress={handleCreate}
          >
            <Ionicons name="add-circle-outline" size={18} color={t.onAccent} />
            <Text style={[styles.createBtnTxt, { color: t.onAccent }]}>
              Buat Playlist ({chosenTracks.length} Lagu)
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 20,
  },
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: ANDROID_TOP_INSET + 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  topControls: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  filterBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  filterInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 2,
  },
  selectAllBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  selectAllTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  countTxt: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 8,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
  },
  trackTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  trackArtist: {
    fontSize: 12,
    marginTop: 2,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    borderTopWidth: 1,
  },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
  },
  createBtnTxt: {
    fontSize: 14,
    fontWeight: '700',
  },
});
