import type { CalendarConfig, Car, RegularTrip } from './types';
import { dayStatus } from './calendar';
import { kgPerKm } from './trip';
import { kmPerOccurrence, occursOn } from './forecast';

/** Km habituels pour ce jour de la semaine (trajets réguliers à jours fixes). */
export function baselineKmOnDate(date: string, regular: RegularTrip[], cal: CalendarConfig): number {
  if (dayStatus(date, cal) === 'off') return 0;
  let km = 0;
  for (const t of regular) {
    if (!t.timesPerMonth && occursOn(t, date, cal)) km += kmPerOccurrence(t);
  }
  return km;
}

/** La base = CO₂ des trajets habituels pour ce jour de la semaine. */
export function baselineCo2OnDate(
  date: string,
  regular: RegularTrip[],
  car: Car,
  cal: CalendarConfig,
): number {
  return baselineKmOnDate(date, regular, cal) * kgPerKm(car);
}

export interface DayAlert {
  over: boolean;
  unit: 'pct' | 'kg';
  totalKg: number;
  baselineKg: number;
  excessKg: number;
  pctOver?: number;
}

/** Base à 0 (dimanche, férié, télétravail, congé) → alerte en kg, pas en %. */
export function dayAlert(totalKg: number, baselineKg: number, thresholdPct = 100): DayAlert {
  if (baselineKg <= 0) {
    return {
      over: totalKg > 1e-9,
      unit: 'kg',
      totalKg,
      baselineKg,
      excessKg: totalKg,
    };
  }
  const limit = baselineKg * (thresholdPct / 100);
  return {
    over: totalKg > limit + 1e-9,
    unit: 'pct',
    totalKg,
    baselineKg,
    excessKg: totalKg - baselineKg,
    pctOver: ((totalKg - baselineKg) / baselineKg) * 100,
  };
}
