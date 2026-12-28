import { describe, expect, it, vi } from 'vitest';
import type { Car, RouteInfo } from '../src/core/types';
import { analyseStations, fetchStations, type FuelStation } from '../src/services/fuel';

const home = { lat: 48.8, lon: 2.1 };
const work = { lat: 48.85, lon: 2.2 };
const route: RouteInfo = { source: 'estimated', km: 10, minutes: 15, updatedAt: 0 };
const car: Car = { id: 'test', name: 'Test', fuel: 'petrol', consumption: 6 };

function station(id: string, prices: FuelStation['prices']): FuelStation {
  return { id, address: id, ...home, prices };
}

describe('prix utilisables pour les recommandations', () => {
  it.each([
    ['aucune ligne', []],
    ['carburant en rupture', [
      { id: 'station', geom: home, prix_nom: 'Gazole', prix_valeur: 1.8, rupture_nom: 'Gazole', rupture_fin: null },
    ]],
  ])('conserve une réponse officielle sans offre disponible (%s)', async (_label, results) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ results })));
    try {
      expect(await fetchStations(home.lat, home.lon, 8)).toMatchObject({ source: 'live', stations: [] });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('ne rétablit pas un carburant en rupture en lisant une autre ligne de la même station', async () => {
    const row = { id: 'station', ville: 'Test', geom: home, prix_valeur: 1.8 };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      results: [
        { ...row, prix_nom: 'Gazole', rupture_nom: 'Gazole', rupture_fin: null },
        { ...row, prix_nom: 'Gazole', rupture_nom: 'SP95', rupture_fin: null },
        { ...row, prix_nom: 'E10', rupture_nom: 'E10', rupture_fin: '2026-01-01T12:00:00Z' },
      ],
    })));
    try {
      const { source, stations } = await fetchStations(home.lat, home.lon, 8);
      expect(source).toBe('live');
      expect(stations.map((station) => station.prices)).toEqual([{ petrol: 1.8 }]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('écarte les prix nuls, négatifs ou non finis avant le choix et la médiane', () => {
    const stations = [
      station('gratuit', { petrol: 0, diesel: 1.65 }),
      station('négatif', { petrol: -1 }),
      station('non fini', { petrol: Infinity }),
      station('NaN', { petrol: NaN }),
      station('au bon prix', { petrol: 1.7, diesel: 1.85 }),
      station('plus chère', { petrol: 1.9 }),
      station('sans E10', { diesel: 1.9 }),
    ];
    const params = { stations, route, home, work, car, fuelPrice: 1.8, litres: 30 };
    expect(analyseStations(params)).toMatchObject({
      fuel: 'petrol',
      corridorCount: 2,
      station: { id: 'au bon prix' },
      stationPrice: 1.7,
    });
    expect(analyseStations({ ...params, car: { ...car, fuel: 'diesel' } })).toMatchObject({
      fuel: 'diesel',
      corridorCount: 3,
      station: { id: 'gratuit' },
      stationPrice: 1.65,
    });
  });
});
