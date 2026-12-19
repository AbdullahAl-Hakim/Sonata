import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import type { EqualizerState } from '@music-app/shared';

const LOCAL_EQ_KEY = 'sonata_mobile_local_eq_v1';

interface NativeSonataEqualizer {
  getStatus(): Promise<{ available: boolean; engine: string; enabled: boolean }>;
  setBands(bands: number[], enabled: boolean): Promise<boolean>;
  openSystemEqualizer(): Promise<boolean>;
}

const NativeEq: NativeSonataEqualizer | undefined =
  Platform.OS === 'android' ? NativeModules.SonataEqualizer : undefined;

export const LOCAL_EQ_PRESET_BANDS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Bass: [8, 7, 5, 2, 0, 0, 0, 1, 1, 2],
  Treble: [0, 0, 0, 0, 1, 2, 4, 6, 7, 8],
  Vocal: [-2, -2, -1, 1, 4, 5, 4, 2, 0, -1],
  Pop: [-1, 2, 4, 4, 1, -1, -1, 1, 2, 3],
  Rock: [5, 4, 2, 0, -2, -1, 2, 4, 5, 5],
  Jazz: [3, 2, 1, 2, -1, -1, 0, 2, 3, 4],
  Classic: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4],
};

export interface LocalEqualizerState extends EqualizerState {
  enabled: boolean;
  engine: string;
}

export const DEFAULT_LOCAL_EQ: LocalEqualizerState = {
  available: Platform.OS === 'android',
  enabled: true,
  engine: 'dynamics-10band',
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  preset: 'Flat',
  pending: false,
};

export async function initLocalEqualizer(): Promise<LocalEqualizerState> {
  let saved: Partial<LocalEqualizerState> | null = null;
  try {
    const raw = await AsyncStorage.getItem(LOCAL_EQ_KEY);
    if (raw) saved = JSON.parse(raw);
  } catch {
    saved = null;
  }

  const bands =
    Array.isArray(saved?.bands) && saved.bands.length === 10
      ? saved.bands.map((v) => Math.max(-12, Math.min(12, Math.round(Number(v) || 0))))
      : [...DEFAULT_LOCAL_EQ.bands];
  const preset = typeof saved?.preset === 'string' ? saved.preset : 'Flat';
  const enabled = typeof saved?.enabled === 'boolean' ? saved.enabled : true;

  if (!NativeEq) {
    return {
      available: false,
      enabled,
      engine: 'unavailable',
      bands,
      preset,
      pending: false,
    };
  }

  try {
    const status = await NativeEq.getStatus();
    if (status.available) {
      await NativeEq.setBands(bands, enabled);
    }
    return {
      available: status.available,
      enabled,
      engine: status.engine,
      bands,
      preset,
      pending: false,
    };
  } catch {
    return {
      available: false,
      enabled,
      engine: 'error',
      bands,
      preset,
      pending: false,
    };
  }
}

export async function applyLocalEqualizer(
  bands: number[],
  preset: string,
  enabled: boolean,
): Promise<boolean> {
  const clamped = Array.from({ length: 10 }, (_, i) =>
    Math.max(-12, Math.min(12, Math.round(Number(bands[i]) || 0))),
  );
  try {
    await AsyncStorage.setItem(
      LOCAL_EQ_KEY,
      JSON.stringify({ bands: clamped, preset, enabled }),
    );
  } catch {
    // ignore storage errors
  }

  if (!NativeEq) return false;
  try {
    return await NativeEq.setBands(clamped, enabled);
  } catch {
    return false;
  }
}

export async function openAndroidSystemEqualizer(): Promise<boolean> {
  if (!NativeEq) return false;
  try {
    return await NativeEq.openSystemEqualizer();
  } catch {
    return false;
  }
}
