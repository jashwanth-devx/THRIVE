import { useId } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatMoney, formatNumber } from '../lib/format';
import type { SeriesPoint } from '../shared/types';

const CHART_COLORS = ['#a1a1aa', '#e4e4e7', '#d4d4d8', '#a1a1aa', '#d4d4d8', '#a1a1aa', '#71717a', '#d4d4d8', '#a1a1aa', '#d4d4d8', '#71717a', '#52525b'];

function tooltipBoxStyle() {
  return {
    background: 'var(--card)',
    border: '1px solid var(--border-strong)',
    borderRadius: 20,
    boxShadow: '0 18px 50px -20px rgba(0,0,0,.65)',
    padding: '10px 12px',
    fontSize: 12,
    color: 'var(--text)',
  } as React.CSSProperties;
}

function MoneyTooltip({
  active,
  payload,
  label,
  currency,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string; dataKey?: string }>;
  label?: string;
  currency: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div style={tooltipBoxStyle()}>
      <p className="mb-1.5 text-[11px] font-medium text-[var(--text-2)]">{label}</p>
      {payload.map((entry) => (
        <div key={String(entry.dataKey || entry.name)} className="flex items-center justify-between gap-5 py-0.5">
          <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-2)]">
            <span className="h-2 w-2 rounded-full" style={{ background: entry.color }} />
            {entry.name}
          </span>
          <span className="tabular text-[12px] font-semibold text-[var(--text)]">{formatMoney(Number(entry.value || 0), currency)}</span>
        </div>
      ))}
    </div>
  );
}

export function PerformanceChart({
  data,
  baseCurrency,
  variant = 'area',
  showRevenue = true,
  showExpenses = true,
  showProfit = true,
  height = 280,
  emptyLabel = 'No verified activity in this range yet.',
}: {
  data: SeriesPoint[];
  baseCurrency: string;
  variant?: 'area' | 'bars';
  showRevenue?: boolean;
  showExpenses?: boolean;
  showProfit?: boolean;
  height?: number;
  emptyLabel?: string;
}) {
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const reduced = useReducedMotion();
  const series = data.length > 0 && data.some((d) => d.revenue !== 0 || d.expenses !== 0 || d.profit !== 0);

  if (!series) {
    return (
      <div className="flex flex-col items-center justify-center text-center" style={{ height }}>
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] text-[var(--muted)]">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 3v18h18" />
            <path d="m7 15 4-5 4 3 5-7" />
          </svg>
        </div>
        <p className="text-sm font-medium text-[var(--text-2)]">{emptyLabel}</p>
        <p className="mt-1 text-xs text-[var(--muted)]">Only Verified records appear in this chart.</p>
      </div>
    );
  }

  const shared = { data, margin: { top: 10, right: 8, left: -12, bottom: 0 } };

  if (variant === 'bars') {
    return (
      <div style={{ width: '100%', height }} role="img" aria-label="Monthly verified revenue, expenses and profit chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart {...shared} barGap={4}>
            <defs>
              <linearGradient id={`rev-${rawId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a1a1aa" stopOpacity={0.95} />
                <stop offset="100%" stopColor="#a1a1aa" stopOpacity={0.45} />
              </linearGradient>
              <linearGradient id={`exp-${rawId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a1a1aa" stopOpacity={0.9} />
                <stop offset="100%" stopColor="#a1a1aa" stopOpacity={0.35} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 5" stroke="var(--chart-grid)" vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={18} tickMargin={8} />
            <YAxis tickLine={false} axisLine={false} tickFormatter={(value: number) => formatMoney(value, baseCurrency, { compact: true })} width={64} />
            <Tooltip content={<MoneyTooltip currency={baseCurrency} />} cursor={{ fill: 'rgba(255,255,255,0.06)' }} />
            {showRevenue && <Bar dataKey="revenue" name="Revenue" fill={`url(#rev-${rawId})`} radius={[10, 10, 4, 4]} maxBarSize={26} isAnimationActive={!reduced} animationDuration={650} />}
            {showExpenses && <Bar dataKey="expenses" name="Expenses" fill={`url(#exp-${rawId})`} radius={[10, 10, 4, 4]} maxBarSize={26} isAnimationActive={!reduced} animationDuration={650} />}
            {showProfit && <Line type="monotone" dataKey="profit" name="Profit" stroke="#e4e4e7" strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} isAnimationActive={!reduced} animationDuration={650} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height }} role="img" aria-label="Verified revenue, expenses and profit over time">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart {...shared}>
          <defs>
            <linearGradient id={`rev-${rawId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#a1a1aa" stopOpacity={0.38} />
              <stop offset="100%" stopColor="#a1a1aa" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id={`exp-${rawId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#a1a1aa" stopOpacity={0.26} />
              <stop offset="100%" stopColor="#a1a1aa" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 5" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={26} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} tickFormatter={(value: number) => formatMoney(value, baseCurrency, { compact: true })} width={64} />
          <Tooltip content={<MoneyTooltip currency={baseCurrency} />} cursor={{ stroke: 'var(--border-strong)', strokeDasharray: '4 4' }} />
          {showRevenue && (
            <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#a1a1aa" strokeWidth={2.2} fill={`url(#rev-${rawId})`} dot={false} activeDot={{ r: 4, strokeWidth: 2 }} isAnimationActive={!reduced} animationDuration={700} />
          )}
          {showExpenses && (
            <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#a1a1aa" strokeWidth={2} fill={`url(#exp-${rawId})`} dot={false} activeDot={{ r: 4, strokeWidth: 2 }} isAnimationActive={!reduced} animationDuration={700} />
          )}
          {showProfit && (
            <Line type="monotone" dataKey="profit" name="Profit" stroke="#e4e4e7" strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} isAnimationActive={!reduced} animationDuration={700} />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ActivityChart({
  data,
  height = 240,
}: {
  data: { date: string; label: string; hours: number; entries: number }[];
  height?: number;
}) {
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const reduced = useReducedMotion();
  const has = data.some((d) => d.hours > 0);
  if (!has) {
    return (
      <div className="flex flex-col items-center justify-center text-center" style={{ height }}>
        <p className="text-sm font-medium text-[var(--text-2)]">No activity logged in this range.</p>
        <p className="mt-1 text-xs text-[var(--muted)]">Log a work block in My Activity to see your hours here.</p>
      </div>
    );
  }
  return (
    <div style={{ width: '100%', height }} role="img" aria-label="Work hours over time">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id={`hours-${rawId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d4d4d8" stopOpacity={0.95} />
              <stop offset="100%" stopColor="#a1a1aa" stopOpacity={0.55} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 5" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={20} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => `${v}h`} allowDecimals />
          <Tooltip
            cursor={{ fill: 'rgba(255,255,255,0.06)' }}
            content={({ active, payload, label }) => {
              if (!active || !payload || payload.length === 0) return null;
              const point = payload[0].payload as { hours: number; entries: number };
              return (
                <div style={tooltipBoxStyle()}>
                  <p className="mb-1 text-[11px] font-medium text-[var(--text-2)]">{label}</p>
                  <p className="text-[12px] font-semibold text-[var(--text)]">{point.hours.toFixed(2)} hours logged</p>
                  <p className="text-[11px] text-[var(--muted)]">{point.entries} work {point.entries === 1 ? 'entry' : 'entries'}</p>
                </div>
              );
            }}
          />
          <Bar dataKey="hours" name="Hours" fill={`url(#hours-${rawId})`} radius={[10, 10, 4, 4]} maxBarSize={30} isAnimationActive={!reduced} animationDuration={600} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BreakdownDonut({
  data,
  currency,
  height = 210,
  totalLabel = 'Verified total',
}: {
  data: { name: string; value: number }[];
  currency: string;
  height?: number;
  totalLabel?: string;
}) {
  const reduced = useReducedMotion();
  const positive = data.filter((d) => d.value > 0);
  if (positive.length === 0) {
    return (
      <div className="flex items-center justify-center text-center" style={{ height }}>
        <p className="text-sm text-[var(--text-2)]">No verified amounts in this range yet.</p>
      </div>
    );
  }
  const total = positive.reduce((sum, d) => sum + d.value, 0);
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row">
      <div className="relative shrink-0" style={{ width: 190, height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={positive}
              dataKey="value"
              nameKey="name"
              innerRadius="64%"
              outerRadius="92%"
              paddingAngle={positive.length > 1 ? 2.5 : 0}
              stroke="none"
              isAnimationActive={!reduced}
              animationDuration={650}
            >
              {positive.map((entry, index) => (
                <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const item = payload[0];
                return (
                  <div style={tooltipBoxStyle()}>
                    <p className="mb-1 text-[11px] text-[var(--text-2)]">{String(item.name)}</p>
                    <p className="text-[12px] font-semibold text-[var(--text)]">{formatMoney(Number(item.value || 0), currency)}</p>
                    <p className="text-[11px] text-[var(--muted)]">{total > 0 ? ((Number(item.value || 0) / total) * 100).toFixed(1) : '0'}% of total</p>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[10px] uppercase tracking-wider text-[var(--muted)]">{totalLabel}</span>
          <span className="tabular font-display text-lg font-bold text-[var(--text)]">{formatMoney(total, currency, { compact: true })}</span>
        </div>
      </div>
      <ul className="w-full min-w-0 space-y-2">
        {positive.map((entry, index) => (
          <li key={entry.name} className="flex items-center justify-between gap-3 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-[var(--text-2)]">
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: CHART_COLORS[index % CHART_COLORS.length] }} />
              <span className="truncate">{entry.name}</span>
            </span>
            <span className="tabular shrink-0 font-medium text-[var(--text)]">
              {formatMoney(entry.value, currency, { compact: true })}
              <span className="ml-1.5 text-[10px] text-[var(--muted)]">{((entry.value / total) * 100).toFixed(0)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProjectBars({
  data,
  currency,
  height = 260,
}: {
  data: { projectId: string; name: string; revenue: number; profit: number; expenses: number }[];
  currency: string;
  height?: number;
}) {
  const reduced = useReducedMotion();
  const rows = data.slice(0, 6);
  const has = rows.some((r) => r.revenue !== 0 || r.expenses !== 0);
  if (!has) {
    return (
      <div className="flex flex-col items-center justify-center text-center" style={{ height }}>
        <p className="text-sm text-[var(--text-2)]">No project-linked verified activity yet.</p>
        <p className="mt-1 text-xs text-[var(--muted)]">Link transactions to a business or project to compare performance.</p>
      </div>
    );
  }
  return (
    <div style={{ width: '100%', height }} role="img" aria-label="Project revenue and profit comparison">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }} barGap={2}>
          <CartesianGrid strokeDasharray="3 5" stroke="var(--chart-grid)" horizontal={false} />
          <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={(v: number) => formatMoney(v, currency, { compact: true })} />
          <YAxis type="category" dataKey="name" width={100} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
          <Tooltip cursor={{ fill: 'rgba(255,255,255,0.05)' }} content={<MoneyTooltip currency={currency} />} />
          <Bar dataKey="revenue" name="Revenue" fill="#a1a1aa" radius={[4, 10, 10, 4]} maxBarSize={12} isAnimationActive={!reduced} animationDuration={600} />
          <Bar dataKey="profit" name="Profit" fill="#e4e4e7" radius={[4, 10, 10, 4]} maxBarSize={12} isAnimationActive={!reduced} animationDuration={600} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MiniBars({ values, color = 'var(--purple)' }: { values: number[]; color?: string }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex h-8 items-end gap-[3px]" aria-hidden="true">
      {values.map((v, i) => (
        <span
          key={i}
          className="w-1.5 rounded-sm opacity-80"
          style={{ height: `${Math.max(8, (v / max) * 100)}%`, background: color }}
        />
      ))}
    </div>
  );
}

export function formatChartValue(value: number, currency: string): string {
  return `${formatMoney(value, currency, { compact: true })} (${formatNumber(value)})`;
}
