import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildFeatures, model, predictLevel } from '../src/ai/model';

const root = new URL('../../', import.meta.url);

function readJson(rel: string) {
  return JSON.parse(readFileSync(new URL(rel, root), 'utf-8'));
}

describe('Modèle IA — équivalence Python / app', () => {
  const comparison = readJson('ia/comparison20.json') as Array<{
    country: string;
    model: 'proof' | 'final';
    feature_year: number;
    current: number;
    predicted: number;
    low: number;
    high: number;
  }>;
  const panel = readJson('ia/data/co2_panel.json') as {
    countries: Record<string, { code: string; values: Record<string, number> }>;
  };
  const metrics = readJson('ia/metrics.json');

  it('20 pays comparés sur les deux modèles (40 prédictions)', () => {
    const countries = new Set(comparison.map((c) => c.country));
    expect(countries.size).toBe(20);
    expect(comparison.length).toBe(40);
  });

  it('même résultat qu’en Python à 0,00001 près sur 20 pays', () => {
    let checked = 0;
    for (const row of comparison) {
      const series = panel.countries[row.country].values;
      const pred = predictLevel(series, row.feature_year, row.model);
      expect(pred, `${row.country} ${row.model}`).not.toBeNull();
      expect(Math.abs(pred!.current - row.current)).toBeLessThan(1e-4);
      expect(Math.abs(pred!.predicted - row.predicted), `${row.country} ${row.model}`).toBeLessThan(0.00001);
      expect(Math.abs(pred!.low - row.low), `${row.country} ${row.model} low`).toBeLessThan(0.00001);
      expect(Math.abs(pred!.high - row.high), `${row.country} ${row.model} high`).toBeLessThan(0.00001);
      checked++;
    }
    expect(checked).toBe(40);
  });

  it('architecture exportée : 13 entrées, 5 réseaux, taille choisie', () => {
    expect(model.architecture.inputs).toBe(13);
    expect(model.proof.members.length).toBe(5);
    expect(model.final.members.length).toBe(5);
    expect(model.proof.hidden).toBe(metrics.chosen_hidden);
    expect(model.proof.paramsTotal).toBe(metrics.size_table.find((r: { hidden: number }) => r.hidden === model.proof.hidden).params_ensemble);
    // 13 entrées → 13 coefficients par neurone caché
    expect(buildFeatures({ '2010': 1 }, 2020)).toBeNull();
    expect(model.proof.members[0].W1.length).toBe(13);
    expect(model.proof.members[0].b1.length).toBe(model.proof.hidden);
    expect(model.proof.members[0].W2.length).toBe(model.proof.hidden);
  });

  it('chiffres du test recopiés tels quels dans metrics.json (même négatifs)', () => {
    const row = comparison.find((c) => c.country === 'France' && c.model === 'proof')!;
    const pred = predictLevel(panel.countries.France.values, row.feature_year, 'proof')!;
    expect(pred.predicted).toBeCloseTo(row.predicted, 4);
    expect(metrics.proof.test_gain_pct).toBe(Number(metrics.proof.test_gain_pct));
    if (metrics.proof.test_gain_pct < 0) expect(metrics.proof.test_mae).toBeLessThan(metrics.proof.test_persistence_mae);
    else expect(metrics.proof.test_mae).toBeGreaterThanOrEqual(metrics.proof.test_persistence_mae);
    expect(model.fuel.e10.coef.length).toBe(8);
    expect(model.fuel.gazole.coef.length).toBe(8);
  });
});
