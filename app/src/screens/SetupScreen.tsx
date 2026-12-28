import { useEffect, useMemo, useRef, useState } from 'react';
import type { Car, Profile, RouteInfo } from '../core/types';
import carsData from '../data/cars.json';
import photosData from '../data/photos.json';
import { L, carName, placeName, resolveLang, type Lang } from '../i18n';
import { intlLocale } from '../i18n';
import { applyLeaveDays, holidaysFor, PRESETS, withCommute } from '../state';
import { searchAddresses, type GeocodeResult } from '../services/geocode';
import { fetchRoute } from '../services/route';
import { isNative, nativeRequestBackground, nativeRequestPermissions, nativeStatus, type NativeStatus } from '../native';
import { workDaysInYear } from '../core/calendar';
import More from '../components/More';

const CARS = (carsData as { cars: Car[] }).cars;
const PHOTO_SLUG_ORDER = [
  'renault-clio', 'peugeot-208', 'tesla-model-3', 'dacia-sandero', 'citroen-c3', 'peugeot-2008',
  'renault-zoe', 'toyota-yaris', 'fiat-500', 'kia-ev6', 'porsche-taycan', 'volkswagen-t-roc',
  'peugeot-308', 'nissan-leaf', 'hyundai-i10', 'audi-a3', 'bmw-x2', 'citroen-c4',
];
/** Chemin relatif : l'app marche aussi hébergée dans un sous-dossier. */
const asset = (path: string) => path.replace(/^\//, '');

const PHOTOS = (photosData as { photos: Array<{ slug: string; carId: string; file: string; author: string; license: string; label: string }> }).photos;

interface Props {
  initial: Profile;
  onFinish: (profile: Profile, route: RouteInfo, permissions: NativeStatus | null) => void;
  onDemo: (language: Profile['language']) => void;
}

const DAY_KEYS = [1, 2, 3, 4, 5, 6, 0];

function fuelLabel(fuel: Car['fuel'], lang: Lang): string {
  if (fuel === 'petrol') return L(lang, 'Essence', 'Petrol');
  if (fuel === 'diesel') return L(lang, 'Gazole', 'Diesel');
  return L(lang, 'Électrique', 'Electric');
}

export default function SetupScreen({ initial, onFinish, onDemo }: Props) {
  const [lang, setLang] = useState<Lang>(resolveLang(initial.language, typeof navigator !== 'undefined' ? navigator.language : 'fr'));
  const [langTouched, setLangTouched] = useState(initial.language !== 'auto');
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Profile>(() => JSON.parse(JSON.stringify(initial)) as Profile);
  const [carQuery, setCarQuery] = useState('');
  const [showAllPhotos, setShowAllPhotos] = useState(false);
  const num = (n: number) => n.toLocaleString(intlLocale(lang), { maximumFractionDigits: 1 });
  const [manualName, setManualName] = useState(L(lang, 'Ma voiture', 'My car'));
  const [manualFuel, setManualFuel] = useState<Car['fuel']>('petrol');
  const [manualConso, setManualConso] = useState('5.7');
  const [manualElec, setManualElec] = useState('0.25');
  const [workName, setWorkName] = useState(placeName(initial.destinations[0]?.name ?? 'Travail', lang));

  const [homeQuery, setHomeQuery] = useState('');
  const [workQuery, setWorkQuery] = useState('');
  const [results, setResults] = useState<{ field: 'home' | 'work'; items: GeocodeResult[] | null } | null>(null);

  const [leaveDays, setLeaveDays] = useState(String(initial.leaveDaysPerYear ?? 25));
  const [remoteDays, setRemoteDays] = useState<number[]>(initial.calendar.remoteDays);
  const [workDays, setWorkDays] = useState<number[]>(initial.calendar.workdays);
  const [threshold, setThreshold] = useState(String(initial.thresholdPct));
  const [fuelPrice, setFuelPrice] = useState(String(initial.fuelPrice));
  const [elecPrice, setElecPrice] = useState(String(initial.car.electricityPrice ?? 0.25));

  const [routeBusy, setRouteBusy] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [perm, setPerm] = useState<NativeStatus | null>(null);
  const [permBusy, setPermBusy] = useState(false);
  const searchRequest = useRef<AbortController | null>(null);

  const native = isNative();

  function switchLang(next: Lang) {
    setLang(next);
    setLangTouched(true);
    setDraft({ ...draft, language: next });
    setWorkName(placeName(workName, next));
  }

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  useEffect(() => () => searchRequest.current?.abort(), []);

  useEffect(() => {
    if (!native || step !== 3) return;
    const timer = window.setInterval(() => { void nativeStatus().then(setPerm); }, 1000);
    return () => window.clearInterval(timer);
  }, [native, step]);

  useEffect(() => {
    if (native) {
      void nativeStatus().then(setPerm);
    }
  }, [native]);

  const filteredCars = useMemo(() => {
    const q = carQuery.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/);
    return CARS.filter((c) => {
      const hay = `${c.brand} ${c.model} ${c.version} ${c.name} ${c.fuel}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    }).slice(0, 30);
  }, [carQuery]);

  const photoCars = useMemo(() => {
    const ordered = PHOTO_SLUG_ORDER
      .map((slug) => PHOTOS.find((p) => p.slug === slug))
      .filter(Boolean) as typeof PHOTOS;
    const rest = PHOTOS.filter((p) => !PHOTO_SLUG_ORDER.includes(p.slug));
    const all = [...ordered, ...rest].slice(0, showAllPhotos ? 27 : 6);
    return all
      .map((p) => ({ photo: p, car: CARS.find((c) => c.id === p.carId) }))
      .filter((x) => Boolean(x.car)) as Array<{ photo: (typeof PHOTOS)[number]; car: Car }>;
  }, [showAllPhotos]);

  const selectedPhoto = PHOTOS.find((p) => p.carId === draft.car.id);

  function pickCar(car: Car) {
    setDraft({ ...draft, car: { ...car } });
    setManualName(car.name);
    setManualFuel(car.fuel);
    setManualConso(String(car.consumption));
    setElecPrice(String(car.electricityPrice ?? 0.25));
  }

  function applyManual() {
    const conso = Number(manualConso.replace(',', '.'));
    if (!manualName.trim() || !Number.isFinite(conso) || conso <= 0) return;
    const car: Car = {
      id: `manual-${Date.now()}`,
      name: manualName.trim(),
      brand: L(lang, 'Saisie manuelle', 'Manual entry'),
      fuel: manualFuel,
      consumption: Math.round(conso * 10) / 10,
      electricityPrice: manualFuel === 'electric' ? Number(elecPrice.replace(',', '.')) : undefined,
    };
    setDraft({ ...draft, car });
  }

  function setPlace(field: 'home' | 'work', r: { name?: string; label: string; lat: number; lon: number }) {
    if (field === 'home') {
      setDraft({ ...draft, home: { ...draft.home, name: L(lang, 'Domicile', 'Home'), label: r.label, lat: r.lat, lon: r.lon } });
      setHomeQuery('');
    } else {
      const dests = [...draft.destinations];
      const work = dests[0] ?? { id: 'work', name: 'Travail', lat: 0, lon: 0 };
      dests[0] = { ...work, name: workName || L(lang, 'Travail', 'Work'), label: r.label, lat: r.lat, lon: r.lon };
      setDraft({ ...draft, destinations: dests });
      setWorkQuery('');
    }
    dismissSearch();
  }

  function choosePreset(field: 'home' | 'work', idx: number) {
    const p = PRESETS[idx];
    if (!p) return;
    setPlace(field, { name: p.name, label: p.label, lat: p.lat, lon: p.lon });
  }

  function dismissSearch() {
    searchRequest.current?.abort();
    setResults(null);
  }

  function searchFor(field: 'home' | 'work', q: string) {
    if (field === 'home') setHomeQuery(q);
    else setWorkQuery(q);
    searchRequest.current?.abort();
    if (q.trim().length < 3) {
      setResults(null);
      return;
    }
    const controller = new AbortController();
    searchRequest.current = controller;
    setResults({ field, items: null });
    const timer = window.setTimeout(async () => {
      const items = await searchAddresses(q, controller.signal).catch(() => []);
      if (!controller.signal.aborted) setResults({ field, items });
    }, 450);
    controller.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
  }

  const work = draft.destinations[0];

  async function goToHabits() {
    setRouteError('');
    if (!draft.home.label || !work?.label) {
      setRouteError(L(lang, 'Choisis un domicile et une destination.', 'Pick a home and a destination.'));
      return;
    }
    if (Math.abs(draft.home.lat - work.lat) < 1e-7 && Math.abs(draft.home.lon - work.lon) < 1e-7) {
      setRouteError(L(lang, 'Le domicile et la destination doivent être différents.', 'Home and destination must be different.'));
      return;
    }
    const dests = [{ ...work, name: workName.trim() || L(lang, 'Travail', 'Work') }, ...draft.destinations.slice(1)];
    const nextDraft = { ...draft, destinations: dests };
    setDraft(nextDraft);
    setRouteBusy(true);
    try {
      const route = await fetchRoute(nextDraft.home, dests[0]);
      dismissSearch();
      setDraft({ ...nextDraft, workRoute: route });
      setStep(2);
    } catch {
      setRouteError(L(lang, 'Impossible de calculer l’itinéraire. Réessaie.', 'Could not compute the route. Try again.'));
    } finally {
      setRouteBusy(false);
    }
  }

  function goToPermissions() {
    const days = Number(leaveDays.replace(',', '.'));
    const price = Number(fuelPrice.replace(',', '.'));
    const th = Number(threshold.replace(',', '.'));
    if (!Number.isFinite(days) || days < 0 || days > 60 || !Number.isFinite(price) || price <= 0 || !Number.isFinite(th) || th <= 0) return;
    const holidays = Array.from(new Set([
      ...draft.calendar.holidays,
      ...holidaysFor(new Date().getFullYear()),
      ...holidaysFor(new Date().getFullYear() + 1),
      ...holidaysFor(new Date().getFullYear() + 2),
    ])).sort();
    const base: Profile = {
      ...draft,
      fuelPrice: price,
      thresholdPct: th,
      leaveDaysPerYear: days,
      calendar: { ...draft.calendar, workdays: workDays, remoteDays: remoteDays.filter((d) => workDays.includes(d)), holidays },
      car: draft.car.fuel === 'electric'
        ? { ...draft.car, electricityPrice: Number(elecPrice.replace(',', '.')) || 0.25 }
        : draft.car,
    };
    setDraft(applyLeaveDays(base, days));
    setStep(3);
  }

  async function refreshPerm() {
    if (!native) return;
    const s = await nativeStatus();
    setPerm(s);
  }

  async function askPerm() {
    if (!native) return;
    setPermBusy(true);
    await nativeRequestPermissions();
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const s = await nativeStatus();
      setPerm(s);
      if (s?.location !== 'denied' && s?.notifications) break;
    }
    setPermBusy(false);
  }

  async function askBackground() {
    if (!native) return;
    setPermBusy(true);
    await nativeRequestBackground();
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const s = await nativeStatus();
      setPerm(s);
      if (s?.backgroundLocation) break;
    }
    setPermBusy(false);
  }

  async function finish() {
    let prof = draft;
    if (!prof.setupDone) {
      const route = prof.workRoute ?? prof.workRoute;
      if (!route) {
        setStep(2);
        return;
      }
      prof = withCommute({ ...prof, language: langTouched ? lang : 'auto', setupDone: true }, route);
    } else {
      prof = { ...prof, language: langTouched ? lang : 'auto' };
    }
    onFinish(prof, prof.workRoute as RouteInfo, perm);
  }

  const route = draft.workRoute;

  function toggleDay(list: number[], day: number, setter: (v: number[]) => void) {
    setter(list.includes(day) ? list.filter((d) => d !== day) : [...list, day]);
  }

  const dayLabel = (d: number) => {
    const fr = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
    const en = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    return lang === 'fr' ? fr[d] : en[d];
  };
  const dayLong = (d: number) => {
    const fr = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    const en = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return lang === 'fr' ? fr[d] : en[d];
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="favicon.svg" alt="" />
          <strong>EcoPulse</strong>
        </div>
        <div className="segmented" style={{ width: 128 }} aria-label={L(lang, 'Langue', 'Language')}>
          <button aria-pressed={lang === 'fr'} onClick={() => switchLang('fr')}>FR</button>
          <button aria-pressed={lang === 'en'} onClick={() => switchLang('en')}>EN</button>
        </div>
      </header>
      <main className="content">
        <div className="stepper" role="img" aria-label={L(lang, `Étape ${step + 1} sur 4`, `Step ${step + 1} of 4`)}>
          {[0, 1, 2, 3].map((i) => <span key={i} className={`step-dot ${i <= step ? 'on' : ''}`} />)}
        </div>
        {step === 0 && (
          <div className="setup-step">
            {!initial.setupDone && initial.regularTrips.length === 0 && (
              <div className="card soft row between">
                <div className="grow">
                  <strong>{L(lang, 'Juste pour voir ?', 'Just looking?')}</strong>
                </div>
                <button className="btn primary" onClick={() => onDemo(langTouched ? lang : 'auto')}>{L(lang, 'Voir la démo', 'Try the demo')}</button>
              </div>
            )}
            <h1>{L(lang, 'Quelle est ta voiture ?', 'What car do you drive?')}</h1>

            <div className="card soft">
              <div className="row between" style={{ alignItems: 'flex-start' }}>
                <div className="stack-sm grow">
                  <strong>{carName(draft.car.name)}</strong>
                  <span className="small muted">
                    {fuelLabel(draft.car.fuel, lang)} · {num(draft.car.consumption)} {draft.car.fuel === 'electric' ? 'kWh/100 km' : 'L/100 km'}
                  </span>
                  {selectedPhoto && (
                    <span className="photo-credit">
                      {L(lang, 'Photo : ', 'Photo: ')}{selectedPhoto.author} · {selectedPhoto.license} · Wikimedia Commons
                    </span>
                  )}
                </div>
                {selectedPhoto && (
                  <img src={asset(selectedPhoto.file)} alt={draft.car.name} style={{ width: 112, height: 74, objectFit: 'cover', borderRadius: 10 }} />
                )}
              </div>
            </div>

            <div>
              <div className="row between" style={{ marginBottom: 6 }}>
                <h3>{L(lang, 'Choisis une photo', 'Pick a photo')}</h3>
                <button className="btn ghost small" onClick={() => setShowAllPhotos(!showAllPhotos)}>
                  {showAllPhotos ? L(lang, 'Réduire', 'Show less') : L(lang, 'Voir plus', 'Show more')}
                </button>
              </div>
              <div className="grid-photos">
                {photoCars.map(({ photo, car }) => (
                  <button key={photo.slug} className="photo-card" aria-pressed={draft.car.id === car.id} onClick={() => pickCar(car)}>
                    <img src={asset(photo.file)} alt={car.name} loading="lazy" />
                    <span className="pc-body">
                      <span className="pc-name">{car.brand} {car.model}</span>
                      <span className="pc-sub">{fuelLabel(car.fuel, lang)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="stack-sm">
              <label className="field" htmlFor="car-search">
                {L(lang, 'Ou cherche ton modèle', 'Or search your model')}
                <input
                  id="car-search"
                  type="search"
                  value={carQuery}
                  placeholder={L(lang, 'ex. Peugeot 208', 'e.g. Peugeot 208')}
                  onChange={(e) => setCarQuery(e.target.value)}
                />
              </label>
              {filteredCars.map((car) => (
                <button key={car.id} className="car-row" aria-pressed={draft.car.id === car.id} onClick={() => pickCar(car)}>
                  {car.photo ? <img src={asset(car.photo)} alt="" loading="lazy" /> : null}
                  <span className="car-main">
                    <span className="car-name">{carName(car.name)}</span>
                    <span className="car-sub">
                      {fuelLabel(car.fuel, lang)} · {num(car.consumption)} {car.fuel === 'electric' ? 'kWh/100 km' : 'L/100 km'}
                      {car.price ? ` · ${car.price.toLocaleString(intlLocale(lang))}\u00a0€` : ''}
                    </span>
                  </span>
                </button>
              ))}
              {carQuery.trim() && filteredCars.length === 0 && (
                <p className="hint">{L(lang, 'Pas trouvée. Tu peux la décrire juste en dessous.', 'Not found. You can describe it just below.')}</p>
              )}
            </div>

            <More card label={L(lang, 'Ma voiture n’est pas là', 'My car is not here')}>
                  <label className="field">
                    {L(lang, 'Nom de la voiture', 'Car name')}
                    <input type="text" value={manualName} onChange={(e) => setManualName(e.target.value)} />
                  </label>
                  <label className="field">
                    {L(lang, 'Énergie', 'Energy')}
                    <select value={manualFuel} onChange={(e) => setManualFuel(e.target.value as Car['fuel'])}>
                      <option value="petrol">{L(lang, 'Essence (SP95-E10)', 'Petrol (E10)')}</option>
                      <option value="diesel">{L(lang, 'Gazole', 'Diesel')}</option>
                      <option value="electric">{L(lang, 'Électrique', 'Electric')}</option>
                    </select>
                  </label>
                  <label className="field">
                    {manualFuel === 'electric' ? L(lang, 'Consommation (kWh/100 km)', 'Consumption (kWh/100 km)') : L(lang, 'Consommation (L/100 km)', 'Consumption (L/100 km)')}
                    <input type="text" inputMode="decimal" value={manualConso} onChange={(e) => setManualConso(e.target.value)} />
                  </label>
                  {manualFuel === 'electric' && (
                    <label className="field">
                      {L(lang, 'Prix maison du kWh (€)', 'Home electricity price (€/kWh)')}
                      <input type="text" inputMode="decimal" value={manualElec} onChange={(e) => setManualElec(e.target.value)} />
                    </label>
                  )}
                  <button className="btn" onClick={applyManual}>{L(lang, 'Utiliser cette voiture', 'Use this car')}</button>
            </More>

            <div className="setup-footer">
              <button className="btn primary" onClick={() => setStep(1)}>{L(lang, 'Continuer', 'Continue')}</button>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="setup-step">
            <h1>{L(lang, 'Où vas-tu le plus souvent ?', 'Where do you go most?')}</h1>

            {(['home', 'work'] as const).map((field) => {
              const place = field === 'home' ? draft.home : work;
              const q = field === 'home' ? homeQuery : workQuery;
              const search = results?.field === field ? results : null;
              return (
                <div className="card stack-sm" key={field}>
                  <h2>{field === 'home' ? L(lang, 'Chez toi', 'Your home') : L(lang, 'Ta destination', 'Your destination')}</h2>
                  <p>{place?.label || L(lang, 'Aucun lieu choisi', 'No place chosen')}</p>
                  <label className="field">
                    {L(lang, 'Changer d’adresse', 'Change the address')}
                    <input
                      type="search"
                      value={q}
                      placeholder={L(lang, 'ex. 10 rue de la Paix, Paris', 'e.g. 10 Downing Street, London')}
                      onChange={(e) => searchFor(field, e.target.value)}
                      onFocus={() => { if (q.trim().length >= 3 && !search) searchFor(field, q); }}
                    />
                  </label>
                  {search && search.items === null && <p role="status" className="hint">{L(lang, 'Recherche…', 'Searching…')}</p>}
                  {search?.items?.length === 0 && (
                    <p role="status" className="hint">{L(lang, 'Aucune adresse trouvée. Modifie la recherche ou choisis un lieu public dans « Autres choix ».',
                      'No address found. Change your search or pick a public place under “Other options”.')}</p>
                  )}
                  {!!search?.items?.length && (
                    <div className="list">
                      {search.items.map((r) => (
                        <button key={`${r.label}-${r.lat}-${r.lon}`} className="car-row" onClick={() => setPlace(field, r)}>
                          <span className="car-main">
                            <span className="car-name">{r.label}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <More label={L(lang, 'Autres choix', 'Other options')}>
                    <label className="field">
                      {L(lang, 'Un lieu public', 'A public place')}
                      <select value="" onChange={(e) => { if (e.target.value !== '') choosePreset(field, Number(e.target.value)); }}>
                        <option value="">{L(lang, 'Choisir…', 'Choose…')}</option>
                        {PRESETS.map((p, i) => <option key={p.name} value={i}>{p.label}</option>)}
                      </select>
                    </label>
                    {field === 'work' && (
                      <label className="field">
                        {L(lang, 'Nom de ce lieu', 'Name of this place')}
                        <input type="text" value={workName} onChange={(e) => setWorkName(e.target.value)} />
                      </label>
                    )}
                  </More>
                </div>
              );
            })}
            <p className="hint">{L(lang, 'L’adresse que tu tapes est envoyée à un service de carte pour la trouver.', 'The address you type is sent to a map service to find it.')}</p>

            {routeError && <p className="error">{routeError}</p>}
            {route && (
              <p><strong>{route.km.toFixed(0)} km · {route.minutes} min</strong>{route.source === 'estimated' ? L(lang, ' (estimé)', ' (estimated)') : ''}</p>
            )}
            <div className="setup-footer">
              <button className="btn" onClick={() => { dismissSearch(); setStep(0); }}>{L(lang, 'Précédent', 'Back')}</button>
              <button className="btn primary" disabled={routeBusy} onClick={goToHabits}>
                {routeBusy ? L(lang, 'Calcul…', 'Computing…') : L(lang, 'Continuer', 'Continue')}
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="setup-step">
            <h1>{L(lang, 'Quels jours y vas-tu ?', 'Which days do you go?')}</h1>

            <div className="card stack-sm">
              <div className="days">
                {DAY_KEYS.map((d) => (
                  <button key={d} className="chip" aria-pressed={workDays.includes(d)} onClick={() => toggleDay(workDays, d, setWorkDays)}>
                    {dayLabel(d)}
                  </button>
                ))}
              </div>
              <h2 style={{ marginTop: 10 }}>{L(lang, 'Et les jours où tu restes chez toi ?', 'And the days you work from home?')}</h2>
              <div className="chips">
                {DAY_KEYS.filter((d) => workDays.includes(d)).map((d) => (
                  <button key={d} className="chip mini" aria-pressed={remoteDays.includes(d)} onClick={() => toggleDay(remoteDays, d, setRemoteDays)}>
                    {dayLong(d)}
                  </button>
                ))}
              </div>
            </div>

            {draft.car.fuel === 'electric' ? (
              <label className="field">
                {L(lang, 'Prix de l’électricité (€ le kWh)', 'Electricity price (€ per kWh)')}
                <input type="text" inputMode="decimal" value={elecPrice} onChange={(e) => setElecPrice(e.target.value)} />
              </label>
            ) : (
              <label className="field">
                {L(lang, 'Prix du litre (€)', 'Fuel price (€ per litre)')}
                <input type="text" inputMode="decimal" value={fuelPrice} onChange={(e) => setFuelPrice(e.target.value)} />
              </label>
            )}
            <More card label={L(lang, 'Autres choix', 'Other options')}>
              <label className="field">
                {L(lang, 'Jours de congés par an', 'Days off per year')}
                <input type="number" min={0} max={60} value={leaveDays} onChange={(e) => setLeaveDays(e.target.value)} />
              </label>
              <label className="field">
                {L(lang, 'M’alerter à (% d’un jour habituel)', 'Alert me at (% of a usual day)')}
                <input type="number" min={50} max={300} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
              </label>
            </More>
            <div className="setup-footer">
              <button className="btn" onClick={() => setStep(1)}>{L(lang, 'Précédent', 'Back')}</button>
              <button className="btn primary" onClick={goToPermissions}>{L(lang, 'Continuer', 'Continue')}</button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="setup-step">
            <h1>{L(lang, 'C’est prêt', 'All set')}</h1>

            <div className="card">
              <div className="kv"><span className="k">{L(lang, 'Voiture', 'Car')}</span><span className="v">{carName(draft.car.name)}</span></div>
              <div className="kv"><span className="k">{L(lang, 'Domicile', 'Home')}</span><span className="v">{draft.home.label}</span></div>
              <div className="kv"><span className="k">{L(lang, 'Destination', 'Destination')}</span><span className="v">{work?.label}</span></div>
              <div className="kv"><span className="k">{L(lang, 'Trajet', 'Route')}</span><span className="v">{route ? `${route.km.toFixed(0)} km · ${route.minutes} min` : '—'}</span></div>
            </div>

            {native ? (
              <div className="card stack-sm">
                <h2>{L(lang, 'Détection des trajets', 'Trip detection')}</h2>
                <p className="small">
                  {L(lang, 'Quand tu pars de chez toi, l’app te demande où tu vas. Il lui faut ta position et les notifications.', 'When you leave home, the app asks where you are going. It needs your location and notifications.')}
                </p>
                {perm?.location === 'granted' && perm?.notifications ? (
                  <strong style={{ color: 'var(--ok)' }}>{L(lang, 'Détection activée', 'Detection is on')}</strong>
                ) : (
                  <button className="btn" disabled={permBusy} onClick={askPerm}>
                    {permBusy ? L(lang, 'Demande…', 'Asking…') : L(lang, 'Autoriser', 'Allow')}
                  </button>
                )}
                {perm?.location === 'granted' && !perm?.backgroundLocation && (
                  <div className="banner warn">
                    <div className="banner-body">
                      <strong>{L(lang, 'Une dernière étape', 'One last step')}</strong>
                      <span>{L(lang, 'Choisis « Toujours autoriser » pour que la détection reprenne après un redémarrage du téléphone.', 'Choose “Allow all the time” so detection resumes after the phone restarts.')}</span>
                      <div className="row wrap">
                        <button className="btn small" disabled={permBusy} onClick={askBackground}>
                          {L(lang, 'Toujours autoriser', 'Allow all the time')}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {(perm?.location === 'denied' || perm?.location === 'coarse') && (
                  <div className="banner warn">
                    <div className="banner-body">
                      <strong>{perm.location === 'coarse' ? L(lang, 'Il faut la position précise', 'Precise location is needed') : L(lang, 'Localisation refusée', 'Location denied')}</strong>
                      <span>{L(lang, 'Tu pourras ajouter tes trajets à la main, et changer d’avis dans Réglages.', 'You can add your trips by hand, and change your mind in Settings.')}</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="muted">{L(lang, 'Dans le navigateur, tu ajoutes tes trajets à la main. L’app Android les voit toute seule.', 'In the browser, you add your trips by hand. The Android app sees them by itself.')}</p>
            )}
            <div className="setup-footer">
              <button className="btn" onClick={() => setStep(2)}>{L(lang, 'Précédent', 'Back')}</button>
              <button className="btn primary" onClick={finish}>{L(lang, 'Commencer', 'Start')}</button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
