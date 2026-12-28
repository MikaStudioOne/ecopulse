import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { consumptionAtSpeed } from '../src/core/trip';

const appRoot = new URL('../', import.meta.url);
const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, appRoot), 'utf-8'));

describe('Données embarquées', () => {
  const cars = read('src/data/cars.json');
  const photos = read('src/data/photos.json');
  const countries = read('src/data/countries.json');
  const holidays = read('src/data/holidays.json');

  it('voitures nettoyées ADEME', () => {
    expect(cars.rawRows).toBe(3604);
    expect(cars.cars.length).toBeGreaterThanOrEqual(400);
    for (const c of cars.cars) {
      expect(['petrol', 'diesel', 'electric']).toContain(c.fuel);
      expect(c.consumption).toBeGreaterThan(0);
      expect(c.name.length).toBeGreaterThan(2);
    }
  });

  it('27 photos, toutes avec auteur, licence et fichier', () => {
    expect(photos.count).toBe(27);
    expect(photos.photos.length).toBe(27);
    const carById = new Map<string, { photo?: string | null }>(cars.cars.map((c: { id: string }) => [c.id, c]));
    for (const p of photos.photos) {
      expect(p.author, p.slug).toBeTruthy();
      expect(p.license, p.slug).toBeTruthy();
      expect(p.license, p.slug).toMatch(/CC|GFDL|Public domain|PDM/i);
      expect(p.license, p.slug).not.toMatch(/\bNC\b|\bND\b/);
      expect(p.verified, p.slug).toBe(true);
      expect(p.page, p.slug).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
      expect(existsSync(new URL(`public${p.file}`, appRoot)), p.file).toBe(true);
      expect(carById.get(p.carId)?.photo).toBe(p.file);
    }
  });

  it('pays : 218, données 1990–2025 et valeurs de référence', () => {
    expect(countries.count).toBe(218);
    const fr = countries.countries.find((c: { name: string }) => c.name === 'France');
    expect(fr.co2['2025']).toBeCloseTo(3.831121, 4);
    expect(fr.co2['2020']).toBeCloseTo(4.27113, 4);
    const us = countries.countries.find((c: { name: string }) => c.name === 'United States');
    expect(us.co2['2025']).toBeCloseTo(14.500179, 4);
    expect(fr.energy['2024']).toBeGreaterThan(0);
  });

  it('jours fériés France 2027 et secours pays', () => {
    expect(holidays.fr['2027']['2027-01-01']).toBeTruthy();
    expect(holidays.fr['2027']['2027-05-06']).toBeTruthy();
    expect(holidays.fr['2026']['2026-07-14']).toBeTruthy();
    expect(holidays.countries.DE['2027'].length).toBeGreaterThan(5);
    expect(holidays.countries.ES['2027'].length).toBeGreaterThan(5);
  });

  it('consommation ADEME adaptée à la vitesse (ville / mixte / autoroute)', () => {
    const clio = cars.cars.find((c: { id: string }) => c.id === 'renault-clio-clio-67ch-petrol-5-7');
    expect(clio.consumption).toBe(5.7);
    expect(clio.city).toBe(6.7);
    expect(clio.highway).toBe(4.9);
    expect(consumptionAtSpeed(clio, 20)).toBeCloseTo(6.7, 6);
    expect(consumptionAtSpeed(clio, 70)).toBeCloseTo(5.7, 6);
    expect(consumptionAtSpeed(clio, 120)).toBeCloseTo(4.9, 6);
    expect(consumptionAtSpeed(clio, 50)).toBeGreaterThan(5.7);
  });
});
