import React, { useMemo, useRef, useState } from 'react';
import {
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  decodePairingCode,
  encodePairingCode,
  formatArtists,
  formatSeconds,
  type ConnectPairingInfo,
  type DeviceInfo,
  type PlaybackSnapshot,
  type RemoteCommand,
} from '@music-app/shared';
import type { SonataTheme } from '../themes';

interface ConnectModalProps {
  visible: boolean;
  theme: SonataTheme;
  pairing: ConnectPairingInfo | null;
  connected: boolean;
  deviceId: string;
  devices: DeviceInfo[];
  activePlayerId: string | null;
  remotePlayback: PlaybackSnapshot | null;
  lastSyncedAt: number | null;
  onClose: () => void;
  onSavePairing: (info: ConnectPairingInfo) => void;
  onClearPairing: () => void;
  onSendCommand: (cmd: RemoteCommand, targetDeviceId?: string) => void;
  onHandoffTo: (targetDeviceId: string) => void;
  onSyncNow: () => void;
  eqAvailable?: boolean;
  eqPreset?: string;
  onOpenEqualizer?: () => void;
}

export function ConnectModal({
  visible,
  theme,
  pairing,
  connected,
  deviceId,
  devices,
  activePlayerId,
  remotePlayback,
  lastSyncedAt,
  onClose,
  onSavePairing,
  onClearPairing,
  onSendCommand,
  onHandoffTo,
  onSyncNow,
  eqAvailable,
  eqPreset,
  onOpenEqualizer,
}: ConnectModalProps) {
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [inputCode, setInputCode] = useState(
    pairing ? encodePairingCode(pairing) : '',
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [scanningQr, setScanningQr] = useState(false);
  const scanLockRef = useRef(false);
  const [cameraPerm, requestCameraPerm] = useCameraPermissions();

  const desktopDevice = devices.find((d) => d.platform === 'desktop') ?? null;
  const remoteTrack =
    remotePlayback && remotePlayback.currentIndex >= 0
      ? remotePlayback.queue[remotePlayback.currentIndex] ?? null
      : null;

  async function handleStartScan() {
    setErrorText(null);
    if (!cameraPerm?.granted) {
      const res = await requestCameraPerm();
      if (!res.granted) {
        setErrorText('Izin kamera dibutuhkan untuk scan QR Code dari Sonata Desktop.');
        return;
      }
    }
    scanLockRef.current = false;
    setScanningQr(true);
  }

  function handleBarcodeScanned(data: string) {
    if (scanLockRef.current) return;
    const parsed = decodePairingCode(data);
    if (!parsed) {
      setErrorText('QR Code bukan kode pairing Sonata Desktop.');
      return;
    }
    scanLockRef.current = true;
    setScanningQr(false);
    setErrorText(null);
    setInputCode(encodePairingCode(parsed));
    onSavePairing(parsed);
  }

  function handlePair() {
    const parsed = decodePairingCode(inputCode);
    if (!parsed) {
      setErrorText(
        'Format tidak valid. Tempel kode dari Desktop (contoh: sonata://192.168.1.5:17890?token=XXXX).',
      );
      return;
    }
    setErrorText(null);
    onSavePairing(parsed);
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.head}>
            <View style={styles.titleRow}>
              <Ionicons name="wifi" size={20} color={theme.accent} />
              <Text style={styles.title}>Sonata Connect</Text>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor: connected
                      ? 'rgba(16,185,129,0.16)'
                      : theme.surfaceAlt,
                  },
                ]}
              >
                <Text
                  style={{
                    color: connected ? '#10b981' : theme.textMuted,
                    fontSize: 11,
                    fontWeight: '700',
                  }}
                >
                  {connected ? 'Terhubung' : pairing ? 'Menyambung...' : 'Belum Paired'}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={theme.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Pairing Section */}
            <Text style={styles.sectionLabel}>PAIRING LAPTOP (1 WI-FI YANG SAMA)</Text>
            <Text style={styles.helperText}>
              Buka Sonata Desktop → ikon Wi-Fi di pojok kanan bawah → Scan QR Code di layar Laptop (atau tempel kodenya manual). Setelah tersambung sekali, selanjutnya HP akan auto-reconnect otomatis.
            </Text>

            {scanningQr ? (
              <View style={styles.scannerBox}>
                <CameraView
                  style={styles.camera}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={(event) => {
                    if (event?.data) handleBarcodeScanned(event.data);
                  }}
                />
                <View style={styles.scannerOverlay} pointerEvents="none">
                  <View style={styles.scannerFrame} />
                  <Text style={styles.scannerHint}>
                    Arahkan ke QR Code di Sonata Desktop
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.cancelScanBtn}
                  onPress={() => setScanningQr(false)}
                >
                  <Ionicons name="close" size={16} color="#fff" />
                  <Text style={styles.cancelScanText}>Tutup Kamera</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.scanBtn}
                onPress={handleStartScan}
              >
                <Ionicons name="qr-code-outline" size={18} color={theme.onAccent} />
                <Text style={styles.primaryBtnText}>Scan QR Code Desktop</Text>
              </TouchableOpacity>
            )}

            <TextInput
              style={styles.input}
              placeholder="Atau tempel: sonata://192.168.x.x:17890?token=..."
              placeholderTextColor={theme.textMuted}
              value={inputCode}
              onChangeText={setInputCode}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {errorText && <Text style={styles.errorText}>{errorText}</Text>}
            <View style={styles.btnRow}>
              <TouchableOpacity style={styles.primaryBtn} onPress={handlePair}>
                <Ionicons name="link" size={16} color={theme.onAccent} />
                <Text style={styles.primaryBtnText}>
                  {pairing ? 'Perbarui & Sambungkan' : 'Hubungkan'}
                </Text>
              </TouchableOpacity>
              {pairing && (
                <TouchableOpacity
                  style={styles.dangerBtn}
                  onPress={() => {
                    onClearPairing();
                    setInputCode('');
                  }}
                >
                  <Text style={styles.dangerBtnText}>Putuskan</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Remote Controller for Desktop */}
            {connected && desktopDevice && (
              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <View style={styles.titleRow}>
                    <Ionicons name="laptop-outline" size={18} color={theme.accent} />
                    <Text style={styles.cardTitle}>Remote {desktopDevice.name}</Text>
                  </View>
                  <TouchableOpacity style={styles.smallBtn} onPress={onSyncNow}>
                    <Ionicons name="sync" size={14} color={theme.accent} />
                    <Text style={styles.smallBtnText}>Sync Akun</Text>
                  </TouchableOpacity>
                </View>

                {remoteTrack ? (
                  <View style={styles.nowRow}>
                    <Image
                      source={{ uri: remoteTrack.thumbnail }}
                      style={styles.nowThumb}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.nowTitle} numberOfLines={1}>
                        {remoteTrack.title}
                      </Text>
                      <Text style={styles.nowSub} numberOfLines={1}>
                        {formatArtists(remoteTrack.artists)} •{' '}
                        {formatSeconds(remotePlayback?.positionSec ?? 0)} /{' '}
                        {formatSeconds(remotePlayback?.durationSec ?? 0)}
                      </Text>
                    </View>
                  </View>
                ) : (
                  <Text style={styles.helperText}>
                    Belum ada lagu diputar di Laptop.
                  </Text>
                )}

                <View style={styles.remoteControls}>
                  <TouchableOpacity
                    style={styles.ctrlBtn}
                    onPress={() => onSendCommand({ type: 'prev' }, desktopDevice.deviceId)}
                  >
                    <Ionicons name="play-skip-back" size={20} color={theme.text} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.ctrlPlayBtn}
                    onPress={() => onSendCommand({ type: 'toggle' }, desktopDevice.deviceId)}
                  >
                    <Ionicons
                      name={remotePlayback?.isPlaying ? 'pause' : 'play'}
                      size={22}
                      color={theme.onAccent}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.ctrlBtn}
                    onPress={() => onSendCommand({ type: 'next' }, desktopDevice.deviceId)}
                  >
                    <Ionicons name="play-skip-forward" size={20} color={theme.text} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.ctrlBtn}
                    onPress={() =>
                      onSendCommand(
                        {
                          type: 'setVolume',
                          volume: Math.max(0, (remotePlayback?.volume ?? 0.8) - 0.1),
                        },
                        desktopDevice.deviceId,
                      )
                    }
                  >
                    <Ionicons name="volume-low" size={20} color={theme.text} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.ctrlBtn}
                    onPress={() =>
                      onSendCommand(
                        {
                          type: 'setVolume',
                          volume: Math.min(1, (remotePlayback?.volume ?? 0.8) + 0.1),
                        },
                        desktopDevice.deviceId,
                      )
                    }
                  >
                    <Ionicons name="volume-high" size={20} color={theme.text} />
                  </TouchableOpacity>
                </View>

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={styles.outlineBtn}
                    onPress={() => onHandoffTo(desktopDevice.deviceId)}
                  >
                    <Ionicons name="laptop-outline" size={15} color={theme.text} />
                    <Text style={styles.outlineBtnText}>Putar di Laptop</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.outlineBtn}
                    onPress={() => onHandoffTo(deviceId)}
                  >
                    <Ionicons name="phone-portrait-outline" size={15} color={theme.text} />
                    <Text style={styles.outlineBtnText}>Pindah ke HP</Text>
                  </TouchableOpacity>
                </View>

                {lastSyncedAt && (
                  <Text style={styles.syncMeta}>
                    Terakhir sync akun: {new Date(lastSyncedAt).toLocaleTimeString()}
                  </Text>
                )}
              </View>
            )}

            {/* Connected Devices */}
            {devices.length > 0 && (
              <View style={{ marginTop: 14 }}>
                <Text style={styles.sectionLabel}>
                  PERANGKAT AKTIF ({devices.length})
                </Text>
                {devices.map((dev) => {
                  const isActive = dev.deviceId === activePlayerId;
                  return (
                    <TouchableOpacity
                      key={dev.deviceId}
                      activeOpacity={0.75}
                      onPress={() => {
                        if (!isActive) onHandoffTo(dev.deviceId);
                      }}
                      style={[
                        styles.deviceRow,
                        isActive && { borderColor: theme.accent },
                      ]}
                    >
                      <Ionicons
                        name={
                          dev.platform === 'desktop'
                            ? 'laptop-outline'
                            : 'phone-portrait-outline'
                        }
                        size={18}
                        color={isActive ? theme.accent : theme.textSecondary}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.deviceName}>
                          {dev.name} {dev.deviceId === deviceId ? '(HP ini)' : ''}
                        </Text>
                        <Text style={styles.deviceSub}>
                          {isActive
                            ? 'Perangkat Pemutar Aktif'
                            : 'Ketuk untuk putar suara di sini'}
                        </Text>
                      </View>
                      {isActive ? (
                        <Ionicons
                          name="checkmark-circle"
                          size={18}
                          color={theme.accent}
                        />
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {connected && eqAvailable && onOpenEqualizer && (
              <View style={{ marginTop: 14 }}>
                <Text style={styles.sectionLabel}>AUDIO LAPTOP</Text>
                <TouchableOpacity
                  activeOpacity={0.75}
                  style={styles.deviceRow}
                  onPress={() => {
                    onClose();
                    onOpenEqualizer();
                  }}
                >
                  <Ionicons
                    name="options-outline"
                    size={18}
                    color={theme.accent}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.deviceName}>Equalizer Laptop</Text>
                    <Text style={styles.deviceSub}>
                      Preset aktif: {eqPreset || 'Flat'} • Ketuk untuk atur 10 band
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={theme.textMuted}
                  />
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function createStyles(t: SonataTheme) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: t.overlay,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: t.surface,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 18,
      maxHeight: '86%',
      borderTopWidth: 1,
      borderColor: t.border,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    title: { color: t.text, fontSize: 17, fontWeight: '800' },
    statusBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    closeBtn: { padding: 4 },
    sectionLabel: {
      color: t.textMuted,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.8,
      marginBottom: 6,
    },
    helperText: {
      color: t.textSecondary,
      fontSize: 12.5,
      lineHeight: 18,
      marginBottom: 10,
    },
    input: {
      backgroundColor: t.bg,
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: t.text,
      fontSize: 13,
      marginBottom: 8,
    },
    errorText: { color: t.danger, fontSize: 12, marginBottom: 8 },
    btnRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 14,
    },
    primaryBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: t.accent,
      paddingVertical: 11,
      borderRadius: 10,
    },
    primaryBtnText: { color: t.onAccent, fontWeight: '700', fontSize: 13 },
    dangerBtn: {
      paddingHorizontal: 14,
      justifyContent: 'center',
      borderRadius: 10,
      backgroundColor: t.dangerBg,
    },
    dangerBtnText: { color: t.dangerText, fontWeight: '700', fontSize: 13 },
    card: {
      backgroundColor: t.bg,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: t.border,
    },
    cardHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    cardTitle: { color: t.text, fontWeight: '700', fontSize: 14 },
    smallBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 7,
      backgroundColor: t.accentSoft,
    },
    smallBtnText: { color: t.accent, fontSize: 11.5, fontWeight: '700' },
    nowRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 12,
    },
    nowThumb: { width: 46, height: 46, borderRadius: 8, backgroundColor: t.surfaceAlt },
    nowTitle: { color: t.text, fontSize: 14, fontWeight: '700' },
    nowSub: { color: t.textSecondary, fontSize: 12, marginTop: 2 },
    remoteControls: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-around',
      marginBottom: 14,
    },
    ctrlBtn: {
      width: 42,
      height: 42,
      borderRadius: 10,
      backgroundColor: t.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ctrlPlayBtn: {
      width: 48,
      height: 48,
      borderRadius: 14,
      backgroundColor: t.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    outlineBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      borderRadius: 9,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.border,
    },
    outlineBtnText: { color: t.text, fontWeight: '600', fontSize: 12.5 },
    syncMeta: {
      color: t.textMuted,
      fontSize: 11,
      textAlign: 'center',
    },
    deviceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 11,
      borderRadius: 10,
      backgroundColor: t.bg,
      borderWidth: 1,
      borderColor: t.border,
      marginBottom: 6,
    },
    deviceName: { color: t.text, fontSize: 13.5, fontWeight: '700' },
    deviceSub: { color: t.textMuted, fontSize: 11.5 },
    scanBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: t.accent,
      paddingVertical: 12,
      borderRadius: 11,
      marginBottom: 10,
    },
    scannerBox: {
      height: 250,
      borderRadius: 14,
      overflow: 'hidden',
      backgroundColor: '#000',
      marginBottom: 12,
      position: 'relative',
    },
    camera: { flex: 1 },
    scannerOverlay: {
      ...StyleSheet.absoluteFillObject,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.25)',
    },
    scannerFrame: {
      width: 156,
      height: 156,
      borderRadius: 16,
      borderWidth: 2.5,
      borderColor: t.accent,
      backgroundColor: 'transparent',
    },
    scannerHint: {
      marginTop: 10,
      color: '#fff',
      fontSize: 12,
      fontWeight: '600',
      backgroundColor: 'rgba(0,0,0,0.55)',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 6,
    },
    cancelScanBtn: {
      position: 'absolute',
      top: 10,
      right: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: 'rgba(0,0,0,0.68)',
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
    },
    cancelScanText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  });
}
