import backupRaw from '../data/fuel_stations_backup.json';
import { median, stationGain } from '../core/station';
import type { Car, RouteInfo } from '../core/types';

export interface FuelStation {
  id: string;
  address: string;
  lat: number;
  lon: number;
  prices: { petrol?: number; diesel?: number };
  updatedAt?: string;
}

export interface StationData {
  stations: FuelStation[];
  fetchedAt: string;
  source: 'live' | 'backup';
  note: string;
  center?: { lat: number; lon: number };
  radiusKm?: number;
}

type BackupShape = {
  source: string;
  url: string;
  fetched_at: string;
  status: string;
  center: { lon: number; lat: number };
  radiusKm: number;
  note: string;
  stations: FuelStation[];
};

const backup = backupRaw as unknown as BackupShape;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

interface ApiRow {
  id?: string;
  adresse?: string;
  ville?: string;
  cp?: string;
  geom?: { lat?: number; lon?: number };
  prix_nom?: string;
  prix_valeur?: number;
  prix_maj?: string;
  rupture_nom?: string;
  rupture_debut?: string;
  rupture_fin?: string | null;
}

function apiFuel(name?: string): keyof FuelStation['prices'] | undefined {
  const upper = name?.toUpperCase();
  if (upper === 'E10' || upper === 'SP95-E10') return 'petrol';
  if (upper === 'GAZOLE') return 'diesel';
}

function rowsToStations(rows: ApiRow[]): FuelStation[] {
  const map = new Map<string, FuelStation>();
  const unavailable = new Map<string, Set<keyof FuelStation['prices']>>();
  const now = Date.now();
  for (const r of rows) {
    const lat = r.geom?.lat;
    const lon = r.geom?.lon;
    const id = String(r.id ?? '');
    const fuel = apiFuel(r.prix_nom);
    if (!id || lat == null || lon == null || !fuel || r.prix_valeur == null) continue;
    const shortage = apiFuel(r.rupture_nom);
    if (shortage && (!r.rupture_debut || Date.parse(r.rupture_debut) <= now)
      && (!r.rupture_fin || Date.parse(r.rupture_fin) > now)) {
      const fuels = unavailable.get(id) ?? new Set();
      fuels.add(shortage);
      unavailable.set(id, fuels);
    }
    const s = map.get(id) ?? {
      id,
      address: `${r.adresse ?? ''}, ${r.cp ?? ''} ${r.ville ?? ''}`.trim().replace(/^,\s*/, ''),
      lat,
      lon,
      prices: {},
    };
    s.prices[fuel] = r.prix_valeur;
    if (r.prix_maj) s.updatedAt = r.prix_maj;
    map.set(id, s);
  }
  // Le flux répète les prix d'une même station sur ses différentes lignes de rupture.
  for (const [id, fuels] of unavailable) {
    const station = map.get(id);
    if (!station) continue;
    for (const fuel of fuels) delete station.prices[fuel];
  }
  return [...map.values()].filter((s) => s.prices.petrol != null || s.prices.diesel != null);
}

/** Flux quotidien data.economie.gouv.fr autour d'un point ; secours : snapshot embarqué. */
export async function fetchStations(lat: number, lon: number, radiusKm: number, signal?: AbortSignal): Promise<StationData> {
  const cacheKey = `ecopulse_stations_v2_${lat.toFixed(2)}_${lon.toFixed(2)}_${Math.round(radiusKm)}`;
  try {
    const raw = localStorage.getItem(cacheKey);
    if (raw) {
      const cached = JSON.parse(raw) as { at: number; data: StationData };
      if (Date.now() - cached.at < 6 * 3600000) return cached.data;
    }
  } catch {
    // ignore
  }
  const base = 'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-carburants-quotidien/records';
  try {
    const where = `within_distance(geom, geom'POINT(${lon} ${lat})', ${Math.round(radiusKm)}km) and prix_nom in ('E10','SP95-E10','Gazole') and prix_valeur > 0`;
    const select = 'id,adresse,ville,cp,geom,prix_nom,prix_valeur,prix_maj,rupture_nom,rupture_debut,rupture_fin';
    const orderBy = 'id,prix_nom,rupture_nom';
    const rows: ApiRow[] = [];
    for (let offset = 0; offset < 10_000; offset += 100) {
      const query = new URLSearchParams({ where, limit: '100', offset: String(offset), select, order_by: orderBy });
      const url = `${base}?${query}`;
      const res = await withTimeout(fetch(url, { signal }), 8000);
      if (!res.ok) throw new Error(`API ${res.status}`);
      const data = await res.json() as { results?: ApiRow[] };
      if (!Array.isArray(data.results)) throw new Error('réponse stations invalide');
      const part = data.results;
      rows.push(...part);
      if (part.length < 100) break;
    }
    const stations = rowsToStations(rows);
    const out: StationData = {
      stations,
      fetchedAt: new Date().toISOString(),
      source: 'live',
      note: 'data.economie.gouv.fr — flux quotidien des prix carburants (France)',
      center: { lat, lon },
      radiusKm,
    };
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), data: out }));
    } catch {
      // ignore
    }
    return out;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return {
      stations: backup.stations,
      fetchedAt: backup.fetched_at,
      source: 'backup',
      note: `Données de secours (${backup.note})`,
      center: { lat: backup.center.lat, lon: backup.center.lon },
      radiusKm: backup.radiusKm,
    };
  }
}

/** Distance minimale (km) d'un point à une polyligne [lon,lat][] (projection équirectangulaire locale). */
export function distanceToPolylineKm(lat: number, lon: number, line: [number, number][]): number {
  if (!line.length) return Infinity;
  const lat0 = line[0][1];
  const kx = 111.32 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110.57;
  const px = lon * kx;
  const py = lat * ky;
  let best = Infinity;
  if (line.length === 1) return Math.hypot(px - line[0][0] * kx, py - line[0][1] * ky);
  for (let i = 0; i < line.length - 1; i++) {
    const ax = line[i][0] * kx;
    const ay = line[i][1] * ky;
    const bx = line[i + 1][0] * kx;
    const by = line[i + 1][1] * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d < best) best = d;
  }
  return best;
}

export function routeLine(route: RouteInfo, home: { lat: number; lon: number }, work: { lat: number; lon: number }): [number, number][] {
  if (route.geometry && route.geometry.length > 1) return route.geometry;
  return [[home.lon, home.lat], [work.lon, work.lat]];
}

export interface StationAnalysis {
  fuel: 'petrol' | 'diesel';
  medianRoutePrice: number;
  corridorCount: number;
  litres: number;
  detourKm: number;
  station?: FuelStation;
  stationPrice?: number;
  saving?: number;
  detourCost?: number;
  gain?: number;
}

export function analyseStations(params: {
  stations: FuelStation[];
  route: RouteInfo;
  home: { lat: number; lon: number };
  work: { lat: number; lon: number };
  car: Car;
  fuelPrice: number;
  litres: number;
}): StationAnalysis | null {
  const { stations, route, home, work, car, fuelPrice, litres } = params;
  if (car.fuel === 'electric') return null;
  const fuel: 'petrol' | 'diesel' = car.fuel === 'diesel' ? 'diesel' : 'petrol';
  const line = routeLine(route, home, work);
  const withDetour = stations
    .flatMap((s) => {
      const price = s.prices[fuel];
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return [];
      const straight = distanceToPolylineKm(s.lat, s.lon, line);
      const detourKm = Math.max(0.2, straight * 2 * 1.3);
      return [{ s, detourKm, price }];
    })
    .filter((x) => Number.isFinite(x.detourKm) && x.detourKm <= 12);
  const corridor = withDetour.filter((x) => x.detourKm <= 8);
  if (corridor.length === 0) {
    return { fuel, medianRoutePrice: NaN, corridorCount: 0, litres, detourKm: 0 };
  }
  const med = median(corridor.map((x) => x.price));
  let best: { s: FuelStation; detourKm: number; price: number; gain: number } | null = null;
  for (const x of withDetour) {
    const gain = stationGain({
      litres,
      medianRoutePrice: med,
      stationPrice: x.price,
      detourKm: x.detourKm,
      consumptionL100: car.consumption,
      fuelPrice,
    });
    if (!best || gain > best.gain) best = { ...x, gain };
  }
  if (!best) return { fuel, medianRoutePrice: med, corridorCount: corridor.length, litres, detourKm: 0 };
  const saving = litres * (med - best.price);
  const detourCost = (best.detourKm * car.consumption) / 100 * fuelPrice;
  return {
    fuel,
    medianRoutePrice: med,
    corridorCount: corridor.length,
    litres,
    detourKm: best.detourKm,
    station: best.s,
    stationPrice: best.price,
    saving,
    detourCost,
    gain: saving - detourCost,
  };
}
