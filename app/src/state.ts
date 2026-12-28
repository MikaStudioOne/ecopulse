import type { CalendarConfig, Car, Profile, RegularTrip, RouteInfo, TripRecord } from './core/types';
import { addDays, dayStatus, frenchHolidays, weekday } from './core/calendar';
import { todayIso } from './core/periods';
import carsData from './data/cars.json';
import holidaysData from './data/holidays.json';

export type TabId = 'trips' | 'map' | 'world' | 'nature' | 'news' | 'settings';

export interface ProvisionalInfo {
  pendingId: string;
  mode: string;
  destId?: string;
  km?: number;
  co2?: number;
  at: number;
  answeredAt?: number;
}

export interface AppAlert {
  id: string;
  kind: 'day' | 'unresolved' | 'threshold' | 'sim';
  at: number;
  totalKg?: number;
  baselineKg?: number;
  zeroBase?: boolean;
  pendingId?: string;
  reason?: string;
  message?: string;
}

export interface RecapInfo {
  id: string;
  at: number;
  day: string;
  trips: number;
  km: number;
  co2: number;
}

export interface AppState {
  version: 1;
  profile: Profile;
  trips: TripRecord[];
  provisional: ProvisionalInfo | null;
  nativeSeen: string[];
  alerts: AppAlert[];
  recaps: RecapInfo[];
  theme: 'auto' | 'light' | 'dark';
  newsTopics: string[];
  lastSyncedAt: number;
}

export interface PresetPlace {
  name: string;
  label: string;
  lat: number;
  lon: number;
}

export const PRESETS: PresetPlace[] = [
  { name: 'Château de Versailles', label: 'Château de Versailles, 78000 Versailles', lat: 48.8049, lon: 2.1204 },
  { name: 'La Défense (Grande Arche)', label: 'Grande Arche de la Défense, 92800 Puteaux', lat: 48.8924, lon: 2.2369 },
  { name: 'Place de la République, Paris', label: 'Place de la République, 75011 Paris', lat: 48.8668, lon: 2.3654 },
  { name: 'Tour Eiffel, Paris', label: 'Tour Eiffel, 75007 Paris', lat: 48.8584, lon: 2.2945 },
  { name: 'Bellecour, Lyon', label: 'Place Bellecour, 69002 Lyon', lat: 45.7578, lon: 4.832 },
  { name: 'Vieux-Port, Marseille', label: 'Vieux-Port, 13001 Marseille', lat: 43.2951, lon: 5.3743 },
  { name: 'Miroir d’eau, Bordeaux', label: 'Place de la Bourse, 33000 Bordeaux', lat: 44.8412, lon: -0.5716 },
  { name: 'Capitole, Toulouse', label: 'Place du Capitole, 31000 Toulouse', lat: 43.6045, lon: 1.4442 },
  { name: 'Grand-Place, Lille', label: 'Grand-Place, 59000 Lille', lat: 50.6366, lon: 3.0635 },
  { name: 'Cathédrale, Strasbourg', label: 'Cathédrale Notre-Dame, 67000 Strasbourg', lat: 48.5819, lon: 7.75 },
  { name: 'Trafalgar Square, Londres', label: 'Trafalgar Square, London, UK', lat: 51.508, lon: -0.1281 },
  { name: 'Porte de Brandebourg, Berlin', label: 'Brandenburger Tor, Berlin, DE', lat: 52.5163, lon: 13.3777 },
  { name: 'Puerta del Sol, Madrid', label: 'Puerta del Sol, Madrid, ES', lat: 40.4169, lon: -3.7035 },
  { name: 'Colisée, Rome', label: 'Colosseo, Roma, IT', lat: 41.8902, lon: 12.4922 },
  { name: 'Times Square, New York', label: 'Times Square, New York, US', lat: 40.758, lon: -73.9855 },
  { name: 'Vieux-Port, Montréal', label: 'Vieux-Port, Montréal, CA', lat: 45.5048, lon: -73.552 },
  { name: 'Shibuya, Tokyo', label: 'Shibuya Crossing, Tokyo, JP', lat: 35.6595, lon: 139.7005 },
];

export const CLIO_ID = 'renault-clio-clio-67ch-petrol-5-7';

export function findClio(): Car {
  const cars = (carsData as { cars: Car[] }).cars;
  return cars.find((c) => c.id === CLIO_ID) ?? cars[0];
}

export function holidaysFor(year: number): string[] {
  const fr = (holidaysData as { fr: Record<string, Record<string, string>> }).fr;
  const entry = fr[String(year)];
  if (entry) return Object.keys(entry).sort();
  return frenchHolidays(year);
}

/** Génère des congés sur des jours travaillés réels (hors télétravail et fériés), à partir du 1er août. */
export function generateLeaveDates(year: number, count: number, base: CalendarConfig): string[] {
  const holidays = new Set(base.holidays);
  const out: string[] = [];
  for (let d = `${year}-08-01`; out.length < count && d <= `${year}-12-31`; d = addDays(d, 1)) {
    const wd = weekday(d);
    if (!base.workdays.includes(wd)) continue;
    if (base.remoteDays.includes(wd)) continue;
    if (holidays.has(d)) continue;
    out.push(d);
  }
  // Si l'année est déjà bien entamée et qu'il manque des jours, on complète en janvier suivant.
  for (let d = `${year + 1}-01-01`; out.length < count && d <= `${year + 1}-03-31`; d = addDays(d, 1)) {
    const wd = weekday(d);
    if (!base.workdays.includes(wd)) continue;
    if (base.remoteDays.includes(wd)) continue;
    if (holidays.has(d)) continue;
    out.push(d);
  }
  return out.sort();
}

export function makeCalendar(leaveDays = 25): CalendarConfig {
  const year = new Date().getFullYear();
  const calendar: CalendarConfig = {
    workdays: [1, 2, 3, 4, 5],
    remoteDays: [3],
    holidays: Array.from(new Set([...holidaysFor(year), ...holidaysFor(year + 1), ...holidaysFor(year + 2)])).sort(),
    leaveDates: [],
  };
  calendar.leaveDates = Array.from(new Set([
    ...generateLeaveDates(year, leaveDays, calendar),
    ...generateLeaveDates(year + 1, leaveDays, calendar),
  ])).sort();
  return calendar;
}

export function applyLeaveDays(profile: Profile, count: number): Profile {
  const year = new Date().getFullYear();
  const base: CalendarConfig = {
    ...profile.calendar,
    holidays: Array.from(new Set([
      ...profile.calendar.holidays,
      ...holidaysFor(year),
      ...holidaysFor(year + 1),
      ...holidaysFor(year + 2),
    ])).sort(),
  };
  base.leaveDates = Array.from(new Set([
    ...generateLeaveDates(year, count, base),
    ...generateLeaveDates(year + 1, count, base),
  ])).sort();
  return { ...profile, leaveDaysPerYear: count, calendar: base };
}

export function freshProfile(): Profile {
  const now = Date.now();
  const calendar = makeCalendar(25);
  return {
    version: 1,
    language: 'auto',
    setupDone: false,
    car: findClio(),
    home: { id: 'home', name: 'Domicile', label: PRESETS[0].label, lat: PRESETS[0].lat, lon: PRESETS[0].lon, radius: 150 },
    destinations: [
      { id: 'work', name: 'Travail', label: PRESETS[1].label, lat: PRESETS[1].lat, lon: PRESETS[1].lon, radius: 180 },
    ],
    regularTrips: [],
    calendar,
    fuelPrice: 1.87,
    thresholdPct: 100,
    triedTips: [],
    countryCode: 'FR',
    countryName: 'France',
    monthlyCo2LimitKg: 200,
    monthlyBudget: 90,
    leaveDaysPerYear: 25,
    createdAt: now,
  };
}

export const STORAGE_KEY = 'ecopulse_state_v1';
export const GEO_CACHE_KEY = 'ecopulse_geocache_v2';
export const ROUTE_CACHE_KEY = 'ecopulse_routecache_v1';

export function loadState(): AppState {
  const fresh: AppState = {
    version: 1,
    profile: freshProfile(),
    trips: [],
    provisional: null,
    nativeSeen: [],
    alerts: [],
    recaps: [],
    theme: 'auto',
    newsTopics: ['climat', 'energie', 'transports', 'nature'],
    lastSyncedAt: 0,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fresh;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (!parsed || !parsed.profile) return fresh;
    const profile: Profile = { ...fresh.profile, ...parsed.profile };
    profile.calendar = { ...fresh.profile.calendar, ...(parsed.profile.calendar ?? {}) };
    profile.home = { ...fresh.profile.home, ...(parsed.profile.home ?? {}) };
    profile.car = { ...fresh.profile.car, ...(parsed.profile.car ?? {}) };
    profile.destinations = parsed.profile.destinations?.length ? parsed.profile.destinations : fresh.profile.destinations;
    profile.regularTrips = parsed.profile.regularTrips ?? [];
    profile.triedTips = parsed.profile.triedTips ?? [];
    return {
      ...fresh,
      ...parsed,
      profile,
      trips: parsed.trips ?? [],
      alerts: parsed.alerts ?? [],
      recaps: parsed.recaps ?? [],
      nativeSeen: parsed.nativeSeen ?? [],
      newsTopics: parsed.newsTopics ?? fresh.newsTopics,
      provisional: parsed.provisional ?? null,
    };
  } catch {
    return fresh;
  }
}

export function saveState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // stockage plein ou indisponible : l'app continue en mémoire
  }
}

export function commuteTrip(profile: Profile): RegularTrip | null {
  const work = profile.destinations.find((d) => d.id === 'work') ?? profile.destinations[0];
  const route = profile.workRoute;
  if (!work || !route) return null;
  return {
    id: 'commute',
    name: work.name || 'Travail',
    destId: work.id,
    kmOneWay: route.km,
    legsPerDay: 2,
    days: profile.calendar.workdays,
    followWorkCalendar: true,
    active: true,
  };
}

export function withCommute(profile: Profile, route: RouteInfo): Profile {
  const nextProfile: Profile = { ...profile, workRoute: route };
  const existing = nextProfile.regularTrips.filter((t) => t.id !== 'commute');
  const commute = commuteTrip(nextProfile);
  return { ...nextProfile, regularTrips: commute ? [commute, ...existing] : existing };
}

export function todayInfo(profile: Profile, today = todayIso()) {
  const status = dayStatus(today, profile.calendar);
  const wd = weekday(today);
  const dayNamesFr = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const dayNamesEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return { today, status, weekday: wd, dayNameFr: dayNamesFr[wd], dayNameEn: dayNamesEn[wd], isWorkday: status === 'work' };
}

export function routeDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
