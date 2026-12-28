import type { CalendarConfig, RegularTrip, TripRecord } from './types';
import { addDays, dayStatus, iterateDates } from './calendar';
import { kmPerOccurrence, occursOn } from './forecast';

export interface HistoryOptions {
  /** Premier jour d'utilisation de l'app */
  since: string;
  /** Vrai si les trajets sont détectés seuls : un jour sans trajet est alors un jour sans voiture */
  tracked: boolean;
}

export interface HistoryDay {
  date: string;
  km: number;
  /** Faux si le jour vient des habitudes déclarées, faute de trajet connu */
  observed: boolean;
}

/**
 * Les N derniers jours jusqu'à hier. Un jour inconnu (avant l'installation, ou rien de saisi
 * sans détection) prend les habitudes déclarées : il ne compte jamais comme un jour à 0 km.
 */
export function recentDays(
  regular: RegularTrip[],
  trips: TripRecord[],
  cal: CalendarConfig,
  today: string,
  count: number,
  opts: HistoryOptions,
): HistoryDay[] {
  const km = new Map<string, number>();
  for (const t of trips) {
    if (t.source === 'provisional') continue;
    km.set(t.date, (km.get(t.date) ?? 0) + (t.mode === 'car' ? t.km : 0));
  }
  return iterateDates(addDays(today, -count), addDays(today, -1)).map((date) => {
    const recorded = km.get(date);
    if (recorded != null || (opts.tracked && date >= opts.since)) return { date, km: recorded ?? 0, observed: true };
    const planned = regular.reduce((s, t) => s + (occursOn(t, date, cal) ? kmPerOccurrence(t) : 0), 0);
    return { date, km: planned, observed: false };
  });
}

/** Km par jour travaillé sur les N derniers jours (avant today), jours inconnus au rythme déclaré. */
export function recentPacePerWorkday(
  regular: RegularTrip[],
  trips: TripRecord[],
  cal: CalendarConfig,
  today: string,
  opts: HistoryOptions,
  days = 28,
): number {
  const history = recentDays(regular, trips, cal, today, days, opts);
  const workDays = history.filter((d) => dayStatus(d.date, cal) === 'work').length;
  return workDays > 0 ? history.reduce((s, d) => s + d.km, 0) / workDays : 0;
}
