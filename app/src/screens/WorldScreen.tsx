import { useMemo, useState } from 'react';
import type { AppState } from '../state';
import type { Lang } from '../i18n';
import { L, fmtNum, fmtInt, intlLocale } from '../i18n';
import countriesRaw from '../data/countries.json';
import worldRaw from '../data/world_extra.json';
import namesFr from '../data/country_names_fr.json';
import fuelRaw from '../data/fuel_weekly.json';
import metricsRaw from '../data/metrics.json';
import { model, fuelPrediction, predictLevel, type LevelPrediction } from '../ai/model';
import { discrepancy, sentenceCountry, futureSentence } from '../ai/templates';
import { forecastSummary } from '../core/aggregate';
import { todayIso } from '../core/periods';
import { addDays } from '../core/calendar';
import { formatCost, localeNumber } from '../core/cost';
import More from '../components/More';

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  lang: Lang;
}

interface Country {
  name: string;
  code: string;
  co2: Record<string, number>;
  energy: Record<string, number>;
  latestYear: number;
}

const COUNTRIES = (countriesRaw as unknown as { countries: Country[] }).countries;
const WORLD = worldRaw as unknown as { co2: Record<string, number>; energy: Record<string, number> };
const NAMES_FR = namesFr as Record<string, string>;
const FUEL = (fuelRaw as unknown as { weeks: Array<{ week: string; e10: number; gazole: number }> }).weeks;
const METRICS = metricsRaw as unknown as { proof: { test_gain_pct: number; test_coverage: number; val_gain_pct: number; test_mae: number; test_persistence_mae: number; test_range?: number[] }; chosen_hidden: number; baselines: { same_change_everywhere_pct: number; same_change_test_gain_pct: number } };

function bestYearValue(values: Record<string, number>, maxYear: number): { year: number; value: number } | null {
  for (let y = maxYear; y >= 1990; y--) {
    const v = values[String(y)];
    if (v != null && Number.isFinite(v)) return { year: y, value: v };
  }
  return null;
}

export default function WorldScreen({ state, setState, lang }: Props) {
  const { profile } = state;
  const today = todayIso();
  const [countryName, setCountryName] = useState(profile.countryName && COUNTRIES.some((c) => c.name === profile.countryName) ? profile.countryName : 'France');
  const country = COUNTRIES.find((c) => c.name === countryName) ?? COUNTRIES.find((c) => c.name === 'France') ?? COUNTRIES[0];

  function pickCountry(name: string) {
    setCountryName(name);
    const c = COUNTRIES.find((x) => x.name === name);
    if (!c) return;
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, countryName: c.name, countryCode: c.code },
    }));
  }

  const latest = country.latestYear;
  const current = country.co2[String(latest)];
  const energy = bestYearValue(country.energy, latest);
  const worldCo2 = WORLD.co2[String(latest)] ?? WORLD.co2[String(latest - 1)];
  const worldEnergy = WORLD.energy[String(energy?.year ?? latest)] ?? 0;

  const proof = useMemo(() => predictLevel(country.co2, latest - 5, 'proof'), [country, latest]);
  const final = useMemo(() => predictLevel(country.co2, latest, 'final'), [country, latest]);
  const proofActual = country.co2[String(latest)];

  const annual = useMemo(() => forecastSummary(profile, state.trips, { kind: 'year', start: today, end: addDays(today, 364) }, today), [profile, state.trips, today]);
  const userCo2T = annual.totalWithTips.co2 / 1000;

  const barMax = Math.max(current ?? 0, worldCo2 ?? 0, userCo2T, 0.01);

  const fuelKey: 'e10' | 'gazole' = profile.car.fuel === 'diesel' ? 'gazole' : 'e10';
  const fuelSeries = useMemo(() => FUEL.map((w) => w[fuelKey]), [fuelKey]);
  const fuelLast7 = fuelSeries.slice(-7);
  const fuelPred = profile.car.fuel === 'electric' ? null : fuelPrediction(fuelKey, fuelLast7);
  const fuelModel = model.fuel[fuelKey];
  const lastWeek = FUEL[FUEL.length - 1];
  const weekLabel = (iso: string) => new Date(iso).toLocaleDateString(intlLocale(lang), {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
  const fuelName = fuelKey === 'e10' ? 'SP95-E10' : L(lang, 'gazole', 'diesel');

  const chart = useMemo(() => {
    const pts: Array<{ y: number; v: number }> = [];
    for (let y = 1990; y <= latest; y++) {
      const v = country.co2[String(y)];
      if (v != null) pts.push({ y, v });
    }
    const predYear = latest + 5;
    const maxVal = Math.max(...pts.map((p) => p.v), final?.high ?? 0, 1) * 1.08;
    const minYear = pts[0]?.y ?? 1990;
    const maxYear = predYear;
    const W = 340, H = 180, mL = 34, mR = 12, mT = 10, mB = 22;
    const x = (year: number) => mL + ((year - minYear) / (maxYear - minYear)) * (W - mL - mR);
    const y = (val: number) => mT + (1 - val / maxVal) * (H - mT - mB);
    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.y).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
    const ticks = [0, maxVal / 2, maxVal];
    const lastPt = pts[pts.length - 1];
    return { pts, linePath, x, y, maxVal, ticks, W, H, mL, mR, mT, mB, minYear, maxYear, predYear, lastPt };
  }, [country, latest, final]);

  const label = (name: string) => (lang === 'fr' ? NAMES_FR[name] ?? name : name);
  const place = label(country.name);
  const t1 = (n: number) => localeNumber(n, 1, lang);
  const options = useMemo(
    () => COUNTRIES.map((c) => ({ name: c.name, text: label(c.name) })).sort((a, b) => a.text.localeCompare(b.text, lang)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang],
  );
  const bars = [
    { key: 'you', text: L(lang, 'Toi, en voiture', 'You, by car'), value: userCo2T },
    { key: 'country', text: L(lang, `Une personne, ${place}`, `One person, ${place}`), value: current ?? 0 },
    { key: 'world', text: L(lang, 'Une personne, monde', 'One person, world'), value: worldCo2 ?? 0 },
  ];
  const cents = Math.abs(fuelPred?.changeCents ?? 0);
  const fuelMove = cents < 0.05
    ? L(lang, 'le même prix', 'the same price')
    : `${(fuelPred?.changeCents ?? 0) > 0 ? '+' : '−'}${localeNumber(cents, 1, lang)} ${L(lang, 'centime', 'cents')}`;
  const fuelTrend = !fuelPred || Math.abs(fuelPred.changeCents) < fuelPred.maeCents / 2
    ? L(lang, 'Prix stable', 'Stable price')
    : fuelPred.direction === 'up' ? L(lang, 'Plutôt en hausse', 'Probably going up') : L(lang, 'Plutôt en baisse', 'Probably going down');

  return (
    <div className="stack-lg">
      <label className="field">
        {L(lang, 'Pays', 'Country')}
        <select value={country.name} onChange={(e) => pickCountry(e.target.value)}>
          {options.map((c) => <option key={c.name} value={c.name}>{c.text}</option>)}
        </select>
      </label>

      <div className="card stack">
        <h2>{L(lang, 'Toi et les autres', 'You and others')}</h2>
        <p className="muted">{L(lang, 'Tonnes de CO₂ en un an', 'Tonnes of CO₂ in a year')}</p>
        {bars.map((b) => (
          <div key={b.key} className="stack-sm">
            <div className="row between"><span>{b.text}</span><strong>{t1(b.value)} t</strong></div>
            <div className="bar"><span style={{ width: `${Math.min(100, (b.value / barMax) * 100)}%` }} /></div>
          </div>
        ))}
        <More label={L(lang, 'Détails', 'Details')}>
          <p>{L(lang, 'Ta barre compte seulement la voiture. Les deux autres comptent tout : logement, usines, transports.',
            'Your bar only counts your car. The other two count everything: homes, factories, transport.')}</p>
          <div>
            <div className="kv"><span className="k">{L(lang, `Énergie par personne, ${place}`, `Energy per person, ${place}`)}</span><span className="v">{energy ? fmtInt(energy.value, lang) : '—'} kWh</span></div>
            <div className="kv"><span className="k">{L(lang, 'Énergie par personne, monde', 'Energy per person, world')}</span><span className="v">{fmtInt(worldEnergy, lang)} kWh</span></div>
          </div>
          <p className="small">{L(lang, `Source : Our World in Data, ${latest}.`, `Source: Our World in Data, ${latest}.`)}</p>
        </More>
      </div>

      {final && (
        <div className="card stack">
          <h2>{L(lang, `${place} en ${latest + 5}`, `${place} in ${latest + 5}`)}</h2>
          <div>
            <span className="big-value">{t1(final.predicted)} t</span>{' '}
            <span className="big-unit">{L(lang, 'par personne', 'per person')}</span>
            <p className="muted">{L(lang, `Aujourd’hui : ${t1(current ?? 0)} t. C’est une prévision de l’IA, sans doute entre ${t1(final.low)} et ${t1(final.high)} t.`,
              `Today: ${t1(current ?? 0)} t. This is an AI forecast, probably between ${t1(final.low)} and ${t1(final.high)} t.`)}</p>
          </div>
          <svg className="chart" viewBox={`0 0 ${chart.W} ${chart.H}`} role="img" aria-label={L(lang, `CO₂ par personne, ${place}, de ${chart.minYear} à ${latest + 5}`, `CO₂ per person, ${place}, from ${chart.minYear} to ${latest + 5}`)}>
            {chart.ticks.map((t, i) => (
              <g key={i}>
                <line className="grid" x1={chart.mL} x2={chart.W - chart.mR} y1={chart.y(t)} y2={chart.y(t)} />
                <text x={chart.mL - 6} y={chart.y(t) + 4} textAnchor="end">{fmtNum(t, 0, lang)}</text>
              </g>
            ))}
            <path className="line" d={chart.linePath} />
            {chart.lastPt && (
              <>
                <rect className="band" x={chart.x(chart.predYear) - 5} y={chart.y(final.high)} width={10} height={Math.max(1, chart.y(final.low) - chart.y(final.high))} />
                <line className="pred" x1={chart.x(chart.lastPt.y)} y1={chart.y(chart.lastPt.v)} x2={chart.x(chart.predYear)} y2={chart.y(final.predicted)} />
                <circle className="dot" cx={chart.x(chart.predYear)} cy={chart.y(final.predicted)} r={3.5} />
              </>
            )}
            <text x={chart.mL} y={chart.H - 5}>{chart.minYear}</text>
            <text x={chart.W - chart.mR} y={chart.H - 5} textAnchor="end">{chart.predYear}</text>
          </svg>
          <More label={L(lang, 'Peut-on s’y fier ?', 'Can I trust it?')}>
            {proof && proofActual != null && (
              <p>{sentenceCountry({ lang, countryName: place, year: latest, actual: proofActual, pred: proof })}</p>
            )}
            <p>{L(lang, `Pas les yeux fermés. L’IA fait ${fmtNum(-METRICS.proof.test_gain_pct, 1, lang)} % d’erreur en moins que « rien ne change ». Mais une règle toute simple (${fmtNum(METRICS.baselines.same_change_everywhere_pct, 1, lang)} % pour tous les pays) fait déjà ${fmtNum(-METRICS.baselines.same_change_test_gain_pct, 1, lang)} % de moins.`,
              `Not blindly. The AI makes ${fmtNum(-METRICS.proof.test_gain_pct, 1, lang)}% less error than “nothing changes”. But a very simple rule (${fmtNum(METRICS.baselines.same_change_everywhere_pct, 1, lang)}% for every country) already makes ${fmtNum(-METRICS.baselines.same_change_test_gain_pct, 1, lang)}% less.`)}</p>
            <p>{L(lang, 'Elle regarde seulement le passé. Elle ne connaît ni les lois, ni les crises, ni les guerres.', 'It only looks at the past. It knows nothing about laws, crises or wars.')}</p>
          </More>
        </div>
      )}

      {fuelPred && (
        <div className="card stack">
          <h2>{L(lang, 'Prévision carburant en France', 'Fuel forecast in France')}</h2>
          <div>
            <p>{L(lang, `Semaine du ${weekLabel(addDays(lastWeek.week, 7))}`, `Week of ${weekLabel(addDays(lastWeek.week, 7))}`)}</p>
            <strong>{fuelTrend}</strong>
            <p className="muted">{L(lang, `${fuelName} : ${localeNumber(lastWeek[fuelKey], 2, lang)} €/L en moyenne la semaine du ${weekLabel(lastWeek.week)}`, `${fuelName}: €${localeNumber(lastWeek[fuelKey], 2, lang)}/L on average in the week of ${weekLabel(lastWeek.week)}`)}</p>
          </div>
          <More label={L(lang, 'Détails', 'Details')}>
            <p>{L(lang, `L’IA prévoit ${fuelMove}. Elle se trompe de ${localeNumber(fuelPred.maeCents, 1, lang)} centimes en moyenne, contre ${localeNumber(fuelModel.persistence_mae_cents, 1, lang)} si on dit « rien ne change ».`,
              `The AI expects ${fuelMove}. It is off by ${localeNumber(fuelPred.maeCents, 1, lang)} cents on average, against ${localeNumber(fuelModel.persistence_mae_cents, 1, lang)} when you say “nothing changes”.`)}</p>
            <p className="small">{L(lang, 'Source : prix moyens quotidiens, data.gouv.fr.', 'Source: daily average prices, data.gouv.fr.')}</p>
          </More>
        </div>
      )}
    </div>
  );
}
