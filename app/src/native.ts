import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeStatus {
  location: 'granted' | 'coarse' | 'denied';
  backgroundLocation?: boolean;
  notifications: boolean;
  service: boolean;
  platform?: string;
}

export interface NativeConfig {
  enabled: boolean;
  language: 'fr' | 'en';
  home?: { lat: number; lon: number; radius: number; name?: string };
  destinations?: { id: string; name: string; lat: number; lon: number; radius: number }[];
  primaryDestId?: string;
  workKm?: number;
  expectedMinutes?: number;
  lPer100?: number;
  kgPerKm?: number;
  fuelPrice?: number;
  baselineKg?: number;
  baseByWeekday?: number[];
  workdays?: number[];
  remoteDays?: number[];
  holidays?: string[];
  leaveDates?: string[];
  thresholdPct?: number;
  isWorkdayToday?: boolean;
  stopSeconds?: number;
}

export interface NativeEvent {
  id?: string;
  type: 'asked' | 'provisional' | 'trip' | 'unresolved' | 'alert' | 'recap';
  at?: number;
  answeredAt?: number;
  exitAt?: number;
  pendingId?: string;
  mode?: string;
  destId?: string;
  destName?: string;
  leg?: 'outbound' | 'return';
  km?: number;
  litres?: number;
  co2?: number;
  cost?: number;
  confirmedBy?: string;
  reason?: string;
  totalKg?: number;
  baselineKg?: number;
  zeroBase?: boolean;
  trips?: number;
  day?: string;
  cancelled?: boolean;
}

interface EcoPulseNativePlugin {
  configure(options: NativeConfig & Record<string, unknown>): Promise<NativeStatus>;
  requestPermissions(): Promise<NativeStatus>;
  requestBackgroundLocation(): Promise<NativeStatus>;
  getStatus(): Promise<NativeStatus>;
  getEvents(options: { clear?: boolean }): Promise<{ json: string }>;
  clearEvents(): Promise<void>;
  reset(): Promise<void>;
  openSettings(): Promise<void>;
  translateTexts(options: { texts: string[]; source: string; target: string }): Promise<{ json?: string }>;
}

export const EcoPulseNative = registerPlugin<EcoPulseNativePlugin>('EcoPulseNative');

export const isNative = (): boolean => Capacitor.isNativePlatform();

export async function nativeConfigure(config: NativeConfig): Promise<NativeStatus | null> {
  if (!isNative()) return null;
  try {
    return await EcoPulseNative.configure(config as never);
  } catch {
    return null;
  }
}

export async function nativeRequestPermissions(): Promise<NativeStatus | null> {
  if (!isNative()) return null;
  try {
    return await EcoPulseNative.requestPermissions();
  } catch {
    return null;
  }
}

export async function nativeRequestBackground(): Promise<NativeStatus | null> {
  if (!isNative()) return null;
  try {
    return await EcoPulseNative.requestBackgroundLocation();
  } catch {
    return null;
  }
}

/** Arrête le suivi de position et efface les lieux gardés côté Android. */
export async function nativeReset(): Promise<void> {
  if (isNative()) await EcoPulseNative.reset();
}

export async function nativeStatus(): Promise<NativeStatus | null> {
  if (!isNative()) return null;
  try {
    return await EcoPulseNative.getStatus();
  } catch {
    return null;
  }
}

export async function nativeEvents(clear = true): Promise<NativeEvent[]> {
  if (!isNative()) return [];
  try {
    const res = await EcoPulseNative.getEvents({ clear });
    return JSON.parse(res.json || '[]') as NativeEvent[];
  } catch {
    return [];
  }
}
