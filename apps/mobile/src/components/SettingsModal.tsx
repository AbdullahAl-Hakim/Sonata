import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SONATA_THEMES, type SonataTheme, type ThemeId } from '../themes';
import type { TextDisplayMode } from '../textLocalizer';
import {
  fetchAvailableGeminiModels,
  PRESET_GEMINI_MODELS,
  type GeminiModelInfo,
} from '../aiAssistant';

const ANDROID_TOP_INSET =
  Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 32) : 0;

interface SettingsModalProps {
  visible: boolean;
  currentTheme: SonataTheme;
  textMode: TextDisplayMode;
  geminiApiKey: string;
  geminiModel: string;
  autoRadio: boolean;
  offlineCount: number;
  offlineSizeText: string;
  onClose: () => void;
  onSelectTheme: (themeId: ThemeId) => void;
  onSelectTextMode: (mode: TextDisplayMode) => void;
  onClearTranslationCache: () => void;
  onSaveGeminiKey: (key: string) => void;
  onSelectGeminiModel: (model: string) => void;
  onToggleAutoRadio: () => void;
  onClearSearchHistory: () => void;
}

const TEXT_MODES: Array<{
  id: TextDisplayMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'original',
    label: 'Asli',
    desc: 'Tampil apa adanya dari YouTube Music (Kanji/Kana/Hangul)',
  },
  {
    id: 'romaji',
    label: 'Romaji (Latin)',
    desc: 'Nama artis & judul Jepang/Korea diubah ke bacaan huruf Latin',
  },
  {
    id: 'id',
    label: 'Indonesia',
    desc: 'Artis tetap Romaji, judul lagu & album diterjemahkan ke Indonesia',
  },
];

export function SettingsModal({
  visible,
  currentTheme,
  textMode,
  geminiApiKey,
  geminiModel,
  autoRadio,
  offlineCount,
  offlineSizeText,
  onClose,
  onSelectTheme,
  onSelectTextMode,
  onClearTranslationCache,
  onSaveGeminiKey,
  onSelectGeminiModel,
  onToggleAutoRadio,
  onClearSearchHistory,
}: SettingsModalProps) {
  const [keyDraft, setKeyDraft] = useState(geminiApiKey);
  const [showKey, setShowKey] = useState(false);
  const [modelDraft, setModelDraft] = useState(geminiModel);
  const [availableModels, setAvailableModels] =
    useState<GeminiModelInfo[]>(PRESET_GEMINI_MODELS);
  const [loadingModels, setLoadingModels] = useState(false);

  useEffect(() => {
    if (visible) {
      setKeyDraft(geminiApiKey);
      setModelDraft(geminiModel);
    }
  }, [visible, geminiApiKey, geminiModel]);

  async function handleFetchModels() {
    const activeKey = keyDraft.trim() || geminiApiKey.trim();
    if (!activeKey) {
      Alert.alert('API Key Kosong', 'Masukkan Gemini API Key terlebih dahulu.');
      return;
    }
    setLoadingModels(true);
    try {
      const list = await fetchAvailableGeminiModels(activeKey);
      if (list.length > 0) {
        setAvailableModels(list);
      } else {
        Alert.alert('Info', 'Tidak ditemukan model generateContent.');
      }
    } catch (err) {
      Alert.alert(
        'Gagal Memuat Model',
        err instanceof Error ? err.message : 'Periksa koneksi atau API Key.',
      );
    } finally {
      setLoadingModels(false);
    }
  }

  const t = currentTheme;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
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
            <Ionicons name="arrow-back" size={20} color={t.text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: t.text }]}>Pengaturan</Text>
          <View style={{ width: 38 }} />
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          {/* 1. Text / Language Display Mode */}
          <Text style={[styles.sectionTitle, { color: t.text }]}>
            Bahasa & Teks Lagu
          </Text>
          <View
            style={[
              styles.card,
              { backgroundColor: t.surface, borderColor: t.border },
            ]}
          >
            <View style={styles.segmentRow}>
              {TEXT_MODES.map((m) => {
                const active = textMode === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    style={[
                      styles.segmentBtn,
                      {
                        backgroundColor: active ? t.accent : t.surfaceAlt,
                        borderColor: active ? t.accent : t.border,
                      },
                    ]}
                    onPress={() => onSelectTextMode(m.id)}
                  >
                    <Text
                      style={[
                        styles.segmentTxt,
                        { color: active ? t.onAccent : t.textSecondary },
                      ]}
                    >
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={[styles.helperTxt, { color: t.textMuted }]}>
              {TEXT_MODES.find((m) => m.id === textMode)?.desc}
            </Text>

            <TouchableOpacity
              style={[styles.inlineAction, { borderTopColor: t.border }]}
              onPress={onClearTranslationCache}
            >
              <Ionicons name="refresh-outline" size={16} color={t.accent} />
              <Text style={[styles.inlineActionTxt, { color: t.accent }]}>
                Bersihkan Cache Terjemahan
              </Text>
            </TouchableOpacity>
          </View>

          {/* 2. Sonata AI (Gemini API Key) */}
          <Text style={[styles.sectionTitle, { color: t.text }]}>
            Sonata AI (Gemini)
          </Text>
          <View
            style={[
              styles.card,
              { backgroundColor: t.surface, borderColor: t.border },
            ]}
          >
            <View style={styles.rowBetween}>
              <Text style={[styles.label, { color: t.text }]}>
                Gemini API Key
              </Text>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor: geminiApiKey
                      ? t.accentSoft
                      : t.surfaceAlt,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusBadgeTxt,
                    { color: geminiApiKey ? t.accent : t.textMuted },
                  ]}
                >
                  {geminiApiKey ? 'Aktif' : 'Belum Diatur'}
                </Text>
              </View>
            </View>
            <Text style={[styles.helperTxt, { color: t.textMuted }]}>
              Disimpan lokal di HP untuk fitur baca screenshot playlist &
              rekomendasi AI (gratis di Google AI Studio).
            </Text>

            <View style={styles.keyInputRow}>
              <TextInput
                style={[
                  styles.keyInput,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                    color: t.text,
                  },
                ]}
                value={keyDraft}
                onChangeText={setKeyDraft}
                placeholder="AIzaSy..."
                placeholderTextColor={t.textMuted}
                secureTextEntry={!showKey}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TouchableOpacity
                style={[styles.eyeBtn, { backgroundColor: t.surfaceAlt }]}
                onPress={() => setShowKey((v) => !v)}
              >
                <Ionicons
                  name={showKey ? 'eye-off-outline' : 'eye-outline'}
                  size={18}
                  color={t.textSecondary}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: t.accent }]}
              onPress={() => onSaveGeminiKey(keyDraft)}
            >
              <Text style={[styles.saveBtnTxt, { color: t.onAccent }]}>
                Simpan API Key
              </Text>
            </TouchableOpacity>

            <View
              style={[
                styles.modelSection,
                { borderTopColor: t.border },
              ]}
            >
              <View style={styles.rowBetween}>
                <Text style={[styles.label, { color: t.text }]}>Model AI</Text>
                <TouchableOpacity
                  style={styles.refreshModelBtn}
                  disabled={loadingModels}
                  onPress={handleFetchModels}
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
                  <Text style={[styles.refreshModelTxt, { color: t.accent }]}>
                    {loadingModels ? 'Memuat...' : 'Muat Daftar Model'}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.modelChipWrap}>
                {availableModels.map((m) => {
                  const active = geminiModel === m.id;
                  return (
                    <TouchableOpacity
                      key={m.id}
                      style={[
                        styles.modelChip,
                        {
                          backgroundColor: active ? t.accent : t.surfaceAlt,
                          borderColor: active ? t.accent : t.border,
                        },
                      ]}
                      onPress={() => {
                        setModelDraft(m.id);
                        onSelectGeminiModel(m.id);
                      }}
                    >
                      <Text
                        style={[
                          styles.modelChipTxt,
                          { color: active ? t.onAccent : t.textSecondary },
                        ]}
                      >
                        {m.id}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.keyInputRow}>
                <TextInput
                  style={[
                    styles.keyInput,
                    {
                      backgroundColor: t.surfaceAlt,
                      borderColor: t.border,
                      color: t.text,
                    },
                  ]}
                  value={modelDraft}
                  onChangeText={setModelDraft}
                  placeholder="Atau ketik nama model manual..."
                  placeholderTextColor={t.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <TouchableOpacity
                  style={[styles.applyModelBtn, { backgroundColor: t.accent }]}
                  onPress={() => {
                    if (modelDraft.trim()) {
                      onSelectGeminiModel(modelDraft.trim());
                    }
                  }}
                >
                  <Text style={[styles.saveBtnTxt, { color: t.onAccent }]}>
                    Pakai
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* 3. Theme Picker */}
          <Text style={[styles.sectionTitle, { color: t.text }]}>
            Tema Sonata
          </Text>
          <View
            style={[
              styles.card,
              { backgroundColor: t.surface, borderColor: t.border },
            ]}
          >
            {SONATA_THEMES.map((item) => {
              const selected = item.id === t.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.themeRow,
                    {
                      backgroundColor: selected ? t.accentSoft : 'transparent',
                      borderColor: selected ? t.accentBorder : t.border,
                    },
                  ]}
                  onPress={() => onSelectTheme(item.id)}
                >
                  <View
                    style={[
                      styles.swatchBg,
                      { backgroundColor: item.bg, borderColor: item.border },
                    ]}
                  >
                    <View
                      style={[
                        styles.swatchAccent,
                        { backgroundColor: item.accent },
                      ]}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.themeName, { color: t.text }]}>
                      {item.name}
                    </Text>
                    <Text style={[styles.themeSub, { color: t.textMuted }]}>
                      {item.subtitle}
                    </Text>
                  </View>
                  {selected && (
                    <Ionicons
                      name="checkmark-circle"
                      size={21}
                      color={t.accent}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* 4. Playback & Storage */}
          <Text style={[styles.sectionTitle, { color: t.text }]}>
            Pemutaran & Penyimpanan
          </Text>
          <View
            style={[
              styles.card,
              { backgroundColor: t.surface, borderColor: t.border },
            ]}
          >
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={[styles.label, { color: t.text }]}>Auto-Radio</Text>
                <Text style={[styles.helperTxt, { color: t.textMuted }]}>
                  Otomatis memutar lagu serupa saat antrean habis.
                </Text>
              </View>
              <Switch
                value={autoRadio}
                onValueChange={onToggleAutoRadio}
                trackColor={{ false: t.surfaceAlt, true: t.accentSoft }}
                thumbColor={autoRadio ? t.accent : t.textMuted}
              />
            </View>

            <View
              style={[
                styles.dividerRow,
                { borderTopColor: t.border },
              ]}
            >
              <Text style={[styles.label, { color: t.text }]}>
                Lagu Offline Tersimpan
              </Text>
              <Text style={[styles.helperTxt, { color: t.textSecondary }]}>
                {offlineCount} lagu ({offlineSizeText})
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.inlineAction, { borderTopColor: t.border }]}
              onPress={onClearSearchHistory}
            >
              <Ionicons name="trash-outline" size={16} color={t.danger} />
              <Text style={[styles.inlineActionTxt, { color: t.danger }]}>
                Hapus Semua Riwayat Pencarian
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.versionTxt, { color: t.textMuted }]}>
            Sonata v0.3.3 • Personal Music Player
          </Text>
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
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  content: {
    padding: 16,
    paddingBottom: 36,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 8,
    marginTop: 6,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  segmentTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  helperTxt: {
    fontSize: 12,
    lineHeight: 17,
  },
  label: {
    fontSize: 14,
    fontWeight: '700',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
  },
  statusBadgeTxt: {
    fontSize: 11,
    fontWeight: '700',
  },
  keyInputRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  keyInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  eyeBtn: {
    width: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtn: {
    marginTop: 10,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  saveBtnTxt: {
    fontSize: 13,
    fontWeight: '700',
  },
  modelSection: {
    borderTopWidth: 1,
    marginTop: 14,
    paddingTop: 14,
  },
  refreshModelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  refreshModelTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  modelChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 8,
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
  applyModelBtn: {
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  swatchBg: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchAccent: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  themeName: {
    fontSize: 14,
    fontWeight: '700',
  },
  themeSub: {
    fontSize: 11,
    marginTop: 2,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    marginTop: 12,
    paddingTop: 12,
  },
  inlineAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderTopWidth: 1,
    marginTop: 12,
    paddingTop: 12,
  },
  inlineActionTxt: {
    fontSize: 13,
    fontWeight: '700',
  },
  versionTxt: {
    textAlign: 'center',
    fontSize: 12,
    marginTop: 6,
  },
});
