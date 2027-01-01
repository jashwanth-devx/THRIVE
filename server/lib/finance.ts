import crypto from 'node:crypto';
import { all, get, run, getSettings } from '../db';
import { HttpError } from './http';
import { logAudit, createNotification, findProfileById } from './auth';
import { awardAchievementByCode } from './achievements';
import {
  COMPETITION_TZ,
} from '../config';
import {
  addDaysKey,
  addMonthsKey,
  dateKeyInTz,
  daysBetween,
  getPeriod,
  monthStartKey,
  nowIso,
  previousPeriod,
  shiftAnchor,
  todayKey,
  zonedDateTimeToUtc,
  type PeriodInfo,
  type PeriodType,
} from './time';
import { LEADERBOARD_METRICS, METRIC_HINTS, type LeaderboardMetric } from '../../src/shared/validation';
import type { AnalyticsPayload, LeaderboardRow, SeriesPoint } from '../../src/shared/types';

export function getBaseCurrency(): 'INR' | 'USD' {
  return getSettings().baseCurrency;
}

export function round2(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function formatMoneyServer(amount: number, currency: string, compact = false): string {
  const cur = currency === 'USD' ? 'USD' : 'INR';
  try {
    return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: cur,
      maximumFractionDigits: compact ? 0 : 2,
      minimumFractionDigits: 0,
      notation: compact ? 'compact' : 'standard',
    }).format(amount);
  } catch {
    return `${cur} ${amount.toFixed(2)}`;
  }
}

interface RateRow {
  rate: number;
  rateDate: string;
  source: string;
}

const FALLBACK_USD_INR = 88.5;

function rateFromDb(base: string, quote: string): RateRow | null {
  const row = get<{ rate: number; rate_date: string; source: string }>(
    'SELECT rate, rate_date, source FROM exchange_rates WHERE base = ? AND quote = ? ORDER BY rate_date DESC, fetched_at DESC LIMIT 1',
    base,
    quote
  );
  return row ? { rate: row.rate, rateDate: row.rate_date, source: row.source } : null;
}

function saveRate(base: string, quote: string, rate: number, rateDate: string, source: string): void {
  run(
    `INSERT INTO exchange_rates (id, base, quote, rate, rate_date, source, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(base, quote, rate_date) DO UPDATE SET rate = excluded.rate, source = excluded.source, fetched_at = excluded.fetched_at`,
    crypto.randomUUID(),
    base,
    quote,
    rate,
    rateDate,
    source,
    nowIso()
  );
}

let lastFetchAttempt = 0;

async function refreshRatesFromApi(): Promise<boolean> {
  if (Date.now() - lastFetchAttempt < 10 * 60 * 1000) return false;
  lastFetchAttempt = Date.now();
  try {
    const response = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(4500),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { rates?: Record<string, number> };
    const inr = data.rates?.INR;
    if (!inr || !Number.isFinite(inr) || inr <= 0) return false;
    const today = todayKey();
    saveRate('USD', 'INR', inr, today, 'open.er-api.com');
    saveRate('INR', 'USD', round6(1 / inr), today, 'open.er-api.com');
    return true;
  } catch {
    return false;
  }
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** Get the stored rate. Fetches a free daily rate if the cache is missing or stale. */
export async function getExchangeRate(from: string, quote: string): Promise<RateRow> {
  if (from === quote) return { rate: 1, rateDate: todayKey(), source: 'identity' };
  const pair = `${from}_${quote}`;
  let row = rateFromDb(from, quote);
  const stale = !row || daysBetween(row.rateDate, todayKey()) > 1;
  if (stale) {
    const refreshed = await refreshRatesFromApi();
    if (refreshed) row = rateFromDb(from, quote);
  }
  if (row) return row;

  // Free manual fallback so the app still works offline or when the rate API is down.
  const today = todayKey();
  const usdInr = from === 'USD' && quote === 'INR' ? FALLBACK_USD_INR : from === 'INR' && quote === 'USD' ? 1 / FALLBACK_USD_INR : 1;
  saveRate(from, quote, round6(usdInr), today, 'fallback');
  return { rate: usdInr, rateDate: today, source: 'fallback' };
}

export interface MoneyFields {
  rateToBase: number;
  rateDate: string;
  convertedAmount: number;
  baseCurrency: string;
}

export async function convertToBase(amount: number, currency: string, baseCurrency = getBaseCurrency()): Promise<MoneyFields> {
  if (currency === baseCurrency) {
    return {
      rateToBase: 1,
      rateDate: todayKey(),
      convertedAmount: round2(amount),
      baseCurrency,
    };
  }
  const rate = await getExchangeRate(currency, baseCurrency);
  return {
    rateToBase: rate.rate,
    rateDate: rate.rateDate,
    convertedAmount: round2(amount * rate.rate),
    baseCurrency,
  };
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

interface TxAnalyticsRow {
  id: string;
  type: 'income' | 'expense' | 'reversal';
  reversal_of_type: 'income' | 'expense' | null;
  amount: number;
  currency: string;
  original_amount: number;
  original_date: string;
  source: string | null;
  category: string | null;
  project_id: string | null;
  status: string;
  converted_amount: number;
  customer_name: string | null;
}

export interface RangeInfo {
  key: string;
  from: string;
  to: string;
  label: string;
}

function emptyPoint(key: string, label: string): SeriesPoint {
  return { date: key, label, revenue: 0, expenses: 0, profit: 0 };
}

function dayLabel(key: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(`${key}T12:00:00Z`));
}

function monthLabel(key: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'short', year: '2-digit' }).format(new Date(`${key}T12:00:00Z`));
}

function capMonthlyStart(fromKey: string, toKey: string): string {
  const maxMonths = 24;
  const earliest = addMonthsKey(monthStartKey(toKey), -(maxMonths - 1));
  const fromMonth = monthStartKey(fromKey);
  return fromMonth < earliest ? earliest : fromMonth;
}

function signAmount(tx: { type: string; converted_amount: number }): number {
  if (tx.type === 'income') return tx.converted_amount;
  if (tx.type === 'reversal') return -tx.converted_amount;
  return 0;
}

export function getAnalytics(memberId: string, projectId: string | null, range: RangeInfo): AnalyticsPayload {
  const baseCurrency = getBaseCurrency();
  const projectClause = projectId ? ' AND project_id = ?' : '';
  const txRows = all<TxAnalyticsRow>(
    `SELECT id, type, reversal_of_type, amount, currency, original_amount, original_date, source, category, project_id, status, converted_amount, customer_name
     FROM transactions WHERE member_id = ? AND original_date >= ? AND original_date <= ?${projectClause}`,
    memberId,
    range.from,
    range.to,
    ...(projectId ? [projectId] : [])
  );

  let verifiedRevenue = 0;
  let verifiedExpenses = 0;
  let pending = 0;
  let draft = 0;
  let rejected = 0;
  let reversed = 0;
  let pendingExpenses = 0;
  const sourceMap = new Map<string, number>();
  const categoryMap = new Map<string, number>();
  const currencyMap = new Map<string, { originalTotal: number; convertedTotal: number; count: number }>();
  const projectTotals = new Map<string, { revenue: number; expenses: number }>();

  for (const t of txRows) {
    const conv = t.converted_amount;
    if (t.status === 'Verified' && t.type === 'income') {
      verifiedRevenue += conv;
      sourceMap.set(t.source || 'Other', (sourceMap.get(t.source || 'Other') || 0) + conv);
      const c = currencyMap.get(t.currency) || { originalTotal: 0, convertedTotal: 0, count: 0 };
      c.originalTotal += t.original_amount;
      c.convertedTotal += conv;
      c.count += 1;
      currencyMap.set(t.currency, c);
      if (t.project_id) {
        const p = projectTotals.get(t.project_id) || { revenue: 0, expenses: 0 };
        p.revenue += conv;
        projectTotals.set(t.project_id, p);
      }
    } else if (t.status === 'Verified' && t.type === 'expense') {
      verifiedExpenses += conv;
      categoryMap.set(t.category || 'Other', (categoryMap.get(t.category || 'Other') || 0) + conv);
      if (t.project_id) {
        const p = projectTotals.get(t.project_id) || { revenue: 0, expenses: 0 };
        p.expenses += conv;
        projectTotals.set(t.project_id, p);
      }
    } else if (t.type === 'reversal') {
      // A reversal row is an audit record. Its original transaction is marked Reversed and
      // therefore already excluded from verified totals; count it only in the reversed bucket.
      reversed += conv;
    } else if (t.type === 'income') {
      if (t.status === 'Draft') draft += conv;
      else if (t.status === 'Pending' || t.status === 'Under Review') pending += conv;
      else if (t.status === 'Rejected' || t.status === 'Disputed') rejected += conv;
    } else if (t.type === 'expense') {
      if (['Pending', 'Under Review', 'Draft', 'Disputed'].includes(t.status)) pendingExpenses += conv;
    }
  }

  const verifiedProfit = verifiedRevenue - verifiedExpenses;

  // Activity rows in range
  const activityRows = all<{ activity_date: string; duration_minutes: number }>(
    `SELECT activity_date, duration_minutes FROM activities WHERE member_id = ? AND activity_date >= ? AND activity_date <= ?${projectClause}`,
    memberId,
    range.from,
    range.to,
    ...(projectId ? [projectId] : [])
  );
  const workMinutes = activityRows.reduce((sum, a) => sum + a.duration_minutes, 0);
  const activeDates = new Set(activityRows.map((a) => a.activity_date));

  const rangeDays = daysBetween(range.from, range.to) + 1;
  const dailySeries = rangeDays <= 180 && range.from !== '2000-01-01';

  // Revenue/expense/profit series
  const seriesMap = new Map<string, SeriesPoint>();
  const seriesKeys: string[] = [];
  if (dailySeries) {
    for (let i = 0; i < rangeDays; i++) {
      const key = addDaysKey(range.from, i);
      seriesKeys.push(key);
      seriesMap.set(key, emptyPoint(key, dayLabel(key)));
    }
  } else {
    const startMonth = capMonthlyStart(range.from, range.to);
    let cursor = startMonth;
    const endMonth = monthStartKey(range.to);
    let guard = 0;
    while (cursor <= endMonth && guard < 36) {
      seriesKeys.push(cursor);
      seriesMap.set(cursor, emptyPoint(cursor, monthLabel(cursor)));
      cursor = addMonthsKey(cursor, 1);
      guard++;
    }
  }
  const bucketKey = (dateKey: string) => (dailySeries ? dateKey : `${dateKey.slice(0, 7)}-01`);
  const addToSeries = (key: string, field: 'revenue' | 'expenses', amount: number) => {
    const point = seriesMap.get(key);
    if (point) point[field] += amount;
  };
  let firstTxDate: string | null = null;
  for (const t of txRows) {
    if (t.status !== 'Verified' || t.type === 'reversal') continue;
    if (!firstTxDate || t.original_date < firstTxDate) firstTxDate = t.original_date;
    const key = bucketKey(t.original_date);
    if (t.type === 'income') addToSeries(key, 'revenue', t.converted_amount);
    else if (t.type === 'expense') addToSeries(key, 'expenses', t.converted_amount);
  }
  const series = seriesKeys.map((k) => {
    const p = seriesMap.get(k)!;
    return {
      date: p.date,
      label: p.label,
      revenue: round2(p.revenue),
      expenses: round2(p.expenses),
      profit: round2(p.revenue - p.expenses),
    };
  });

  // Monthly performance series for the selected range (max 24 months)
  const monthlyMap = new Map<string, SeriesPoint>();
  const monthlyKeys: string[] = [];
  {
    let cursor = capMonthlyStart(range.from, range.to);
    const endMonth = monthStartKey(range.to);
    let guard = 0;
    while (cursor <= endMonth && guard < 36) {
      monthlyKeys.push(cursor);
      monthlyMap.set(cursor, emptyPoint(cursor, monthLabel(cursor)));
      cursor = addMonthsKey(cursor, 1);
      guard++;
    }
    for (const t of txRows) {
      if (t.status !== 'Verified' || t.type === 'reversal') continue;
      const key = `${t.original_date.slice(0, 7)}-01`;
      const point = monthlyMap.get(key);
      if (!point) continue;
      if (t.type === 'income') point.revenue += t.converted_amount;
      else if (t.type === 'expense') point.expenses += t.converted_amount;
    }
  }
  const monthly = monthlyKeys.map((k) => {
    const p = monthlyMap.get(k)!;
    return {
      date: p.date,
      label: p.label,
      revenue: round2(p.revenue),
      expenses: round2(p.expenses),
      profit: round2(p.revenue - p.expenses),
    };
  });

  // Activity series (daily when short range, otherwise monthly)
  const activityMap = new Map<string, { hours: number; entries: number; label: string }>();
  const activityKeys: string[] = [];
  const activityDaily = rangeDays <= 62 && range.from !== '2000-01-01';
  if (activityDaily) {
    for (let i = 0; i < rangeDays; i++) {
      const key = addDaysKey(range.from, i);
      activityKeys.push(key);
      activityMap.set(key, { hours: 0, entries: 0, label: dayLabel(key) });
    }
    for (const a of activityRows) {
      const bucket = activityMap.get(a.activity_date);
      if (bucket) {
        bucket.hours += a.duration_minutes / 60;
        bucket.entries += 1;
      }
    }
  } else {
    let cursor = capMonthlyStart(range.from, range.to);
    const endMonth = monthStartKey(range.to);
    let guard = 0;
    while (cursor <= endMonth && guard < 36) {
      activityKeys.push(cursor);
      activityMap.set(cursor, { hours: 0, entries: 0, label: monthLabel(cursor) });
      cursor = addMonthsKey(cursor, 1);
      guard++;
    }
    for (const a of activityRows) {
      const key = `${a.activity_date.slice(0, 7)}-01`;
      const bucket = activityMap.get(key);
      if (bucket) {
        bucket.hours += a.duration_minutes / 60;
        bucket.entries += 1;
      }
    }
  }
  const dailyActivity = activityKeys.map((key) => ({
    date: key,
    label: activityMap.get(key)!.label,
    hours: round2(activityMap.get(key)!.hours),
    entries: activityMap.get(key)!.entries,
  }));

  // Tasks completed in range
  const fromIso = zonedDateTimeToUtc(range.from, 0, 0).toISOString();
  const toIso = zonedDateTimeToUtc(addDaysKey(range.to, 1), 0, 0).toISOString();
  const completedTasks =
    get<{ c: number }>(
      'SELECT COUNT(*) AS c FROM tasks WHERE member_id = ? AND status = ? AND completed_at >= ? AND completed_at < ?',
      memberId,
      'Completed',
      fromIso,
      toIso
    )?.c ?? 0;

  const projectRows = all<{ id: string; name: string; status: string; kind: string }>(
    'SELECT id, name, status, kind FROM projects WHERE owner_id = ? AND archived_at IS NULL',
    memberId
  );
  const activeBusinesses = projectRows.filter((p) => p.status === 'Active' && p.kind === 'Business').length;
  const activeProjects = projectRows.filter((p) => p.status === 'Active' && p.kind === 'Project').length;

  const projectPerformance = projectRows
    .filter((p) => !projectId || p.id === projectId)
    .map((p) => {
      const t = projectTotals.get(p.id) || { revenue: 0, expenses: 0 };
      return {
        projectId: p.id,
        name: p.name,
        status: p.status,
        revenue: round2(t.revenue),
        expenses: round2(t.expenses),
        profit: round2(t.revenue - t.expenses),
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.profit - a.profit)
    .slice(0, 12);

  const sourceBreakdown = Array.from(sourceMap.entries())
    .map(([name, value]) => ({ name, value: round2(value) }))
    .filter((x) => x.value !== 0)
    .sort((a, b) => b.value - a.value);

  const categoryBreakdown = Array.from(categoryMap.entries())
    .map(([name, value]) => ({ name, value: round2(value) }))
    .sort((a, b) => b.value - a.value);

  const currencyBreakdown = ['INR', 'USD'].map((currency) => {
    const c = currencyMap.get(currency) || { originalTotal: 0, convertedTotal: 0, count: 0 };
    return {
      currency,
      originalTotal: round2(c.originalTotal),
      convertedTotal: round2(c.convertedTotal),
      count: c.count,
    };
  });

  return {
    baseCurrency,
    range,
    summary: {
      claimed: round2(draft + pending + rejected),
      pending: round2(pending),
      verifiedRevenue: round2(verifiedRevenue),
      verifiedExpenses: round2(verifiedExpenses),
      verifiedProfit: round2(verifiedProfit),
      rejected: round2(rejected),
      reversed: round2(reversed),
      draft: round2(draft),
      pendingExpenses: round2(pendingExpenses),
      workHours: round2(workMinutes / 60),
      completedTasks,
      activeBusinesses,
      activeProjects,
      activeDays: activeDates.size,
    },
    series,
    monthly,
    dailyActivity,
    sourceBreakdown,
    categoryBreakdown,
    currencyBreakdown,
    projectPerformance,
  };
}

// ---------------------------------------------------------------------------
// Leaderboard
// ---------------------------------------------------------------------------

interface RawMemberStats {
  memberId: string;
  displayName: string;
  username: string;
  avatarColor: string | null;
  publicProfile: boolean;
  revenue: number;
  expenses: number;
  profit: number;
  margin: number;
  tasksCompleted: number;
  consistency: number;
  clients: number;
  goalsCompleted: number;
  productivity: number;
  hours: number;
}

interface RawPeriodStats {
  startIso: string;
  endIso: string;
  startKey: string;
  endKeyExclusive: string;
  members: RawMemberStats[];
}

function getRawPeriodStats(period: PeriodInfo): RawPeriodStats {
  const profiles = all<{
    id: string;
    display_name: string;
    username: string;
    avatar_color: string | null;
    public_profile: number;
  }>("SELECT id, display_name, username, avatar_color, public_profile FROM profiles WHERE status = 'active'");

  const txAgg = all<{ member_id: string; revenue: number | null; expenses: number | null }>(
    `SELECT member_id,
       COALESCE(SUM(CASE WHEN type = 'income' THEN converted_amount ELSE 0 END), 0) AS revenue,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN converted_amount ELSE 0 END), 0) AS expenses
     FROM transactions
     WHERE status = 'Verified' AND verified_at >= ? AND verified_at < ?
     GROUP BY member_id`,
    period.startIso,
    period.endIso
  );
  const txMap = new Map(txAgg.map((r) => [r.member_id, r]));

  const clientAgg = all<{ member_id: string; c: number }>(
    `SELECT member_id, COUNT(DISTINCT lower(customer_name)) AS c FROM transactions
     WHERE status = 'Verified' AND type = 'income' AND verified_at >= ? AND verified_at < ?
       AND customer_name IS NOT NULL AND trim(customer_name) <> ''
     GROUP BY member_id`,
    period.startIso,
    period.endIso
  );
  const clientMap = new Map(clientAgg.map((r) => [r.member_id, r.c]));

  const taskAgg = all<{ member_id: string; c: number }>(
    "SELECT member_id, COUNT(*) AS c FROM tasks WHERE status = 'Completed' AND completed_at >= ? AND completed_at < ? GROUP BY member_id",
    period.startIso,
    period.endIso
  );
  const taskMap = new Map(taskAgg.map((r) => [r.member_id, r.c]));

  const goalAgg = all<{ member_id: string; c: number }>(
    "SELECT member_id, COUNT(*) AS c FROM goals WHERE status = 'Completed' AND completed_at >= ? AND completed_at < ? GROUP BY member_id",
    period.startIso,
    period.endIso
  );
  const goalMap = new Map(goalAgg.map((r) => [r.member_id, r.c]));

  const activityAgg = all<{ member_id: string; days: number; minutes: number }>(
    `SELECT member_id, COUNT(DISTINCT activity_date) AS days, COALESCE(SUM(duration_minutes), 0) AS minutes
     FROM activities WHERE activity_date >= ? AND activity_date < ? GROUP BY member_id`,
    period.startKey,
    period.endKeyExclusive
  );
  const activityMap = new Map(activityAgg.map((r) => [r.member_id, r]));

  const members: RawMemberStats[] = profiles.map((p) => {
    const tx = txMap.get(p.id);
    const revenue = tx?.revenue || 0;
    const expenses = tx?.expenses || 0;
    const profit = revenue - expenses;
    const margin = revenue > 0 ? (profit / revenue) * 100 : 0;
    const tasksCompleted = taskMap.get(p.id) || 0;
    const consistency = activityMap.get(p.id)?.days || 0;
    const hours = (activityMap.get(p.id)?.minutes || 0) / 60;
    const goalsCompleted = goalMap.get(p.id) || 0;
    return {
      memberId: p.id,
      displayName: p.display_name,
      username: p.username,
      avatarColor: p.avatar_color,
      publicProfile: !!p.public_profile,
      revenue,
      expenses,
      profit,
      margin,
      tasksCompleted,
      consistency,
      clients: clientMap.get(p.id) || 0,
      goalsCompleted,
      productivity: hours * 2 + tasksCompleted * 8 + consistency * 3 + goalsCompleted * 10,
      hours,
    };
  });

  return { startIso: period.startIso, endIso: period.endIso, startKey: period.startKey, endKeyExclusive: period.endKeyExclusive, members };
}

function metricScore(row: RawMemberStats, metric: LeaderboardMetric, prevProfit: number): number {
  switch (metric) {
    case 'performance':
      return 0; // handled by performanceScores across the full row set
    case 'profit':
      return row.profit;
    case 'revenue':
      return row.revenue;
    case 'margin':
      return row.margin;
    case 'consistency':
      return row.consistency;
    case 'tasks':
      return row.tasksCompleted;
    case 'clients':
      return row.clients;
    case 'goals':
      return row.goalsCompleted;
    case 'improvement':
      return row.profit - prevProfit;
    case 'productivity':
      return row.productivity;
  }
}

function scoreDisplay(row: RawMemberStats, metric: LeaderboardMetric, score: number, baseCurrency: string): string {
  void row;
  switch (metric) {
    case 'profit':
    case 'revenue':
      return formatMoneyServer(score, baseCurrency, true);
    case 'margin':
      return `${row.margin.toFixed(1)}%`;
    case 'consistency':
      return `${row.consistency} ${row.consistency === 1 ? 'day' : 'days'}`;
    case 'tasks':
      return `${row.tasksCompleted} ${row.tasksCompleted === 1 ? 'task' : 'tasks'}`;
    case 'clients':
      return `${row.clients} ${row.clients === 1 ? 'client' : 'clients'}`;
    case 'goals':
      return `${row.goalsCompleted} ${row.goalsCompleted === 1 ? 'goal' : 'goals'}`;
    case 'improvement':
      return `${score > 0 ? '+' : score < 0 ? '−' : ''}${formatMoneyServer(Math.abs(score), baseCurrency, true)}`;
    case 'productivity':
      return `${Math.round(score)} pts`;
    case 'performance':
      return `${score.toFixed(1)} / 100`;
  }
}

/** Owner-configurable weights for the combined performance score. */
export function getScoreWeights(): { earnings: number; growth: number; consistency: number; goals: number } {
  return getSettings().scoreWeights;
}

/**
 * Combined 0–100 performance score.
 * - Verified earnings: member verified revenue / highest verified revenue in the group (0 when nobody has verified revenue).
 * - Financial growth: (profit − previous equal-length period profit) / max(|profit|, |previous profit|, 1), clamped to −1..1, then mapped to 0..1 (0.5 = no change).
 * - Consistency: distinct active days in the period / 7, capped at 1.
 * - Goal completion: goals completed in the period / 3, capped at 1.
 * Missing previous-period data counts as 0 growth. Pending, rejected and reversed records never enter any input.
 */
function performanceScores(stats: RawPeriodStats, prevProfitMap: Map<string, number>): { memberId: string; score: number }[] {
  const weights = getScoreWeights();
  const maxRevenue = Math.max(0, ...stats.members.map((m) => Math.max(0, m.revenue)));
  return stats.members.map((m) => {
    const prevProfit = prevProfitMap.get(m.memberId) || 0;
    const denominator = Math.max(Math.abs(m.profit), Math.abs(prevProfit), 1);
    const growth = Math.max(-1, Math.min(1, (m.profit - prevProfit) / denominator));
    const earningsN = maxRevenue > 0 ? Math.max(0, m.revenue) / maxRevenue : 0;
    const growthN = (growth + 1) / 2;
    const consistencyN = Math.min(1, Math.max(0, m.consistency) / 7);
    const goalsN = Math.min(1, Math.max(0, m.goalsCompleted) / 3);
    const score =
      100 *
      (weights.earnings * earningsN +
        weights.growth * growthN +
        weights.consistency * consistencyN +
        weights.goals * goalsN);
    return { memberId: m.memberId, score: round2(score) };
  });
}

function rankRawRows(
  current: RawPeriodStats,
  metric: LeaderboardMetric,
  prev: RawPeriodStats | null,
  prevPrev: RawPeriodStats | null
): { memberId: string; score: number; rank: number }[] {
  const prevProfitMap = new Map((prev?.members || []).map((m) => [m.memberId, m.profit]));
  const prevPrevProfitMap = new Map((prevPrev?.members || []).map((m) => [m.memberId, m.profit]));
  const rankRows = (stats: RawPeriodStats, compareMap: Map<string, number>): { memberId: string; score: number }[] => {
    if (metric === 'performance') {
      return performanceScores(stats, compareMap);
    }
    return stats.members.map((m) => ({
      memberId: m.memberId,
      score: metricScore(m, metric, metric === 'improvement' ? prevPrevProfitMap.get(m.memberId) || 0 : compareMap.get(m.memberId) || 0),
    }));
  };
  const currentRanked = rankRows(current, prevProfitMap)
    .map((s) => ({ ...s, row: current.members.find((m) => m.memberId === s.memberId)! }))
    .sort((a, b) => b.score - a.score || b.row.profit - a.row.profit || b.row.revenue - a.row.revenue || a.row.displayName.localeCompare(b.row.displayName))
    .map((x, i) => ({ memberId: x.row.memberId, score: x.score, rank: i + 1 }));
  if (!prev) return currentRanked;

  const prevRanked = rankRows(prev, prevPrevProfitMap)
    .map((s) => ({ ...s, row: prev.members.find((m) => m.memberId === s.memberId)! }))
    .sort((a, b) => b.score - a.score || b.row.profit - a.row.profit || b.row.revenue - a.row.revenue || a.row.displayName.localeCompare(b.row.displayName))
    .map((x, i) => ({ memberId: x.row.memberId, rank: i + 1 }));
  const prevRankMap = new Map(prevRanked.map((r) => [r.memberId, r.rank]));
  return currentRanked.map((r) => ({ ...r, prevRank: prevRankMap.get(r.memberId) ?? null })) as {
    memberId: string;
    score: number;
    rank: number;
  }[];
}

function computeRankedRows(period: PeriodInfo, metric: LeaderboardMetric): LeaderboardRow[] {
  const baseCurrency = getBaseCurrency();
  const prev = period.periodType === 'all_time' ? null : previousPeriod(period);
  const prevPrev = prev && period.periodType !== 'all_time' && metric === 'improvement' ? previousPeriod(prev) : null;
  const current = getRawPeriodStats(period);
  const prevStats = prev ? getRawPeriodStats(prev) : null;
  const prevPrevStats = prevPrev ? getRawPeriodStats(prevPrev) : null;
  const ranked = rankRawRows(current, metric, prevStats, prevPrevStats);
  const prevRankMap = new Map<string, number>();
  if (prevStats) {
    // Reconstruct previous ranks using the same tie-break sorting.
    const prevProfitMap = new Map(prevStats.members.map((m) => [m.memberId, m.profit]));
    const prevPrevProfitMap = new Map((prevPrevStats?.members || []).map((m) => [m.memberId, m.profit]));
    const prevScores =
      metric === 'performance'
        ? performanceScores(prevStats, prevPrevProfitMap)
        : prevStats.members.map((m) => ({
            memberId: m.memberId,
            score: metricScore(m, metric, metric === 'improvement' ? prevPrevProfitMap.get(m.memberId) || 0 : prevProfitMap.get(m.memberId) || 0),
          }));
    const prevSorted = prevStats.members
      .map((m) => ({
        row: m,
        score: prevScores.find((s) => s.memberId === m.memberId)?.score || 0,
      }))
      .sort((a, b) => b.score - a.score || b.row.profit - a.row.profit || b.row.revenue - a.row.revenue || a.row.displayName.localeCompare(b.row.displayName));
    prevSorted.forEach((x, i) => prevRankMap.set(x.row.memberId, i + 1));
  }
  const sorted = [...ranked].sort((a, b) => a.rank - b.rank);
  return sorted.map((r) => {
    const row = current.members.find((m) => m.memberId === r.memberId)!;
    const prevRank = prevRankMap.get(r.memberId);
    return {
      rank: r.rank,
      memberId: row.memberId,
      displayName: row.displayName,
      username: row.username,
      avatarColor: row.avatarColor,
      publicProfile: row.publicProfile,
      revenue: round2(row.revenue),
      expenses: round2(row.expenses),
      profit: round2(row.profit),
      margin: round2(row.margin),
      tasksCompleted: row.tasksCompleted,
      consistency: row.consistency,
      clients: row.clients,
      goalsCompleted: row.goalsCompleted,
      productivity: round2(row.productivity),
      hours: round2(row.hours),
      score: round2(r.score),
      scoreDisplay: scoreDisplay(row, metric, r.score, baseCurrency),
      rankChange: prevRank ? prevRank - r.rank : null,
    };
  });
}

function ensurePeriodRecord(period: PeriodInfo): { id: string; finalizedAt: string | null } {
  const existing = get<{ id: string; finalized_at: string | null }>(
    'SELECT id, finalized_at FROM leaderboard_periods WHERE period_type = ? AND period_key = ?',
    period.periodType,
    period.key
  );
  if (existing) return { id: existing.id, finalizedAt: existing.finalized_at };
  const id = crypto.randomUUID();
  run(
    `INSERT INTO leaderboard_periods (id, period_type, period_key, starts_at, ends_at, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    id,
    period.periodType,
    period.key,
    period.startIso,
    period.endIso,
    period.label,
    nowIso()
  );
  return { id, finalizedAt: null };
}

function readSnapshot(period: PeriodInfo, metric: LeaderboardMetric): LeaderboardRow[] | null {
  const baseCurrency = getBaseCurrency();
  const rows = all<{
    member_id: string;
    rank: number;
    revenue: number;
    expenses: number;
    profit: number;
    margin: number;
    tasks_completed: number;
    consistency: number;
    clients: number;
    goals_completed: number;
    productivity: number;
    hours: number;
    score: number;
    rank_change: number | null;
    display_name: string;
    username: string;
    avatar_color: string | null;
    public_profile: number;
  }>(
    `SELECT s.*, p.display_name, p.username, p.avatar_color, p.public_profile
     FROM leaderboard_snapshots s
     JOIN leaderboard_periods lp ON lp.id = s.period_id
     JOIN profiles p ON p.id = s.member_id
     WHERE lp.period_type = ? AND lp.period_key = ? AND s.metric = ?
     ORDER BY s.rank ASC`,
    period.periodType,
    period.key,
    metric
  );
  if (rows.length === 0) return null;
  return rows.map((r) => {
    const raw: RawMemberStats = {
      memberId: r.member_id,
      displayName: r.display_name,
      username: r.username,
      avatarColor: r.avatar_color,
      publicProfile: !!r.public_profile,
      revenue: r.revenue,
      expenses: r.expenses,
      profit: r.profit,
      margin: r.margin,
      tasksCompleted: r.tasks_completed,
      consistency: r.consistency,
      clients: r.clients,
      goalsCompleted: r.goals_completed,
      productivity: r.productivity,
      hours: r.hours,
    };
    return {
      rank: r.rank,
      memberId: r.member_id,
      displayName: r.display_name,
      username: r.username,
      avatarColor: r.avatar_color,
      publicProfile: !!r.public_profile,
      revenue: round2(r.revenue),
      expenses: round2(r.expenses),
      profit: round2(r.profit),
      margin: round2(r.margin),
      tasksCompleted: r.tasks_completed,
      consistency: r.consistency,
      clients: r.clients,
      goalsCompleted: r.goals_completed,
      productivity: round2(r.productivity),
      hours: round2(r.hours),
      score: round2(r.score),
      scoreDisplay: scoreDisplay(raw, metric, r.score, baseCurrency),
      rankChange: r.rank_change,
    };
  });
}

/**
 * Finalize a past weekly or monthly period into immutable snapshots.
 * Awards the weekly champion badge for the weekly profit leader.
 */
export function finalizePeriod(periodType: PeriodType, anchorKey: string, finalizedBy?: string | null): LeaderboardRow[] {
  if (periodType !== 'weekly' && periodType !== 'monthly' && periodType !== 'season') {
    throw new HttpError(422, 'Only daily, weekly, monthly or quarterly periods can be archived.', 'BAD_PERIOD');
  }
  const period = getPeriod(periodType, anchorKey, COMPETITION_TZ);
  if (new Date(period.endIso).getTime() > Date.now()) {
    throw new HttpError(409, 'This period has not ended yet.', 'PERIOD_ACTIVE');
  }
  // Already archived periods keep their immutable snapshots; avoid recomputing them.
  const archivedPeriod = get<{ id: string; finalized_at: string | null }>(
    'SELECT id, finalized_at FROM leaderboard_periods WHERE period_type = ? AND period_key = ?',
    periodType,
    period.key
  );
  if (archivedPeriod?.finalized_at) {
    return readSnapshot(period, 'profit') || [];
  }
  // Never archive an empty period. A workspace with no verified activity must not gain
  // synthetic zero-value leaderboard history or placeholder ranks. Check cheap
  // counts first so startup does not recompute every empty historical period.
  const periodActivity = get<{ c: number }>(
    `SELECT (
       (SELECT COUNT(*) FROM transactions WHERE status = 'Verified' AND verified_at >= ? AND verified_at < ?) +
       (SELECT COUNT(*) FROM tasks WHERE status = 'Completed' AND completed_at >= ? AND completed_at < ?) +
       (SELECT COUNT(*) FROM goals WHERE status = 'Completed' AND completed_at >= ? AND completed_at < ?) +
       (SELECT COUNT(*) FROM activities WHERE activity_date >= ? AND activity_date < ?)
     ) AS c`,
    period.startIso,
    period.endIso,
    period.startIso,
    period.endIso,
    period.startIso,
    period.endIso,
    period.startKey,
    period.endKeyExclusive
  )?.c ?? 0;
  if (periodActivity === 0) return [];
  const computed = LEADERBOARD_METRICS.map((metric) => ({ metric, rows: computeRankedRows(period, metric) }));
  const hasRealActivity = computed.some((entry) =>
    entry.rows.some(
      (row) =>
        row.revenue !== 0 ||
        row.expenses !== 0 ||
        row.tasksCompleted > 0 ||
        row.consistency > 0 ||
        row.goalsCompleted > 0 ||
        row.hours > 0
    )
  );
  if (!hasRealActivity) {
    return [];
  }
  const record = ensurePeriodRecord(period);
  if (record.finalizedAt) {
    return readSnapshot(period, 'profit') || [];
  }
  let profitRows: LeaderboardRow[] = [];
  for (const { metric, rows } of computed) {
    run('DELETE FROM leaderboard_snapshots WHERE period_id = ? AND metric = ?', record.id, metric);
    const now = nowIso();
    for (const row of rows) {
      run(
        `INSERT INTO leaderboard_snapshots
         (id, period_id, metric, member_id, rank, revenue, expenses, profit, margin, tasks_completed, consistency, clients, goals_completed, productivity, hours, score, rank_change, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        crypto.randomUUID(),
        record.id,
        metric,
        row.memberId,
        row.rank,
        row.revenue,
        row.expenses,
        row.profit,
        row.margin,
        row.tasksCompleted,
        row.consistency,
        row.clients,
        row.goalsCompleted,
        row.productivity,
        row.hours,
        row.score,
        row.rankChange,
        now
      );
    }
    if (metric === 'profit') profitRows = rows;
  }
  run('UPDATE leaderboard_periods SET finalized_at = ?, finalized_by = ? WHERE id = ?', nowIso(), finalizedBy || null, record.id);
  logAudit(finalizedBy || null, 'leaderboard.finalize', 'leaderboard_period', record.id, { periodType, key: period.key, label: period.label });

  if (periodType === 'weekly' && profitRows.length > 0 && profitRows[0].profit > 0) {
    const winner = profitRows[0];
    const earned = awardAchievementByCode(winner.memberId, 'weekly_champion');
    if (earned) {
      // weekly_champion is special: XP was synced by awardAchievementByCode.
    }
    createNotification(
      winner.memberId,
      'leaderboard',
      'You won the weekly leaderboard',
      `You finished #1 by verified profit for ${period.label}. Your weekly champion badge is ready.`,
      '/app/leaderboard'
    );
    const exists = get<{ id: string }>(
      "SELECT id FROM community_events WHERE event_type = 'weekly_winner' AND link = ? AND created_at >= ?",
      `/leaderboard?period=weekly&anchor=${period.key}`,
      period.startIso
    );
    if (!exists) {
      run(
        'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
        crypto.randomUUID(),
        winner.memberId,
        'weekly_winner',
        `${winner.displayName} won the weekly leaderboard`,
        `Top verified profit for ${period.label}. A new week starts Monday at 00:00 IST.`,
        `/leaderboard?period=weekly&anchor=${period.key}`,
        nowIso()
      );
    }
  }
  return profitRows;
}

/** Finalize any ended weekly/monthly periods that have not been archived yet. */
export function finalizeDuePeriods(): void {
  // If the whole workspace has no verified/completed activity, no period can
  // produce a real snapshot. Skip the loop and its network round trips.
  const anyActivity =
    get<{ c: number }>(
      `SELECT (
         (SELECT COUNT(*) FROM transactions WHERE status = 'Verified') +
         (SELECT COUNT(*) FROM tasks WHERE status = 'Completed') +
         (SELECT COUNT(*) FROM goals WHERE status = 'Completed') +
         (SELECT COUNT(*) FROM activities)
       ) AS c`
    )?.c ?? 0;
  if (anyActivity === 0) return;
  const today = todayKey();
  for (const periodType of ['weekly', 'monthly', 'season'] as const) {
    for (let back = 1; back <= 8; back++) {
      const anchor = shiftAnchor(periodType, today, -back);
      const period = getPeriod(periodType, anchor, COMPETITION_TZ);
      if (new Date(period.endIso).getTime() > Date.now()) continue;
      const record = get<{ finalized_at: string | null }>(
        'SELECT finalized_at FROM leaderboard_periods WHERE period_type = ? AND period_key = ?',
        periodType,
        period.key
      );
      if (record?.finalized_at) continue;
      try {
        finalizePeriod(periodType, anchor, null);
      } catch (error) {
        console.error('[leaderboard] finalize failed', periodType, period.key, error);
      }
    }
  }
}

export interface LeaderboardResult {
  period: {
    type: PeriodType;
    key: string;
    label: string;
    startKey: string;
    endKeyExclusive: string;
    startIso: string;
    endIso: string;
    endsAtIso: string;
    archived: boolean;
    isCurrent: boolean;
    canGoNext: boolean;
  };
  metric: LeaderboardMetric;
  metricLabel: string;
  metricHint: string;
  baseCurrency: string;
  scoring: {
    weights: { earnings: number; growth: number; consistency: number; goals: number };
    note: string;
  };
  rows: LeaderboardRow[];
}

function currentPeriodStartKey(periodType: PeriodType, today = todayKey()): string {
  if (periodType === 'daily') return today;
  if (periodType === 'weekly') return getPeriod('weekly', today).startKey;
  if (periodType === 'monthly') return monthStartKey(today);
  if (periodType === 'season') return getPeriod('season', today).startKey;
  return '2000-01-01';
}

export function getLeaderboard(
  periodType: PeriodType,
  metric: LeaderboardMetric,
  anchorKey: string,
  options?: { publicOnly?: boolean }
): LeaderboardResult {
  if (periodType !== 'all_time' && !/^\d{4}-\d{2}-\d{2}$/.test(anchorKey)) {
    throw new HttpError(422, 'Anchor date is invalid.', 'BAD_DATE');
  }
  const period = getPeriod(periodType, anchorKey, COMPETITION_TZ);
  const ended = periodType !== 'all_time' && new Date(period.endIso).getTime() <= Date.now();
  let rows: LeaderboardRow[];
  let archived = false;
  if ((periodType === 'weekly' || periodType === 'monthly' || periodType === 'season') && ended) {
    const snapshot = readSnapshot(period, metric);
    if (snapshot) {
      rows = snapshot;
      archived = true;
    } else {
      finalizePeriod(periodType, anchorKey, null);
      rows = readSnapshot(period, metric) || [];
      archived = true;
    }
  } else {
    rows = computeRankedRows(period, metric);
  }

  if (options?.publicOnly) {
    rows = rows
      .filter((r) => r.publicProfile)
      .map((r, i) => ({ ...r, rank: i + 1 }));
  }

  const currentStart = currentPeriodStartKey(periodType);
  const canGoNext =
    periodType === 'all_time'
      ? false
      : periodType === 'monthly'
        ? monthStartKey(period.startKey) < currentStart
        : period.startKey < currentStart;

  const today = todayKey();
  const isCurrent =
    periodType === 'all_time' ||
    (periodType === 'weekly'
      ? period.startKey === getPeriod('weekly', today).startKey
      : periodType === 'monthly'
        ? monthStartKey(period.startKey) === monthStartKey(today)
        : periodType === 'season'
          ? period.startKey === getPeriod('season', today).startKey
          : false);

  return {
    period: {
      type: periodType,
      key: period.key,
      label: period.label,
      startKey: period.startKey,
      endKeyExclusive: period.endKeyExclusive,
      startIso: period.startIso,
      endIso: period.endIso,
      endsAtIso: period.endsAtIso,
      archived,
      isCurrent,
      canGoNext,
    },
    metric,
    metricLabel: metricLabel(metric),
    metricHint: METRIC_HINTS[metric],
    baseCurrency: getBaseCurrency(),
    scoring: {
      weights: getScoreWeights(),
      note: 'Performance score = 100 × (earnings weight × verified revenue ÷ highest verified revenue + growth weight × normalized profit growth + consistency weight × min(active days ÷ 7, 1) + goals weight × min(goals completed ÷ 3, 1)). Missing prior-period data counts as zero growth. Pending, rejected, reversed and private expense details are never used.',
    },
    rows,
  };
}

export function metricLabel(metric: LeaderboardMetric): string {
  const labels: Record<LeaderboardMetric, string> = {
    performance: 'Performance score',
    profit: 'Verified profit',
    revenue: 'Verified revenue',
    margin: 'Profit margin',
    consistency: 'Work consistency',
    tasks: 'Tasks completed',
    clients: 'New clients',
    goals: 'Goals completed',
    improvement: 'Biggest improvement',
    productivity: 'Productivity score',
  };
  return labels[metric];
}

export function getMemberRank(memberId: string): { rank: number | null; total: number } {
  const period = getPeriod('all_time', todayKey(), COMPETITION_TZ);
  const rows = computeRankedRows(period, 'profit');
  const found = rows.find((r) => r.memberId === memberId);
  return { rank: found?.rank ?? null, total: rows.length };
}

export interface PeriodListItem {
  type: 'weekly' | 'monthly';
  key: string;
  label: string;
  startKey: string;
  startsAt: string;
  endsAt: string;
  ended: boolean;
  finalizedAt: string | null;
}

export function listLeaderboardPeriods(periodType: 'weekly' | 'monthly', count = 8): PeriodListItem[] {
  const today = todayKey();
  const items: PeriodListItem[] = [];
  for (let back = 0; back < count; back++) {
    const anchor = shiftAnchor(periodType, today, -back);
    const period = getPeriod(periodType, anchor, COMPETITION_TZ);
    const rec = get<{ finalized_at: string | null }>(
      'SELECT finalized_at FROM leaderboard_periods WHERE period_type = ? AND period_key = ?',
      periodType,
      period.key
    );
    items.push({
      type: periodType,
      key: period.key,
      label: period.label,
      startKey: period.startKey,
      startsAt: period.startIso,
      endsAt: period.endIso,
      ended: new Date(period.endIso).getTime() <= Date.now(),
      finalizedAt: rec?.finalized_at ?? null,
    });
  }
  return items;
}

export function count() {
  return get<{ c: number }>("SELECT COUNT(*) AS c FROM transactions WHERE status = 'Verified'")?.c ?? 0;
}

/** Aggregate verified community totals across all members. Never includes pending or rejected. */
export function getCommunityVerifiedTotals(): {
  revenue: number;
  expenses: number;
  profit: number;
  baseCurrency: string;
} {
  const row = get<{ revenue: number | null; expenses: number | null }>(
         `SELECT
       COALESCE(SUM(CASE WHEN type = 'income' THEN converted_amount ELSE 0 END), 0) AS revenue,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN converted_amount ELSE 0 END), 0) AS expenses
     FROM transactions WHERE status = 'Verified'`
  );
  const revenue = row?.revenue || 0;
  const expenses = row?.expenses || 0;
  return { revenue: round2(revenue), expenses: round2(expenses), profit: round2(revenue - expenses), baseCurrency: getBaseCurrency() };
}

export function getProjectFinancials(projectId: string): { revenue: number; expenses: number; profit: number } {
  const row = get<{ revenue: number | null; expenses: number | null }>(
         `SELECT
       COALESCE(SUM(CASE WHEN type = 'income' THEN converted_amount ELSE 0 END), 0) AS revenue,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN converted_amount ELSE 0 END), 0) AS expenses
     FROM transactions WHERE project_id = ? AND status = 'Verified'`,
    projectId
  );
  const revenue = row?.revenue || 0;
  const expenses = row?.expenses || 0;
  return { revenue: round2(revenue), expenses: round2(expenses), profit: round2(revenue - expenses) };
}

export function utcDateKey(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return dateKeyInTz(d, COMPETITION_TZ);
}
