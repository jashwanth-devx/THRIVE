import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity as ActivityIcon,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Globe,
  Info,
  Printer,
  Receipt,
  Target,
  TrendingUp,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { cn, formatDateKey, formatHours, formatMoney, formatNumber, formatPreferredMoney, todayKey } from '../../lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  SectionTitle,
  Select,
  Skeleton,
  StatCard,
} from '../../components/ui';
import { ActivityChart, BreakdownDonut, PerformanceChart, ProjectBars } from '../../components/charts';
import type { AnalyticsPayload, GoalItem, Project, SeriesPoint } from '../../shared/types';

const RANGE_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: '3m', label: 'Last 3 months' },
  { key: 'year', label: 'This year' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom' },
];

function buKey(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function csvEscape(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function AnalyticsPage() {
  const { user, fx } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [projectId, setProjectId] = useState(() => searchParams.get('projectId') || '');
  const [range, setRange] = useState('month');
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return todayKey().slice(0, 8) + '01' <= todayKey() ? todayKey().slice(0, 8) + '01' : todayKey();
  });
  const [to, setTo] = useState(todayKey());
  const [appliedCustom, setAppliedCustom] = useState(() => ({ from, to }));
  const [customError, setCustomError] = useState<string | null>(null);
  const [metricView, setMetricView] = useState<'trend' | 'monthly'>('trend');
  const [breakdownTab, setBreakdownTab] = useState<'sources' | 'categories'>('sources');

  const query = useMemo(() => {
    const params = new URLSearchParams({ range });
    if (range === 'custom') {
      params.set('from', appliedCustom.from);
      params.set('to', appliedCustom.to);
    }
    if (projectId) params.set('projectId', projectId);
    return params.toString();
  }, [range, appliedCustom, projectId]);

  const { data, loading, error, reload } = useFetch<AnalyticsPayload>(`/api/analytics?${query}`);
  const projectsFetch = useFetch<{ projects: Project[] }>('/api/projects?scope=mine&includeArchived=1');
  const goalsFetch = useFetch<{ goals: GoalItem[] }>(`/api/goals?scope=mine${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}`);
  const projects = projectsFetch.data?.projects || [];
  const base = data?.baseCurrency || 'INR';

  const changeProject = (value: string) => {
    setProjectId(value);
    const params = new URLSearchParams(searchParams);
    if (value) params.set('projectId', value);
    else params.delete('projectId');
    setSearchParams(params, { replace: true });
  };

  const applyCustom = () => {
    setCustomError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      setCustomError('Choose both dates.');
      return;
    }
    if (from > to) {
      setCustomError('The start date must be before the end date.');
      return;
    }
    if (to > todayKey()) {
      setCustomError('The end date cannot be in the future.');
      return;
    }
    setAppliedCustom({ from, to });
  };

  const money = (value: number, compact = true) => formatPreferredMoney(value, user, fx, { compact }).text;
  const displayConverted = user?.displayCurrency === 'USD' && base !== 'USD';
  const summary = data?.summary;
  const margin = summary && summary.verifiedRevenue > 0 ? (summary.verifiedProfit / summary.verifiedRevenue) * 100 : 0;

  const goalsCompletedInRange = useMemo(() => {
    const goals = goalsFetch.data?.goals || [];
    if (!data) return 0;
    return goals.filter((g) => {
      if (g.status !== 'Completed' || !g.completedAt) return false;
      const key = buKey(g.completedAt);
      return key >= data.range.from && key <= data.range.to;
    }).length;
  }, [goalsFetch.data, data]);

  const projectName = projectId ? projects.find((p) => p.id === projectId)?.name || 'Selected project' : 'All projects';
  const selectedProject = projectId ? projects.find((p) => p.id === projectId) : null;

  const exportCsv = () => {
    if (!data || !summary) return;
    const rows: (string | number)[][] = [];
    rows.push(['THRIVE Analytics Export']);
    rows.push(['Generated at', new Date().toISOString()]);
    rows.push(['Scope', projectId ? projectName : 'All owned projects and records']);
    rows.push(['Range', data.range.label, data.range.from, data.range.to]);
    rows.push(['Reporting currency', data.baseCurrency]);
    rows.push(['Display preference', user?.displayCurrency || 'original']);
    rows.push([]);
    rows.push(['Summary (base currency)', 'Value']);
    const summaryLabels: [string, number][] = [
      ['Verified revenue', summary.verifiedRevenue],
      ['Verified expenses', summary.verifiedExpenses],
      ['Verified profit', summary.verifiedProfit],
      ['Profit margin (%)', Number(margin.toFixed(2))],
      ['Unverified claimed income (draft + pending + rejected)', summary.claimed],
      ['Pending earnings (not counted)', summary.pending],
      ['Rejected earnings (not counted)', summary.rejected],
      ['Draft income (not counted)', summary.draft],
      ['Reversed verified income', summary.reversed],
      ['Pending expenses (not deducted)', summary.pendingExpenses],
      ['Work hours', Number(summary.workHours.toFixed(2))],
      ['Completed tasks', summary.completedTasks],
      ['Completed goals (in range)', goalsCompletedInRange],
      ['Active days', summary.activeDays],
      ['Active businesses', summary.activeBusinesses],
      ['Active projects', summary.activeProjects],
    ];
    summaryLabels.forEach(([label, value]) => rows.push([label, value]));
    rows.push([]);
    rows.push(['Period series', 'Label', 'Verified revenue', 'Verified expenses', 'Verified profit']);
    data.series.forEach((p: SeriesPoint) => rows.push([p.date, p.label, p.revenue, p.expenses, p.profit]));
    rows.push([]);
    rows.push(['Monthly performance', 'Label', 'Verified revenue', 'Verified expenses', 'Verified profit']);
    data.monthly.forEach((p: SeriesPoint) => rows.push([p.date, p.label, p.revenue, p.expenses, p.profit]));
    rows.push([]);
    rows.push(['Project performance', 'Status', 'Verified revenue', 'Verified expenses', 'Verified profit']);
    data.projectPerformance.forEach((p) => rows.push([p.name, p.status, p.revenue, p.expenses, p.profit]));
    rows.push([]);
    rows.push(['Income by source (base currency)', 'Verified revenue']);
    data.sourceBreakdown.forEach((s) => rows.push([s.name, s.value]));
    rows.push([]);
    rows.push(['Expenses by category (base currency)', 'Verified expenses']);
    data.categoryBreakdown.forEach((s) => rows.push([s.name, s.value]));
    rows.push([]);
    rows.push(['Currency breakdown', 'Records', 'Original total', 'Converted total (base)']);
    data.currencyBreakdown.forEach((c) => rows.push([c.currency, c.count, c.originalTotal, c.convertedTotal]));
    rows.push([]);
    rows.push(['Daily activity', 'Hours', 'Entries']);
    data.dailyActivity.forEach((d) => rows.push([d.date, d.hours, d.entries]));
    rows.push([]);
    rows.push(['Notes']);
    rows.push(['Only Verified records are included in verified revenue, verified expenses and verified profit.']);
    rows.push(['Converted amounts are estimates using the exchange rate stored with each record.']);

    const csv = rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `thrive-analytics-${data.range.from}_${data.range.to}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast.success('Analytics CSV exported', 'The export includes the summary and breakdowns for the current range and project filter.');
  };

  const statusRows = summary ? [
    { label: 'Verified revenue (counts)', value: summary.verifiedRevenue, color: '#e4e4e7' },
    { label: 'Pending earnings (excluded)', value: summary.pending, color: '#a1a1aa' },
    { label: 'Rejected earnings (excluded)', value: summary.rejected, color: '#52525b' },
    { label: 'Draft income (excluded)', value: summary.draft, color: '#52525b' },
    { label: 'Reversed verified income', value: summary.reversed, color: '#d4d4d8' },
    { label: 'Pending expenses (not deducted)', value: summary.pendingExpenses, color: '#71717a' },
  ] : [];
  const maxStatus = Math.max(1, ...statusRows.map((r) => r.value));

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      {/* Print-only report header */}
      <div className="mb-6 hidden border-b border-black pb-4 text-black print:block">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em]">THRIVE · verified performance report</p>
        <h1 className="mt-1 text-2xl font-bold">Analytics report — {projectName}</h1>
        <p className="mt-1 text-xs">
          Range: {data ? `${data.range.label} (${data.range.from} to ${data.range.to})` : '—'} · Reporting currency: {base}
          {selectedProject?.status ? ` · Project status: ${selectedProject.status}` : ''}
        </p>
        <p className="mt-1 text-[11px]">Generated {new Date().toLocaleString('en-IN')} by {user?.displayName}. Only Verified records are included in verified totals. Converted amounts are estimates at stored rates.</p>
      </div>

      <div className="print:hidden">
        <PageHeader
          eyebrow="Reports"
          icon={BarChart3}
          title="Analytics"
          description="See verified income, expenses and profit over time, by project, source, category and currency. Pending, rejected, draft and reversed amounts are always separated from verified totals."
          actions={
            <>
              <Button variant="secondary" icon={Download} onClick={exportCsv} disabled={!data}>Export CSV</Button>
              <Button variant="secondary" icon={Printer} onClick={() => window.print()} disabled={!data}>Print report</Button>
            </>
          }
        />

        <Card className="mb-4 p-4">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <span className="field-label">Date range</span>
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
                {RANGE_OPTIONS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => { setRange(option.key); setCustomError(null); }}
                    className={cn(
                      'shrink-0 rounded-xl px-3 py-1.5 text-[12px] font-medium transition',
                      range === option.key
                        ? 'bg-gradient-to-r from-white to-white text-black shadow-[0_8px_20px_-12px_rgba(255,255,255,0.9)]'
                        : 'border border-[var(--border)] bg-[var(--card-2)]/40 text-[var(--text-2)] hover:border-[var(--purple)]/40 hover:text-[var(--text)]'
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="w-full xl:w-[270px]">
              <label className="field-label" htmlFor="analytics-project">Project filter</label>
              <Select id="analytics-project" value={projectId} onChange={(e) => changeProject(e.target.value)} className="h-10">
                <option value="">All my projects & records</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.archivedAt ? ' (archived)' : ''}</option>)}
              </Select>
            </div>
          </div>
          {range === 'custom' && (
            <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border)] pt-3 sm:flex-row sm:items-end">
              <label className="text-[11.5px] text-[var(--text-2)]"><span className="mb-1 block">From</span><Input type="date" value={from} max={to || todayKey()} onChange={(e) => setFrom(e.target.value)} className="h-9 w-full py-1.5 sm:w-[160px]" /></label>
              <label className="text-[11.5px] text-[var(--text-2)]"><span className="mb-1 block">To</span><Input type="date" value={to} max={todayKey()} onChange={(e) => setTo(e.target.value)} className="h-9 w-full py-1.5 sm:w-[160px]" /></label>
              <Button variant="secondary" size="sm" className="h-9" onClick={applyCustom}>Apply range</Button>
              {customError && <span className="text-[11.5px] text-zinc-400 sm:ml-2">{customError}</span>}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--border)] pt-3 text-[11.5px] text-[var(--muted)]">
            <CalendarDays size={13} className="text-[var(--violet)]" />
            {data ? <span>{data.range.label}: <span className="font-medium text-[var(--text-2)]">{formatDateKey(data.range.from)} – {formatDateKey(data.range.to)}</span></span> : <Skeleton className="h-3 w-40" />}
            <span>·</span>
            <span>Scope: <span className="font-medium text-[var(--text-2)]">{projectId ? projectName : 'All your projects and unlinked records'}</span></span>
            <span>·</span>
            <span>Reporting currency: <span className="font-medium text-[var(--text-2)]">{base}</span></span>
            {displayConverted && <><span>·</span><span>Display preference: USD (≈ estimates) — charts use {base}</span></>}
            {projectId && <button type="button" onClick={() => changeProject('')} className="font-medium text-[var(--violet)] hover:underline">Clear project filter</button>}
          </div>
        </Card>
      </div>

      {projectId && selectedProject?.archivedAt && (
        <Alert tone="info" icon={Info} className="mb-4">This project is archived. Historical analytics remain available; no new transactions can be linked to it.</Alert>
      )}

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
          <Skeleton className="mt-4 h-96 rounded-2xl" />
        </>
      ) : data && summary ? (
        <>
          {/* Summary */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <StatCard label="Verified revenue" value={money(summary.verifiedRevenue)} icon={TrendingUp} tone="purple" sub={`Approved income − reversals (${money(summary.reversed)})`} />
            <StatCard label="Verified expenses" value={money(summary.verifiedExpenses)} icon={Receipt} tone="amber" sub="Approved costs only" />
            <StatCard label="Verified profit" value={money(summary.verifiedProfit)} icon={Wallet} tone={summary.verifiedProfit >= 0 ? 'green' : 'red'} sub="Verified revenue − verified expenses" />
            <StatCard label="Profit margin" value={summary.verifiedRevenue > 0 ? `${margin.toFixed(1)}%` : '—'} icon={BarChart3} tone="green" sub={summary.verifiedRevenue > 0 ? 'Verified profit ÷ verified revenue' : 'No verified revenue in range'} />
            <StatCard label="Pending earnings" value={money(summary.pending)} icon={Clock} tone="amber" sub="Not counted in verified totals" />
            <StatCard label="Rejected earnings" value={money(summary.rejected)} icon={XCircle} tone="red" sub="Excluded from every verified total" />
            <StatCard label="Pending expenses" value={money(summary.pendingExpenses)} icon={Receipt} tone="amber" sub="Not deducted from profit yet" />
            <StatCard label="Work hours" value={formatHours(summary.workHours)} icon={ActivityIcon} tone="blue" sub={`${summary.activeDays} active day${summary.activeDays === 1 ? '' : 's'}`} />
            <StatCard label="Tasks completed" value={summary.completedTasks} icon={CheckCircle2} tone="green" sub="Completed in this range" />
            <StatCard label="Goals completed" value={goalsFetch.loading && !goalsFetch.data ? '…' : goalsCompletedInRange} icon={Target} tone="purple" sub={`${projectId ? 'Linked to this project' : 'All your goals'} · completed in range`} />
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-[var(--muted)]">
            <span>Unverified claimed income: <span className="font-medium text-[var(--text-2)]">{money(summary.claimed)}</span> = draft {money(summary.draft)} + pending {money(summary.pending)} + rejected {money(summary.rejected)}</span>
            {displayConverted && <span>≈ Money figures are converted estimates from {base} reporting currency for display; all calculations use stored {base} values.</span>}
            {loading && <span className="inline-flex items-center gap-1"><span className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--violet)] border-t-transparent" /> Updating…</span>}
          </div>

          {/* Main charts */}
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="min-w-0 p-5 lg:col-span-2">
              <SectionTitle
                title="Income, expenses & net profit"
                subtitle="Only Verified income, Verified expenses and linked reversals appear. Hover for exact values in reporting currency."
                action={
                  <div className="flex rounded-full border border-[var(--border)] bg-[var(--card-2)]/40 p-0.5">
                    {(['trend', 'monthly'] as const).map((v) => (
                      <button key={v} type="button" onClick={() => setMetricView(v)} className={cn('rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition', metricView === v ? 'bg-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]')}>{v === 'trend' ? 'By period' : 'Monthly'}</button>
                    ))}
                  </div>
                }
              />
              <div className="mt-4">
                {metricView === 'trend'
                  ? <PerformanceChart data={data.series} baseCurrency={base} height={300} />
                  : <PerformanceChart data={data.monthly} baseCurrency={base} variant="bars" height={300} />}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-2)]">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#a1a1aa]" /> {metricView === 'trend' ? data.range.label : 'Monthly'} verified revenue</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-zinc-300" /> Verified expenses</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-zinc-300" /> Verified profit</span>
              </div>
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Record status breakdown" subtitle="How claims split between verified and unverified buckets." icon={FileText} />
              <div className="mt-4 space-y-3">
                {statusRows.map((row) => (
                  <div key={row.label}>
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="text-[var(--text-2)]">{row.label}</span>
                      <span className="tabular shrink-0 font-semibold text-[var(--text)]">{money(row.value)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(row.value > 0 ? 3 : 0, (row.value / maxStatus) * 100)}%`, background: row.color }} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3 text-[11px] leading-relaxed text-[var(--text-2)]">
                <strong className="text-[var(--text)]">Profit = Verified revenue − Verified expenses.</strong> Pending, draft and rejected income never count. Pending expenses are not deducted. Reversals reduce the relevant verified total immediately.
              </div>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card className="min-w-0 p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <SectionTitle title="Revenue and expense breakdown" subtitle="Verified amounts in reporting currency." icon={Globe} />
                <div className="flex shrink-0 rounded-lg border border-[var(--border)] bg-[var(--card-2)]/40 p-0.5">
                  {(['sources', 'categories'] as const).map((v) => (
                    <button key={v} type="button" onClick={() => setBreakdownTab(v)} className={cn('rounded-md px-2.5 py-1 text-[11px] font-medium transition', breakdownTab === v ? 'bg-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]')}>{v === 'sources' ? 'Income source' : 'Expense category'}</button>
                  ))}
                </div>
              </div>
              <div className="mt-4">
                <BreakdownDonut
                  data={breakdownTab === 'sources' ? data.sourceBreakdown : data.categoryBreakdown}
                  currency={base}
                  totalLabel={breakdownTab === 'sources' ? 'Verified revenue' : 'Verified expenses'}
                  height={220}
                />
              </div>
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Currency breakdown" subtitle="INR and USD are stored separately and never added directly." icon={Globe} />
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[380px] text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-[0.12em] text-[var(--muted)]">
                      <th className="py-2 pr-2 font-semibold">Currency</th>
                      <th className="px-2 py-2 text-right font-semibold">Records</th>
                      <th className="px-2 py-2 text-right font-semibold">Original total</th>
                      <th className="py-2 pl-2 text-right font-semibold">Converted ({base})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {data.currencyBreakdown.map((row) => (
                      <tr key={row.currency}>
                        <td className="py-2.5 pr-2"><span className="inline-flex items-center gap-1.5 font-semibold"><span className={cn('flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold', row.currency === 'INR' ? 'bg-zinc-300/10 text-zinc-300' : 'bg-zinc-300/10 text-zinc-300')}>{row.currency === 'INR' ? '₹' : '$'}</span>{row.currency}</span></td>
                        <td className="tabular px-2 py-2.5 text-right text-[var(--text-2)]">{formatNumber(row.count)}</td>
                        <td className="tabular px-2 py-2.5 text-right font-medium">{formatMoney(row.originalTotal, row.currency, { decimals: false })}</td>
                        <td className="tabular py-2.5 pl-2 text-right font-semibold">{formatMoney(row.convertedTotal, base, { decimals: false })}</td>
                      </tr>
                    ))}
                    {data.currencyBreakdown.length === 0 && (
                      <tr><td colSpan={4} className="py-6 text-center text-[12px] text-[var(--muted)]">No verified income in this range.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[10.5px] leading-relaxed text-[var(--muted)]">Converted totals are estimates using the conversion rate and rate date stored with each record at submission. Historical conversions are not recalculated when exchange rates change. Pending and rejected records are excluded from this table.</p>
              <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 text-[11px] text-[var(--text-2)]">
                Active: <strong className="text-[var(--text)]">{summary.activeBusinesses}</strong> business{summary.activeBusinesses === 1 ? '' : 'es'} and <strong className="text-[var(--text)]">{summary.activeProjects}</strong> project{summary.activeProjects === 1 ? '' : 's'} in this scope.
              </div>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card className="min-w-0 p-5">
              <SectionTitle title="Work hours" subtitle="Hours logged from activity entries in this range. Grouped by month for long ranges." icon={ActivityIcon} />
              <div className="mt-4">
                <ActivityChart data={data.dailyActivity} height={240} />
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--muted)]">
                <span>Total: <span className="font-semibold text-[var(--text-2)]">{formatHours(summary.workHours)}</span></span>
                <span>Active days: <span className="font-semibold text-[var(--text-2)]">{summary.activeDays}</span></span>
                <span>Tasks completed: <span className="font-semibold text-[var(--text-2)]">{summary.completedTasks}</span></span>
              </div>
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Project performance" subtitle="Verified revenue vs verified profit by project." icon={BarChart3} />
              <div className="mt-4">
                <ProjectBars data={data.projectPerformance} currency={base} height={240} />
              </div>
            </Card>
          </div>

          {/* Performance comparison table */}
          <Card className="mt-4 overflow-hidden">
            <div className="border-b border-[var(--border)] px-4 py-4 sm:px-5">
              <SectionTitle title="Performance comparison by project" subtitle="Compare verified revenue, expenses, profit and margin. Only projects with verified activity in this scope appear." icon={BarChart3} />
            </div>
            {data.projectPerformance.length === 0 ? (
              <EmptyState icon={BarChart3} title="No project-linked verified activity in this range." description="Link income and expenses to a business or project to compare performance here." action={<Link to="/app/projects"><Button variant="secondary" size="sm">Open projects</Button></Link>} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[10.5px] uppercase tracking-[0.12em] text-[var(--muted)]">
                      <th className="px-4 py-3 font-semibold sm:px-5">Project</th>
                      <th className="px-3 py-3 font-semibold">Status</th>
                      <th className="px-3 py-3 text-right font-semibold">Verified revenue</th>
                      <th className="px-3 py-3 text-right font-semibold">Verified expenses</th>
                      <th className="px-3 py-3 text-right font-semibold">Verified profit</th>
                      <th className="px-3 py-3 text-right font-semibold">Margin</th>
                      <th className="px-4 py-3 text-right font-semibold sm:px-5">Analyse</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {data.projectPerformance.map((p) => {
                      const pMargin = p.revenue > 0 ? (p.profit / p.revenue) * 100 : null;
                      return (
                        <tr key={p.projectId} className={cn('text-[12.5px] transition hover:bg-[var(--purple-soft)]/20', projectId === p.projectId && 'bg-[var(--purple-soft)]/25')}>
                          <td className="px-4 py-3 font-medium sm:px-5"><Link to={`/app/projects/${p.projectId}`} className="hover:text-[var(--violet)]">{p.name}</Link></td>
                          <td className="px-3 py-3"><Badge tone={p.status === 'Active' ? 'green' : 'neutral'}>{p.status}</Badge></td>
                          <td className="tabular px-3 py-3 text-right">{formatMoney(p.revenue, base, { compact: true })}</td>
                          <td className="tabular px-3 py-3 text-right text-zinc-300">{formatMoney(p.expenses, base, { compact: true })}</td>
                          <td className={cn('tabular px-3 py-3 text-right font-semibold', p.profit >= 0 ? 'text-zinc-300' : 'text-zinc-400')}>{formatMoney(p.profit, base, { compact: true })}</td>
                          <td className="tabular px-3 py-3 text-right text-[var(--text-2)]">{pMargin === null ? '—' : `${pMargin.toFixed(1)}%`}</td>
                          <td className="px-4 py-3 text-right sm:px-5">
                            <Button variant="secondary" size="sm" onClick={() => changeProject(projectId === p.projectId ? '' : p.projectId)}>{projectId === p.projectId ? 'Show all' : 'Analyse'}</Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="mt-4 flex items-start gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card)]/45 px-4 py-3 text-[11px] leading-relaxed text-[var(--muted)]">
            <Info size={14} className="mt-0.5 shrink-0 text-[var(--violet)]" />
            <span>Report notes: only Verified income, Verified expenses and linked reversals count toward verified totals. Pending, Under Review, Rejected, Disputed, Draft and Reversed claims are excluded. Currency conversions use the rate stored with each record (base: {base}). XP and goal progress never affect financial totals. {projectId ? 'Scope is limited to the selected project.' : 'Scope covers records you own; use the project filter to focus on one project.'}</span>
          </div>
        </>
      ) : null}
    </div>
  );
}
