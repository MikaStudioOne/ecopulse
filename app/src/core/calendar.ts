import type { CalendarConfig } from './types';

/** Dates ISO YYYY-MM-DD, calculées en UTC à midi pour ignorer les changements d'heure. */
export function parseDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

export function isoDate(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function addDays(iso: string, n: number): string {
  const d = parseDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDate(d);
}

export function weekday(iso: string): number {
  return parseDate(iso).getUTCDay();
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function iterateDates(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export type DayStatus = 'work' | 'remote' | 'off';

export function dayStatus(iso: string, cfg: CalendarConfig): DayStatus {
  const wd = weekday(iso);
  if (!cfg.workdays.includes(wd)) return 'off';
  if (cfg.holidays.includes(iso)) return 'off';
  if (cfg.leaveDates.includes(iso)) return 'off';
  if (cfg.remoteDays.includes(wd)) return 'remote';
  return 'work';
}

/** Jours réellement travaillés (hors télétravail, fériés, congés, week-ends). */
export function workDaysInRange(start: string, end: string, cfg: CalendarConfig): number {
  let n = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (dayStatus(d, cfg) === 'work') n++;
  }
  return n;
}

export function monthRange(year: number, monthIndex: number): { start: string; end: string } {
  const start = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
  const end = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(daysInMonth(year, monthIndex)).padStart(2, '0')}`;
  return { start, end };
}

export function workDaysInMonth(year: number, monthIndex: number, cfg: CalendarConfig): number {
  const { start, end } = monthRange(year, monthIndex);
  return workDaysInRange(start, end, cfg);
}

export function workDaysInYear(year: number, cfg: CalendarConfig): number {
  return workDaysInRange(`${year}-01-01`, `${year}-12-31`, cfg);
}

/** Dimanche de Pâques (algorithme grégorien anonyme). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = mars, 4 = avril
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Jours fériés légaux français (métropole) pour une année. */
export function frenchHolidays(year: number): string[] {
  const easter = easterSunday(year);
  return [
    `${year}-01-01`,
    addDays(easter, 1), // lundi de Pâques
    `${year}-05-01`,
    `${year}-05-08`,
    addDays(easter, 39), // Ascension
    addDays(easter, 50), // lundi de Pentecôte
    `${year}-07-14`,
    `${year}-08-15`,
    `${year}-11-01`,
    `${year}-11-11`,
    `${year}-12-25`,
  ];
}
