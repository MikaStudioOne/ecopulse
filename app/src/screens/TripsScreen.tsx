import { useMemo, useState } from 'react';
import type { AppState } from '../state';
import type { Lang } from '../i18n';
import { intlLocale } from '../i18n';
import { L, placeName } from '../i18n';
import type { TripRecord } from '../core/types';
import { periodRange, shiftPeriod, todayIso, type PeriodKind } from '../core/periods';
import { addDays } from '../core/calendar';
import { forecastSummary, todayTotals } from '../core/aggregate';
import { computeTips } from '../core/tips';
import { dayAlert, baselineCo2OnDate } from '../core/baseline';
import { formatCo2, money, localeNumber } from '../core/cost';
import { tripUse } from '../core/trip';
import { isNative } from '../native';
import More from '../components/More';
import NextDaysCard from '../components/NextDaysCard';
import { IconLeft, IconRight, IconTrash } from '../components/Icons';

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  lang: Lang;
}

function periodLabel(kind: PeriodKind, start: string, end: string, lang: Lang): string {
  const loc = intlLocale(lang);
  const sd = new Date(start + 'T12:00:00Z');
  const ed = new Date(end + 'T12:00:00Z');
  if (kind === 'day') return new Intl.DateTimeFormat(loc, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(sd);
  if (kind === 'week') {
    const a = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(sd);
    const b = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(ed);
    return `${a} – ${b}`;
  }
  if (kind === 'month') return new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(sd);
  return String(sd.getUTCFullYear());
}

function shortDate(at: number, lang: Lang): string {
  return new Intl.DateTimeFormat(intlLocale(lang), { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(at));
}

export default function TripsScreen({ state, setState, lang }: Props) {
  const { profile, trips } = state;
  const today = todayIso();
  const [kind, setKind] = useState<PeriodKind>('week');
  const [offset, setOffset] = useState(0);
  const [manualOpen, setManualOpen] = useState(false);
  const [formDate, setFormDate] = useState(today);
  const [formMode, setFormMode] = useState<'car' | 'walk' | 'other'>('car');
  const [formKm, setFormKm] = useState(String(profile.workRoute?.km ?? 10));
  const [formLabel, setFormLabel] = useState('');
  const [formRound, setFormRound] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [simMode, setSimMode] = useState<'car' | 'walk'>('car');
  const [simDay, setSimDay] = useState<'today' | 'sunday' | 'holiday'>('sunday');
  const [simResult, setSimResult] = useState('');

  const basePeriod = periodRange(kind, today);
  const period = offset === 0 ? basePeriod : shiftPeriod(kind, basePeriod.start, offset);
  const summary = useMemo(() => forecastSummary(profile, trips, period, today), [profile, trips, period.start, period.end, today]);
  const total = summary.totalWithTips;
  const containsToday = today >= period.start && today <= period.end;

  const provisionalCo2 = state.provisional?.mode === 'car' ? Number(state.provisional.co2 ?? 0) : 0;
  const todayStat = useMemo(() => todayTotals(profile, trips, today, provisionalCo2), [profile, trips, today, provisionalCo2]);

  const annualKm = useMemo(
    () => forecastSummary(profile, trips, { kind: 'year', start: today, end: addDays(today, 364) }, today).total.km,
    [profile, trips, today],
  );
  const tips = useMemo(() => computeTips(profile.car, annualKm, profile.triedTips), [profile.car, annualKm, profile.triedTips]);

  const unresolved = state.alerts.filter((a) => a.kind === 'unresolved').slice(-3);
  const latestRecap = [...state.recaps].sort((a, b) => b.at - a.at)[0];
  const recentTrips = [...trips].sort((a, b) => b.at - a.at).slice(0, 14);

  function toggleTip(id: string) {
    setState((prev) => {
      const tried = prev.profile.triedTips.includes(id)
        ? prev.profile.triedTips.filter((t) => t !== id)
        : [...prev.profile.triedTips, id];
      return { ...prev, profile: { ...prev.profile, triedTips: tried } };
    });
  }

  function addManualTrip() {
    const rawKm = Number(formKm.replace(',', '.'));
    if (formMode === 'car' && (!Number.isFinite(rawKm) || rawKm <= 0)) return;
    const km = formMode === 'car' ? (formRound ? rawKm * 2 : rawKm) : 0;
    const at = new Date(`${formDate}T12:00:00`).getTime();
    const rec: TripRecord = {
      id: `manual-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      date: formDate,
      at,
      destName: formLabel.trim() || L(lang, 'Trajet ajouté', 'Added trip'),
      mode: formMode,
      km,
      source: 'manual',
      label: formLabel.trim() || undefined,
    };
    setState((prev) => ({ ...prev, trips: [...prev.trips, rec] }));
    setManualOpen(false);
    setFormLabel('');
  }

  function deleteTrip(id: string) {
    setState((prev) => ({ ...prev, trips: prev.trips.filter((t) => t.id !== id) }));
  }

  function dismissAlert(id: string) {
    setState((prev) => ({ ...prev, alerts: prev.alerts.filter((a) => a.id !== id) }));
  }

  function dismissRecap(id: string) {
    setState((prev) => ({ ...prev, recaps: prev.recaps.filter((r) => r.id !== id) }));
  }

  function runSimulation() {
    const km = profile.workRoute?.km ?? 0;
    const use = simMode === 'car'
      ? tripUse(km, profile.car, profile.fuelPrice)
      : { km: 0, litres: 0, kwh: 0, cost: 0, co2: 0 };
    const dayBefore = todayTotals(profile, trips, today, 0).withProvisional;
    const totalAfter = dayBefore.co2 + use.co2;
    const base = simDay === 'today' ? baselineCo2OnDate(today, profile.regularTrips, profile.car, profile.calendar) : 0;
    const alert = dayAlert(totalAfter, base, profile.thresholdPct);
    const label = simMode === 'walk'
      ? L(lang, 'Démo — à pied', 'Demo — walk')
      : simDay === 'sunday'
        ? L(lang, 'Démo — départ dimanche', 'Demo — Sunday departure')
        : simDay === 'holiday'
          ? L(lang, 'Démo — départ jour férié', 'Demo — public holiday departure')
          : L(lang, 'Démo — départ en voiture', 'Demo — car departure');
    const rec: TripRecord = {
      id: `sim-${Date.now()}`,
      date: today,
      at: Date.now(),
      destName: label,
      mode: simMode,
      km: simMode === 'car' ? km : 0,
      source: 'web-demo',
      label,
    };
    setState((prev) => {
      const alerts = [...prev.alerts];
      if (alert.over) {
        alerts.push({
          id: `sim-alert-${Date.now()}`,
          kind: 'sim',
          at: Date.now(),
          totalKg: totalAfter,
          baselineKg: base,
          zeroBase: base <= 0,
        });
      }
      return { ...prev, trips: [...prev.trips, rec], alerts: alerts.slice(-60) };
    });
    const t = formatCo2(totalAfter, lang);
    if (simMode === 'walk') {
      setSimResult(L(lang, 'À pied : 0 kg de CO₂, pas d’alerte.', 'On foot: 0 kg of CO₂, no alert.'));
    } else if (alert.over) {
      setSimResult(base <= 0
        ? L(lang, `Alerte : ${t} kg de CO₂ un jour où tu ne prends pas la voiture d’habitude.`, `Alert: ${t} kg of CO₂ on a day when you usually do not take the car.`)
        : L(lang, `Alerte : ${t} kg de CO₂, contre ${formatCo2(base, lang)} kg d’habitude.`, `Alert: ${t} kg of CO₂, against ${formatCo2(base, lang)} kg usually.`));
    } else {
      setSimResult(L(lang, `Pas d’alerte : ${t} kg de CO₂, comme d’habitude (${formatCo2(base, lang)} kg).`, `No alert: ${t} kg of CO₂, no more than usual (${formatCo2(base, lang)} kg).`));
    }
  }

  const alert = todayStat.alert;
  const kg = (n: number) => formatCo2(n, lang);
  const upcoming = containsToday || period.end > today;
  const electric = profile.car.fuel === 'electric';
  const visibleTrips = showAll ? recentTrips : recentTrips.slice(0, 3);
  const openForm = () => { setFormDate(today); setManualOpen(true); };

  return (
    <div className="stack-lg">
      {unresolved.map((a) => (
        <div className="banner warn" key={a.id} role="status">
          <div className="banner-body">
            <strong>{L(lang, 'Tu es allé où ?', 'Where did you go?')}</strong>
            <span>{L(lang, 'Tu n’es pas arrivé à un lieu connu. Rien n’a été compté.', 'You did not reach a saved place. Nothing was counted.')}</span>
            <div className="row wrap">
              <button className="btn small" onClick={openForm}>{L(lang, 'Ajouter le trajet', 'Add the trip')}</button>
              <button className="btn ghost small" onClick={() => dismissAlert(a.id)}>{L(lang, 'Ignorer', 'Ignore')}</button>
            </div>
          </div>
        </div>
      ))}

      {latestRecap && latestRecap.at > Date.now() - 2 * 86400000 && (
        <div className="banner" role="status">
          <div className="banner-body">
            <strong>{L(lang, 'Ta journée, c’est juste ?', 'Your day, is this right?')}</strong>
            <span>
              {latestRecap.trips} {L(lang, latestRecap.trips > 1 ? 'trajets' : 'trajet', latestRecap.trips === 1 ? 'trip' : 'trips')}, {localeNumber(latestRecap.km, 0, lang)} km, {kg(latestRecap.co2)} kg {L(lang, 'de CO₂', 'of CO₂')}
            </span>
            <div className="row wrap">
              <button className="btn small" onClick={() => dismissRecap(latestRecap.id)}>{L(lang, 'Oui', 'Yes')}</button>
              <button className="btn small" onClick={openForm}>{L(lang, 'Ajouter un trajet', 'Add a trip')}</button>
            </div>
          </div>
        </div>
      )}

      {state.provisional && (
        <div className="banner">
          <div className="banner-body">
            <strong>{L(lang, 'Trajet en cours', 'Trip in progress')}</strong>
            <span>
              {state.provisional.mode === 'car'
                ? L(lang, `En voiture, environ ${kg(Number(state.provisional.co2 ?? 0))} kg de CO₂. Compté à l’arrivée.`,
                  `By car, about ${kg(Number(state.provisional.co2 ?? 0))} kg of CO₂. Counted when you arrive.`)
                : state.provisional.mode === 'walk'
                  ? L(lang, 'À pied : 0 kg de CO₂.', 'On foot: 0 kg of CO₂.')
                  : L(lang, 'Pas en voiture : non compté.', 'Not by car: not counted.')}
            </span>
          </div>
        </div>
      )}

      {alert.over && (
        <div className="banner warn" role="alert">
          <div className="banner-body">
            <strong>{L(lang, 'Plus que d’habitude aujourd’hui', 'More than usual today')}</strong>
            <span>
              {L(lang, `${kg(alert.totalKg)} kg de CO₂. `, `${kg(alert.totalKg)} kg of CO₂. `)}
              {alert.unit === 'kg'
                ? L(lang, 'D’habitude, tu ne prends pas la voiture ce jour-là.', 'You usually do not take the car on this day.')
                : L(lang, `D’habitude : ${kg(alert.baselineKg)} kg.`, `Usually: ${kg(alert.baselineKg)} kg.`)}
            </span>
          </div>
        </div>
      )}

      <NextDaysCard state={state} lang={lang} today={today} />

      <div className="card stack">
        <h2>{L(lang, 'Ton CO₂', 'Your CO₂')}</h2>
        <div className="segmented" role="group" aria-label={L(lang, 'Période', 'Period')}>
          {(['day', 'week', 'month', 'year'] as PeriodKind[]).map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => { setKind(k); setOffset(0); }}>
              {k === 'day' ? L(lang, 'Jour', 'Day') : k === 'week' ? L(lang, 'Semaine', 'Week') : k === 'month' ? L(lang, 'Mois', 'Month') : L(lang, 'Année', 'Year')}
            </button>
          ))}
        </div>
        <div className="row between">
          <button className="icon-btn" aria-label={L(lang, 'Période précédente', 'Previous period')} onClick={() => setOffset(offset - 1)}><IconLeft /></button>
          <span className="small">{periodLabel(kind, period.start, period.end, lang)}</span>
          <button className="icon-btn" aria-label={L(lang, 'Période suivante', 'Next period')} onClick={() => setOffset(offset + 1)}><IconRight /></button>
        </div>
        <div>
          <span className="big-value">{kg(total.co2)}</span>{' '}
          <span className="big-unit">{upcoming ? L(lang, 'kg de CO₂ prévus', 'kg of CO₂ expected') : L(lang, 'kg de CO₂', 'kg of CO₂')}</span>
          <p className="muted">{localeNumber(total.km, 0, lang)} km · {money(total.cost, lang)}</p>
        </div>
        <More label={L(lang, 'Détails', 'Details')}>
          <div>
            {upcoming && (
              <div className="kv"><span className="k">{L(lang, 'Déjà roulé', 'Already driven')}</span><span className="v">{localeNumber(summary.actual.km, 0, lang)} km</span></div>
            )}
            <div className="kv">
              <span className="k">{electric ? L(lang, 'Électricité', 'Electricity') : L(lang, 'Carburant', 'Fuel')}</span>
              <span className="v">{electric ? `${localeNumber(total.kwh, 1, lang)} kWh` : `${localeNumber(total.litres, 1, lang)} L`}</span>
            </div>
            {!electric && (
              <>
                <div className="kv"><span className="k">{L(lang, 'Si le litre baisse de 20 c', 'If fuel gets 20 c cheaper')}</span><span className="v">{money(summary.scenarios.low, lang)}</span></div>
                <div className="kv"><span className="k">{L(lang, 'S’il augmente de 20 c', 'If it gets 20 c dearer')}</span><span className="v">{money(summary.scenarios.high, lang)}</span></div>
              </>
            )}
            <div className="kv"><span className="k">{L(lang, 'Un jour comme aujourd’hui, d’habitude', 'A usual day like today')}</span><span className="v">{kg(todayStat.baselineKg)} kg</span></div>
            <div className="kv"><span className="k">{L(lang, 'Jours de travail', 'Work days')}</span><span className="v">{summary.workDays}</span></div>
          </div>
          <p>
            {L(lang, 'On compte seulement le CO₂ qui sort du pot d’échappement, pas celui de la fabrication du carburant, de l’électricité ou de la voiture.',
              'Only the CO₂ from the exhaust is counted, not the CO₂ from making the fuel, the electricity or the car.')}
          </p>
        </More>
      </div>

      {!electric && tips.length > 0 && (
        <div className="card stack-sm">
          <h2>{L(lang, 'Ce qui aide le plus', 'What helps most')}</h2>
          <div className="list">
            {tips.slice(0, 4).map((t) => (
              <div className="list-row" key={t.id}>
                <div className="grow">
                  <strong>{L(lang, t.titleFr, t.titleEn)}</strong>
                  <p className="small muted">
                    {L(lang, `${localeNumber(t.gainKg, 0, lang)} kg de CO₂ en moins par an`, `${localeNumber(t.gainKg, 0, lang)} kg less CO₂ a year`)}
                    {t.id === 'ev' ? L(lang, ', sans compter sa fabrication', ', not counting how it is made') : ''}
                  </p>
                </div>
                {t.actionable && (
                  <button className={`btn small ${t.applied ? 'primary' : ''}`} aria-pressed={t.applied} onClick={() => toggleTip(t.id)}>
                    {t.applied ? L(lang, 'Je le fais', 'Doing it') : L(lang, 'Essayer', 'Try')}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card stack">
        <div className="row between">
          <h2>{L(lang, 'Derniers trajets', 'Latest trips')}</h2>
          <button className="btn small" onClick={() => (manualOpen ? setManualOpen(false) : openForm())}>
            {manualOpen ? L(lang, 'Fermer', 'Close') : L(lang, 'Ajouter', 'Add')}
          </button>
        </div>

        {manualOpen && (
          <div className="stack">
            <div className="segmented" role="group" aria-label={L(lang, 'Moyen de transport', 'How you travelled')}>
              {(['car', 'walk', 'other'] as const).map((m) => (
                <button key={m} aria-pressed={formMode === m} onClick={() => setFormMode(m)}>
                  {m === 'car' ? L(lang, 'Voiture', 'Car') : m === 'walk' ? L(lang, 'À pied', 'On foot') : L(lang, 'Autre', 'Other')}
                </button>
              ))}
            </div>
            <label className="field">
              {L(lang, 'Où ?', 'Where?')}
              <input type="text" value={formLabel} placeholder={L(lang, 'ex. Courses', 'e.g. Groceries')} onChange={(e) => setFormLabel(e.target.value)} />
            </label>
            <div className="grid2">
              <label className="field">
                {L(lang, 'Quand ?', 'When?')}
                <input type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} />
              </label>
              {formMode === 'car' && (
                <label className="field">
                  {L(lang, 'Distance en km', 'Distance in km')}
                  <input type="number" min={0} step="0.1" value={formKm} onChange={(e) => setFormKm(e.target.value)} />
                </label>
              )}
            </div>
            {formMode === 'car' && (
              <label className="check">
                <input type="checkbox" checked={formRound} onChange={(e) => setFormRound(e.target.checked)} />
                {L(lang, 'Aller et retour', 'There and back')}
              </label>
            )}
            <button className="btn primary" onClick={addManualTrip}>{L(lang, 'Enregistrer', 'Save')}</button>
          </div>
        )}

        {recentTrips.length === 0 ? (
          <p className="muted">
            {isNative()
              ? L(lang, 'Aucun trajet pour l’instant. Ils s’ajoutent quand tu te déplaces.', 'No trips yet. They are added when you travel.')
              : L(lang, 'Aucun trajet pour l’instant.', 'No trips yet.')}
          </p>
        ) : (
          <div className="list">
            {visibleTrips.map((t) => {
              const use = t.mode === 'car' ? tripUse(t.km, profile.car, profile.fuelPrice) : null;
              return (
                <div className="list-row" key={t.id}>
                  <div className="grow">
                    <strong>{placeName(t.destName || t.label || L(lang, 'Trajet', 'Trip'), lang)}{t.leg === 'return' ? L(lang, ', retour', ', way back') : ''}</strong>
                    <p className="small muted">
                      {shortDate(t.at, lang)} · {use ? `${localeNumber(t.km, 0, lang)} km · ${kg(use.co2)} kg` : t.mode === 'walk' ? L(lang, 'à pied, 0 kg', 'on foot, 0 kg') : L(lang, 'non compté', 'not counted')}
                    </p>
                  </div>
                  <button className="icon-btn muted" aria-label={L(lang, 'Supprimer le trajet', 'Delete trip')} onClick={() => deleteTrip(t.id)}>
                    <IconTrash width={18} height={18} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {recentTrips.length > 3 && (
          <button className="btn small ghost" onClick={() => setShowAll(!showAll)}>
            {showAll ? L(lang, 'Voir moins', 'Show less') : L(lang, 'Voir plus', 'Show more')}
          </button>
        )}
      </div>

      {!isNative() && (
        <More card label={L(lang, 'Essayer une alerte', 'Try an alert')}>
          <p>{L(lang, 'Sur Android, l’app voit quand tu pars. Ici, tu peux simuler un départ.', 'On Android, the app sees when you leave. Here, you can simulate it.')}</p>
          <div className="segmented">
            <button aria-pressed={simMode === 'car'} onClick={() => setSimMode('car')}>{L(lang, 'En voiture', 'By car')}</button>
            <button aria-pressed={simMode === 'walk'} onClick={() => setSimMode('walk')}>{L(lang, 'À pied', 'On foot')}</button>
          </div>
          <label className="field">
            {L(lang, 'Quel jour ?', 'Which day?')}
            <select value={simDay} onChange={(e) => setSimDay(e.target.value as 'today' | 'sunday' | 'holiday')}>
              <option value="today">{L(lang, 'Aujourd’hui', 'Today')}</option>
              <option value="sunday">{L(lang, 'Un dimanche', 'A Sunday')}</option>
              <option value="holiday">{L(lang, 'Un jour férié', 'A public holiday')}</option>
            </select>
          </label>
          <button className="btn" onClick={runSimulation}>{L(lang, 'Simuler un départ', 'Simulate leaving')}</button>
          {simResult && <div className="banner" role="status"><div className="banner-body"><span>{simResult}</span></div></div>}
        </More>
      )}
    </div>
  );
}
