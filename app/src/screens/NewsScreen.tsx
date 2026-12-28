import { useState } from 'react';
import type { AppState } from '../state';
import type { Lang } from '../i18n';
import { intlLocale } from '../i18n';
import { L } from '../i18n';
import newsRaw from '../data/news.json';
import { forecastSummary } from '../core/aggregate';
import { periodRange, todayIso } from '../core/periods';
import { formatCo2, money, localeNumber } from '../core/cost';

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  lang: Lang;
}

const NEWS = newsRaw as unknown as {
  source: Record<Lang, string>;
  fetched_at: string;
  status: string;
  note: string;
  items: Array<{ title: string; link: string; date: string; summary: string; source: string; lang: Lang; categories: string[]; topics: string[] }>;
};

const TOPICS = ['climat', 'energie', 'transports', 'nature'] as const;

function topicLabel(t: string, lang: Lang): string {
  if (lang === 'en') {
    if (t === 'climat') return 'Climate';
    if (t === 'energie') return 'Energy';
    if (t === 'transports') return 'Transport';
    if (t === 'nature') return 'Nature';
    return 'Society';
  }
  if (t === 'energie') return 'Énergie';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function newsDate(raw: string, lang: Lang): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat(intlLocale(lang), { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

export default function NewsScreen({ state, setState, lang }: Props) {
  const { profile } = state;
  const [showAll, setShowAll] = useState(false);
  const today = todayIso();
  const month = forecastSummary(profile, state.trips, periodRange('month', today), today);
  const co2 = month.totalWithTips.co2;
  const cost = month.totalWithTips.cost;
  const co2Limit = profile.monthlyCo2LimitKg ?? 200;
  const budget = profile.monthlyBudget ?? 90;
  const overCo2 = co2 > co2Limit;
  const overBudget = cost > budget;

  const articles = NEWS.items.filter((a) => a.lang === lang && a.topics.some((t) => state.newsTopics.includes(t)));

  function toggleTopic(topic: string) {
    setState((prev) => ({
      ...prev,
      newsTopics: prev.newsTopics.includes(topic)
        ? prev.newsTopics.filter((t) => t !== topic)
        : [...prev.newsTopics, topic],
    }));
  }

  const over = overCo2 || overBudget;
  const shown = showAll ? articles : articles.slice(0, 5);

  return (
    <div className="stack-lg">
      {over && (
        <div className="banner bad" role="alert">
          <div className="banner-body">
            <strong>{L(lang, 'Ce mois-ci, tu vas dépasser ta limite', 'You will go over your limit this month')}</strong>
            <span>
              {overCo2 ? L(lang, `${formatCo2(co2, lang)} kg de CO₂ pour ${localeNumber(co2Limit, 0, lang)} kg. `, `${formatCo2(co2, lang)} kg of CO₂ for a ${localeNumber(co2Limit, 0, lang)} kg limit. `) : ''}
              {overBudget ? L(lang, `${money(cost, lang)} de carburant pour ${money(budget, lang)}.`, `${money(cost, lang)} of fuel for a ${money(budget, lang)} limit.`) : ''}
            </span>
          </div>
        </div>
      )}

      <div className="chips" role="group" aria-label={L(lang, 'Sujets', 'Topics')}>
        {TOPICS.map((t) => (
          <button key={t} className="chip" aria-pressed={state.newsTopics.includes(t)} onClick={() => toggleTopic(t)}>
            {topicLabel(t, lang)}
          </button>
        ))}
      </div>

      <div className="card stack">
        {articles.length === 0 ? (
          <p className="muted">{L(lang, 'Choisis un sujet pour voir des articles.', 'Pick a topic to see articles.')}</p>
        ) : (
          <div>
            {shown.map((a) => (
              <a className="news-item" key={a.link} href={a.link} target="_blank" rel="noopener noreferrer">
                <strong>{a.title}</strong>
                <span className="small muted">{a.source} · {newsDate(a.date, lang)}</span>
              </a>
            ))}
          </div>
        )}
        {articles.length > 5 && (
          <button className="btn small ghost" onClick={() => setShowAll(!showAll)}>
            {showAll ? L(lang, 'Voir moins', 'Show less') : L(lang, 'Voir plus', 'Show more')}
          </button>
        )}
        <p className="small muted">{L(lang, 'Articles enregistrés le ', 'Articles saved on ')}{new Date(NEWS.fetched_at).toLocaleDateString(intlLocale(lang))}</p>
      </div>

      <div className="card stack">
        <h2>{L(lang, 'Mes limites du mois', 'My limits this month')}</h2>
        <div className="stack-sm">
          <div className="row between"><span>CO₂</span><span><strong>{formatCo2(co2, lang)}</strong> / {localeNumber(co2Limit, 0, lang)} kg</span></div>
          <div className={`bar ${overCo2 ? 'bad' : ''}`}><span style={{ width: `${Math.min(100, (co2 / Math.max(co2Limit, 1)) * 100)}%` }} /></div>
        </div>
        <div className="stack-sm">
          <div className="row between"><span>{L(lang, 'Carburant', 'Fuel')}</span><span><strong>{money(cost, lang)}</strong> / {money(budget, lang)}</span></div>
          <div className={`bar ${overBudget ? 'bad' : ''}`}><span style={{ width: `${Math.min(100, (cost / Math.max(budget, 1)) * 100)}%` }} /></div>
        </div>
        <p className="small muted">{L(lang, 'Prévu pour le mois entier. Tu peux changer tes limites dans Réglages.', 'Expected for the whole month. You can change your limits in Settings.')}</p>
      </div>
    </div>
  );
}
