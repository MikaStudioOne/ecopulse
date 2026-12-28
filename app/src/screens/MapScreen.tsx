import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { AppState } from '../state';
import type { Lang } from '../i18n';
import { intlLocale } from '../i18n';
import { L, placeName } from '../i18n';
import { fetchRoute } from '../services/route';
import { analyseStations, fetchStations, routeLine, type StationData } from '../services/fuel';
import { localeNumber } from '../core/cost';
import { kgPerKm } from '../core/trip';
import More from '../components/More';

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  lang: Lang;
}

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

try {
  maplibregl.setWorkerUrl(workerUrl);
} catch {
  // laisse la valeur par défaut si l’API change
}

export default function MapScreen({ state, setState, lang }: Props) {
  const { profile } = state;
  const home = profile.home;
  const work = profile.destinations.find((d) => d.id === 'work') ?? profile.destinations[0];
  const route = profile.workRoute;
  const electric = profile.car.fuel === 'electric';
  const [litres, setLitres] = useState('30');
  const [data, setData] = useState<StationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [routeBusy, setRouteBusy] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const stationMarkerRef = useRef<maplibregl.Marker | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => {
    if (!home || !work || electric) return;
    let cancel = false;
    setLoading(true);
    const midLat = (home.lat + work.lat) / 2;
    const midLon = (home.lon + work.lon) / 2;
    const dist = Math.max(1, route?.km ?? 10);
    const radius = Math.max(8, Math.min(30, Math.ceil(dist / 2 + 6)));
    const controller = new AbortController();
    fetchStations(midLat, midLon, radius, controller.signal)
      .then((d) => { if (!cancel) { setData(d); setLoading(false); } })
      .catch(() => { if (!cancel) setLoading(false); });
    return () => { cancel = true; controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home.lat, home.lon, work?.lat, work?.lon, route?.km, electric]);

  const litresNum = Math.max(1, Number(litres.replace(',', '.')) || 30);
  const analysis = useMemo(() => {
    if (!data || !route || !work || !home) return null;
    return analyseStations({
      stations: data.stations,
      route,
      home,
      work,
      car: profile.car,
      fuelPrice: profile.fuelPrice,
      litres: litresNum,
    });
  }, [data, route, work, home, profile.car, profile.fuelPrice, litresNum]);
  const detourKg = (analysis?.detourKm ?? 0) * kgPerKm(profile.car);
  const fuelName = profile.car.fuel === 'diesel' ? L(lang, 'gazole', 'diesel') : 'SP95-E10';

  // Carte MapLibre
  useEffect(() => {
    if (!containerRef.current || !home || !work) return;
    setMapFailed(false);
    setMapReady(false);
    let map: maplibregl.Map | null = null;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: STYLE_URL,
        center: [work.lon, work.lat],
        zoom: 10.5,
        attributionControl: false,
      });
    } catch {
      setMapFailed(true);
      return;
    }
    mapRef.current = map;
    try {
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    } catch {
      // contrôles facultatifs
    }
    map.on('error', () => {
      // erreurs de tuiles réseau : on garde la carte, le message hors ligne suffit
    });
    map.on('load', () => {
      if (!map) return;
      try {
        const line = route ? routeLine(route, home, work) : [[home.lon, home.lat], [work.lon, work.lat]];
        map.addSource('route', {
          type: 'geojson',
          data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } },
        });
        map.addLayer({
          id: 'route-line',
          type: 'line',
          source: 'route',
          paint: { 'line-color': '#24583a', 'line-width': 4, 'line-opacity': 0.85 },
        });
        const mk = (cls: string, lngLat: [number, number], title: string) => {
          const el = document.createElement('div');
          el.className = `map-pin ${cls}`;
          el.title = title;
          return new maplibregl.Marker({ element: el }).setLngLat(lngLat).addTo(map!);
        };
        mk('', [home.lon, home.lat], home.label ?? home.name);
        mk('', [work.lon, work.lat], work.label ?? work.name);
        const lats = [home.lat, work.lat];
        const lons = [home.lon, work.lon];
        map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], {
          padding: 44,
          maxZoom: 13,
          duration: 0,
        });
        setMapReady(true);
      } catch {
        setMapFailed(true);
      }
    });
    return () => {
      stationMarkerRef.current?.remove();
      stationMarkerRef.current = null;
      setMapReady(false);
      try { map?.remove(); } catch { /* ignore */ }
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home.lat, home.lon, work?.lat, work?.lon, route?.updatedAt]);

  // Marqueur de la meilleure station
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    stationMarkerRef.current?.remove();
    stationMarkerRef.current = null;
    const st = analysis?.station;
    if (!st || analysis?.gain == null || analysis.gain <= 0) return;
    try {
      const el = document.createElement('div');
      el.className = 'map-pin station';
      el.title = st.address;
      stationMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat([st.lon, st.lat]).addTo(map);
      if (!map.getBounds().contains([st.lon, st.lat]) || map.project([st.lon, st.lat]).x < 24) {
        map.fitBounds(map.getBounds().extend([st.lon, st.lat]), { padding: 24, animate: false });
      }
    } catch {
      // ignore
    }
  }, [analysis?.station?.id, analysis?.gain, mapReady]);

  async function recalcRoute() {
    if (!home || !work) return;
    setRouteBusy(true);
    try {
      const r = await fetchRoute(home, work, true);
      setState((prev) => ({ ...prev, profile: { ...prev.profile, workRoute: r } }));
    } finally {
      setRouteBusy(false);
    }
  }

  if (!home || !work) {
    return <p className="muted">{L(lang, 'Ajoute un domicile et une destination dans Réglages.', 'Add a home and a destination in Settings.')}</p>;
  }

  const station = analysis?.station;
  const profitable = analysis?.gain != null && analysis.gain > 0;
  const eur = (n: number, digits = 2) => (lang === 'fr' ? `${localeNumber(n, digits, lang)}\u00a0€` : `€${localeNumber(n, digits, lang)}`);

  return (
    <div className="stack-lg">
      <div className="map-wrap">
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        {(!online || mapFailed) && (
          <div className="map-fallback">
            <span>
              {online
                ? L(lang, 'La carte ne s’affiche pas. Le reste fonctionne.', 'The map cannot be shown. The rest still works.')
                : L(lang, 'Pas de carte hors ligne. Le reste fonctionne.', 'No map offline. The rest still works.')}
            </span>
          </div>
        )}
      </div>

      <div className="card stack">
        <div>
          <h2>{L(lang, 'Domicile → ', 'Home → ')}{placeName(work.name, lang)}</h2>
          <p>{route ? `${localeNumber(route.km, 0, lang)} km · ${route.minutes} min` : L(lang, 'Trajet pas encore calculé.', 'Route not calculated yet.')}</p>
        </div>
        <More label={L(lang, 'Détails', 'Details')}>
          <p>{L(lang, 'De ', 'From ')}{home.label}{L(lang, ' à ', ' to ')}{work.label}.</p>
          {route?.source === 'estimated' && (
            <p>{L(lang, 'Distance estimée : le service d’itinéraire n’a pas répondu.', 'Estimated distance: the route service did not answer.')}</p>
          )}
          <button className="btn small" onClick={recalcRoute} disabled={routeBusy}>
            {routeBusy ? L(lang, 'Calcul…', 'Calculating…') : L(lang, 'Recalculer', 'Calculate again')}
          </button>
          <p className="small">{L(lang, 'Carte : © OpenStreetMap, OpenFreeMap. Itinéraire : OSRM.', 'Map: © OpenStreetMap, OpenFreeMap. Route: OSRM.')}</p>
        </More>
      </div>

      {!electric && (
        <div className="card stack">
          <h2>{L(lang, 'Où faire le plein', 'Where to fill up')}</h2>
          {loading && <p className="muted">{L(lang, 'Recherche des stations…', 'Looking for stations…')}</p>}
          {!loading && analysis && !profitable && (
            <p>
              {Number.isNaN(analysis.medianRoutePrice)
                ? L(lang, `Aucun prix de ${fuelName} près de ce trajet. Les prix existent seulement pour la France.`,
                  `No ${fuelName} prices near this route. Prices are only available for France.`)
                : L(lang, 'Aucun détour rentable avec ces prix.', 'No detour is worth it at these prices.')}
            </p>
          )}
          {!loading && analysis && profitable && station && (
            <>
              <div>
                <span className="big-value">{eur(analysis.gain ?? 0)}</span>{' '}
                <span className="big-unit">{L(lang, 'économisés', 'saved')}</span>
                <p>{station.address}</p>
              </div>
              {detourKg >= 0.05 && (
                <p className="muted">
                  {L(lang, `Détour de ${localeNumber(analysis.detourKm, 0, lang)} km, soit ${localeNumber(detourKg, 1, lang)} kg de CO₂ en plus. À faire seulement si tu passes par là.`,
                    `${localeNumber(analysis.detourKm, 0, lang)} km detour, which adds ${localeNumber(detourKg, 1, lang)} kg of CO₂. Only go if you are passing by.`)}
                </p>
              )}
            </>
          )}
          {!loading && data && analysis && !Number.isNaN(analysis.medianRoutePrice) && (
            <More label={L(lang, 'Voir le calcul', 'See the calculation')}>
              <label className="field">
                {L(lang, 'Litres à mettre', 'Litres to fill')}
                <input type="number" min={5} max={90} step={1} value={litres} onChange={(e) => setLitres(e.target.value)} />
              </label>
              <div>
                <div className="kv"><span className="k">{L(lang, 'Prix habituel sur ton trajet', 'Usual price on your route')}</span><span className="v">{eur(analysis.medianRoutePrice, 3)}</span></div>
                {profitable && (
                  <>
                    <div className="kv"><span className="k">{L(lang, 'Prix dans cette station', 'Price at this station')}</span><span className="v">{eur(analysis.stationPrice ?? 0, 3)}</span></div>
                    <div className="kv"><span className="k">{L(lang, `Gagné sur ${litresNum} L`, `Saved on ${litresNum} L`)}</span><span className="v">{eur(analysis.saving ?? 0)}</span></div>
                    <div className="kv"><span className="k">{L(lang, 'Carburant du détour', 'Fuel for the detour')}</span><span className="v">−{eur(analysis.detourCost ?? 0)}</span></div>
                    <div className="kv"><span className="k">{L(lang, 'Il te reste', 'You keep')}</span><span className="v">{eur(analysis.gain ?? 0)}</span></div>
                  </>
                )}
              </div>
              <p className="small">
                {L(lang, `${analysis.corridorCount} stations comparées. Le détour est estimé. Données consultées le `, `${analysis.corridorCount} stations compared. The detour is estimated. Data retrieved on `)}
                {new Date(data.fetchedAt).toLocaleDateString(intlLocale(lang))}, data.economie.gouv.fr{data.source === 'backup' ? L(lang, ' (copie enregistrée)', ' (saved copy)') : ''}.
              </p>
            </More>
          )}
        </div>
      )}
    </div>
  );
}
