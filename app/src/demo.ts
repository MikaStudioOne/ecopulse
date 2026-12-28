import { addDays, dayStatus, daysBetween, weekday } from './core/calendar';
import type { RouteInfo, TripRecord } from './core/types';
import { freshProfile, withCommute, type AppState } from './state';

const DEMO_DAYS = 56;
/** Château de Versailles → La Défense, mesuré par OSRM le 24/12/2026. */
export const DEMO_ROUTE: RouteInfo = { km: 18, minutes: 24, source: 'osrm', updatedAt: 0 };

/**
 * Profil d'exemple : 8 semaines de trajets inventés, pour voir l'app remplie sans installation.
 * Toujours signalé à l'écran (profile.demo) et sans hasard, donc identique d'un essai à l'autre.
 */
export function demoState(base: AppState, today: string, route: RouteInfo): AppState {
  const start = addDays(today, -DEMO_DAYS);
  const at = (date: string, time: string) => new Date(`${date}T${time}:00`).getTime();
  const profile = {
    ...withCommute({ ...freshProfile(), language: base.profile.language }, route),
    setupDone: true, demo: true, tracking: true, createdAt: at(start, '08:00'),
  };
  const trips: TripRecord[] = [];
  const add = (date: string, time: string, km: number, destName: string, leg: 'outbound' | 'return') =>
    trips.push({ id: `sample-${date}-${leg}`, date, at: at(date, time), destName, mode: 'car', km, source: 'sample', leg });
  for (let date = start; date < today; date = addDays(date, 1)) {
    const n = daysBetween(start, date);
    if (dayStatus(date, profile.calendar) === 'work' && n % 9 !== 4) {
      add(date, '08:05', route.km, 'Travail', 'outbound');
      add(date, '18:10', route.km, 'Travail', 'return');
    } else if (weekday(date) === 6 && n % 4 !== 0) {
      add(date, '10:30', 7, 'Courses', 'outbound');
      add(date, '11:40', 7, 'Courses', 'return');
    }
  }
  return { ...base, profile, trips, provisional: null, alerts: [], recaps: [], nativeSeen: [] };
}
