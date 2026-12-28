import backupRaw from '../data/species_backup.json';

export interface SpeciesItem {
  species: string;
  scientificName?: string;
  /** Nom courant par langue ; le nom latin sert de repli. */
  names?: { fr?: string; en?: string };
  category: 'CR' | 'EN' | 'VU' | string;
  year?: number | string | null;
  basisOfRecord?: string;
  stateProvince?: string;
  taxonKey?: number;
}

export interface SpeciesData {
  species: SpeciesItem[];
  counts: Record<string, number>;
  fetchedAt: string;
  source: 'live' | 'backup';
  place: string;
  note: string;
}

interface BackupSpecies {
  source: string;
  fetched_at: string;
  place: string;
  status: string;
  counts: Record<string, number>;
  species: SpeciesItem[];
}

const backup = backupRaw as unknown as BackupSpecies;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

interface GbifResult {
  species?: string;
  scientificName?: string;
  category?: string;
  year?: number | null;
  basisOfRecord?: string;
  stateProvince?: string;
  country?: string;
  taxonKey?: number;
  speciesKey?: number;
  kingdom?: string;
  degreeOfEstablishment?: string;
  establishmentMeans?: string;
}

/** Nom courant le plus cité par GBIF (même règle que common_names dans ia/fetch_extra.py). */
export function pickCommonName(rows: Array<{ vernacularName?: string; language?: string }>, code: 'fra' | 'eng'): string | undefined {
  const votes = new Map<string, string[]>();
  for (const r of rows) {
    const name = (r.vernacularName ?? '').replace(/\s*\(.*?\)/g, '').split(',')[0].trim();
    if (r.language !== code || name.length <= 3 || name === name.toUpperCase()) continue;
    votes.set(name.toLowerCase(), [...(votes.get(name.toLowerCase()) ?? []), name]);
  }
  const spellings = [...votes.values()].sort((a, b) => b.length - a.length)[0];
  if (!spellings) return undefined;
  const count = (s: string) => spellings.filter((x) => x === s).length;
  const best = [...spellings].sort((a, b) => count(b) - count(a))[0];
  return best[0].toUpperCase() + best.slice(1);
}

async function addNames(item: SpeciesItem, signal?: AbortSignal): Promise<SpeciesItem> {
  const known = backup.species.find((s) => s.species === item.species)?.names;
  if (known) return { ...item, names: known };
  if (!item.taxonKey) return item;
  try {
    const res = await withTimeout(fetch(`https://api.gbif.org/v1/species/${item.taxonKey}/vernacularNames?limit=200`, { signal }), 5000);
    const rows = (await res.json() as { results?: Array<{ vernacularName?: string; language?: string }> }).results ?? [];
    return { ...item, names: { fr: pickCommonName(rows, 'fra'), en: pickCommonName(rows, 'eng') } };
  } catch {
    return item;
  }
}

/** Espèces menacées (CR/EN/VU) observées autour d'un point, animaux seulement (arbres plantés écartés). */
export async function fetchSpecies(lat: number, lon: number, signal?: AbortSignal): Promise<SpeciesData> {
  try {
    const dlat = 0.45;
    const dlon = 0.6;
    const poly = `POLYGON((${lon - dlon} ${lat - dlat},${lon + dlon} ${lat - dlat},${lon + dlon} ${lat + dlat},${lon - dlon} ${lat + dlat},${lon - dlon} ${lat - dlat}))`;
    const found = new Map<string, SpeciesItem>();
    const counts: Record<string, number> = {};
    for (const cat of ['CR', 'EN', 'VU']) {
      const params = new URLSearchParams({
        geometry: poly,
        hasCoordinate: 'true',
        occurrenceStatus: 'PRESENT',
        taxonKey: '1', // Animalia
        iucn_red_list_category: cat,
        limit: '60',
      });
      const res = await withTimeout(
        fetch(`https://api.gbif.org/v1/occurrence/search?${params.toString()}`, { signal }),
        9000,
      );
      if (!res.ok) throw new Error(`GBIF ${res.status}`);
      const data = await res.json() as { count?: number; results?: GbifResult[] };
      counts[cat] = data.count ?? 0;
      for (const r of data.results ?? []) {
        if (!r.species) continue;
        if (r.kingdom && r.kingdom !== 'Animalia') continue;
        const est = (r.establishmentMeans ?? '').toUpperCase();
        if (['INTRODUCED', 'MANAGED', 'CULTIVATED'].includes(est)) continue;
        if (r.basisOfRecord === 'LIVING_SPECIMEN' || r.basisOfRecord === 'FOSSIL_SPECIMEN') continue;
        if (!found.has(r.species)) {
          found.set(r.species, {
            species: r.species,
            scientificName: r.scientificName,
            category: cat,
            year: r.year ?? null,
            basisOfRecord: r.basisOfRecord,
            stateProvince: r.stateProvince ?? r.country ?? '',
            taxonKey: r.speciesKey ?? r.taxonKey,
          });
        }
      }
    }
    const order: Record<string, number> = { CR: 0, EN: 1, VU: 2 };
    const sorted = [...found.values()].sort((a, b) => (order[a.category] ?? 9) - (order[b.category] ?? 9) || a.species.localeCompare(b.species)).slice(0, 18);
    if (sorted.length === 0) throw new Error('aucune espèce');
    const species = await Promise.all(sorted.map((s) => addNames(s, signal)));
    return {
      species,
      counts,
      fetchedAt: new Date().toISOString(),
      source: 'live',
      place: `${lat.toFixed(3)}, ${lon.toFixed(3)}`,
      note: 'GBIF — observations d’animaux menacés (CR/EN/VU) dans un rayon d’environ 50 km.',
    };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return {
      species: backup.species.slice(0, 18),
      counts: backup.counts,
      fetchedAt: backup.fetched_at,
      source: 'backup',
      place: backup.place,
      note: `Données de secours GBIF (${backup.place}) — arbres plantés et spécimens vivants exclus.`,
    };
  }
}
