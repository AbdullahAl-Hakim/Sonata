import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  EQUALIZER_BAND_LABELS,
  EQUALIZER_PRESETS,
  type EqualizerState,
} from '@music-app/shared';
import type { SonataTheme } from '../themes';

export type EqualizerTarget = 'local' | 'remote';

interface EqualizerModalProps {
  visible: boolean;
  theme: SonataTheme;
  target: EqualizerTarget;
  onChangeTarget: (t: EqualizerTarget) => void;
  remoteAvailable: boolean;
  connected: boolean;
  eqState: EqualizerState | null;
  localEnabled?: boolean;
  localEngine?: string;
  onToggleLocalEnabled?: () => void;
  onOpenSystemEq?: () => void;
  onClose: () => void;
  onSetBand: (band: number, value: number, apply?: boolean) => void;
  onSelectPreset: (preset: string) => void;
  onApply: () => void;
  onRefresh: () => void;
}

const SLIDER_HEIGHT = 156;
const MIN_DB = -12;
const MAX_DB = 12;

interface VerticalBandSliderProps {
  label: string;
  value: number;
  theme: SonataTheme;
  onChangeLocal: (val: number) => void;
  onCommit: (val: number) => void;
}

function VerticalBandSlider({
  label,
  value,
  theme,
  onChangeLocal,
  onCommit,
}: VerticalBandSliderProps) {
  const trackRef = useRef<View>(null);
  const trackTopRef = useRef(0);
  const latestValRef = useRef(value);
  latestValRef.current = value;

  const computeValue = (pageY: number) => {
    const relY = pageY - trackTopRef.current;
    const clampedY = Math.max(0, Math.min(SLIDER_HEIGHT, relY));
    const ratio = 1 - clampedY / SLIDER_HEIGHT;
    return Math.round(MIN_DB + ratio * (MAX_DB - MIN_DB));
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const pageY = evt.nativeEvent.pageY;
          trackRef.current?.measureInWindow((_x, y) => {
            trackTopRef.current = y;
            const next = computeValue(pageY);
            latestValRef.current = next;
            onChangeLocal(next);
          });
        },
        onPanResponderMove: (evt) => {
          const next = computeValue(evt.nativeEvent.pageY);
          if (next !== latestValRef.current) {
            latestValRef.current = next;
            onChangeLocal(next);
          }
        },
        onPanResponderRelease: () => {
          onCommit(latestValRef.current);
        },
        onPanResponderTerminate: () => {
          onCommit(latestValRef.current);
        },
      }),
    [onChangeLocal, onCommit],
  );

  const ratio = (Math.max(MIN_DB, Math.min(MAX_DB, value)) - MIN_DB) / (MAX_DB - MIN_DB);
  const fillHeight = Math.max(0, Math.min(SLIDER_HEIGHT, ratio * SLIDER_HEIGHT));
  const thumbBottom = Math.max(0, Math.min(SLIDER_HEIGHT - 16, fillHeight - 8));

  return (
    <View style={sliderStyles.col}>
      <Text
        style={[
          sliderStyles.dbText,
          { color: value === 0 ? theme.textMuted : theme.accent },
        ]}
      >
        {value > 0 ? `+${value}` : `${value}`}
      </Text>
      <View
        ref={trackRef}
        style={sliderStyles.hitArea}
        {...panResponder.panHandlers}
      >
        <View
          style={[
            sliderStyles.track,
            { backgroundColor: theme.surfaceAlt },
          ]}
        >
          <View
            style={[
              sliderStyles.fill,
              { height: fillHeight, backgroundColor: theme.accent },
            ]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            sliderStyles.thumb,
            {
              bottom: thumbBottom,
              backgroundColor: theme.text,
              borderColor: theme.accent,
            },
          ]}
        />
      </View>
      <Text style={[sliderStyles.freqText, { color: theme.textSecondary }]}>
        {label}
      </Text>
    </View>
  );
}

const sliderStyles = StyleSheet.create({
  col: {
    flex: 1,
    alignItems: 'center',
  },
  dbText: {
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 6,
    fontVariant: ['tabular-nums'],
  },
  hitArea: {
    width: 28,
    height: SLIDER_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  track: {
    width: 8,
    height: SLIDER_HEIGHT,
    borderRadius: 6,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  fill: {
    width: '100%',
    borderRadius: 6,
  },
  thumb: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
  },
  freqText: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 8,
  },
});

export function EqualizerModal({
  visible,
  theme,
  target,
  onChangeTarget,
  remoteAvailable,
  connected,
  eqState,
  localEnabled = true,
  localEngine,
  onToggleLocalEnabled,
  onOpenSystemEq,
  onClose,
  onSetBand,
  onSelectPreset,
  onApply,
  onRefresh,
}: EqualizerModalProps) {
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [localBands, setLocalBands] = useState<number[]>(
    eqState?.bands?.length === 10 ? eqState.bands : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  );
  const [localPreset, setLocalPreset] = useState<string>(eqState?.preset || 'Flat');

  useEffect(() => {
    if (eqState?.bands?.length === 10) {
      setLocalBands([...eqState.bands]);
      setLocalPreset(eqState.preset || 'Flat');
    }
  }, [eqState]);

  useEffect(() => {
    if (visible && target === 'remote' && connected) {
      onRefresh();
    }
  }, [visible, target, connected]);

  const handleLocalChange = (index: number, val: number) => {
    setLocalBands((prev) => {
      const next = [...prev];
      next[index] = val;
      return next;
    });
    setLocalPreset('Custom');
  };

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
              <Ionicons name="options-outline" size={20} color={theme.accent} />
              <Text style={styles.title}>
                {target === 'remote' ? 'Equalizer Laptop' : 'Equalizer HP'}
              </Text>
              <View style={styles.presetPill}>
                <Text style={styles.presetPillTxt}>{localPreset}</Text>
              </View>
            </View>
            <View style={styles.headRight}>
              {target === 'local' && onToggleLocalEnabled && (
                <TouchableOpacity
                  onPress={onToggleLocalEnabled}
                  style={[
                    styles.enablePill,
                    localEnabled && styles.enablePillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.enablePillTxt,
                      localEnabled && { color: theme.onAccent },
                    ]}
                  >
                    {localEnabled ? 'Aktif' : 'Mati'}
                  </Text>
                </TouchableOpacity>
              )}
              {target === 'remote' && (
                <TouchableOpacity onPress={onRefresh} style={styles.iconBtn}>
                  <Ionicons name="refresh" size={18} color={theme.textSecondary} />
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={onClose} style={styles.iconBtn}>
                <Ionicons name="close" size={20} color={theme.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          {remoteAvailable && (
            <View style={styles.targetSwitch}>
              <TouchableOpacity
                style={[
                  styles.targetBtn,
                  target === 'local' && styles.targetBtnActive,
                ]}
                onPress={() => onChangeTarget('local')}
              >
                <Ionicons
                  name="phone-portrait-outline"
                  size={14}
                  color={target === 'local' ? theme.onAccent : theme.textSecondary}
                />
                <Text
                  style={[
                    styles.targetBtnTxt,
                    target === 'local' && { color: theme.onAccent },
                  ]}
                >
                  HP Ini
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.targetBtn,
                  target === 'remote' && styles.targetBtnActive,
                ]}
                onPress={() => onChangeTarget('remote')}
              >
                <Ionicons
                  name="laptop-outline"
                  size={14}
                  color={target === 'remote' ? theme.onAccent : theme.textSecondary}
                />
                <Text
                  style={[
                    styles.targetBtnTxt,
                    target === 'remote' && { color: theme.onAccent },
                  ]}
                >
                  Laptop
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <Text style={styles.subtitle}>
            {target === 'remote'
              ? 'Sinkron langsung dengan EasyEffects & widget Equalizer di Laptop (-12 dB s/d +12 dB).'
              : `Equalizer 10-band native Android (${localEngine || 'DSP'}) real-time dengan anti-clipping (-12 dB s/d +12 dB).`}
          </Text>

          <View style={styles.slidersRow}>
            {EQUALIZER_BAND_LABELS.map((label, idx) => (
              <VerticalBandSlider
                key={label}
                label={label}
                value={localBands[idx] ?? 0}
                theme={theme}
                onChangeLocal={(val) => handleLocalChange(idx, val)}
                onCommit={(val) => onSetBand(idx + 1, val, true)}
              />
            ))}
          </View>

          <View style={styles.presetGrid}>
            {EQUALIZER_PRESETS.map((preset) => {
              const active = localPreset === preset;
              return (
                <TouchableOpacity
                  key={preset}
                  style={[
                    styles.presetBtn,
                    active && styles.presetBtnActive,
                  ]}
                  onPress={() => {
                    setLocalPreset(preset);
                    onSelectPreset(preset);
                  }}
                >
                  <Text
                    style={[
                      styles.presetBtnTxt,
                      active && styles.presetBtnTxtActive,
                    ]}
                  >
                    {preset}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {target === 'remote' && eqState?.pending && (
            <TouchableOpacity style={styles.applyBtn} onPress={onApply}>
              <Ionicons name="checkmark-circle-outline" size={18} color={theme.onAccent} />
              <Text style={styles.applyBtnTxt}>Terapkan ke EasyEffects</Text>
            </TouchableOpacity>
          )}

          {target === 'local' && onOpenSystemEq && (
            <TouchableOpacity style={styles.sysEqBtn} onPress={onOpenSystemEq}>
              <Ionicons name="hardware-chip-outline" size={16} color={theme.textSecondary} />
              <Text style={styles.sysEqTxt}>Buka Panel Efek Audio Sistem</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}

function createStyles(theme: SonataTheme) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: theme.overlay,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: theme.surface,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 28,
      borderTopWidth: 1,
      borderColor: theme.border,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    title: {
      color: theme.text,
      fontSize: 17,
      fontWeight: '800',
    },
    presetPill: {
      backgroundColor: theme.accentSoft,
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: 999,
    },
    presetPillTxt: {
      color: theme.accent,
      fontSize: 11,
      fontWeight: '700',
    },
    headRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    iconBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: theme.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    enablePill: {
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: theme.surfaceAlt,
      borderWidth: 1,
      borderColor: theme.border,
    },
    enablePillActive: {
      backgroundColor: theme.accent,
      borderColor: theme.accent,
    },
    enablePillTxt: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    targetSwitch: {
      flexDirection: 'row',
      gap: 6,
      marginBottom: 10,
      backgroundColor: theme.surfaceAlt,
      padding: 4,
      borderRadius: 12,
    },
    targetBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 7,
      borderRadius: 9,
    },
    targetBtnActive: {
      backgroundColor: theme.accent,
    },
    targetBtnTxt: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    sysEqBtn: {
      marginTop: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: theme.surfaceAlt,
      borderWidth: 1,
      borderColor: theme.border,
    },
    sysEqTxt: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    subtitle: {
      color: theme.textMuted,
      fontSize: 12,
      marginBottom: 18,
    },
    slidersRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      paddingHorizontal: 4,
      backgroundColor: theme.bg,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      marginBottom: 16,
    },
    presetGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    presetBtn: {
      width: '23%',
      flexGrow: 1,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: theme.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: theme.border,
    },
    presetBtnActive: {
      backgroundColor: theme.accent,
      borderColor: theme.accent,
    },
    presetBtnTxt: {
      color: theme.text,
      fontSize: 12,
      fontWeight: '700',
    },
    presetBtnTxtActive: {
      color: theme.onAccent,
    },
    applyBtn: {
      marginTop: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: theme.accent,
      paddingVertical: 11,
      borderRadius: 12,
    },
    applyBtnTxt: {
      color: theme.onAccent,
      fontSize: 13,
      fontWeight: '800',
    },
  });
}
