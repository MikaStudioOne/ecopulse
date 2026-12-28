export interface Station {
  id: string;
  name: string;
  address?: string;
  lat: number;
  lon: number;
  prices: { petrol?: number; diesel?: number };
  /** Détour aller-retour en km depuis l'itinéraire */
  detourKm?: number;
}

/**
 * gain = litres à mettre × (prix médian du trajet − prix de la station) − coût du détour
 */
export function stationGain(params: {
  litres: number;
  medianRoutePrice: number;
  stationPrice: number;
  detourKm: number;
  consumptionL100: number;
  fuelPrice: number;
}): number {
  const saving = params.litres * (params.medianRoutePrice - params.stationPrice);
  const detourCost = (params.detourKm * params.consumptionL100) / 100 * params.fuelPrice;
  return saving - detourCost;
}

export function bestStation(
  stations: Station[],
  params: {
    litres: number;
    medianRoutePrice: number;
    detourKm: (s: Station) => number;
    consumptionL100: number;
    fuelPrice: number;
    fuel: 'petrol' | 'diesel';
  },
): { station: Station; gain: number; detourKm: number } | null {
  let best: { station: Station; gain: number; detourKm: number } | null = null;
  for (const s of stations) {
    const p = params.fuel === 'diesel' ? s.prices.diesel : s.prices.petrol;
    if (p == null || !Number.isFinite(p) || p <= 0) continue;
    const detourKm = params.detourKm(s);
    const gain = stationGain({
      litres: params.litres,
      medianRoutePrice: params.medianRoutePrice,
      stationPrice: p,
      detourKm,
      consumptionL100: params.consumptionL100,
      fuelPrice: params.fuelPrice,
    });
    if (!best || gain > best.gain) best = { station: s, gain, detourKm };
  }
  return best && best.gain > 0 ? best : null;
}

export function median(values: number[]): number {
  const v = values.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (v.length === 0) return NaN;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}
