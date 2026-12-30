import { COMPETITION_TZ } from '../config';

export function nowIso(): string {
  return new Date().toISOString();
}

function partsInTz(date: Date, tz: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

export function dateKeyInTz(date: Date = new Date(), tz = COMPETITION_TZ): string {
  const p = partsInTz(date, tz);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function todayKey(tz = COMPETITION_TZ): string {
  return dateKeyInTz(new Date(), tz);
}

export function addDaysKey(key: string, days: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonthsKey(key: string, months: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, 1, 12));
  return d.toISOString().slice(0, 10);
}

export function monthStartKey(key: string): string {
  return `${key.slice(0, 7)}-01`;
}

/** Convert a local date and time in a time zone to a UTC Date. */
export function zonedDateTimeToUtc(dateKey: string, hour: number, minute: number, tz = COMPETITION_TZ): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  let guess = new Date(Date.UTC(y, m - 1, d, hour, minute, 0, 0));
  for (let i = 0; i < 3; i++) {
    const p = partsInTz(guess, tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const target = Date.UTC(y, m - 1, d, hour, minute, 0, 0);
    const diff = asUtc - target;
    if (diff === 0) break;
    guess = new Date(guess.getTime() - diff);
  }
  return guess;
}

export type PeriodType = 'daily' | 'weekly' | 'monthly' | 'all_time' | 'season';

export interface PeriodInfo {
  periodType: PeriodType;
  key: string;
  startKey: string;
  endKeyExclusive: string;
  startIso: string;
  endIso: string;
  endsAtIso: string;
  label: string;
  anchor: string;
}

function dayOfWeek(dateKey: string): number {
  // 0 = Monday ... 6 = Sunday
  const d = new Date(`${dateKey}T12:00:00Z`);
  return (d.getUTCDay() + 6) % 7;
}

function humanDate(key: string, tz = COMPETITION_TZ): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(`${key}T06:00:00Z`)
  );
}

export function getPeriod(periodType: PeriodType, anchorKey: string, tz = COMPETITION_TZ): PeriodInfo {
  const anchor = anchorKey;
  let startKey = anchor;
  let endKeyExclusive = addDaysKey(anchor, 1);
  let key = anchor;
  let label = humanDate(anchor, tz);

  if (periodType === 'weekly') {
    startKey = addDaysKey(anchor, -dayOfWeek(anchor));
    endKeyExclusive = addDaysKey(startKey, 7);
    key = startKey;
    label = `${humanDate(startKey, tz)} – ${humanDate(addDaysKey(startKey, 6), tz)}`;
  } else if (periodType === 'monthly') {
    startKey = monthStartKey(anchor);
    endKeyExclusive = addMonthsKey(startKey, 1);
    key = startKey.slice(0, 7);
    label = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(
      new Date(`${startKey}T12:00:00Z`)
    );
  } else if (periodType === 'all_time') {
    startKey = '2000-01-01';
    endKeyExclusive = '2999-01-01';
    key = 'all_time';
    label = 'All time';
  } else if (periodType === 'season') {
    const [year, month] = anchor.split('-').map(Number);
    const quarterIndex = Math.floor((month - 1) / 3);
    startKey = `${year}-${String(quarterIndex * 3 + 1).padStart(2, '0')}-01`;
    endKeyExclusive = addMonthsKey(startKey, 3);
    key = `${year}_Q${quarterIndex + 1}`;
    label = `Q${quarterIndex + 1} ${year} (quarterly)`;
  }

  const start = zonedDateTimeToUtc(startKey, 0, 0, tz);
  const end = zonedDateTimeToUtc(endKeyExclusive, 0, 0, tz);
  return {
    periodType,
    key,
    startKey,
    endKeyExclusive,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    endsAtIso: new Date(end.getTime() - 1000).toISOString(),
    label,
    anchor,
  };
}

export function shiftAnchor(periodType: PeriodType, anchorKey: string, delta: number): string {
  if (periodType === 'daily') return addDaysKey(anchorKey, delta);
  if (periodType === 'weekly') return addDaysKey(anchorKey, delta * 7);
  if (periodType === 'monthly') return addMonthsKey(monthStartKey(anchorKey), delta);
  if (periodType === 'season') return addMonthsKey(monthStartKey(anchorKey), delta * 3);
  return anchorKey;
}

export function previousPeriod(period: PeriodInfo): PeriodInfo {
  if (period.periodType === 'all_time') return period;
  const prevAnchor = shiftAnchor(period.periodType, period.startKey, -1);
  return getPeriod(period.periodType, prevAnchor);
}

export function rangeFromPreset(preset: string, customFrom?: string, customTo?: string, today = todayKey()): {
  key: string;
  from: string;
  to: string;
  label: string;
} {
  const to = customTo && /^\d{4}-\d{2}-\d{2}$/.test(customTo) ? customTo : today;
  let from = today;
  let label = 'Today';
  switch (preset) {
    case 'today':
      from = today;
      label = 'Today';
      break;
    case 'week':
      from = getPeriod('weekly', today).startKey;
      label = 'This week';
      break;
    case 'month':
      from = monthStartKey(today);
      label = 'This month';
      break;
    case 'last_month': {
      const prev = addMonthsKey(monthStartKey(today), -1);
      return { key: 'last_month', from: prev, to: addDaysKey(monthStartKey(today), -1), label: 'Last month' };
    }
    case '3m':
      from = addMonthsKey(monthStartKey(today), -2);
      label = 'Last 3 months';
      break;
    case 'year':
      from = `${today.slice(0, 4)}-01-01`;
      label = 'This year';
      break;
    case 'all':
      from = '2000-01-01';
      label = 'All time';
      break;
    case 'custom': {
      const f = customFrom && /^\d{4}-\d{2}-\d{2}$/.test(customFrom) ? customFrom : addDaysKey(today, -30);
      const t = customTo && /^\d{4}-\d{2}-\d{2}$/.test(customTo) ? customTo : today;
      if (f > t) return { key: 'custom', from: t, to: f, label: 'Custom range' };
      return { key: 'custom', from: f, to: t, label: 'Custom range' };
    }
    default:
      from = monthStartKey(today);
      label = 'This month';
  }
  return { key: preset === 'week' ? 'week' : preset, from, to, label };
}

export function daysBetween(fromKey: string, toKey: string): number {
  const a = new Date(`${fromKey}T12:00:00Z`).getTime();
  const b = new Date(`${toKey}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function isIsoPast(iso: string): boolean {
  return new Date(iso).getTime() <= Date.now();
}
