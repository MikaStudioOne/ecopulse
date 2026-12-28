export type Lang = 'fr' | 'en';

/** Textes écrits à la main en français et en anglais. */
export function L(lang: Lang, fr: string, en: string): string {
  // Espaces insécables : « ? », « € » ou « kg » ne partent jamais seuls à la ligne.
  const s = lang === 'fr' ? fr.replace(/ ([?!:;»€])/g, '\u00a0$1').replace(/« /g, '«\u00a0') : en;
  return s.replace(/(\d) (?=(?:kg|km|t|L|min)(?![\p{L}\d]))/gu, '$1\u00a0');
}

/** Les données officielles répètent parfois le modèle : « Renault CLIO CLIO (67ch) ». */
export function carName(name: string): string {
  return name.replace(/(^|\s)(\S+)\s\2(?=\s|$)/g, '$1$2');
}

/** Noms de lieux créés par l'app, à traduire même si le profil a été créé dans l'autre langue. */
const DEFAULT_NAMES: Array<[string, string]> = [['Domicile', 'Home'], ['Travail', 'Work'], ['Courses', 'Groceries']];

export function placeName(name: string, lang: Lang): string {
  const pair = DEFAULT_NAMES.find((p) => p.includes(name));
  return pair ? L(lang, pair[0], pair[1]) : name;
}

export function resolveLang(pref: 'fr' | 'en' | 'auto', device?: string): Lang {
  if (pref === 'fr' || pref === 'en') return pref;
  const d = (device ?? (typeof navigator !== 'undefined' ? navigator.language : 'fr')).toLowerCase();
  return d.startsWith('fr') ? 'fr' : 'en';
}

export function fmtNum(n: number, decimals: number, lang: Lang): string {
  const s = n.toFixed(decimals);
  return lang === 'fr' ? s.replace('.', ',') : s;
}

export function fmtInt(n: number, lang: Lang): string {
  return Math.round(n).toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { maximumFractionDigits: 0 });
}

export function intlLocale(lang: Lang): string {
  // Langue traduite par le téléphone (espagnol…) : la page la porte. Sinon, celle de l'écran en cours.
  const page = typeof document === 'undefined' ? '' : document.documentElement.lang;
  return page && page !== 'fr' && page !== 'en' ? page : lang === 'fr' ? 'fr-FR' : 'en-GB';
}
