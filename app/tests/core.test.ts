import { describe, it, expect } from 'vitest';
import type { CalendarConfig, Car, RegularTrip, TripRecord } from '../src/core/types';
import {
  addDays,
  dayStatus,
  daysInMonth,
  frenchHolidays,
  isLeapYear,
  iterateDates,
  monthRange,
  workDaysInMonth,
  workDaysInRange,
  workDaysInYear,
  weekday,
} from '../src/core/calendar';
import { consumptionAtSpeed, correctedConsumption, kgPerKm, tripUse, co2PerLitre } from '../src/core/trip';
import {
  costFor,
  formatCo2,
  formatCost,
  formatKm,
  formatLitres,
  priceScenarios,
  roundCo2,
  roundCost,
  roundLitres,
} from '../src/core/cost';
import {
  adjustedPerWorkday,
  forecastKm,
  kmPerOccurrence,
  occursOn,
  paceWeight,
  plannedKmInRange,
  plannedOccurrencesInRange,
} from '../src/core/forecast';
import { baselineCo2OnDate, baselineKmOnDate, dayAlert } from '../src/core/baseline';
import { bestStation, median, stationGain } from '../src/core/station';
import { computeTips } from '../src/core/tips';

const clio: Car = { id: 'clio', name: 'Renault Clio 67 ch', fuel: 'petrol', consumption: 5.7 };

function leaveDates2027(): string[] {
  const out: string[] = [];
  for (let d = '2027-02-01'; out.length < 25; d = addDays(d, 1)) {
    const wd = weekday(d);
    if (wd !== 0 && wd !== 6 && wd !== 3) out.push(d);
  }
  return out;
}

const exampleCal: CalendarConfig = {
  workdays: [1, 2, 3, 4, 5],
  remoteDays: [3],
  holidays: ['2027-01-01'],
  leaveDates: leaveDates2027(),
};

const workTrip: RegularTrip = {
  id: 'work',
  name: 'Travail',
  destId: 'work',
  kmOneWay: 12,
  legsPerDay: 2,
  days: [1, 2, 3, 4, 5],
  followWorkCalendar: true,
  active: true,
};

describe('Exemple chiffré de référence', () => {
  const price = 1.87;

  it('compte 16 jours en janvier 2027 et 183 jours en 2027', () => {
    expect(workDaysInMonth(2027, 0, exampleCal)).toBe(16);
    expect(workDaysInYear(2027, exampleCal)).toBe(183);
    expect(kmPerOccurrence(workTrip)).toBe(24);
  });

  it('1 aller-retour : 24 km, 1,4 L, 2,60 €, 3,1 kg', () => {
    const u = costFor(24, clio, price);
    expect(u.litres).toBeCloseTo(1.368, 6);
    expect(formatKm(u.km)).toBe('24');
    expect(formatLitres(u.litres)).toBe('1.4');
    expect(formatCost(u.cost)).toBe('2.60');
    expect(formatCo2(u.co2)).toBe('3.1');
    // valeurs brutes exactes
    expect(u.cost).toBeCloseTo(2.55816, 6);
    expect(u.co2).toBeCloseTo(3.09168, 6);
  });

  it('1 semaine normale (4 jours) : 96 km, 5,5 L, 10 €, 12 kg', () => {
    const km = 4 * 24;
    const u = costFor(km, clio, price);
    expect(formatKm(km)).toBe('96');
    expect(formatLitres(u.litres)).toBe('5.5');
    expect(formatCost(u.cost)).toBe('10');
    expect(formatCo2(u.co2)).toBe('12');
  });

  it('Janvier 2027 (16 jours) : 384 km, 22 L, 41 €, 49 kg', () => {
    const today = '2026-12-23';
    const { start, end } = monthRange(2027, 0);
    const km = forecastKm([workTrip], [], start, end, exampleCal, today);
    expect(km).toBe(384);
    const u = costFor(km, clio, price);
    expect(formatKm(u.km)).toBe('384');
    expect(formatLitres(u.litres)).toBe('22');
    expect(formatCost(u.cost)).toBe('41');
    expect(formatCo2(u.co2)).toBe('49');
    expect(roundLitres(u.litres)).toBe(22);
    expect(roundCost(u.cost)).toBe(41);
    expect(roundCo2(u.co2)).toBe(49);
  });

  it('Année 2027 (183 jours) : 4 400 km, 250 L, 470 €, 566 kg', () => {
    const today = '2026-12-23';
    const km = forecastKm([workTrip], [], '2027-01-01', '2027-12-31', exampleCal, today);
    expect(km).toBe(4392);
    const u = costFor(km, clio, price);
    expect(formatKm(u.km)).toBe('4400');
    expect(formatLitres(u.litres)).toBe('250');
    expect(formatCost(u.cost)).toBe('470');
    expect(formatCo2(u.co2)).toBe('566');
  });

  it('facteur CO₂ SP95-E10 = 2,26 kg/L et gazole = 2,65 kg/L', () => {
    expect(co2PerLitre({ fuel: 'petrol' })).toBe(2.26);
    expect(co2PerLitre({ fuel: 'diesel' })).toBe(2.65);
    expect(co2PerLitre({ fuel: 'electric' })).toBe(0);
    expect(kgPerKm(clio)).toBeCloseTo(0.12882, 8);
  });
});

describe('Cas limites demandés', () => {
  it('jour férié : exclu du calendrier', () => {
    const cal: CalendarConfig = {
      workdays: [1, 2, 3, 4, 5],
      remoteDays: [],
      holidays: frenchHolidays(2027),
      leaveDates: [],
    };
    expect(dayStatus('2027-05-06', cal)).toBe('off'); // Ascension
    expect(dayStatus('2027-01-01', cal)).toBe('off');
    expect(workDaysInYear(2027, cal)).toBe(254);
    const without = { ...cal, holidays: [] };
    expect(workDaysInYear(2027, without) - workDaysInYear(2027, cal)).toBe(7);
  });

  it('année bissextile : février 2028 a 29 jours', () => {
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2027)).toBe(false);
    expect(daysInMonth(2028, 1)).toBe(29);
    expect(daysInMonth(2027, 1)).toBe(28);
    const cal: CalendarConfig = { workdays: [1, 2, 3, 4, 5], remoteDays: [], holidays: [], leaveDates: [] };
    expect(workDaysInMonth(2028, 1, cal)).toBe(21);
    expect(workDaysInMonth(2027, 1, cal)).toBe(20);
  });

  it('changement d’heure : les dates restent continues', () => {
    expect(addDays('2027-03-27', 1)).toBe('2027-03-28');
    expect(addDays('2027-03-28', 1)).toBe('2027-03-29');
    expect(addDays('2027-10-30', 1)).toBe('2027-10-31');
    expect(addDays('2027-10-31', 1)).toBe('2027-11-01');
    const days = iterateDates('2027-03-26', '2027-03-30');
    expect(days).toEqual(['2027-03-26', '2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30']);
    expect(iterateDates('2027-10-29', '2027-11-02')).toEqual([
      '2027-10-29', '2027-10-30', '2027-10-31', '2027-11-01', '2027-11-02',
    ]);
    const cal: CalendarConfig = { workdays: [1, 2, 3, 4, 5], remoteDays: [], holidays: [], leaveDates: [] };
    expect(workDaysInRange('2027-03-26', '2027-03-30', cal)).toBe(3); // ven 26, lun 29, mar 30
  });

  it('voiture électrique : 0 L, 0 kg CO₂, kWh et coût maison', () => {
    const ev: Car = { id: 'ev', name: 'Zoé', fuel: 'electric', consumption: 15, electricityPrice: 0.25 };
    const u = tripUse(24, ev, 1.8);
    expect(u.litres).toBe(0);
    expect(u.co2).toBe(0);
    expect(u.kwh).toBeCloseTo(3.6, 6);
    expect(u.cost).toBeCloseTo(0.9, 6);
    expect(kgPerKm(ev)).toBe(0);
  });

  it('base à 0 : alerte en kg, pas en %', () => {
    const sunday = '2027-01-03';
    expect(weekday(sunday)).toBe(0);
    expect(baselineKmOnDate(sunday, [workTrip], exampleCal)).toBe(0);
    expect(baselineCo2OnDate(sunday, [workTrip], clio, exampleCal)).toBe(0);
    const a = dayAlert(3.1, 0, 100);
    expect(a.over).toBe(true);
    expect(a.unit).toBe('kg');
    expect(a.excessKg).toBeCloseTo(3.1, 6);
    expect(dayAlert(0, 0, 100).over).toBe(false);
    const work = dayAlert(3.6, 3.09168, 110);
    expect(work.unit).toBe('pct');
    expect(work.over).toBe(true); // 3.6 > 3.400848
    expect(dayAlert(3.2, 3.09168, 110).over).toBe(false);
    // jour férié → base 0
    const holiday: CalendarConfig = { ...exampleCal, holidays: ['2027-01-01'] };
    expect(baselineKmOnDate('2027-01-01', [workTrip], holiday)).toBe(0);
    expect(dayStatus('2027-01-01', holiday)).toBe('off');
    // télétravail → base 0
    expect(dayStatus('2027-01-06', exampleCal)).toBe('remote');
    expect(baselineKmOnDate('2027-01-06', [workTrip], exampleCal)).toBe(0);
  });

  it('trajet « toutes les 2 semaines » : 4 fois sur 8 semaines', () => {
    const biweekly: RegularTrip = {
      id: 'bi',
      name: 'Bihebdo',
      destId: 'x',
      kmOneWay: 8,
      legsPerDay: 2,
      days: [4], // jeudi
      everyNWeeks: 2,
      anchorDate: '2027-01-07', // jeudi
      active: true,
    };
    expect(occursOn(biweekly, '2027-01-07', exampleCal)).toBe(true);
    expect(occursOn(biweekly, '2027-01-14', exampleCal)).toBe(false);
    expect(occursOn(biweekly, '2027-01-21', exampleCal)).toBe(true);
    expect(plannedOccurrencesInRange([biweekly], '2027-01-07', '2027-03-03', exampleCal)).toBe(4);
    expect(plannedKmInRange([biweekly], '2027-01-07', '2027-03-03', exampleCal)).toBe(4 * 16);
  });

  it('« 3 fois par mois » : 3 occurrences en février 2027', () => {
    const monthly: RegularTrip = {
      id: 'monthly',
      name: 'Trois fois',
      destId: 'x',
      kmOneWay: 10,
      legsPerDay: 2,
      timesPerMonth: 3,
      active: true,
    };
    expect(plannedOccurrencesInRange([monthly], '2027-02-01', '2027-02-28', exampleCal)).toBeCloseTo(3, 6);
    expect(plannedKmInRange([monthly], '2027-02-01', '2027-02-28', exampleCal)).toBeCloseTo(60, 6);
    expect(occursOn(monthly, '2027-02-02', exampleCal)).toBe(false);
  });

  it('consommation adaptée à la vitesse', () => {
    expect(consumptionAtSpeed(clio, 20)).toBeCloseTo(6.84, 6);
    expect(consumptionAtSpeed(clio, 70)).toBeCloseTo(5.7, 6);
    expect(consumptionAtSpeed(clio, 130)).toBeCloseTo(6.555, 6);
    expect(consumptionAtSpeed(clio, 20)).toBeGreaterThan(consumptionAtSpeed(clio, 70));
    expect(consumptionAtSpeed(clio)).toBe(5.7);
  });

  it('pleins saisis : corrigent la consommation officielle', () => {
    expect(correctedConsumption(5.7, [{ litres: 45, km: 700 }, { litres: 40, km: 650 }])).toBeCloseTo(6.2963, 3);
    expect(correctedConsumption(5.7, [])).toBe(5.7);
    expect(correctedConsumption(5.7, [{ litres: 5, km: 50 }])).toBe(5.7);
  });

  it('3 scénarios de prix (−20 c, actuel, +20 c)', () => {
    const s = priceScenarios(1.87);
    expect(s.low).toBeCloseTo(1.67, 6);
    expect(s.current).toBe(1.87);
    expect(s.high).toBeCloseTo(2.07, 6);
    const base = costFor(384, clio, s.current).cost;
    expect(costFor(384, clio, s.low).cost).toBeLessThan(base);
    expect(costFor(384, clio, s.high).cost).toBeGreaterThan(base);
  });

  it('prévision : trajets déjà faits + trajets encore prévus', () => {
    const actual: TripRecord[] = [
      { id: 'a1', date: '2027-01-04', at: Date.UTC(2027, 0, 4, 8), mode: 'car', km: 24, source: 'manual' },
      { id: 'a2', date: '2027-01-05', at: Date.UTC(2027, 0, 5, 8), mode: 'car', km: 24, source: 'manual' },
    ];
    const km = forecastKm([workTrip], actual, '2027-01-01', '2027-01-31', exampleCal, '2027-01-05');
    // 2 trajets faits (48 km) + jours travaillés après le 5 janvier (16 - 2 = 14 jours × 24)
    expect(km).toBe(48 + 14 * 24);
  });

  it('rythme prévu ajusté au rythme réel, de plus en plus', () => {
    expect(paceWeight(0)).toBe(0);
    expect(paceWeight(7)).toBeLessThan(paceWeight(21));
    expect(paceWeight(28)).toBeCloseTo(0.75, 6);
    expect(paceWeight(90)).toBeCloseTo(0.75, 6);
    const early = adjustedPerWorkday(24, 0, 3);
    const later = adjustedPerWorkday(24, 0, 28);
    expect(early).toBeLessThan(24);
    expect(later).toBeCloseTo(6, 6);
    expect(adjustedPerWorkday(24, 24, 28)).toBeCloseTo(24, 6);
  });

  it('station rentable : gain formulaire et détour compris', () => {
    const gain = stationGain({
      litres: 30,
      medianRoutePrice: 1.85,
      stationPrice: 1.79,
      detourKm: 4,
      consumptionL100: 5.7,
      fuelPrice: 1.87,
    });
    expect(gain).toBeCloseTo(30 * 0.06 - (4 * 5.7) / 100 * 1.87, 6);
    expect(gain).toBeCloseTo(1.37364, 5);
    const stations = [
      { id: 'a', name: 'Cheap far', lat: 0, lon: 0, prices: { petrol: 1.70 } },
      { id: 'b', name: 'Near', lat: 0, lon: 0, prices: { petrol: 1.84 } },
    ];
    const best = bestStation(stations, {
      litres: 30,
      medianRoutePrice: 1.85,
      detourKm: (s) => (s.id === 'a' ? 60 : 0.5),
      consumptionL100: 5.7,
      fuelPrice: 1.87,
      fuel: 'petrol',
    });
    expect(best?.station.id).toBe('b');
    expect(median([1.7, 1.8, 1.9])).toBeCloseTo(1.8, 6);
    expect(median([1.7, 1.8, 1.9, 2.0])).toBeCloseTo(1.85, 6);
  });

  it('conseils classés par gain, cohérents avec la voiture', () => {
    const tips = computeTips(clio, 4392, []);
    expect(tips.length).toBeGreaterThan(2);
    for (let i = 1; i < tips.length; i++) expect(tips[i - 1].gainKg).toBeGreaterThanOrEqual(tips[i].gainKg);
    const ev = tips.find((t) => t.id === 'ev')!;
    expect(ev.gainKg).toBeCloseTo(4392 * 0.12882, 4);
    const evTips = computeTips({ id: 'e', name: 'EV', fuel: 'electric', consumption: 15 }, 4392, []);
    expect(evTips.find((t) => t.id === 'ev')).toBeUndefined();
  });
});
