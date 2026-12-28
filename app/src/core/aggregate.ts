import type { Car, Profile, TripRecord, TripUse } from './types';
import { tripUse } from './trip';
import { actualKmInRange, forecastKm } from './forecast';
import { recentPacePerWorkday, type HistoryOptions } from './history';
import { dayAlert, baselineCo2OnDate, DayAlert } from './baseline';
import { tipFactor } from './tips';
import { formatCost, formatLitres, formatCo2, localeNumber } from './cost';
import { Period } from './periods';
import { daysBetween } from './calendar';

export interface Totals extends TripUse {
  trips: number;
}

export const ZERO_USE: TripUse = { km: 0, litres: 0, kwh: 0, cost: 0, co2: 0 };

/** Un trajet réel : voiture = émissions, marche/autre = 0. */
export function recordUse(trip: Pick<TripRecord, 'mode' | 'km'>, car: Car, price: number): TripUse {
  if (trip.mode !== 'car') return { ...ZERO_USE, km: 0 };
  return tripUse(trip.km, car, price);
}

export function actualTotals(
  trips: TripRecord[],
  start: string,
  end: string,
  car: Car,
  price: number,
): Totals {
  const out: Totals = { ...ZERO_USE, trips: 0 };
  for (const t of trips) {
    if (t.source === 'provisional') continue;
    if (t.date < start || t.date > end) continue;
    const u = recordUse(t, car, price);
    out.km += u.km;
    out.litres += u.litres;
    out.kwh += u.kwh;
    out.cost += u.cost;
    out.co2 += u.co2;
    out.trips += 1;
  }
  return out;
}

/** Date d'installation et type de suivi, lus dans le profil. */
export function historyOptions(profile: Profile): HistoryOptions {
  const d = new Date(profile.createdAt);
  const p = (n: number) => String(n).padStart(2, '0');
  return { since: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, tracked: Boolean(profile.tracking) };
}

export interface ForecastSummary {
  period: Period;
  actual: Totals;
  future: Totals;
  futureKm: number;
  total: Totals;
  totalWithTips: Totals;
  scenarios: { low: number; current: number; high: number };
  workDays: number;
  usedPace: boolean;
}

export function forecastSummary(
  profile: Profile,
  trips: TripRecord[],
  period: Period,
  today: string,
): ForecastSummary {
  const car = profile.car;
  const price = profile.fuelPrice;
  const actual = actualTotals(trips, period.start, period.end, car, price);
  const opts = historyOptions(profile);
  const observedDays = Math.max(0, daysBetween(opts.since, today));
  const hasRecentActual = trips.some((t) => t.mode === 'car' && t.km > 0 && t.date <= today && daysBetween(t.date, today) <= 28);
  const usedPace = observedDays >= 7 && hasRecentActual;
  const forecastAll = forecastKm(
    profile.regularTrips,
    trips,
    period.start,
    period.end,
    profile.calendar,
    today,
    usedPace
      ? { actualAvgPerWorkday: recentPacePerWorkday(profile.regularTrips, trips, profile.calendar, today, opts), observedDays }
      : undefined,
  );
  const actualKm = actualKmInRange(trips, period.start, period.end);
  const futureKm = Math.max(0, forecastAll - actualKm);
  const futureUse = tripUse(futureKm, car, price);
  const factor = tipFactor(profile.triedTips);
  const future: Totals = { ...futureUse, trips: 0 };
  const total: Totals = {
    km: actual.km + future.km,
    litres: actual.litres + future.litres,
    kwh: actual.kwh + future.kwh,
    cost: actual.cost + future.cost,
    co2: actual.co2 + future.co2,
    trips: actual.trips,
  };
  const totalWithTips: Totals = {
    ...total,
    litres: actual.litres + future.litres * factor,
    kwh: actual.kwh + future.kwh * factor,
    cost: actual.cost + future.cost * factor,
    co2: actual.co2 + future.co2 * factor,
  };
  const scenarioCost = (p: number) => {
    const f = tripUse(futureKm, car, p);
    return actual.cost + f.cost * factor;
  };
  return {
    period,
    actual,
    future,
    futureKm,
    total,
    totalWithTips,
    scenarios: {
      low: scenarioCost(Math.max(0, price - 0.2)),
      current: scenarioCost(price),
      high: scenarioCost(price + 0.2),
    },
    workDays: countWorkDays(profile, period.start, period.end),
    usedPace,
  };
}

function countWorkDays(profile: Profile, start: string, end: string): number {
  let n = 0;
  for (let d = start; d <= end; d = next(d)) {
    if (profile.calendar.workdays.includes(new Date(d + 'T12:00:00Z').getUTCDay())
      && !profile.calendar.holidays.includes(d)
      && !profile.calendar.leaveDates.includes(d)
      && !profile.calendar.remoteDays.includes(new Date(d + 'T12:00:00Z').getUTCDay())) n++;
  }
  return n;
}

function next(iso: string): string {
  const dt = new Date(iso + 'T12:00:00Z');
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

export function todayTotals(
  profile: Profile,
  trips: TripRecord[],
  today: string,
  provisionalCo2 = 0,
): { actual: Totals; withProvisional: Totals; baselineKg: number; alert: DayAlert } {
  const actual = actualTotals(trips, today, today, profile.car, profile.fuelPrice);
  const withProvisional: Totals = { ...actual, co2: actual.co2 + provisionalCo2 };
  const baselineKg = baselineCo2OnDate(today, profile.regularTrips, profile.car, profile.calendar);
  const alert = dayAlert(withProvisional.co2, baselineKg, profile.thresholdPct);
  return { actual, withProvisional, baselineKg, alert };
}

export function formatTotalLine(t: Totals, lang: 'fr' | 'en', electric: boolean): string {
  if (electric) {
    return `${localeNumber(t.km, 0, lang)} km · ${localeNumber(t.kwh, 1, lang)} kWh · ${formatCost(t.cost, lang)} · ${formatCo2(t.co2, lang)} CO₂`;
  }
  return `${localeNumber(t.km, 0, lang)} km · ${formatLitres(t.litres)} L · ${formatCost(t.cost, lang)} · ${formatCo2(t.co2, lang)} kg CO₂`;
}
