import { GEO_CACHE_KEY, PRESETS } from '../state';

export interface GeocodeResult {
  label: string;
  lat: number;
  lon: number;
  source: 'geoplatforme' | 'photon' | 'preset' | 'cache';
}

type CacheEntry = { at: number; results: GeocodeResult[] };
type Cache = Record<string, CacheEntry>;

function readCache(): Cache {
  try {
    return JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || '{}') as Cache;
  } catch {
    return {};
  }
}

function writeCache(cache: Cache) {
  try {
    localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore
  }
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

export function presetSearch(query: string): GeocodeResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return PRESETS.slice(0, 6).map((p) => ({ ...p, source: 'preset' as const }));
  const tokens = q.split(/\s+/);
  return PRESETS.filter((p) => {
    const hay = `${p.name} ${p.label}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  }).map((p) => ({ name: p.name, label: p.label, lat: p.lat, lon: p.lon, source: 'preset' as const }));
}

async function searchFrance(q: string, signal?: AbortSignal): Promise<Array<GeocodeResult & { score: number }>> {
  try {
    const url = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=5`;
    const res = await withTimeout(fetch(url, { signal }), 6500);
    if (!res.ok) return [];
    const data = await res.json() as { features?: Array<{ properties?: { label?: string; score?: number }; geometry?: { coordinates?: [number, number] } }> };
    return (data.features ?? []).flatMap((f) => {
      const label = f.properties?.label;
      const c = f.geometry?.coordinates;
      return label && c ? [{ label, lon: c[0], lat: c[1], source: 'geoplatforme' as const, score: f.properties?.score ?? 0 }] : [];
    });
  } catch {
    return []; // hors ligne ou service indisponible → l'autre service, puis les lieux embarqués
  }
}

async function searchWorld(q: string, signal?: AbortSignal): Promise<GeocodeResult[]> {
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5`;
    const res = await withTimeout(fetch(url, { signal }), 6500);
    if (!res.ok) return [];
    const data = await res.json() as { features?: Array<{ properties?: Record<string, string>; geometry?: { coordinates?: [number, number] } }> };
    return (data.features ?? []).flatMap((f) => {
      const p = f.properties ?? {};
      const c = f.geometry?.coordinates;
      const street = [p.housenumber, p.street].filter(Boolean).join(' ');
      const label = [...new Set([p.name, street, p.city, p.state, p.country].filter(Boolean))].join(', ');
      return label && c ? [{ label, lon: c[0], lat: c[1], source: 'photon' as const }] : [];
    });
  } catch {
    return [];
  }
}

/** Géocodage : France et monde interrogés ensemble, après les lieux publics embarqués. */
export async function searchAddresses(query: string, signal?: AbortSignal): Promise<GeocodeResult[]> {
  const q = query.trim();
  const presets = presetSearch(q);
  if (q.length < 3) return presets;
  const cache = readCache();
  const key = q.toLowerCase();
  const hit = cache[key];
  if (hit && Date.now() - hit.at < 30 * 86400000) {
    return mergeResults(presets, hit.results);
  }
  const [french, world] = await Promise.all([searchFrance(q, signal), searchWorld(q, signal)]);
  // La Géoplateforme répond toujours par une adresse française, même pour « Midway City California »
  // (score 0,36). Elle ne passe devant que si elle est sûre, et disparaît si le score est faible.
  const sure = french.filter((r) => r.score >= 0.7);
  const maybe = french.filter((r) => r.score >= 0.5 && r.score < 0.7);
  const results: GeocodeResult[] = [...sure, ...world, ...maybe].map(({ label, lat, lon, source }) => ({ label, lat, lon, source }));
  if (results.length > 0) {
    cache[key] = { at: Date.now(), results };
    writeCache(cache);
  }
  return mergeResults(presets, results);
}

function mergeResults(a: GeocodeResult[], b: GeocodeResult[]): GeocodeResult[] {
  const seen = new Set<string>();
  const out: GeocodeResult[] = [];
  for (const r of [...a, ...b]) {
    const k = `${r.label}|${r.lat.toFixed(4)}|${r.lon.toFixed(4)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out.slice(0, 10);
}
