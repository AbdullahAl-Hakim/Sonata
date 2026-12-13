import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import * as ImagePicker from 'expo-image-picker';
import { formatArtists, type Track } from '@music-app/shared';
import type { StandaloneMusicClient } from '../innertube';
import { runLocalSonataAi, type AiMusicResult } from '../aiAssistant';
import type { CustomPlaylist } from '../storage';
import type { SonataTheme } from '../themes';

const ANDROID_TOP_INSET =
  Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 32) : 0;

interface AiAssistantModalProps {
  visible: boolean;
  theme: SonataTheme;
  api: StandaloneMusicClient;
  playlists: CustomPlaylist[];
  onClose: () => void;
  onCreatePlaylistWithTracks: (name: string, tracks: Track[]) => void;
  onAddTracksToPlaylist: (playlistId: string, tracks: Track[]) => void;
  onPlayTracksNow: (tracks: Track[]) => void;
  onAddTracksToQueue: (tracks: Track[]) => void;
}

const QUICK_PROMPTS = [
  'Buat playlist baru dari gambar ini',
  'Carikan 12 lagu J-Pop',
  'Buatin playlist 15 lagu anime',
  'Putar lagu santai malam',
];

export function AiAssistantModal({
  visible,
  theme,
  api,
  playlists,
  onClose,
  onCreatePlaylistWithTracks,
  onAddTracksToPlaylist,
  onPlayTracksNow,
  onAddTracksToQueue,
}: AiAssistantModalProps) {
  const t = theme;

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  const [prompt, setPrompt] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);

  const [busyStatus, setBusyStatus] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiMusicResult | null>(null);
  const [matchedTracks, setMatchedTracks] = useState<Track[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [playlistNameDraft, setPlaylistNameDraft] = useState('');

  async function pickFromGallery() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Izin Galeri Diperlukan',
        'Izinkan akses galeri untuk memilih screenshot playlist.',
      );
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (!res.canceled && res.assets[0]) {
      setImageUri(res.assets[0].uri);
    }
  }

  async function pickFromCamera() {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Izin Kamera Diperlukan',
        'Izinkan akses kamera untuk memotret daftar lagu.',
      );
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      quality: 0.9,
    });
    if (!res.canceled && res.assets[0]) {
      setImageUri(res.assets[0].uri);
    }
  }

  function clearImage() {
    setImageUri(null);
  }

  async function handleRunAi() {
    if (!prompt.trim() && !imageUri) {
      Alert.alert(
        'Masukkan Perintah atau Gambar',
        'Pilih screenshot/foto playlist atau ketik perintah musik terlebih dahulu.',
      );
      return;
    }

    setBusyStatus(
      imageUri
        ? 'Membaca teks dari gambar secara lokal...'
        : 'Mencari rekomendasi lagu...',
    );
    setAiResult(null);
    setMatchedTracks([]);
    setSelectedIds(new Set());

    try {
      const result = await runLocalSonataAi({
        api,
        prompt,
        imageUri,
        existingPlaylists: playlists.map((p) => p.name),
        onProgress: (status) => setBusyStatus(status),
      });

      const found = result.resolvedTracks ?? [];
      setAiResult(result);
      setPlaylistNameDraft(result.playlistName || 'Playlist Sonata');
      setMatchedTracks(found);
      setSelectedIds(new Set(found.map((tr) => tr.videoId)));
    } catch (err) {
      Alert.alert(
        'Sonata AI Gagal',
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat memproses.',
      );
    } finally {
      setBusyStatus(null);
    }
  }

  function toggleSelectTrack(videoId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  }

  const chosenTracks = matchedTracks.filter((tr) =>
    selectedIds.has(tr.videoId),
  );

  function executeCreatePlaylist() {
    if (chosenTracks.length === 0) return;
    const name = playlistNameDraft.trim() || 'Playlist Sonata';
    onCreatePlaylistWithTracks(name, chosenTracks);
    onClose();
  }

  function executeAddToExistingPlaylist() {
    if (chosenTracks.length === 0) return;
    const targetName = (playlistNameDraft || aiResult?.playlistName || '')
      .trim()
      .toLowerCase();
    const match = playlists.find(
      (p) => p.name.toLowerCase() === targetName,
    );
    if (match) {
      onAddTracksToPlaylist(match.id, chosenTracks);
      onClose();
    } else {
      executeCreatePlaylist();
    }
  }

  function executePlayNow() {
    if (chosenTracks.length === 0) return;
    onPlayTracksNow(chosenTracks);
    onClose();
  }

  function executeAddQueue() {
    if (chosenTracks.length === 0) return;
    onAddTracksToQueue(chosenTracks);
    onClose();
  }

  if (!visible) return null;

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
          <View style={styles.headerTitleRow}>
            <Ionicons name="sparkles" size={17} color={t.accent} />
            <Text style={[styles.headerTitle, { color: t.text }]}>
              Sonata AI Lokal
            </Text>
          </View>
          <View style={{ width: 38 }} />
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.content}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          overScrollMode="always"
        >
          {/* Local Mode Info Banner */}
          <View
            style={[
              styles.modeBanner,
              { backgroundColor: t.surface, borderColor: t.border },
            ]}
          >
            <Ionicons name="hardware-chip-outline" size={16} color={t.accent} />
            <Text style={[styles.modeBannerTxt, { color: t.textSecondary }]}>
              OCR On-Device (Latin & Jepang) + Rekomendasi YouTube Music • Tanpa API Key
            </Text>
          </View>

          {/* Image Picker & Prompt Card */}
          <View
            style={[
              styles.card,
              { backgroundColor: t.surface, borderColor: t.border },
            ]}
          >
            <Text style={[styles.cardTitle, { color: t.text }]}>
              1. Lampirkan Screenshot Playlist (Opsional)
            </Text>
            <Text style={[styles.helperTxt, { color: t.textMuted }]}>
              Screenshot Spotify, YouTube Music, Apple Music, atau catatan daftar lagu.
            </Text>

            {imageUri ? (
              <View style={styles.previewWrap}>
                <Image
                  source={{ uri: imageUri }}
                  style={styles.previewImg}
                  resizeMode="cover"
                />
                <TouchableOpacity
                  style={[styles.removeImgBtn, { backgroundColor: t.danger }]}
                  onPress={clearImage}
                >
                  <Ionicons name="close" size={16} color="#ffffff" />
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.mediaBtnRow}>
                <TouchableOpacity
                  style={[
                    styles.mediaBtn,
                    { backgroundColor: t.surfaceAlt, borderColor: t.border },
                  ]}
                  onPress={pickFromGallery}
                >
                  <Ionicons name="images-outline" size={19} color={t.accent} />
                  <Text style={[styles.mediaBtnTxt, { color: t.text }]}>
                    Galeri
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.mediaBtn,
                    { backgroundColor: t.surfaceAlt, borderColor: t.border },
                  ]}
                  onPress={pickFromCamera}
                >
                  <Ionicons name="camera-outline" size={19} color={t.accent} />
                  <Text style={[styles.mediaBtnTxt, { color: t.text }]}>
                    Kamera
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <Text
              style={[styles.cardTitle, { color: t.text, marginTop: 16 }]}
            >
              2. Perintah atau Genre Lagu
            </Text>
            <TextInput
              style={[
                styles.promptInput,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                  color: t.text,
                },
              ]}
              value={prompt}
              onChangeText={setPrompt}
              placeholder='Contoh: "Carikan lagu J-Pop" atau "Buat playlist dari gambar ini"'
              placeholderTextColor={t.textMuted}
              returnKeyType="done"
              blurOnSubmit
              onSubmitEditing={() => Keyboard.dismiss()}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {QUICK_PROMPTS.map((qp) => (
                <TouchableOpacity
                  key={qp}
                  style={[
                    styles.chip,
                    { backgroundColor: t.surfaceAlt, borderColor: t.border },
                  ]}
                  onPress={() => setPrompt(qp)}
                >
                  <Text style={[styles.chipTxt, { color: t.textSecondary }]}>
                    {qp}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={[
                styles.primaryBtn,
                {
                  backgroundColor: t.accent,
                  opacity: busyStatus ? 0.6 : 1,
                },
              ]}
              disabled={Boolean(busyStatus)}
              onPress={handleRunAi}
            >
              {busyStatus ? (
                <ActivityIndicator color={t.onAccent} size="small" />
              ) : (
                <Ionicons name="sparkles" size={17} color={t.onAccent} />
              )}
              <Text style={[styles.primaryBtnTxt, { color: t.onAccent }]}>
                {busyStatus || 'Proses Sekarang'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* AI Result & Matched Tracks */}
          {aiResult && (
            <View
              style={[
                styles.card,
                { backgroundColor: t.surface, borderColor: t.border },
              ]}
            >
              <Text style={[styles.aiReply, { color: t.text }]}>
                {aiResult.reply}
              </Text>

              {(aiResult.action === 'create_playlist' ||
                aiResult.action === 'add_to_playlist' ||
                matchedTracks.length > 0) && (
                <View style={{ marginTop: 10, marginBottom: 6 }}>
                  <Text style={[styles.miniLabel, { color: t.textMuted }]}>
                    Nama Playlist
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: t.surfaceAlt,
                        borderColor: t.border,
                        color: t.text,
                      },
                    ]}
                    value={playlistNameDraft}
                    onChangeText={setPlaylistNameDraft}
                    placeholder="Nama playlist..."
                    placeholderTextColor={t.textMuted}
                  />
                </View>
              )}

              <Text
                style={[
                  styles.miniLabel,
                  { color: t.textMuted, marginTop: 10 },
                ]}
              >
                Ditemukan {matchedTracks.length} lagu ({chosenTracks.length}{' '}
                dipilih)
              </Text>

              {matchedTracks.map((tr) => {
                const checked = selectedIds.has(tr.videoId);
                return (
                  <TouchableOpacity
                    key={tr.videoId}
                    style={[styles.trackRow, { borderBottomColor: t.border }]}
                    onPress={() => toggleSelectTrack(tr.videoId)}
                  >
                    <Ionicons
                      name={checked ? 'checkbox' : 'square-outline'}
                      size={21}
                      color={checked ? t.accent : t.textMuted}
                    />
                    <Image
                      source={{ uri: tr.thumbnail }}
                      style={styles.thumb}
                    />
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

              {chosenTracks.length > 0 && (
                <View style={styles.resultActions}>
                  {aiResult.action === 'add_to_playlist' ? (
                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        { backgroundColor: t.accent },
                      ]}
                      onPress={executeAddToExistingPlaylist}
                    >
                      <Ionicons
                        name="albums-outline"
                        size={17}
                        color={t.onAccent}
                      />
                      <Text
                        style={[styles.primaryBtnTxt, { color: t.onAccent }]}
                      >
                        Simpan ke "{playlistNameDraft || 'Playlist'}"
                      </Text>
                    </TouchableOpacity>
                  ) : aiResult.action === 'play_queue' ? (
                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        { backgroundColor: t.accent },
                      ]}
                      onPress={executePlayNow}
                    >
                      <Ionicons name="play" size={17} color={t.onAccent} />
                      <Text
                        style={[styles.primaryBtnTxt, { color: t.onAccent }]}
                      >
                        Putar {chosenTracks.length} Lagu Sekarang
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        { backgroundColor: t.accent },
                      ]}
                      onPress={executeCreatePlaylist}
                    >
                      <Ionicons
                        name="add-circle-outline"
                        size={18}
                        color={t.onAccent}
                      />
                      <Text
                        style={[styles.primaryBtnTxt, { color: t.onAccent }]}
                      >
                        Buat Playlist ({chosenTracks.length} Lagu)
                      </Text>
                    </TouchableOpacity>
                  )}

                  <View style={styles.secondaryActionRow}>
                    <TouchableOpacity
                      style={[
                        styles.secBtn,
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: t.border,
                        },
                      ]}
                      onPress={executePlayNow}
                    >
                      <Ionicons name="play" size={15} color={t.accent} />
                      <Text style={[styles.secBtnTxt, { color: t.text }]}>
                        Putar
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.secBtn,
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: t.border,
                        },
                      ]}
                      onPress={executeAddQueue}
                    >
                      <Ionicons
                        name="list-outline"
                        size={15}
                        color={t.accent}
                      />
                      <Text style={[styles.secBtnTxt, { color: t.text }]}>
                        + Antrean
                      </Text>
                    </TouchableOpacity>
                    {aiResult.action === 'play_queue' && (
                      <TouchableOpacity
                        style={[
                          styles.secBtn,
                          {
                            backgroundColor: t.surfaceAlt,
                            borderColor: t.border,
                          },
                        ]}
                        onPress={executeCreatePlaylist}
                      >
                        <Ionicons
                          name="albums-outline"
                          size={15}
                          color={t.accent}
                        />
                        <Text style={[styles.secBtnTxt, { color: t.text }]}>
                          + Playlist
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
            </View>
          )}
        </ScrollView>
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
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  content: {
    padding: 16,
    paddingBottom: 64,
    flexGrow: 1,
  },
  modeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  modeBannerTxt: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 15,
    marginBottom: 16,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 4,
  },
  helperTxt: {
    fontSize: 12,
    lineHeight: 18,
  },
  mediaBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  mediaBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  mediaBtnTxt: {
    fontSize: 13,
    fontWeight: '700',
  },
  previewWrap: {
    marginTop: 12,
    position: 'relative',
  },
  previewImg: {
    width: '100%',
    height: 180,
    borderRadius: 12,
  },
  removeImgBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  promptInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 14,
    marginTop: 6,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 10,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipTxt: {
    fontSize: 12,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
    marginTop: 4,
  },
  primaryBtnTxt: {
    fontSize: 14,
    fontWeight: '700',
  },
  aiReply: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  miniLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
  thumb: {
    width: 42,
    height: 42,
    borderRadius: 7,
  },
  trackTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  trackArtist: {
    fontSize: 11,
    marginTop: 2,
  },
  resultActions: {
    marginTop: 14,
    gap: 10,
  },
  secondaryActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  secBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  secBtnTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
});
