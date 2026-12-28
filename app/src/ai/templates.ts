import { predictLevel, type LevelPrediction } from './model';
import type { Lang } from '../i18n';
import { fmtNum } from '../i18n';

export interface Discrepancy {
  phraseFr: string;
  phraseEn: string;
  outside: boolean;
}

/** La fourchette choisit la phrase : en sortir est la seule vraie alerte. */
export function discrepancy(actual: number, pred: LevelPrediction): Discrepancy {
  if (actual < pred.low) {
    return { phraseFr: 'c’est mieux que prévu', phraseEn: 'better than expected', outside: true };
  }
  if (actual > pred.high) {
    return { phraseFr: 'c’est moins bien que prévu', phraseEn: 'worse than expected', outside: true };
  }
  return { phraseFr: 'c’est dans la fourchette prévue', phraseEn: 'within the expected range', outside: false };
}

export function sentenceCountry(params: {
  lang: Lang;
  countryName: string;
  year: number;
  actual: number;
  pred: LevelPrediction;
}): string {
  const { lang, countryName, year, actual, pred } = params;
  const d = discrepancy(actual, pred);
  const act = fmtNum(actual, 2, lang);
  const p = fmtNum(pred.predicted, 2, lang);
  if (lang === 'fr') {
    return `En ${year}, en ${countryName}, un habitant a émis ${act} t de CO₂. Notre modèle prévoyait ${p} t : ${d.phraseFr}.` +
      (d.outside ? ' Le réel sort de la fourchette prévue : c’est le seul signal d’alerte.' : '');
  }
  return `In ${year}, the average person in ${countryName} emitted ${act} t of CO₂. Our model predicted ${p} t: ${d.phraseEn}.` +
    (d.outside ? ' The actual value is outside the predicted range: that is the only alert signal.' : '');
}

export function futureSentence(lang: Lang, countryName: string, featureYear: number, pred: LevelPrediction): string {
  const y = featureYear + 5;
  const p = fmtNum(pred.predicted, 2, lang);
  const lo = fmtNum(pred.low, 2, lang);
  const hi = fmtNum(pred.high, 2, lang);
  if (lang === 'fr') {
    return `Pour ${y}, le modèle prévoit ${p} t par habitant en ${countryName} (fourchette ${lo}–${hi} t).`;
  }
  return `For ${y}, the model predicts ${p} t per person in ${countryName} (range ${lo}–${hi} t).`;
}

export function predictAndExplain(values: Record<string, number>, featureYear: number, which: 'proof' | 'final'): LevelPrediction | null {
  return predictLevel(values, featureYear, which);
}
