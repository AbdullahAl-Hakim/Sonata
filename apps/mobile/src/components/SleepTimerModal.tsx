import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { SleepTimerMode } from '../musicController';
import type { SonataTheme } from '../themes';

interface SleepTimerModalProps {
  visible: boolean;
  theme: SonataTheme;
  mode: SleepTimerMode;
  endsAt: number | null;
  onClose: () => void;
  onSelectMinutes: (minutes: number) => void;
  onSelectEndOfTrack: () => void;
  onCancel: () => void;
}

const PRESETS = [15, 30, 45, 60];

export function formatRemainingMs(endsAt: number | null): string {
  if (!endsAt) return '';
  const diffSec = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function SleepTimerModal({
  visible,
  theme,
  mode,
  endsAt,
  onClose,
  onSelectMinutes,
  onSelectEndOfTrack,
  onCancel,
}: SleepTimerModalProps) {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!visible || mode !== 'duration') return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [visible, mode]);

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
          <View style={styles.titleRow}>
            <Ionicons name="moon-outline" size={20} color={theme.accent} />
            <Text style={[styles.title, { color: theme.text }]}>
              Sleep Timer
            </Text>
          </View>

          {mode !== 'off' && (
            <View
              style={[
                styles.statusBox,
                {
                  backgroundColor: theme.accentSoft,
                  borderColor: theme.accentBorder,
                },
              ]}
            >
              <Text style={[styles.statusTxt, { color: theme.accent }]}>
                {mode === 'end_of_track'
                  ? 'Musik akan berhenti setelah lagu ini selesai'
                  : `Berhenti otomatis dalam ${formatRemainingMs(endsAt)}`}
              </Text>
            </View>
          )}

          {PRESETS.map((mins) => (
            <TouchableOpacity
              key={mins}
              style={[styles.optionRow, { borderBottomColor: theme.border }]}
              onPress={() => {
                onSelectMinutes(mins);
                onClose();
              }}
            >
              <Text style={[styles.optionTxt, { color: theme.text }]}>
                {mins} menit
              </Text>
              <Ionicons
                name="chevron-forward"
                size={16}
                color={theme.textMuted}
              />
            </TouchableOpacity>
          ))}

          <TouchableOpacity
            style={[styles.optionRow, { borderBottomColor: theme.border }]}
            onPress={() => {
              onSelectEndOfTrack();
              onClose();
            }}
          >
            <Text style={[styles.optionTxt, { color: theme.text }]}>
              Setelah lagu ini selesai
            </Text>
            <Ionicons
              name="musical-note-outline"
              size={16}
              color={theme.textMuted}
            />
          </TouchableOpacity>

          {mode !== 'off' && (
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={() => {
                onCancel();
                onClose();
              }}
            >
              <Text style={[styles.cancelTxt, { color: theme.danger }]}>
                Matikan Timer
              </Text>
            </TouchableOpacity>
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
    paddingHorizontal: 24,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  statusBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
  },
  statusTxt: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  optionTxt: {
    fontSize: 15,
    fontWeight: '500',
  },
  cancelBtn: {
    paddingTop: 14,
    alignItems: 'center',
  },
  cancelTxt: {
    fontSize: 14,
    fontWeight: '700',
  },
});
