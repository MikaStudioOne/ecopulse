import { useMemo } from 'react';
import type { AppState } from '../state';
import { forecastNextDays, tripMetrics } from '../ai/tripModel';
import { historyOptions } from '../core/aggregate';
import { formatCo2, localeNumber, money } from '../core/cost';
import { tipFactor } from '../core/tips';
import { tripUse } from '../core/trip';
import { intlLocale, L, type Lang } from '../i18n';
import More from './More';

interface Props {
  state: AppState;
  lang: Lang;
  today: string;
}

/** Prévision IA des 7 prochains jours, avec le jour où agir. */
export default function NextDaysCard({ state, lang, today }: Props) {
  const { profile, trips } = state;
  const week = useMemo(
    () => forecastNextDays(profile.regularTrips, trips, profile.calendar, today, historyOptions(profile)),
    [profile, trips, today],
  );
  const dayName = (iso: string, style: 'short' | 'long') =>
    new Intl.DateTimeFormat(intlLocale(lang), { weekday: style, timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
  const pct = (p: number) => `${Math.round(p * 100)}${lang === 'fr' ? ' ' : ''}%`;

  const days = Math.round(week.expectedDays);
  const target = week.days.slice(1).filter((d) => d.p >= 0.5).sort((a, b) => b.expectedKm - a.expectedKm)[0];
  const targetDay = target ? dayName(target.date, 'long') : '';
  const use = tripUse(target?.km ?? 0, profile.car, profile.fuelPrice);
  const factor = tipFactor(profile.triedTips);
  const saved = (share: number) => (profile.car.fuel === 'electric'
    ? money(use.cost * factor * share, lang)
    : L(lang, `${formatCo2(use.co2 * factor * share, lang)} kg de CO₂ et ${money(use.cost * factor * share, lang)}`,
      `${formatCo2(use.co2 * factor * share, lang)} kg of CO₂ and ${money(use.cost * factor * share, lang)}`));

  return (
    <div className="card stack">
      <h2>{L(lang, 'Tes 7 prochains jours', 'Your next 7 days')}</h2>
      <p>
        {days === 0
          ? L(lang, 'Tu ne prendras sans doute pas la voiture.', 'You will probably not take the car.')
          : L(lang, `Tu prendras sans doute la voiture ${days} jour${days > 1 ? 's' : ''}.`, `You will probably take the car on ${days} day${days > 1 ? 's' : ''}.`)}
      </p>
      <ol className="week-bars" aria-label={L(lang, 'Chance de prendre la voiture, jour par jour', 'Chance that you take the car, day by day')}>
        {week.days.map((d) => (
          <li key={d.date} className={d === target ? 'target' : undefined}>
            <span className="tiny">{d.done ? L(lang, 'fait', 'done') : pct(d.p)}</span>
            <span className="week-track" aria-hidden="true"><span style={{ height: `${Math.max(3, d.p * 100)}%` }} /></span>
            <span className="small">{dayName(d.date, 'short')}</span>
          </li>
        ))}
      </ol>
      {target && (
        <div className="act">
          <strong>{L(lang, `Laisse la voiture ${targetDay}.`, `Leave the car on ${targetDay}.`)}</strong>
          <span>{L(lang, `Tu économises ${saved(1)}.`, `You save ${saved(1)}.`)}</span>
        </div>
      )}
      <More label={L(lang, 'Comment l’app le sait ?', 'How does it know?')}>
        <p>
          {L(lang, 'Les pourcentages sont la chance que tu prennes la voiture. L’IA part de ta semaine habituelle, puis apprend de tes trajets, sur ton appareil.',
            'The percentages are the chance that you take the car. The AI starts from your usual week, then learns from your trips, on your device.')}
        </p>
        <p>
          {L(lang, `Elle se trompe : sur ${tripMetrics.testCars} conducteurs qu’elle ne connaissait pas, de ${localeNumber(tripMetrics.weeklyMae, 1, lang)} jour par semaine en moyenne.`,
            `It makes mistakes: on ${tripMetrics.testCars} drivers it did not know, it was off by ${localeNumber(tripMetrics.weeklyMae, 1, lang)} days a week on average.`)}
          {week.check
            ? L(lang, ` ${profile.demo ? 'Dans cet exemple' : 'Pour toi'}, elle a vu juste ${week.check.right} jours sur les ${week.check.total} derniers.`,
              ` ${profile.demo ? 'In this example' : 'For you'}, it was right on ${week.check.right} of the last ${week.check.total} days.`)
            : ''}
        </p>
        {target && (
          <p>{L(lang, `Si tu ne peux pas laisser la voiture ${targetDay}, partage-la avec une personne : ${saved(0.5)} en moins.`,
            `If you cannot leave the car on ${targetDay}, share it with one person and save ${saved(0.5)}.`)}</p>
        )}
      </More>
    </div>
  );
}
