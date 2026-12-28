import { useEffect, useMemo, useState } from 'react';
import type { AppState } from '../state';
import type { Lang } from '../i18n';
import { intlLocale } from '../i18n';
import { L, fmtNum } from '../i18n';
import { fetchSpecies, type SpeciesData } from '../services/species';
import rliRaw from '../data/rli.json';
import More from '../components/More';
import namesFr from '../data/country_names_fr.json';

const RLI = (rliRaw as unknown as { countries: Record<string, Record<string, number>> }).countries;

interface Props {
  state: AppState;
  lang: Lang;
}

const LEVEL: Record<string, { fr: string; en: string }> = {
  CR: { fr: 'Très menacé', en: 'Critical' },
  EN: { fr: 'En danger', en: 'Endangered' },
  VU: { fr: 'Fragile', en: 'Vulnerable' },
};

export default function NatureScreen({ state, lang }: Props) {
  const home = state.profile.home;
  const [data, setData] = useState<SpeciesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);

  function load() {
    setLoading(true);
    setError('');
    fetchSpecies(home.lat, home.lon)
      .then((d) => { setData(d); setLoading(false); })
      .catch(() => { setError(L(lang, 'Impossible de charger les espèces.', 'Could not load species.')); setLoading(false); });
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home.lat, home.lon]);

  const rli = useMemo(() => {
    const series = RLI[state.profile.countryName ?? ''];
    if (!series) return null;
    const years = Object.keys(series).map(Number).sort((a, b) => b - a);
    if (!years.length) return null;
    return { year: years[0], value: series[String(years[0])] };
  }, [state.profile.countryName]);

  const shown = data ? (showAll ? data.species : data.species.slice(0, 5)) : [];
  const saved = !loading && data?.source === 'backup';
  const country = state.profile.countryName ?? 'France';
  const place = lang === 'fr' ? (namesFr as Record<string, string>)[country] ?? country : country;

  return (
    <div className="stack-lg">
      <div className="card stack">
        <h2>{saved ? L(lang, 'Observations sauvegardées d’animaux menacés', 'Saved sightings of threatened animals')
          : L(lang, 'Animaux menacés près de chez toi', 'Threatened animals near you')}</h2>
        {loading && <p className="muted">{L(lang, 'Recherche des animaux…', 'Looking for animals…')}</p>}
        {error && <p className="error">{error}</p>}
        {!loading && data && (
          <>
            {saved && <p className="muted">{L(lang, `Pas d’observations locales disponibles. Exemple sauvegardé : ${data.place}.`,
              `No local sightings available. Saved example: ${data.place}.`)}</p>}
            <div className="list">
              {shown.map((s) => (
                <div className="list-row" key={s.species}>
                  <strong className="grow">{s.names?.[lang] ?? <i>{s.species}</i>}</strong>
                  <span className={`level ${s.category}`}>{LEVEL[s.category] ? L(lang, LEVEL[s.category].fr, LEVEL[s.category].en) : s.category}</span>
                </div>
              ))}
            </div>
            {data.species.length > 5 && (
              <button className="btn small ghost" onClick={() => setShowAll(!showAll)}>
                {showAll ? L(lang, 'Voir moins', 'Show less') : L(lang, `Voir les ${data.species.length}`, `Show all ${data.species.length}`)}
              </button>
            )}
            <More label={L(lang, 'Détails', 'Details')}>
              {!saved && <p>{L(lang, 'Vus par des observateurs à moins de 50 km environ. Quelques-uns ont été relâchés par l’homme et ne sont pas d’ici.',
                'Seen by observers within about 50 km. A few were released by people and are not from here.')}</p>}
              <div>
                {data.species.map((s) => (
                  <div className="kv" key={s.species}><span className="k"><i>{s.species}</i></span><span className="v">{s.year ? L(lang, `vu en ${s.year}`, `seen in ${s.year}`) : ''}</span></div>
                ))}
              </div>
              <p className="small">
                {L(lang, 'Source : GBIF et Liste rouge de l’UICN, ', 'Source: GBIF and the IUCN Red List, ')}{new Date(data.fetchedAt).toLocaleDateString(intlLocale(lang))}.
              </p>
              <button className="btn small" onClick={load}>{L(lang, 'Actualiser', 'Refresh')}</button>
            </More>
          </>
        )}
      </div>

      {rli && (
        <div className="card stack">
          <h2>{L(lang, `La nature, ${place}`, `Nature in ${place}`)}</h2>
          <div>
            <span className="big-value">{fmtNum(rli.value * 100, 0, lang)}</span>{' '}
            <span className="big-unit">{L(lang, 'sur 100', 'out of 100')}</span>
          </div>
          <div className="bar"><span style={{ width: `${Math.min(100, Math.max(0, rli.value * 100))}%` }} /></div>
          <p className="muted">{L(lang, '100 : aucune espèce en danger. 0 : toutes disparues.', '100: no species in danger. 0: all of them gone.')}</p>
          <p className="small muted">{L(lang, `Indice Liste rouge, ${rli.year}`, `Red List Index, ${rli.year}`)}</p>
        </div>
      )}
    </div>
  );
}
