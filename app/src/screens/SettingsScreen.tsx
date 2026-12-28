import { useEffect, useState } from 'react';
import type { AppState } from '../state';
import { applyLeaveDays, PRESETS, STORAGE_KEY } from '../state';
import type { FillUp, RegularTrip } from '../core/types';
import { correctedConsumption } from '../core/trip';
import { todayIso } from '../core/periods';
import { weekday } from '../core/calendar';
import type { Lang } from '../i18n';
import { intlLocale } from '../i18n';
import { L, carName, placeName } from '../i18n';
import sourcesRaw from '../data/sources.json';
import { isNative, nativeRequestBackground, nativeRequestPermissions, EcoPulseNative, type NativeStatus } from '../native';
import More from '../components/More';

const SENT = [
  { fr: 'L’adresse que tu cherches', en: 'The address you search', to: 'Géoplateforme, Photon' },
  { fr: 'Le départ et l’arrivée', en: 'Start and end of your route', to: 'OSRM' },
  { fr: 'Le milieu de ton trajet', en: 'The middle of your route', to: 'data.economie.gouv.fr' },
  { fr: 'La zone autour de chez toi', en: 'The area around your home', to: 'GBIF' },
  { fr: 'La carte affichée', en: 'The map on screen', to: 'OpenFreeMap' },
];
const SOURCES = (sourcesRaw as unknown as { sources: Array<{ id: string; label: string; label_en?: string; url: string; fetched_at?: string; backup?: string }> }).sources;

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  lang: Lang;
  nativeStatus: NativeStatus | null;
  refreshNative: () => Promise<NativeStatus | null>;
  onEditSetup: () => void;
}

export default function SettingsScreen({ state, setState, lang, nativeStatus, refreshNative, onEditSetup }: Props) {
  const num = (n: number) => n.toLocaleString(intlLocale(lang), { maximumFractionDigits: 1 });
  const { profile } = state;
  const native = isNative();
  const [threshold, setThreshold] = useState(String(profile.thresholdPct));
  const [co2Limit, setCo2Limit] = useState(String(profile.monthlyCo2LimitKg ?? 200));
  const [budget, setBudget] = useState(String(profile.monthlyBudget ?? 90));
  const [fuelPrice, setFuelPrice] = useState(String(profile.fuelPrice));
  const [elecPrice, setElecPrice] = useState(String(profile.car.electricityPrice ?? 0.25));
  const [leaveDays, setLeaveDays] = useState(String(profile.leaveDaysPerYear ?? 25));
  const [saved, setSaved] = useState(false);
  const [permBusy, setPermBusy] = useState(false);
  const [destPreset, setDestPreset] = useState('0');
  const [destName, setDestName] = useState('');
  const [rtName, setRtName] = useState('');
  const [rtDest, setRtDest] = useState('work');
  const [rtKm, setRtKm] = useState(String(profile.workRoute?.km ?? 10));
  const [rtMode, setRtMode] = useState<'weekly' | 'biweekly' | 'monthly'>('weekly');
  const [rtDays, setRtDays] = useState<number[]>([weekday(todayIso())]);
  const [rtWeeks, setRtWeeks] = useState('2');
  const [rtAnchor, setRtAnchor] = useState(todayIso());
  const [rtTimes, setRtTimes] = useState('3');
  const [rtLegs, setRtLegs] = useState<'1' | '2'>('2');
  const [rtFollow, setRtFollow] = useState(true);
  const [fillLitres, setFillLitres] = useState('');
  const [fillKm, setFillKm] = useState('');
  const [rtMsg, setRtMsg] = useState('');
  const [fillMsg, setFillMsg] = useState('');

  function addExtraDestination() {
    const idx = Number(destPreset);
    const preset = PRESETS[idx];
    const name = destName.trim() || preset?.name || '';
    if (!preset || !name) return;
    if (profile.destinations.some((d) => d.label === preset.label && d.name === name)) return;
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        destinations: [
          ...prev.profile.destinations,
          { id: `dest-${Date.now()}`, name, label: preset.label, lat: preset.lat, lon: preset.lon, radius: 180 },
        ],
      },
    }));
    setDestName('');
  }

  function removeDestination(id: string) {
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        destinations: prev.profile.destinations.filter((d) => d.id !== id),
        regularTrips: prev.profile.regularTrips.filter((t) => t.destId !== id),
      },
    }));
  }

  function toggleRtDay(d: number) {
    setRtDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  }

  function addRegularTrip() {
    const km = Number(rtKm.replace(',', '.'));
    const name = rtName.trim();
    if (!name || !Number.isFinite(km) || km <= 0) { setRtMsg(L(lang, 'Nom et distance (> 0) obligatoires.', 'Name and distance (> 0) required.')); return; }
    if ((rtMode === 'weekly' || rtMode === 'biweekly') && rtDays.length === 0) { setRtMsg(L(lang, 'Choisis au moins un jour.', 'Pick at least one day.')); return; }
    const trip: RegularTrip = {
      id: `rt-${Date.now()}`,
      name,
      destId: rtDest,
      kmOneWay: Math.round(km * 10) / 10,
      legsPerDay: rtLegs === '2' ? 2 : 1,
      active: true,
      followWorkCalendar: rtDest === 'work' ? rtFollow : false,
    };
    if (rtMode === 'monthly') {
      const times = Number(rtTimes);
      if (!Number.isFinite(times) || times <= 0 || times > 31) { setRtMsg(L(lang, 'Nombre de fois par mois invalide.', 'Invalid times per month.')); return; }
      trip.timesPerMonth = times;
    } else {
      trip.days = [...rtDays];
    }
    if (rtMode === 'biweekly') {
      const n = Number(rtWeeks);
      if (!Number.isFinite(n) || n < 2 || n > 12) { setRtMsg(L(lang, 'Nombre de semaines invalide.', 'Invalid number of weeks.')); return; }
      trip.everyNWeeks = n;
      trip.anchorDate = rtAnchor || todayIso();
    }
    setState((prev) => ({ ...prev, profile: { ...prev.profile, regularTrips: [...prev.profile.regularTrips, trip] } }));
    setRtMsg(L(lang, 'Trajet régulier ajouté.', 'Regular trip added.'));
    setRtName('');
  }

  function removeRegularTrip(id: string) {
    setState((prev) => ({ ...prev, profile: { ...prev.profile, regularTrips: prev.profile.regularTrips.filter((t) => t.id !== id) } }));
  }

  function addFill() {
    const litres = Number(fillLitres.replace(',', '.'));
    const km = Number(fillKm.replace(',', '.'));
    if (!Number.isFinite(litres) || litres <= 0 || !Number.isFinite(km) || km <= 0) { setFillMsg(L(lang, 'Litres et km obligatoires.', 'Litres and km required.')); return; }
    setState((prev) => {
      const car = prev.profile.car;
      const official = car.officialConsumption ?? car.consumption;
      const fills: FillUp[] = [...(prev.profile.fills ?? []), { litres, km }];
      const corrected = Math.round(correctedConsumption(official, fills) * 10) / 10;
      const ratio = official > 0 ? corrected / official : 1;
      const newCar = {
        ...car,
        officialConsumption: official,
        consumption: corrected,
        city: car.city != null ? Math.round(car.city * ratio * 10) / 10 : null,
        highway: car.highway != null ? Math.round(car.highway * ratio * 10) / 10 : null,
      };
      return { ...prev, profile: { ...prev.profile, car: newCar, fills } };
    });
    setFillLitres(''); setFillKm(''); setFillMsg(L(lang, 'Plein ajouté : consommation corrigée.', 'Fill-up added: consumption corrected.'));
  }

  function resetOfficialConsumption() {
    setState((prev) => {
      const car = prev.profile.car;
      const official = car.officialConsumption ?? car.consumption;
      const ratio = car.consumption > 0 ? official / car.consumption : 1;
      const newCar = {
        ...car,
        officialConsumption: undefined,
        consumption: official,
        city: car.city != null ? Math.round(car.city * ratio * 10) / 10 : null,
        highway: car.highway != null ? Math.round(car.highway * ratio * 10) / 10 : null,
      };
      return { ...prev, profile: { ...prev.profile, car: newCar, fills: [] } };
    });
    setFillMsg(L(lang, 'Consommation officielle rétablie.', 'Official consumption restored.'));
  }

  const dayShort = (d: number) => (lang === 'fr' ? ['D', 'L', 'M', 'M', 'J', 'V', 'S'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'])[d];
  const dayLong = (d: number) => (lang === 'fr' ? ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'] : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'])[d];

  useEffect(() => {
    if (!native) return;
    const timer = window.setInterval(() => { void refreshNative(); }, 2500);
    return () => window.clearInterval(timer);
  }, [native, refreshNative]);

  function saveSettings() {
    const th = Number(threshold.replace(',', '.'));
    const cl = Number(co2Limit.replace(',', '.'));
    const bg = Number(budget.replace(',', '.'));
    const fp = Number(fuelPrice.replace(',', '.'));
    const ep = Number(elecPrice.replace(',', '.'));
    const ld = Number(leaveDays.replace(',', '.'));
    setState((prev) => {
      let p = { ...prev.profile };
      if (Number.isFinite(th) && th > 0) p.thresholdPct = th;
      if (Number.isFinite(cl) && cl >= 0) p.monthlyCo2LimitKg = cl;
      if (Number.isFinite(bg) && bg >= 0) p.monthlyBudget = bg;
      if (Number.isFinite(fp) && fp > 0) p.fuelPrice = fp;
      if (p.car.fuel === 'electric' && Number.isFinite(ep) && ep > 0) p.car = { ...p.car, electricityPrice: ep };
      if (Number.isFinite(ld) && ld >= 0 && ld <= 60) p = applyLeaveDays(p, ld);
      return { ...prev, profile: p };
    });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2500);
  }

  async function askPerm() {
    if (!native) return;
    setPermBusy(true);
    await nativeRequestPermissions();
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const s = await refreshNative();
      if (s?.location !== 'denied' && s?.notifications) break;
    }
    setPermBusy(false);
  }

  async function openAndroidSettings() {
    try {
      await EcoPulseNative.openSettings();
    } catch {
      // disponible seulement sur Android
    }
  }

  function resetAll() {
    if (!window.confirm(L(lang, 'Effacer toutes tes données locales (profil, trajets, réglages) ?', 'Delete all your local data (profile, trips, settings)?'))) return;
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('ecopulse_') || k === STORAGE_KEY)) keys.push(k);
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
    window.location.reload();
  }

  return (
    <div className="stack-lg">
      <div className="card stack">
        <div className="stack-sm">
          <h2>{L(lang, 'Langue', 'Language')}</h2>
          <div className="segmented">
            {(['auto', 'fr', 'en'] as const).map((l) => (
              <button key={l} aria-pressed={profile.language === l} onClick={() => setState((prev) => ({ ...prev, profile: { ...prev.profile, language: l } }))}>
                {l === 'auto' ? 'Auto' : l === 'fr' ? 'Français' : 'English'}
              </button>
            ))}
          </div>
        </div>
        <div className="stack-sm">
          <h2>{L(lang, 'Couleurs', 'Colours')}</h2>
          <div className="segmented">
            {(['auto', 'light', 'dark'] as const).map((t) => (
              <button key={t} aria-pressed={state.theme === t} onClick={() => setState((prev) => ({ ...prev, theme: t }))}>
                {t === 'auto' ? 'Auto' : t === 'light' ? L(lang, 'Clair', 'Light') : L(lang, 'Sombre', 'Dark')}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card stack-sm">
        <h2>{L(lang, 'Ma voiture et mon trajet', 'My car and my route')}</h2>
        <div className="kv"><span className="k">{L(lang, 'Voiture', 'Car')}</span><span className="v">{carName(profile.car.name)} · {num(profile.car.consumption)} {profile.car.fuel === 'electric' ? 'kWh' : 'L'}/100</span></div>
        <div className="kv"><span className="k">{L(lang, 'Domicile', 'Home')}</span><span className="v">{profile.home.label}</span></div>
        <div className="kv"><span className="k">{L(lang, 'Destination', 'Destination')}</span><span className="v">{profile.destinations[0]?.label}</span></div>
        <button className="btn" onClick={onEditSetup}>{L(lang, 'Modifier', 'Edit')}</button>
      </div>

      <More card label={L(lang, 'Limites et prix', 'Limits and prices')}>
        <div className="grid2">
          <label className="field">
            {L(lang, 'M’alerter à (% d’un jour habituel)', 'Alert me at (% of a usual day)')}
            <input type="number" min={50} max={300} value={threshold} onChange={(e) => setThreshold(e.target.value)} />
          </label>
          <label className="field">
            {L(lang, 'CO₂ par mois (kg)', 'CO₂ per month (kg)')}
            <input type="number" min={0} value={co2Limit} onChange={(e) => setCo2Limit(e.target.value)} />
          </label>
          <label className="field">
            {L(lang, 'Carburant par mois (€)', 'Fuel per month (€)')}
            <input type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} />
          </label>
          <label className="field">
            {L(lang, 'Prix du litre (€)', 'Fuel price (€/L)')}
            <input type="text" inputMode="decimal" value={fuelPrice} disabled={profile.car.fuel === 'electric'} onChange={(e) => setFuelPrice(e.target.value)} />
          </label>
          <label className="field">
            {L(lang, 'Jours de congés / an', 'Leave days / year')}
            <input type="number" min={0} max={60} value={leaveDays} onChange={(e) => setLeaveDays(e.target.value)} />
          </label>
          {profile.car.fuel === 'electric' && (
            <label className="field">
              {L(lang, 'Prix du kWh (€)', 'Electricity price (€/kWh)')}
              <input type="text" inputMode="decimal" value={elecPrice} onChange={(e) => setElecPrice(e.target.value)} />
            </label>
          )}
        </div>
        <div className="row">
          <button className="btn primary" onClick={saveSettings}>{saved ? L(lang, 'Enregistré', 'Saved') : L(lang, 'Enregistrer', 'Save')}</button>
        </div>
      </More>

      <More card label={L(lang, 'Autres lieux', 'Other places')}>
        <p>{L(lang, 'Un lieu où tu vas aussi souvent.', 'Another place you often go to.')}</p>
        <div className="grid2">
          <label className="field">
            {L(lang, 'Lieu', 'Place')}
            <select value={destPreset} onChange={(e) => setDestPreset(e.target.value)}>
              {PRESETS.map((p, i) => <option key={p.name} value={i}>{p.label}</option>)}
            </select>
          </label>
          <label className="field">
            {L(lang, 'Nom', 'Name')}
            <input type="text" value={destName} placeholder={L(lang, 'ex. Cours du soir', 'e.g. Evening class')} onChange={(e) => setDestName(e.target.value)} />
          </label>
        </div>
        <button className="btn small" onClick={addExtraDestination}>{L(lang, 'Ajouter ce lieu', 'Add this place')}</button>
        {profile.destinations.map((d) => (
          <div className="kv" key={d.id}>
            <span className="k">{placeName(d.name, lang)} · {d.label}</span>
            <span className="v">
              {d.id === 'work' ? L(lang, 'principale', 'main') : (
                <button className="btn small danger" onClick={() => removeDestination(d.id)}>{L(lang, 'Retirer', 'Remove')}</button>
              )}
            </span>
          </div>
        ))}
      </More>

      <More card label={L(lang, 'Autres trajets habituels', 'Other regular trips')}>
        {profile.regularTrips.map((t) => (
          <div className="kv" key={t.id}>
            <span className="k">
              {placeName(t.name, lang)} · {t.kmOneWay} km × {t.legsPerDay} · {t.timesPerMonth ? L(lang, `${t.timesPerMonth} fois/mois`, `${t.timesPerMonth}×/month`) : t.everyNWeeks ? L(lang, `toutes les ${t.everyNWeeks} sem.`, `every ${t.everyNWeeks} wks`) : (t.days ?? []).map(dayShort).join(' ')}
            </span>
            <span className="v">
              {t.id === 'commute' ? L(lang, 'habituel', 'usual') : (
                <button className="btn small danger" onClick={() => removeRegularTrip(t.id)}>{L(lang, 'Retirer', 'Remove')}</button>
              )}
            </span>
          </div>
        ))}
        <div className="grid2">
          <label className="field">
            {L(lang, 'Nom du trajet', 'Trip name')}
            <input type="text" value={rtName} placeholder={L(lang, 'ex. Cours du soir', 'e.g. Evening class')} onChange={(e) => setRtName(e.target.value)} />
          </label>
          <label className="field">
            {L(lang, 'Destination', 'Destination')}
            <select value={rtDest} onChange={(e) => { setRtDest(e.target.value); setRtFollow(e.target.value === 'work'); }}>
              {profile.destinations.map((d) => <option key={d.id} value={d.id}>{placeName(d.name, lang)}</option>)}
            </select>
          </label>
          <label className="field">
            {L(lang, 'Distance (km, un aller)', 'Distance (km, one way)')}
            <input type="number" min={0.1} step="0.1" value={rtKm} onChange={(e) => setRtKm(e.target.value)} />
          </label>
          <label className="field">
            {L(lang, 'Quand ?', 'When?')}
            <select value={rtMode} onChange={(e) => setRtMode(e.target.value as 'weekly' | 'biweekly' | 'monthly')}>
              <option value="weekly">{L(lang, 'Chaque semaine', 'Every week')}</option>
              <option value="biweekly">{L(lang, 'Une semaine sur…', 'Every few weeks')}</option>
              <option value="monthly">{L(lang, 'Quelques fois par mois', 'A few times a month')}</option>
            </select>
          </label>
        </div>
        {rtMode !== 'monthly' && (
          <div className="chips">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <button key={d} className="chip mini" style={{ minWidth: 40 }} aria-pressed={rtDays.includes(d)} onClick={() => toggleRtDay(d)}>{dayLong(d).slice(0, 3)}</button>
            ))}
          </div>
        )}
        {rtMode === 'biweekly' && (
          <div className="grid2">
            <label className="field">
              {L(lang, 'Une semaine sur combien ?', 'Every how many weeks?')}
              <input type="number" min={2} max={12} value={rtWeeks} onChange={(e) => setRtWeeks(e.target.value)} />
            </label>
            <label className="field">
              {L(lang, 'À partir du', 'Starting on')}
              <input type="date" value={rtAnchor} onChange={(e) => setRtAnchor(e.target.value)} />
            </label>
          </div>
        )}
        {rtMode === 'monthly' && (
          <label className="field">
            {L(lang, 'Nombre de fois par mois', 'Times per month')}
            <input type="number" min={1} max={31} value={rtTimes} onChange={(e) => setRtTimes(e.target.value)} />
          </label>
        )}
        <div className="row wrap">
          <label className="check">
            <input type="checkbox" checked={rtLegs === '2'} onChange={(e) => setRtLegs(e.target.checked ? '2' : '1')} />
            {L(lang, 'Aller-retour', 'Round trip')}
          </label>
          {rtDest === 'work' && (
            <label className="check">
              <input type="checkbox" checked={rtFollow} onChange={(e) => setRtFollow(e.target.checked)} />
              {L(lang, 'Seulement les jours de travail', 'Only on work days')}
            </label>
          )}
        </div>
        <div className="row wrap">
          <button className="btn small" onClick={addRegularTrip}>{L(lang, 'Ajouter ce trajet', 'Add this trip')}</button>
          {rtMsg && <span className="tiny muted">{rtMsg}</span>}
        </div>
      </More>

      <More card label={L(lang, 'Consommation réelle', 'Real fuel use')}>
        <p className="hint">
          {L(lang, `Consommation actuelle : ${num(profile.car.consumption)} ${profile.car.fuel === 'electric' ? 'kWh' : 'L'}/100 km`,
            `Current consumption: ${num(profile.car.consumption)} ${profile.car.fuel === 'electric' ? 'kWh' : 'L'}/100 km`)}
          {profile.car.officialConsumption ? L(lang, ` (officielle : ${profile.car.officialConsumption})`, ` (official: ${profile.car.officialConsumption})`) : ''}.
          {' '}{L(lang, 'Note au moins deux pleins : l’app utilisera ta vraie consommation.', 'Note at least two fill-ups: the app will use your real figure.')}
        </p>
        {(profile.fills ?? []).map((f, i) => (
          <div className="kv" key={i}><span className="k">{L(lang, 'Plein', 'Fill')} {i + 1}</span><span className="v">{f.litres} L · {f.km} km</span></div>
        ))}
        <div className="grid2">
          <label className="field">
            {L(lang, 'Litres', 'Litres')}
            <input type="number" min={0} step="0.1" value={fillLitres} onChange={(e) => setFillLitres(e.target.value)} />
          </label>
          <label className="field">
            {L(lang, 'Kilomètres parcourus', 'Kilometres driven')}
            <input type="number" min={0} step="1" value={fillKm} onChange={(e) => setFillKm(e.target.value)} />
          </label>
        </div>
        <div className="row wrap">
          <button className="btn small" onClick={addFill}>{L(lang, 'Ajouter ce plein', 'Add this fill-up')}</button>
          {(profile.fills?.length ?? 0) > 0 && <button className="btn small danger" onClick={resetOfficialConsumption}>{L(lang, 'Revenir à la consommation officielle', 'Back to official consumption')}</button>}
          {fillMsg && <span className="tiny muted">{fillMsg}</span>}
        </div>
      </More>

      {native && (
        <More card label={L(lang, 'Détection des trajets', 'Trip detection')}>
          <div className="row wrap">
            <span className={`badge ${nativeStatus?.location === 'granted' ? 'ok' : nativeStatus?.location === 'denied' ? 'bad' : 'warn'}`}>
              {L(lang, 'Localisation', 'Location')} : {nativeStatus?.location === 'granted' ? L(lang, 'autorisée', 'allowed') : nativeStatus?.location === 'coarse' ? L(lang, 'approximative', 'approximate') : L(lang, 'refusée', 'denied')}
            </span>
            <span className={`badge ${nativeStatus?.notifications ? 'ok' : 'warn'}`}>
              {L(lang, 'Notifications', 'Notifications')} : {nativeStatus?.notifications ? L(lang, 'autorisées', 'allowed') : L(lang, 'refusées', 'denied')}
            </span>
            <span className={`badge ${nativeStatus?.service ? 'ok' : 'warn'}`}>
              {L(lang, 'Détection', 'Detection')} : {nativeStatus?.service ? L(lang, 'actif', 'running') : L(lang, 'inactif', 'inactive')}
            </span>
            <span className={`badge ${nativeStatus?.backgroundLocation ? 'ok' : 'warn'}`}>
              {L(lang, 'Arrière-plan', 'Background')} : {nativeStatus?.backgroundLocation ? L(lang, 'autorisé', 'allowed') : L(lang, 'à autoriser', 'to allow')}
            </span>
          </div>
          {nativeStatus?.location === 'denied' && (
            <div className="banner warn">
              <div className="banner-body">
                <strong>{L(lang, 'Sans la localisation, pas de détection', 'No detection without location')}</strong>
                <span>
                  {L(lang, 'Tu peux toujours ajouter tes trajets à la main.', 'You can still add your trips by hand.')}
                </span>
              </div>
            </div>
          )}
          <div className="row wrap">
            <button className="btn" disabled={permBusy} onClick={askPerm}>{permBusy ? L(lang, 'Demande…', 'Asking…') : L(lang, 'Demander les autorisations', 'Request permissions')}</button>
            <button className="btn" onClick={openAndroidSettings}>{L(lang, 'Réglages Android', 'Android settings')}</button>
            {nativeStatus?.location === 'granted' && !nativeStatus?.backgroundLocation && (
              <button className="btn" disabled={permBusy} onClick={async () => { setPermBusy(true); await nativeRequestBackground(); await new Promise((r) => setTimeout(r, 1500)); await refreshNative(); setPermBusy(false); }}>
                {L(lang, 'Autoriser la localisation en arrière-plan', 'Allow background location')}
              </button>
            )}
          </div>
          <p>
            {L(lang, 'Quand tu quittes la maison, l’app demande où tu vas. Quand tu arrives, elle compte le trajet. Un résumé arrive à 20 h 30.',
              'When you leave home, the app asks where you are going. When you arrive, it counts the trip. A summary comes at 8:30 pm.')}
          </p>
          <p>{L(lang, 'Si tu forces l’arrêt de l’app dans Android, la détection s’arrête aussi.', 'If you force stop the app in Android, detection stops too.')}</p>
        </More>
      )}

      <More card label={L(lang, 'Données et vie privée', 'Data and privacy')}>
        <p>{L(lang, 'Tes trajets et l’IA restent sur ton appareil.', 'Your trips and the AI stay on your device.')}</p>
        <p>{L(lang, 'Pour fonctionner, l’app envoie quelques lieux à ces services :', 'To work, the app sends some places to these services:')}</p>
        <div>
          {SENT.map((x) => (
            <div className="kv" key={x.to}><span className="k">{L(lang, x.fr, x.en)}</span><span className="v">{x.to}</span></div>
          ))}
        </div>
        <h3>{L(lang, 'D’où viennent les données', 'Where the data comes from')}</h3>
        <div>
          {SOURCES.map((s) => (
            <div className="kv" key={s.id}>
              <span className="k"><a href={s.url} target="_blank" rel="noopener noreferrer">{L(lang, s.label, s.label_en ?? s.label)}</a></span>
              <span className="v">{s.fetched_at ? new Date(s.fetched_at).toLocaleDateString(intlLocale(lang)) : ''}</span>
            </div>
          ))}
        </div>
        <p>{L(lang, 'Photos : Wikimedia Commons, avec l’auteur et la licence sous la voiture choisie.', 'Photos: Wikimedia Commons, with the author and licence under the chosen car.')}</p>
      </More>

      <More card label={L(lang, 'À propos', 'About')}>
        <p>{L(lang, 'EcoPulse a été imaginé par un élève pour le concours AI for Humanity 2026. Des agents IA ont écrit le code en suivant ses consignes.',
          'EcoPulse was designed by a student for the AI for Humanity 2026 contest. AI agents wrote the code under the student’s direction.')}</p>
        <button className="btn danger" onClick={resetAll}>{L(lang, 'Effacer toutes mes données', 'Delete all my data')}</button>
      </More>
    </div>
  );
}
