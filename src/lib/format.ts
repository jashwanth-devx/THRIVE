import type { FxInfo, Member, Transaction } from '../shared/types';

export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

export function formatMoney(
  amount: number | null | undefined,
  currency = 'INR',
  options: { compact?: boolean; decimals?: boolean; sign?: boolean } = {}
): string {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return '—';
  const cur = currency === 'USD' ? 'USD' : 'INR';
  const value = Number(amount);
  try {
    return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: cur,
      notation: options.compact ? 'compact' : 'standard',
      maximumFractionDigits: options.compact ? 1 : options.decimals ? 2 : value % 1 === 0 ? 0 : 2,
      minimumFractionDigits: options.decimals ? 2 : 0,
      signDisplay: options.sign && value > 0 ? 'always' : 'auto',
    }).format(value);
  } catch {
    return `${cur} ${value.toFixed(2)}`;
  }
}

export function formatNumber(value: number | null | undefined, maximumFractionDigits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits }).format(Number(value));
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return `${Number(value).toFixed(digits)}%`;
}

export function convertFromBase(baseAmount: number, targetCurrency: string, fx?: FxInfo | null): number {
  if (!fx || targetCurrency === fx.baseCurrency) return baseAmount;
  const rate = fx.rates?.[targetCurrency];
  if (!rate) return baseAmount;
  return baseAmount / rate;
}

/** Format a base-currency amount using the member's display currency preference. */
export function formatPreferredMoney(
  baseAmount: number | null | undefined,
  user: Member | null | undefined,
  fx?: FxInfo | null,
  options: { compact?: boolean; decimals?: boolean; sign?: boolean } = {}
): { text: string; currency: string; converted: boolean } {
  if (baseAmount === null || baseAmount === undefined) return { text: '—', currency: fx?.baseCurrency || 'INR', converted: false };
  const base = fx?.baseCurrency || 'INR';
  const pref = user?.displayCurrency;
  const target = pref === 'INR' || pref === 'USD' ? pref : base;
  const value = convertFromBase(Number(baseAmount), target, fx);
  return {
    text: formatMoney(value, target, options),
    currency: target,
    converted: target !== base,
  };
}

export interface DisplayAmount {
  amount: number;
  currency: string;
  converted: boolean;
  secondary?: string;
}

/** Choose the display amount for a transaction based on member preference. */
export function txDisplayAmount(tx: Transaction, user: Member | null | undefined, fx?: FxInfo | null): DisplayAmount {
  const originalCurrency = tx.originalCurrency || tx.currency;
  const originalAmount = tx.originalAmount ?? tx.amount;
  const base = tx.baseCurrency || fx?.baseCurrency || 'INR';
  const baseAmount = tx.convertedAmount ?? tx.amount;
  const pref = user?.displayCurrency || 'original';

  if (pref === 'original') {
    const secondary =
      originalCurrency !== base && tx.convertedAmount != null
        ? `≈ ${formatMoney(tx.convertedAmount, base)}`
        : undefined;
    return { amount: originalAmount, currency: originalCurrency, converted: false, secondary };
  }
  if (pref === base) {
    return {
      amount: baseAmount,
      currency: base,
      converted: originalCurrency !== base,
      secondary: originalCurrency !== base ? `${formatMoney(originalAmount, originalCurrency)} original` : undefined,
    };
  }
  const converted = convertFromBase(baseAmount, pref, fx);
  return {
    amount: converted,
    currency: pref,
    converted: true,
    secondary:
      originalCurrency !== pref
        ? `${formatMoney(originalAmount, originalCurrency)} original`
        : undefined,
  };
}

export function formatDateKey(key: string | null | undefined, options: { short?: boolean; month?: 'short' | 'long'; year?: boolean } = {}): string {
  if (!key) return '—';
  const d = new Date(`${key.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return key;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: options.month || 'short',
    year: options.year === false ? undefined : 'numeric',
  }).format(d);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso).getTime();
  if (Number.isNaN(d)) return '—';
  const diff = Date.now() - d;
  const future = diff < 0;
  const abs = Math.abs(diff);
  const minutes = Math.floor(abs / 60000);
  if (minutes < 1) return future ? 'in a moment' : 'just now';
  if (minutes < 60) return future ? `in ${minutes}m` : `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return future ? `in ${hours}h` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return future ? `in ${days}d` : `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

export function daysUntil(key: string | null | undefined): number | null {
  if (!key) return null;
  const target = new Date(`${key.slice(0, 10)}T23:59:59`).getTime();
  return Math.ceil((target - Date.now()) / 86_400_000);
}

export function formatHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined) return '—';
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatMinutes(minutes: number | null | undefined): string {
  return formatHours((minutes || 0) / 60);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function todayKey(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(key: string, days: number): string {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function roleLabel(role: string): string {
  if (role === 'owner') return 'Owner';
  if (role === 'admin') return 'Administrator';
  return 'Member';
}

export function greeting(): string {
  const hour = Number(new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function statusTone(status: string): 'green' | 'amber' | 'red' | 'blue' | 'neutral' | 'purple' {
  switch (status) {
    case 'Verified':
    case 'Active':
    case 'Completed':
    case 'Resolved':
    case 'Approved':
      return 'green';
    case 'Pending':
    case 'Under Review':
    case 'In Progress':
    case 'Planning':
    case 'Open':
      return 'amber';
    case 'Rejected':
    case 'Disputed':
    case 'Blocked':
    case 'Cancelled':
    case 'Suspended':
      return 'red';
    case 'Draft':
    case 'Idea':
    case 'Paused':
      return 'neutral';
    case 'Reversed':
    case 'Reversed record':
      return 'blue';
    default:
      return 'neutral';
  }
}
