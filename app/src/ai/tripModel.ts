import raw from '../data/trip_model.json';
import { addDays, dayStatus, weekday } from '../core/calendar';
import { recentDays, type HistoryOptions } from '../core/history';
import type { CalendarConfig, RegularTrip, TripRecord } from '../core/types';

/**
 * Prévision « vas-tu prendre la voiture ce jour-là ? » pour les 7 prochains jours.
 * Entraînée sur 150 voitures réelles (ia/train_trips.py), puis ajustée sur l'appareil
 * aux jours récents de la personne. Mêmes calculs que features() et personal_fit() en Python.
 */
interface TripModelFile {
  mean: number[];
  std: number[];
  bias: number;
  weights: number[];
  personal: { days: number; lambdaScale: number; lambdaBias: number };
  metrics: {
    trainCars: number;
    testCars: number;
    weeklyMae: number;
    lastWeekMae: number;
    gainVsLastWeekPct: number;
    gainVsHabitPct: number;
  };
}

const model = raw as unknown as TripModelFile;
export const tripMetrics = model.metrics;

const EWMA_DAYS = 84;
const TAUS = [4, 14, 40];
/** Assez pour que chacun des 56 exemples personnels ait lui-même 84 jours de recul. */
const HISTORY_DAYS = EWMA_DAYS + model.personal.days;

const logit = (q: number) => {
  const c = Math.min(0.98, Math.max(0.02, q));
  return Math.log(c / (1 - c));
};
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

/** Séries de jours : drove[0..t] connus, rest et special couvrent aussi les jours à prévoir. */
export interface DaySeries {
  start: string;
  drove: number[];
  /** Jour de repos : week-end, férié, congé */
  rest: boolean[];
  /** Férié ou congé tombant un jour normalement travaillé */
  special: boolean[];
}

function tripFeatures(s: DaySeries, t: number, h: number): number[] {
  const { drove, rest, special } = s;
  const target = t + h;
  const wd = weekday(addDays(s.start, target));
  // Un férié en semaine se compare aux dimanches.
  const anchor = special[target] && wd >= 1 && wd <= 5 ? target + (7 - wd) : target;
  const r28 = sum(drove.slice(t - 27, t + 1)) / 28;
  const past: Array<number | null> = [];
  for (let k = 1; k <= 8; k++) {
    const i = anchor - 7 * k;
    past.push(i >= 0 && i <= t ? drove[i] : null);
  }
  const seen8 = past.filter((x): x is number => x != null);
  const seen4 = past.slice(0, 4).filter((x): x is number => x != null);
  const same: number[] = [];
  for (let k = 0; k < 28; k++) if (rest[t - k] === rest[target]) same.push(drove[t - k]);
  const rates = [
    (sum(seen8) + 2 * r28) / (seen8.length + 2),
    (sum(seen4) + 2 * r28) / (seen4.length + 2),
    (sum(same) + 2 * r28) / (same.length + 2),
    r28,
    (sum(drove.slice(t - 6, t + 1)) + 2 * r28) / 9,
  ];
  for (const tau of TAUS) {
    let num = 0;
    let den = 0;
    for (let k = 0; k < Math.min(EWMA_DAYS, t + 1); k++) {
      const w = Math.exp(-k / tau);
      num += w * drove[t - k];
      den += w;
    }
    rates.push(num / den);
  }
  let contrast = 0;
  past.forEach((x, k) => { if (x != null) contrast += 0.8 ** (k + 1) * (x - r28); });
  const last = drove[t];
  return [...rates.map(logit), contrast, seen8.length ? seen8[0] : r28, rest[target] ? 1 : 0,
    last, h === 1 ? last : 0, h === 2 ? last : 0];
}

function score(s: DaySeries, t: number, h: number): number {
  const x = tripFeatures(s, t, h);
  return x.reduce((z, v, i) => z + ((v - model.mean[i]) / model.std[i]) * model.weights[i], model.bias);
}

/** Probabilité avant ajustement personnel (comparée à Python dans les tests). */
export function rawDriveProbability(s: DaySeries, t: number, h: number): number {
  return sigmoid(score(s, t, h));
}

/** Échelle et décalage appris sur les jours récents, retenus par un a priori fort. */
function personalFit(z: number[], y: number[]): { a: number; b: number } {
  let a = 1;
  let b = 0;
  const { lambdaScale, lambdaBias } = model.personal;
  for (let it = 0; it < 6; it++) {
    let ga = lambdaScale * (a - 1);
    let gb = lambdaBias * b;
    let haa = lambdaScale;
    let hab = 0;
    let hbb = lambdaBias;
    z.forEach((zi, i) => {
      const p = sigmoid(a * zi + b);
      const w = p * (1 - p);
      ga += (p - y[i]) * zi;
      gb += p - y[i];
      haa += w * zi * zi;
      hab += w * zi;
      hbb += w;
    });
    const det = haa * hbb - hab * hab;
    a -= (hbb * ga - hab * gb) / det;
    b -= (haa * gb - hab * ga) / det;
  }
  return { a, b };
}

export interface DayForecast {
  date: string;
  /** Probabilité de prendre la voiture (1 si un trajet est déjà enregistré) */
  p: number;
  /** Distance habituelle quand la voiture est prise ce jour-là */
  km: number;
  /** p × km */
  expectedKm: number;
  done: boolean;
}

export interface WeekForecast {
  days: DayForecast[];
  expectedDays: number;
  expectedKm: number;
  /** Jours réels (non déclarés) utilisés parmi les 56 derniers */
  learnedDays: number;
  /** Vérification sur les derniers jours réels de la personne, prévus la veille */
  check: { right: number; total: number } | null;
}

function typicalKm(days: Array<{ date: string; km: number }>, date: string, asRest: boolean): number {
  const driven = days.filter((d) => d.km > 0);
  const wd = asRest ? 0 : weekday(date);
  const same = driven.filter((d) => weekday(d.date) === wd).slice(-8);
  const pick = same.length ? same : driven.slice(-20);
  return pick.length ? sum(pick.map((d) => d.km)) / pick.length : 0;
}

export function forecastNextDays(
  regular: RegularTrip[],
  trips: TripRecord[],
  cal: CalendarConfig,
  today: string,
  opts: HistoryOptions,
): WeekForecast {
  const history = recentDays(regular, trips, cal, today, HISTORY_DAYS, opts);
  const t = history.length - 1; // hier
  const start = history[0].date;
  const isSpecial = (d: string) => cal.workdays.includes(weekday(d)) && dayStatus(d, cal) === 'off';
  const all = [...history.map((d) => d.date), ...Array.from({ length: 7 }, (_, i) => addDays(today, i))];
  const series: DaySeries = {
    start,
    drove: history.map((d) => (d.km > 0 ? 1 : 0)),
    rest: all.map((d) => dayStatus(d, cal) === 'off'),
    special: all.map(isSpecial),
  };
  const n = model.personal.days;
  const firstDay = t - n + 1 - 14;
  const z: number[] = [];
  for (let d = firstDay; d <= t; d++) z[d] = score(series, d - 1, 1);
  const fitAt = (now: number) => {
    const from = Math.max(firstDay, now - n + 1);
    return personalFit(z.slice(from, now + 1), series.drove.slice(from, now + 1));
  };

  const { a, b } = fitAt(t);
  const days = Array.from({ length: 7 }, (_, i): DayForecast => {
    const date = addDays(today, i);
    const doneKm = i === 0 ? sum(trips.filter((x) => x.date === today && x.mode === 'car' && x.source !== 'provisional').map((x) => x.km)) : 0;
    if (doneKm > 0) return { date, p: 1, km: doneKm, expectedKm: doneKm, done: true };
    const p = sigmoid(a * score(series, t, i + 1) + b);
    const km = typicalKm(history, date, isSpecial(date));
    return { date, p, km, expectedKm: p * km, done: false };
  });

  let right = 0;
  let total = 0;
  for (let d = t; d > t - 14; d--) {
    if (!history[d].observed) continue;
    const f = fitAt(d - 1);
    total++;
    if ((sigmoid(f.a * z[d] + f.b) > 0.5 ? 1 : 0) === series.drove[d]) right++;
  }
  return {
    days,
    expectedDays: sum(days.map((d) => d.p)),
    expectedKm: sum(days.map((d) => d.expectedKm)),
    learnedDays: history.slice(-n).filter((d) => d.observed).length,
    check: total >= 7 ? { right, total } : null,
  };
}
