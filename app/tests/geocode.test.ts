import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchAddresses } from '../src/services/geocode';

const answer = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);

/** Réponses relevées le 24/12/2026 sur les deux services. */
function mockServices(frenchScore: number, frenchLabel: string, world: Record<string, string>) {
  vi.stubGlobal('fetch', (url: string) => answer(url.includes('api-adresse')
    ? { features: [{ properties: { label: frenchLabel, score: frenchScore }, geometry: { coordinates: [-61, 14.6] } }] }
    : { features: [{ properties: world, geometry: { coordinates: [-117.99, 33.74] } }] }));
}

afterEach(() => vi.unstubAllGlobals());

describe('recherche d’adresse', () => {
  it('une ville américaine ne devient pas une adresse française', async () => {
    mockServices(0.36, 'Rue Midway 97200 Fort-de-France', { name: 'Midway City', state: 'California', country: 'United States' });
    const results = await searchAddresses('Midway City California');
    expect(results.map((r) => r.label)).toEqual(['Midway City, California, United States']);
  });

  it('une adresse française sûre passe devant', async () => {
    mockServices(0.96, '10 Rue de Rivoli 75004 Paris', { name: 'Rivoli', country: 'Italia' });
    expect((await searchAddresses('10 rue de rivoli paris'))[0].label).toBe('10 Rue de Rivoli 75004 Paris');
  });
});
