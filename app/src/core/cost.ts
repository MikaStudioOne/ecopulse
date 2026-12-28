import type { Car, TripUse } from './types';
import { tripUse } from './trip';

export function priceScenarios(current: number): { low: number; current: number; high: number } {
  return {
    low: Math.max(0, current - 0.2),
    current,
    high: current + 0.2,
  };
}

export function costFor(
  km: number,
  car: Car,
  pricePerLitre: number,
  opts?: { avgSpeedKmh?: number; electricityPrice?: number },
): TripUse {
  return tripUse(km, car, pricePerLitre, opts);
}

// Arrondis d'affichage de l'exemple du §4 :
// km ≥ 1000 → centaine ; litres ≥ 10 → unité, sinon 1 décimale ;
// coût ≥ 100 → dizaine, ≥ 10 → unité, sinon 2 décimales ;
// CO2 ≥ 100 → unité, ≥ 10 → unité, sinon 1 décimale.
export function formatKm(km: number): string {
  if (km >= 1000) return String(Math.round(km / 100) * 100);
  return String(Math.round(km));
}

export function roundLitres(n: number): number {
  if (n >= 10) return Math.round(n);
  return Math.round(n * 10) / 10;
}

export function roundCost(n: number): number {
  if (n >= 100) return Math.round(n / 10) * 10;
  if (n >= 10) return Math.round(n);
  return Math.round(n * 10) / 10;
}

export function roundCo2(n: number): number {
  if (n >= 10) return Math.round(n);
  return Math.round(n * 10) / 10;
}

function sep(s: string, lang?: 'fr' | 'en'): string {
  return lang === 'fr' ? s.replace('.', ',') : s;
}

export function formatLitres(n: number, lang?: 'fr' | 'en'): string {
  const v = roundLitres(n);
  return sep(Number.isInteger(v) ? String(v) : v.toFixed(1), lang);
}

export function formatCost(n: number, lang?: 'fr' | 'en'): string {
  const v = roundCost(n);
  if (v >= 10) return String(v);
  return sep(v.toFixed(2), lang);
}

/** Montant avec sa devise : « 3,70 € » en français, « €3.70 » en anglais. */
export function money(n: number, lang: 'fr' | 'en'): string {
  return lang === 'fr' ? `${formatCost(n, lang)}\u00a0€` : `€${formatCost(n, lang)}`;
}

export function formatCo2(n: number, lang?: 'fr' | 'en'): string {
  const v = roundCo2(n);
  return sep(Number.isInteger(v) ? String(v) : v.toFixed(1), lang);
}

export function formatKwh(n: number, lang?: 'fr' | 'en'): string {
  const v = n >= 10 ? String(Math.round(n)) : n.toFixed(1);
  return sep(v, lang);
}

export function localeNumber(n: number, decimals: number, lang: 'fr' | 'en'): string {
  const s = n.toFixed(decimals);
  return lang === 'fr' ? s.replace('.', ',') : s;
}

export function formatCurrency(n: number, lang: 'fr' | 'en'): string {
  const abs = Math.abs(n);
  const decimals = abs >= 100 ? 0 : abs >= 10 ? 0 : 2;
  const s = localeNumber(n, decimals, lang);
  return lang === 'fr' ? `${s}\u00a0€` : `€${s}`;
}

export function formatKg(n: number, lang: 'fr' | 'en'): string {
  const decimals = n >= 100 ? 0 : n >= 10 ? 1 : 2;
  return `${localeNumber(n, decimals, lang)} kg`;
}
