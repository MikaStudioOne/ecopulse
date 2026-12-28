import { NativeEvent, NativeConfig, NativeStatus, isNative, nativeConfigure, nativeEvents, nativeStatus } from './native';
import type { AppState, AppAlert, ProvisionalInfo, RecapInfo } from './state';
import type { TripRecord } from './core/types';
import { addDays, dayStatus, weekday as weekdayOf } from './core/calendar';
import { baselineCo2OnDate } from './core/baseline';
import { kgPerKm } from './core/trip';
import { todayIso } from './core/periods';
import { estimateRoute } from './services/route';
import { placeName, type Lang } from './i18n';

function localDate(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Fusionne les événements natifs dans l'état (fonction pure, testée). */
export function mergeNativeEvents(state: AppState, events: NativeEvent[]): AppState {
  if (!events.length) return state;
  const seen = new Set(state.nativeSeen);
  const trips = [...state.trips];
  const alerts: AppAlert[] = [...state.alerts];
  const recaps: RecapInfo[] = [...state.recaps];
  let provisional: ProvisionalInfo | null = state.provisional;
  const newSeen: string[] = [];

  for (const ev of events) {
    const id = ev.id ? String(ev.id) : '';
    if (id && seen.has(id)) continue;
    if (id) {
      seen.add(id);
      newSeen.push(id);
    }
    const at = Number(ev.at ?? ev.answeredAt ?? Date.now());
    if (ev.type === 'provisional') {
      if (!ev.cancelled) {
        provisional = {
          pendingId: ev.pendingId ?? '',
          mode: String(ev.mode ?? 'car'),
          destId: ev.destId,
          km: ev.km,
          co2: ev.co2,
          at: Number(ev.exitAt ?? at),
          answeredAt: Number(ev.answeredAt ?? at),
        };
      }
    } else if (ev.type === 'trip') {
      const mode: 'car' | 'walk' | 'other' = ev.mode === 'walk' ? 'walk' : ev.mode === 'other' ? 'other' : 'car';
      const tripId = id.startsWith('native-') ? id : `native-${id}`;
      if (!id || trips.some((t) => t.id === tripId)) continue;
      const trip: TripRecord = {
        id: tripId,
        date: localDate(at),
        at,
        destId: ev.destId,
        destName: ev.destName,
        mode,
        km: mode === 'car' ? Number(ev.km ?? 0) : 0,
        source: 'native',
        pendingId: ev.pendingId,
        leg: ev.leg,
        confirmedBy: ev.confirmedBy,
        label: ev.destName,
      };
      trips.push(trip);
      if (provisional && (ev.pendingId === provisional.pendingId || ev.leg === 'outbound')) {
        provisional = null;
      }
    } else if (ev.type === 'unresolved') {
      if (provisional && (!ev.pendingId || ev.pendingId === provisional.pendingId)) provisional = null;
      // Un événement "unresolved" remplace l'éventuel provisoire lié.
      const aid = `unresolved-${id || at}`;
      if (!alerts.some((a) => a.id === aid)) {
        alerts.push({
          id: aid,
          kind: 'unresolved',
          at,
          pendingId: ev.pendingId,
          reason: ev.reason,
          message: ev.reason === 'timeout' ? 'timeout' : 'stopped',
        });
      }
    } else if (ev.type === 'alert') {
      const aid = `alert-${id || at}`;
      if (!alerts.some((a) => a.id === aid)) {
        alerts.push({
          id: aid,
          kind: 'day',
          at,
          totalKg: ev.totalKg,
          baselineKg: ev.baselineKg,
          zeroBase: ev.zeroBase,
        });
      }
    } else if (ev.type === 'recap') {
      const rid = `recap-${id || at}`;
      if (!recaps.some((r) => r.id === rid)) {
        recaps.push({
          id: rid,
          at,
          day: ev.day ?? localDate(at),
          trips: Number(ev.trips ?? 0),
          km: Number(ev.km ?? 0),
          co2: Number(ev.co2 ?? 0),
        });
      }
    }
  }

  const nativeSeen = [...state.nativeSeen, ...newSeen].slice(-400);
  return {
    ...state,
    trips,
    alerts: alerts.slice(-60),
    recaps: recaps.slice(-20),
    provisional,
    nativeSeen,
  };
}

export async function pollNativeEvents(): Promise<NativeEvent[]> {
  if (!isNative()) return [];
  return nativeEvents(true);
}

export function buildNativeConfig(state: AppState, lang: Lang, status?: NativeStatus | null): NativeConfig {
  const p = state.profile;
  const home = p.home;
  const work = p.destinations.find((d) => d.id === 'work') ?? p.destinations[0];
  const route = p.workRoute ?? (work ? estimateRoute(home, work) : { km: 0, minutes: 20, source: 'estimated' as const, updatedAt: Date.now() });
  const today = todayIso();
  const baselineKg = baselineCo2OnDate(today, p.regularTrips, p.car, p.calendar);
  const baseByWeekday: number[] = [0, 0, 0, 0, 0, 0, 0];
  for (let wd = 0; wd < 7; wd++) {
    for (let i = 0; i < 15; i++) {
      const d = addDays(today, i);
      if (weekdayOf(d) === wd && dayStatus(d, p.calendar) === 'work') {
        baseByWeekday[wd] = baselineCo2OnDate(d, p.regularTrips, p.car, p.calendar);
        break;
      }
    }
  }
  const locationOk = status ? status.location !== 'denied' : true;
  return {
    enabled: Boolean(p.setupDone && locationOk && home && work),
    language: lang,
    home: { lat: home.lat, lon: home.lon, radius: p.home.radius ?? 150, name: placeName(home.name, lang) },
    destinations: p.destinations.map((d) => ({
      id: d.id,
      name: placeName(d.name, lang),
      lat: d.lat,
      lon: d.lon,
      radius: d.radius ?? 180,
    })),
    primaryDestId: work?.id ?? 'work',
    workKm: route.km,
    expectedMinutes: route.minutes,
    lPer100: p.car.fuel === 'electric' ? 0 : p.car.consumption,
    kgPerKm: kgPerKm(p.car),
    fuelPrice: p.fuelPrice,
    baselineKg,
    baseByWeekday,
    workdays: p.calendar.workdays,
    remoteDays: p.calendar.remoteDays,
    holidays: p.calendar.holidays,
    leaveDates: p.calendar.leaveDates,
    thresholdPct: p.thresholdPct,
    isWorkdayToday: dayStatus(today, p.calendar) === 'work',
    stopSeconds: 180,
  };
}

export async function syncNative(state: AppState, lang: Lang): Promise<NativeStatus | null> {
  if (!isNative()) return null;
  const status = await nativeStatus();
  const cfg = buildNativeConfig(state, lang, status);
  try {
    return await nativeConfigure(cfg);
  } catch {
    return status;
  }
}
