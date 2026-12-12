import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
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
import {
  fetchAvailableGeminiModels,
  PRESET_GEMINI_MODELS,
  runSonataAi,
  type AiMusicResult,
  type GeminiModelInfo,
} from '../aiAssistant';
import type { CustomPlaylist } from '../storage';
import type { SonataTheme } from '../themes';

const ANDROID_TOP_INSET =
  Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 32) : 0;

interface AiAssistantModalProps {
  visible: boolean;
  theme: SonataTheme;
  api: StandaloneMusicClient;
  geminiApiKey: string;
  geminiModel: string;
  playlists: CustomPlaylist[];
  onClose: () => void;
  onSaveGeminiKey: (key: string) => void;
  onSelectGeminiModel: (model: string) => void;
  onCreatePlaylistWithTracks: (name: string, tracks: Track[]) => void;
  onAddTracksToPlaylist: (playlistId: string, tracks: Track[]) => void;
  onPlayTracksNow: (tracks: Track[]) => void;
  onAddTracksToQueue: (tracks: Track[]) => void;
}

const QUICK_PROMPTS = [
  'Buat playlist baru dari gambar ini',
  'Masukin lagu di gambar ini ke antrean',
  'Buatin playlist 10 lagu santai malam',
  'Rekomendasi 10 lagu J-Pop upbeat',
];

export function AiAssistantModal({
  visible,
  theme,
  api,
  geminiApiKey,
  geminiModel,
  playlists,
  onClose,
  onSaveGeminiKey,
  onSelectGeminiModel,
  onCreatePlaylistWithTracks,
  onAddTracksToPlaylist,
  onPlayTracksNow,
  onAddTracksToQueue,
}: AiAssistantModalProps) {
  const t = theme;

  const [keyDraft, setKeyDraft] = useState('');
  const [prompt, setPrompt] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string>('image/jpeg');

  const [busyStatus, setBusyStatus] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiMusicResult | null>(null);
  const [matchedTracks, setMatchedTracks] = useState<Track[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [playlistNameDraft, setPlaylistNameDraft] = useState('');

  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [availableModels, setAvailableModels] =
    useState<GeminiModelInfo[]>(PRESET_GEMINI_MODELS);
  const [loadingModels, setLoadingModels] = useState(false);
  const [customModelDraft, setCustomModelDraft] = useState('');

  async function handleLoadModels() {
    if (!geminiApiKey) return;
    setLoadingModels(true);
    try {
      const list = await fetchAvailableGeminiModels(geminiApiKey);
      if (list.length > 0) setAvailableModels(list);
    } catch (err) {
      Alert.alert(
        'Gagal Memuat Model',
        err instanceof Error ? err.message : 'Periksa koneksi atau API Key.',
      );
    } finally {
      setLoadingModels(false);
    }
  }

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
      base64: true,
      quality: 0.7,
    });
    if (!res.canceled && res.assets[0]) {
      setImageUri(res.assets[0].uri);
      setImageBase64(res.assets[0].base64 ?? null);
      setImageMime(res.assets[0].mimeType || 'image/jpeg');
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
      base64: true,
      quality: 0.7,
    });
    if (!res.canceled && res.assets[0]) {
      setImageUri(res.assets[0].uri);
      setImageBase64(res.assets[0].base64 ?? null);
      setImageMime(res.assets[0].mimeType || 'image/jpeg');
    }
  }

  function clearImage() {
    setImageUri(null);
    setImageBase64(null);
  }

  async function handleRunAi() {
    if (!prompt.trim() && !imageBase64) {
      Alert.alert(
        'Masukkan Perintah atau Gambar',
        'Pilih screenshot/foto playlist atau ketik perintah musik terlebih dahulu.',
      );
      return;
    }

    setBusyStatus(
      imageBase64
        ? 'Membaca gambar & memahami perintah...'
        : 'Meminta rekomendasi dari Sonata AI...',
    );
    setAiResult(null);
    setMatchedTracks([]);
    setSelectedIds(new Set());

    try {
      const result = await runSonataAi({
        apiKey: geminiApiKey,
        model: geminiModel,
        prompt,
        imageBase64,
        imageMimeType: imageMime,
        existingPlaylists: playlists.map((p) => p.name),
      });

      setAiResult(result);
      setPlaylistNameDraft(result.playlistName || 'Playlist Sonata AI');

      const found: Track[] = [];
      const seen = new Set<string>();
      const total = result.songs.length;

      for (let i = 0; i < total; i++) {
        const s = result.songs[i];
        setBusyStatus(`Mencocokkan lagu ${i + 1}/${total} di Sonata...`);
        const q = s.artist ? `${s.title} ${s.artist}` : s.title;
        try {
          const searchRes = await api.searchSongs(q, 2);
          const best = searchRes.tracks[0];
          if (best && !seen.has(best.videoId)) {
            seen.add(best.videoId);
            found.push(best);
          }
        } catch {
          // skip failed single song lookup
        }
      }

      setMatchedTracks(found);
      setSelectedIds(new Set(found.map((tr) => tr.videoId)));
    } catch (err) {
      Alert.alert(
        'Sonata AI Gagal',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses.',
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
    const name = playlistNameDraft.trim() || 'Playlist Sonata AI';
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

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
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
              Sonata AI
            </Text>
          </View>
          <View style={{ width: 38 }} />
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          {!geminiApiKey ? (
            <View
              style={[
                styles.card,
                { backgroundColor: t.surface, borderColor: t.border },
              ]}
            >
              <Text style={[styles.cardTitle, { color: t.text }]}>
                Aktifkan Sonata AI
              </Text>
              <Text style={[styles.helperTxt, { color: t.textMuted }]}>
                Masukkan Gemini API Key gratis dari Google AI Studio (aistudio.google.com/apikey). Key hanya disimpan lokal di HP kamu.
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                    color: t.text,
                    marginTop: 12,
                  },
                ]}
                value={keyDraft}
                onChangeText={setKeyDraft}
                placeholder="Tempel Gemini API Key (AIzaSy...)"
                placeholderTextColor={t.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  { backgroundColor: t.accent, marginTop: 10 },
                ]}
                onPress={() => {
                  if (keyDraft.trim()) {
                    onSaveGeminiKey(keyDraft.trim());
                    setKeyDraft('');
                  }
                }}
              >
                <Text style={[styles.primaryBtnTxt, { color: t.onAccent }]}>
                  Simpan & Mulai Pakai AI
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Active Model Bar + Inline Model Picker */}
              <View
                style={[
                  styles.modelBar,
                  { backgroundColor: t.surface, borderColor: t.border },
                ]}
              >
                <TouchableOpacity
                  style={styles.modelBarHeader}
                  onPress={() => setModelPickerOpen((v) => !v)}
                >
                  <View style={styles.modelBarLeft}>
                    <Ionicons
                      name="hardware-chip-outline"
                      size={16}
                      color={t.accent}
                    />
                    <Text
                      style={[styles.modelBarTxt, { color: t.text }]}
                      numberOfLines={1}
                    >
                      Model: {geminiModel}
                    </Text>
                  </View>
                  <View style={styles.modelBarRight}>
                    <Text style={[styles.changeTxt, { color: t.accent }]}>
                      {modelPickerOpen ? 'Tutup' : 'Ganti'}
                    </Text>
                    <Ionicons
                      name={modelPickerOpen ? 'chevron-up' : 'chevron-down'}
                      size={15}
                      color={t.accent}
                    />
                  </View>
                </TouchableOpacity>

                {modelPickerOpen && (
                  <View
                    style={[
                      styles.modelPickerBody,
                      { borderTopColor: t.border },
                    ]}
                  >
                    <TouchableOpacity
                      style={[
                        styles.fetchModelsBtn,
                        {
                          backgroundColor: t.accentSoft,
                          borderColor: t.accentBorder,
                        },
                      ]}
                      disabled={loadingModels}
                      onPress={handleLoadModels}
                    >
                      {loadingModels ? (
                        <ActivityIndicator size="small" color={t.accent} />
                      ) : (
                        <Ionicons
                          name="cloud-download-outline"
                          size={15}
                          color={t.accent}
                        />
                      )}
                      <Text style={[styles.changeTxt, { color: t.accent }]}>
                        {loadingModels
                          ? 'Memuat daftar model dari Google...'
                          : 'Muat Daftar Model Aktif'}
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.modelChipWrap}>
                      {availableModels.map((m) => {
                        const active = geminiModel === m.id;
                        return (
                          <TouchableOpacity
                            key={m.id}
                            style={[
                              styles.modelChip,
                              {
                                backgroundColor: active
                                  ? t.accent
                                  : t.surfaceAlt,
                                borderColor: active ? t.accent : t.border,
                              },
                            ]}
                            onPress={() => {
                              onSelectGeminiModel(m.id);
                              setModelPickerOpen(false);
                            }}
                          >
                            <Text
                              style={[
                                styles.modelChipTxt,
                                {
                                  color: active ? t.onAccent : t.textSecondary,
                                },
                              ]}
                            >
                              {m.id}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <View style={styles.customModelRow}>
                      <TextInput
                        style={[
                          styles.input,
                          {
                            flex: 1,
                            backgroundColor: t.surfaceAlt,
                            borderColor: t.border,
                            color: t.text,
                          },
                        ]}
                        value={customModelDraft}
                        onChangeText={setCustomModelDraft}
                        placeholder="Ketik model manual (misal gemini-3.5-flash-lite)"
                        placeholderTextColor={t.textMuted}
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                      <TouchableOpacity
                        style={[
                          styles.applyBtn,
                          { backgroundColor: t.accent },
                        ]}
                        onPress={() => {
                          if (customModelDraft.trim()) {
                            onSelectGeminiModel(customModelDraft.trim());
                            setCustomModelDraft('');
                            setModelPickerOpen(false);
                          }
                        }}
                      >
                        <Text
                          style={[styles.applyBtnTxt, { color: t.onAccent }]}
                        >
                          Pakai
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>

              {/* Image Picker Card */}
              <View
                style={[
                  styles.card,
                  { backgroundColor: t.surface, borderColor: t.border },
                ]}
              >
                <Text style={[styles.cardTitle, { color: t.text }]}>
                  1. Lampirkan Foto / Screenshot (Opsional)
                </Text>
                <Text style={[styles.helperTxt, { color: t.textMuted }]}>
                  Screenshot playlist Spotify, IG Story, atau foto daftar lagu.
                </Text>

                {imageUri ? (
                  <View style={styles.previewWrap}>
                    <Image
                      source={{ uri: imageUri }}
                      style={styles.previewImg}
                      resizeMode="cover"
                    />
                    <TouchableOpacity
                      style={[
                        styles.removeImgBtn,
                        { backgroundColor: t.danger },
                      ]}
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
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: t.border,
                        },
                      ]}
                      onPress={pickFromGallery}
                    >
                      <Ionicons
                        name="images-outline"
                        size={19}
                        color={t.accent}
                      />
                      <Text style={[styles.mediaBtnTxt, { color: t.text }]}>
                        Galeri
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.mediaBtn,
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: t.border,
                        },
                      ]}
                      onPress={pickFromCamera}
                    >
                      <Ionicons
                        name="camera-outline"
                        size={19}
                        color={t.accent}
                      />
                      <Text style={[styles.mediaBtnTxt, { color: t.text }]}>
                        Kamera
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                <Text
                  style={[
                    styles.cardTitle,
                    { color: t.text, marginTop: 16 },
                  ]}
                >
                  2. Perintah Kamu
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
                  placeholder='Contoh: "Buat playlist baru Santai dari gambar ini"'
                  placeholderTextColor={t.textMuted}
                  multiline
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
                        {
                          backgroundColor: t.surfaceAlt,
                          borderColor: t.border,
                        },
                      ]}
                      onPress={() => setPrompt(qp)}
                    >
                      <Text
                        style={[styles.chipTxt, { color: t.textSecondary }]}
                      >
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
                    {busyStatus || 'Proses dengan Sonata AI'}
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
                    aiResult.action === 'add_to_playlist') && (
                    <View style={{ marginTop: 10, marginBottom: 6 }}>
                      <Text
                        style={[styles.miniLabel, { color: t.textMuted }]}
                      >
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
                    Ditemukan {matchedTracks.length} dari{' '}
                    {aiResult.songs.length} lagu ({chosenTracks.length} dipilih)
                  </Text>

                  {matchedTracks.map((tr) => {
                    const checked = selectedIds.has(tr.videoId);
                    return (
                      <TouchableOpacity
                        key={tr.videoId}
                        style={[
                          styles.trackRow,
                          { borderBottomColor: t.border },
                        ]}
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
                            style={[
                              styles.primaryBtnTxt,
                              { color: t.onAccent },
                            ]}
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
                            style={[
                              styles.primaryBtnTxt,
                              { color: t.onAccent },
                            ]}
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
                            style={[
                              styles.primaryBtnTxt,
                              { color: t.onAccent },
                            ]}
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
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
    paddingBottom: 36,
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
    paddingVertical: 10,
    minHeight: 72,
    fontSize: 14,
    textAlignVertical: 'top',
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
  modelBar: {
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
    overflow: 'hidden',
  },
  modelBarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  modelBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    marginRight: 8,
  },
  modelBarTxt: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  modelBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  changeTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  modelPickerBody: {
    borderTopWidth: 1,
    padding: 12,
    gap: 10,
  },
  fetchModelsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  modelChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  modelChip: {
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  modelChipTxt: {
    fontSize: 11,
    fontWeight: '700',
  },
  customModelRow: {
    flexDirection: 'row',
    gap: 8,
  },
  applyBtn: {
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
});
