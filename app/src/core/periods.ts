import { addDays, isoDate, monthRange, parseDate } from './calendar';

export type PeriodKind = 'day' | 'week' | 'month' | 'year';

export interface Period {
  kind: PeriodKind;
  start: string;
  end: string;
}

export function todayIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function periodRange(kind: PeriodKind, today: string): Period {
  const d = parseDate(today);
  if (kind === 'day') return { kind, start: today, end: today };
  if (kind === 'week') {
    const wd = d.getUTCDay(); // 0 dim
    const offset = wd === 0 ? -6 : 1 - wd;
    const start = addDays(today, offset);
    return { kind, start, end: addDays(start, 6) };
  }
  if (kind === 'month') {
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const r = monthRange(y, m);
    return { kind, start: r.start, end: r.end };
  }
  const y = d.getUTCFullYear();
  return { kind, start: `${y}-01-01`, end: `${y}-12-31` };
}

export function shiftPeriod(kind: PeriodKind, start: string, delta: number): Period {
  const d = parseDate(start);
  if (kind === 'day') {
    const s = addDays(start, delta);
    return { kind, start: s, end: s };
  }
  if (kind === 'week') {
    const s = addDays(start, delta * 7);
    return { kind, start: s, end: addDays(s, 6) };
  }
  if (kind === 'month') {
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + delta;
    const ny = y + Math.floor(m / 12);
    const nm = ((m % 12) + 12) % 12;
    const r = monthRange(ny, nm);
    return { kind, start: r.start, end: r.end };
  }
  const y = d.getUTCFullYear() + delta;
  return { kind, start: `${y}-01-01`, end: `${y}-12-31` };
}
