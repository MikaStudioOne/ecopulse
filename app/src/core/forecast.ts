import type { CalendarConfig, RegularTrip, TripRecord } from './types';
import { addDays, dayStatus, daysBetween, daysInMonth, iterateDates, weekday } from './calendar';

export function kmPerOccurrence(t: RegularTrip): number {
  return t.kmOneWay * t.legsPerDay;
}

/** Le trajet régulier tombe-t-il ce jour-là ? (hors « N fois par mois ») */
export function occursOn(t: RegularTrip, iso: string, cal: CalendarConfig): boolean {
  if (!t.active || t.timesPerMonth) return false;
  if (t.followWorkCalendar && dayStatus(iso, cal) !== 'work') return false;
  if (!t.days || t.days.length === 0) return false;
  if (!t.days.includes(weekday(iso))) return false;
  if (t.everyNWeeks && t.everyNWeeks > 1) {
    if (!t.anchorDate) return false;
    const diff = daysBetween(t.anchorDate, iso);
    if (diff < 0) return false;
    if (Math.floor(diff / 7) % t.everyNWeeks !== 0) return false;
  }
  return true;
}

/** Trajets réguliers « N fois par mois » : part du mois couverte par [start,end]. */
function monthlyKmInRange(t: RegularTrip, start: string, end: string): number {
  if (!t.active || !t.timesPerMonth || t.timesPerMonth <= 0) return 0;
  let km = 0;
  let cursor = start;
  while (cursor <= end) {
    const y = Number(cursor.slice(0, 4));
    const m = Number(cursor.slice(5, 7)) - 1;
    const dim = daysInMonth(y, m);
    const monthStart = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const monthEnd = `${y}-${String(m + 1).padStart(2, '0')}-${String(dim).padStart(2, '0')}`;
    const from = cursor > monthStart ? cursor : monthStart;
    const to = end < monthEnd ? end : monthEnd;
    const covered = daysBetween(from, to) + 1;
    km += (covered / dim) * t.timesPerMonth * kmPerOccurrence(t);
    cursor = addDays(to, 1);
  }
  return km;
}

export function plannedKmInRange(
  trips: RegularTrip[],
  start: string,
  end: string,
  cal: CalendarConfig,
): number {
  if (start > end) return 0;
  let km = 0;
  for (const d of iterateDates(start, end)) {
    for (const t of trips) {
      if (occursOn(t, d, cal)) km += kmPerOccurrence(t);
    }
  }
  for (const t of trips) km += monthlyKmInRange(t, start, end);
  return km;
}

export function plannedOccurrencesInRange(
  trips: RegularTrip[],
  start: string,
  end: string,
  cal: CalendarConfig,
): number {
  if (start > end) return 0;
  let n = 0;
  for (const d of iterateDates(start, end)) {
    for (const t of trips) {
      if (occursOn(t, d, cal)) n++;
    }
  }
  for (const t of trips) {
    if (!t.active || !t.timesPerMonth || t.timesPerMonth <= 0) continue;
    // comptage au prorata, même logique que les km
    const km = monthlyKmInRange(t, start, end);
    const per = kmPerOccurrence(t);
    if (per > 0) n += km / per;
  }
  return n;
}

/** Km déjà faits (trajets réels, hors provisoire). */
export function actualKmInRange(actual: TripRecord[], start: string, end: string): number {
  let km = 0;
  for (const t of actual) {
    if (t.source === 'provisional') continue;
    if (t.mode === 'car' && t.date >= start && t.date <= end) km += t.km;
  }
  return km;
}

/**
 * Prévision = trajets déjà faits + trajets encore prévus au calendrier.
 * Les trajets réels remplacent le calendrier pour les jours passés et pour
 * aujourd'hui dès qu'un trajet réel existe ce jour-là ; le calendrier sert
 * sinon pour aujourd'hui et les jours suivants.
 */
export function forecastKm(
  regular: RegularTrip[],
  actual: TripRecord[],
  start: string,
  end: string,
  cal: CalendarConfig,
  today: string,
  pace?: { actualAvgPerWorkday: number; observedDays: number },
): number {
  const actualKm = actualKmInRange(actual, start, end);
  const futureStart = start > today ? start : today;
  if (futureStart > end) return actualKm;
  let futureKm = plannedKmInRange(regular, futureStart, end, cal);
  // Les trajets réels d'aujourd'hui remplacent le calendrier d'aujourd'hui.
  const actualToday = actualKmInRange(actual, today, today);
  if (actualToday > 0 && today >= futureStart && today <= end) {
    futureKm = Math.max(0, futureKm - plannedKmInRange(regular, today, today, cal));
  }
  if (pace && pace.observedDays > 0) {
    // Rythme prévu ajusté au rythme réel, de plus en plus après quelques semaines.
    let workDays = 0;
    for (const d of iterateDates(futureStart, end)) {
      if (dayStatus(d, cal) === 'work') workDays++;
    }
    if (workDays > 0) {
      const plannedPerWorkday = futureKm / workDays;
      const adjusted = adjustedPerWorkday(plannedPerWorkday, pace.actualAvgPerWorkday, pace.observedDays);
      futureKm = adjusted * workDays;
    }
  }
  return actualKm + futureKm;
}

/** Poids du rythme réel : 0 au premier jour, 0,75 après 4 semaines. */
export function paceWeight(observedDays: number): number {
  return Math.max(0, Math.min(0.75, (observedDays / 28) * 0.75));
}

export function adjustedPerWorkday(
  plannedPerWorkday: number,
  actualAvgPerWorkday: number,
  observedDays: number,
): number {
  const w = paceWeight(observedDays);
  return (1 - w) * plannedPerWorkday + w * actualAvgPerWorkday;
}
