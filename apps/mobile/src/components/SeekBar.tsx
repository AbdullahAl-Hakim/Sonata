import React, { useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { formatSeconds } from '@music-app/shared';
import type { SonataTheme } from '../themes';

interface SeekBarProps {
  positionSec: number;
  durationSec: number;
  onSeek: (seconds: number) => void;
  theme: SonataTheme;
}

export function SeekBar({
  positionSec,
  durationSec,
  onSeek,
  theme,
}: SeekBarProps) {
  const trackWidthRef = useRef(0);
  const durationRef = useRef(durationSec);
  durationRef.current = durationSec;

  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;

  const [draggingSec, setDraggingSec] = useState<number | null>(null);
  const draggingSecRef = useRef<number | null>(null);

  const calcSecFromX = (locationX: number) => {
    const w = trackWidthRef.current;
    const dur = durationRef.current;
    if (w <= 0 || dur <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, locationX / w));
    return Math.round(ratio * dur);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => durationRef.current > 0,
        onMoveShouldSetPanResponder: () => durationRef.current > 0,
        onPanResponderGrant: (evt) => {
          const sec = calcSecFromX(evt.nativeEvent.locationX);
          draggingSecRef.current = sec;
          setDraggingSec(sec);
        },
        onPanResponderMove: (evt) => {
          const sec = calcSecFromX(evt.nativeEvent.locationX);
          draggingSecRef.current = sec;
          setDraggingSec(sec);
        },
        onPanResponderRelease: () => {
          const target = draggingSecRef.current;
          draggingSecRef.current = null;
          setDraggingSec(null);
          if (target !== null) {
            onSeekRef.current(target);
          }
        },
        onPanResponderTerminate: () => {
          draggingSecRef.current = null;
          setDraggingSec(null);
        },
      }),
    [],
  );

  const displayedSec = draggingSec ?? positionSec;
  const ratio =
    durationSec > 0 ? Math.max(0, Math.min(1, displayedSec / durationSec)) : 0;

  const handleLayout = (e: LayoutChangeEvent) => {
    trackWidthRef.current = e.nativeEvent.layout.width;
  };

  return (
    <View>
      <View style={styles.timeRow}>
        <Text style={[styles.timeTxt, { color: theme.textMuted }]}>
          {formatSeconds(displayedSec)}
        </Text>
        <Text style={[styles.timeTxt, { color: theme.textMuted }]}>
          {formatSeconds(durationSec)}
        </Text>
      </View>

      <View
        style={styles.touchArea}
        onLayout={handleLayout}
        {...panResponder.panHandlers}
      >
        <View
          pointerEvents="none"
          style={[styles.track, { backgroundColor: theme.surfaceAlt }]}
        >
          <View
            style={[
              styles.fill,
              {
                width: `${ratio * 100}%`,
                backgroundColor: theme.accent,
              },
            ]}
          />
          <View
            style={[
              styles.thumb,
              {
                left: `${ratio * 100}%`,
                backgroundColor: theme.accent,
                transform: [
                  { translateX: -7 },
                  { scale: draggingSec !== null ? 1.25 : 1 },
                ],
              },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  timeTxt: {
    fontSize: 12,
    fontWeight: '500',
  },
  touchArea: {
    paddingVertical: 12,
    justifyContent: 'center',
  },
  track: {
    height: 4,
    borderRadius: 99,
    justifyContent: 'center',
  },
  fill: {
    height: '100%',
    borderRadius: 99,
  },
  thumb: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
  },
});
