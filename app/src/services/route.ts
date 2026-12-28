import type { RouteInfo } from '../core/types';
import { routeDistanceKm } from '../state';

export interface LatLon {
  lat: number;
  lon: number;
}

function haversineKm(a: LatLon, b: LatLon): number {
  return routeDistanceKm(a.lat, a.lon, b.lat, b.lon);
}

export function estimateRoute(from: LatLon, to: LatLon): RouteInfo {
  const km = Math.round(haversineKm(from, to) * 1.3 * 10) / 10;
  const minutes = Math.round((km / 25) * 60 + 5);
  return { km, minutes, source: 'estimated', updatedAt: Date.now() };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

function cacheKey(from: LatLon, to: LatLon): string {
  return `${from.lat.toFixed(4)},${from.lon.toFixed(4)}>${to.lat.toFixed(4)},${to.lon.toFixed(4)}`;
}

export function readRouteCache(): Record<string, RouteInfo> {
  try {
    return JSON.parse(localStorage.getItem('ecopulse_routecache_v1') || '{}') as Record<string, RouteInfo>;
  } catch {
    return {};
  }
}

function writeRouteCache(cache: Record<string, RouteInfo>) {
  try {
    localStorage.setItem('ecopulse_routecache_v1', JSON.stringify(cache));
  } catch {
    // ignore
  }
}

/** OSRM (serveur de démo) ; en cas d'échec : distance à vol d'oiseau × 1,3, marquée estimée. */
export async function fetchRoute(from: LatLon, to: LatLon, force = false): Promise<RouteInfo> {
  const cache = readRouteCache();
  const key = cacheKey(from, to);
  const hit = cache[key];
  if (!force && hit && Date.now() - hit.updatedAt < 30 * 86400000) return hit;
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`;
    const res = await withTimeout(fetch(url), 8000);
    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const data = await res.json() as {
      code?: string;
      routes?: Array<{ distance: number; duration: number; geometry?: { coordinates?: [number, number][] } }>;
    };
    const r = data.routes?.[0];
    if (data.code !== 'Ok' || !r) throw new Error('OSRM sans itinéraire');
    const info: RouteInfo = {
      km: Math.round(r.distance / 100) / 10,
      minutes: Math.max(1, Math.round(r.duration / 60)),
      source: 'osrm',
      geometry: r.geometry?.coordinates,
      updatedAt: Date.now(),
    };
    cache[key] = info;
    writeRouteCache(cache);
    return info;
  } catch {
    return estimateRoute(from, to);
  }
}
