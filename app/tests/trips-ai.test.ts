import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { forecastNextDays, rawDriveProbability } from '../src/ai/tripModel';
import { forecastSummary } from '../src/core/aggregate';
import { addDays, dayStatus, weekday } from '../src/core/calendar';
import type { Profile, TripRecord } from '../src/core/types';
import { freshProfile, withCommute } from '../src/state';

const today = '2027-03-15'; // lundi
const april = { kind: 'month' as const, start: '2027-04-01', end: '2027-04-30' };

function profileSince(age: number, tracking: boolean): Profile {
  const p = withCommute(freshProfile(), { km: 18, minutes: 24, source: 'osrm', updatedAt: 0 });
  return { ...p, tracking, createdAt: new Date(`${addDays(today, -age)}T08:00:00`).getTime() };
}

/** Un trajet de 36 km chaque jour où `drives` répond vrai. */
function tripsFor(p: Profile, age: number, drives: (date: string) => boolean): TripRecord[] {
  const out: TripRecord[] = [];
  for (let d = addDays(today, -age); d < today; d = addDays(d, 1)) {
    if (drives(d)) out.push({ id: d, date: d, at: 0, mode: 'car', km: 36, source: p.tracking ? 'native' : 'manual' });
  }
  return out;
}
const working = (p: Profile) => (d: string) => dayStatus(d, p.calendar) === 'work';

describe('Prévision du mois au rythme réel', () => {
  it('ne bouge pas si la personne fait exactement ses trajets prévus', () => {
    const planned = forecastSummary(profileSince(0, true), [], april, today).futureKm;
    for (const tracking of [true, false]) {
      for (const age of [7, 10, 14, 21, 28, 60]) {
        const p = profileSince(age, tracking);
        expect(forecastSummary(p, tripsFor(p, age, working(p)), april, today).futureKm, `J+${age}`).toBeCloseTo(planned, 6);
      }
    }
  });

  it('sans détection, un jour non saisi n’est pas compté comme un jour sans voiture', () => {
    const p = profileSince(28, false);
    const one = tripsFor(p, 28, working(p)).slice(0, 1);
    expect(forecastSummary(p, one, april, today).futureKm).toBeCloseTo(forecastSummary(p, [], april, today).futureKm, 6);
  });

  it('avec détection, moins de trajets fait baisser la prévision', () => {
    const p = profileSince(28, true);
    const half = tripsFor(p, 28, (d) => working(p)(d) && weekday(d) <= 2);
    expect(forecastSummary(p, half, april, today).futureKm).toBeLessThan(forecastSummary(p, [], april, today).futureKm * 0.8);
  });
});

describe('IA des trajets', () => {
  it('même résultat qu’en Python sur des conducteurs réels du test', () => {
    const refs = JSON.parse(readFileSync(new URL('../../ia/trip_reference.json', import.meta.url), 'utf-8')) as Array<{
      start: string; drove: number[]; holidays: string[]; raw: number[];
    }>;
    expect(refs.length).toBeGreaterThanOrEqual(5);
    for (const r of refs) {
      const dates = Array.from({ length: r.drove.length + 7 }, (_, i) => addDays(r.start, i));
      const special = dates.map((d) => r.holidays.includes(d));
      const rest = dates.map((d, i) => [0, 6].includes(weekday(d)) || special[i]);
      r.raw.forEach((p, i) => {
        expect(Math.abs(rawDriveProbability({ start: r.start, drove: r.drove, rest, special }, r.drove.length - 1, i + 1) - p)).toBeLessThan(1e-9);
      });
    }
  });

  const run = (p: Profile, trips: TripRecord[], day = today) => forecastNextDays(p.regularTrips, trips, p.calendar, day, {
    since: addDays(today, -Math.round((new Date(`${today}T08:00:00`).getTime() - p.createdAt) / 86400000)), tracked: Boolean(p.tracking),
  });

  it('premier jour : suit les habitudes déclarées, sans prétendre avoir appris', () => {
    const p = profileSince(0, true);
    const f = run(p, []);
    expect(f.learnedDays).toBe(0);
    expect(f.check).toBeNull();
    for (const d of f.days) {
      if (working(p)(d.date)) expect(d.p, d.date).toBeGreaterThan(0.6);
      else expect(d.p, d.date).toBeLessThan(0.4);
      if (d.p > 0.5) expect(d.km).toBeCloseTo(36, 6);
    }
  });

  it('apprend une habitude jamais déclarée (samedi) et l’abandon d’un jour (vendredi)', () => {
    const p = profileSince(56, true);
    const f = run(p, tripsFor(p, 56, (d) => (working(p)(d) && weekday(d) !== 5) || weekday(d) === 6));
    const byDay = Object.fromEntries(f.days.map((d) => [weekday(d.date), d.p]));
    expect(byDay[6]).toBeGreaterThan(0.6);
    expect(byDay[5]).toBeLessThan(0.4);
    expect(f.learnedDays).toBe(56);
    expect(f.check!.total).toBe(14);
    expect(f.check!.right).toBeGreaterThanOrEqual(12);
  });

  it('un jour férié en semaine ressemble à un dimanche, un trajet déjà fait est certain', () => {
    const p = profileSince(56, true);
    const trips = tripsFor(p, 56, working(p));
    const normal = run(p, trips).days[1].p; // mardi
    const holiday = { ...p, calendar: { ...p.calendar, holidays: [...p.calendar.holidays, addDays(today, 1)] } };
    expect(run(holiday, trips).days[1].p).toBeLessThan(normal - 0.3);
    const done = run(p, [...trips, { id: 't', date: today, at: 0, mode: 'car', km: 5, source: 'native' }]).days[0];
    expect(done).toMatchObject({ p: 1, expectedKm: 5, done: true });
  });
});
