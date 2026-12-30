import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  Plus,
  Receipt,
  RefreshCw,
  Repeat,
  RotateCcw,
  Search,
  ShieldCheck,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebounced, useFetch } from '../../lib/hooks';
import { api, downloadFromApi, errorMessage } from '../../lib/api';
import { cn, formatDateKey, formatMoney, formatPercent } from '../../lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Progress,
  SectionTitle,
  Select,
  Skeleton,
  StatCard,
  StatusBadge,
  TableSkeleton,
} from '../../components/ui';
import { BreakdownDonut, PerformanceChart } from '../../components/charts';
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, TRANSACTION_STATUSES } from '../../shared/validation';
import type { AnalyticsPayload, Project, Transaction } from '../../shared/types';

type TxType = 'income' | 'expense';
type RangeKey = 'today' | 'week' | 'month' | 'last_month' | '3m' | 'year' | 'all' | 'custom';

interface TxListResponse {
  rows: Transaction[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

interface FinanceSummary {
  baseCurrency: string;
  range: { key: string; from: string; to: string; label: string };
  groups: Record<string, Record<string, { count: number; total: number; originals: Record<string, number> }>>;
}

interface BudgetResponse {
  baseCurrency: string;
  month: string;
  range: { from: string; to: string };
  budgets: { id: string; category: string; monthlyLimit: number; currency: string; verifiedSpent: number; pendingSpent: number; utilization: number; remaining: number }[];
}

interface RecurringItem {
  id: string;
  projectId: string | null;
  projectName: string | null;
  category: string;
  amount: number;
  currency: 'INR' | 'USD';
  paymentMethod: string;
  description: string;
  frequency: 'weekly' | 'monthly' | 'yearly';
  nextDate: string;
  endDate: string | null;
  isActive: boolean;
  lastRunDate: string | null;
}

interface RecurringResponse {
  recurring: RecurringItem[];
  created: number;
  blockedByReceiptRule: boolean;
  receiptsRequired: boolean;
}

const RANGE_OPTIONS: { key: RangeKey; label: string }[] = [
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: '3m', label: 'Last 3 months' },
  { key: 'year', label: 'This year' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom dates' },
];

function sumStatus(summary: FinanceSummary | null, type: 'income' | 'expense' | 'reversal', statuses: string[]): number {
  if (!summary) return 0;
  const group = summary.groups?.[type] || {};
  return statuses.reduce((acc, status) => acc + (group[status]?.total || 0), 0);
}

function countStatus(summary: FinanceSummary | null, type: 'income' | 'expense' | 'reversal', statuses: string[]): number {
  if (!summary) return 0;
  const group = summary.groups?.[type] || {};
  return statuses.reduce((acc, status) => acc + (group[status]?.count || 0), 0);
}

function RangeFilter({
  range,
  setRange,
  from,
  setFrom,
  to,
  setTo,
}: {
  range: RangeKey;
  setRange: (v: RangeKey) => void;
  from: string;
  setFrom: (v: string) => void;
  to: string;
  setTo: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div>
        <label className="field-label" htmlFor="finance-range">Date range</label>
        <Select id="finance-range" value={range} onChange={(e) => setRange(e.target.value as RangeKey)} className="h-10 w-[150px]">
          {RANGE_OPTIONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </Select>
      </div>
      {range === 'custom' && (
        <>
          <div>
            <label className="field-label" htmlFor="finance-from">From</label>
            <Input id="finance-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="h-10 w-[140px]" />
          </div>
          <div>
            <label className="field-label" htmlFor="finance-to">To</label>
            <Input id="finance-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-10 w-[140px]" />
          </div>
        </>
      )}
    </div>
  );
}

function FinanceWorkspace({ type }: { type: TxType }) {
  const { user, fx } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const isIncome = type === 'income';
  const [range, setRange] = useState<RangeKey>(() => (searchParams.get('range') as RangeKey) || 'month');
  const [from, setFrom] = useState(() => searchParams.get('from') || '');
  const [to, setTo] = useState(() => searchParams.get('to') || '');
  const [currency, setCurrency] = useState(() => searchParams.get('currency') || '');
  const [status, setStatus] = useState(() => searchParams.get('status') || '');
  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const debouncedQ = useDebounced(q, 300);

  useEffect(() => setPage(1), [type, range, from, to, currency, status, debouncedQ]);

  const rangeParams = useMemo(() => {
    const p = new URLSearchParams();
    p.set('range', range);
    if (range === 'custom') {
      if (from) p.set('from', from);
      if (to) p.set('to', to);
    }
    return p;
  }, [range, from, to]);

  const summaryFetch = useFetch<FinanceSummary>(`/api/finance/summary?${rangeParams.toString()}${currency ? `&currency=${currency}` : ''}`);
  const analyticsFetch = useFetch<AnalyticsPayload>(`/api/analytics?${rangeParams.toString()}`);
  const summary = summaryFetch.data;
  const base = summary?.baseCurrency || analyticsFetch.data?.baseCurrency || 'INR';

  const listQuery = useMemo(() => {
    const p = new URLSearchParams();
    p.set('type', type);
    p.set('limit', '15');
    p.set('page', String(page));
    p.set('sort', 'date_desc');
    if (debouncedQ.trim()) p.set('q', debouncedQ.trim());
    if (currency) p.set('currency', currency);
    if (status) p.set('status', status === 'Pending' ? 'review' : status === 'PendingHold' ? 'Pending' : status);
    if (range !== 'all') {
      p.set('range', range);
      if (range === 'custom') {
        if (from) p.set('from', from);
        if (to) p.set('to', to);
      }
    }
    return p.toString();
  }, [type, page, debouncedQ, currency, status, range, from, to]);
  const listFetch = useFetch<TxListResponse>(`/api/transactions?${listQuery}`);
  const rows = listFetch.data?.rows || [];

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadFromApi(`/api/transactions/export.csv?${listQuery.replace(/page=\d+&?/, '')}`, `${type}-transactions.csv`);
      toast.success('CSV exported', 'The export uses your current filters and only records you can access.');
    } catch (error) {
      toast.error('Export failed', errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const exportExcel = async () => {
    setExporting(true);
    try {
      await downloadFromApi(`/api/transactions/export.xls?${listQuery.replace(/page=\d+&?/, '')}`, `${type}-transactions.xls`);
      toast.success('Excel exported', 'The spreadsheet uses your current filters and only records you can access.');
    } catch (error) {
      toast.error('Export failed', errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const groups: { label: string; statuses: string[]; icon: typeof CheckCircle2; tone: 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'neutral'; hint: string }[] = isIncome
    ? [
        { label: 'Verified earnings', statuses: ['Verified'], icon: CheckCircle2, tone: 'green', hint: 'Approved income minus linked reversals. Counts toward profit and leaderboards.' },
        { label: 'Pending earnings', statuses: ['Pending', 'Under Review'], icon: Clock, tone: 'amber', hint: 'Waiting for proof review. Never counted in verified totals.' },
        { label: 'Disputed earnings', statuses: ['Disputed'], icon: ShieldCheck, tone: 'purple', hint: 'Rejected or flagged income with an open member dispute.' },
        { label: 'Rejected earnings', statuses: ['Rejected'], icon: XCircle, tone: 'red', hint: 'Rejected claims. Excluded from every verified total.' },
        { label: 'Reversed earnings', statuses: ['Reversed'], icon: RotateCcw, tone: 'blue', hint: 'Verified income later reversed. Reduces verified totals permanently.' },
      ]
    : [
        { label: 'Verified expenses', statuses: ['Verified'], icon: CheckCircle2, tone: 'green', hint: 'Approved business costs. Deducted from verified revenue.' },
        { label: 'Pending expenses', statuses: ['Pending', 'Under Review'], icon: Clock, tone: 'amber', hint: 'Waiting for review. Not deducted until verified.' },
        { label: 'Disputed expenses', statuses: ['Disputed'], icon: ShieldCheck, tone: 'purple', hint: 'Expense claims with an open dispute.' },
        { label: 'Rejected expenses', statuses: ['Rejected'], icon: XCircle, tone: 'red', hint: 'Rejected expenses. Never deducted.' },
        { label: 'Reversed expenses', statuses: ['Reversed'], icon: RotateCcw, tone: 'blue', hint: 'Reversed expenses are excluded from verified totals.' },
      ];

  const submittedTotal =
    sumStatus(summary, isIncome ? 'income' : 'expense', ['Pending', 'Under Review', 'Verified', 'Rejected', 'Disputed', 'Reversed']) +
    (isIncome ? sumStatus(summary, 'reversal', ['Reversed']) : 0);
  const submittedCount =
    countStatus(summary, isIncome ? 'income' : 'expense', ['Pending', 'Under Review', 'Verified', 'Rejected', 'Disputed', 'Reversed']) +
    (isIncome ? countStatus(summary, 'reversal', ['Reversed']) : 0);

  const breakdown = isIncome ? analyticsFetch.data?.sourceBreakdown || [] : analyticsFetch.data?.categoryBreakdown || [];

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow={isIncome ? 'Revenue' : 'Spending'}
        icon={isIncome ? Wallet : Receipt}
        title={isIncome ? 'Earnings' : 'Expenses'}
        description={
          isIncome
            ? 'Every earning needs private evidence. Only Verified income counts toward profit, analytics and leaderboards.'
            : 'Track business costs, budgets and recurring payments. Expenses never count as revenue and receipts stay private.'
        }
        actions={
          <>
            <Button variant="secondary" icon={Download} loading={exporting} onClick={() => void exportCsv()}>CSV</Button>
            <Button variant="secondary" icon={Download} loading={exporting} onClick={() => void exportExcel()}>Excel</Button>
            <Link to={`/app/transactions/new?type=${type}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-white to-white px-4 text-[13px] font-semibold text-black shadow-[0_14px_34px_-16px_rgba(255,255,255,0.9)] magnetic-btn">
              <Plus size={16} /> {isIncome ? 'New earning' : 'New expense'}
            </Link>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)]/60 p-3.5">
        <RangeFilter range={range} setRange={setRange} from={from} setFrom={setFrom} to={to} setTo={setTo} />
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="field-label" htmlFor="finance-currency">Currency</label>
            <Select id="finance-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className="h-10 w-[120px]">
              <option value="">All</option>
              <option value="INR">INR ₹</option>
              <option value="USD">USD $</option>
            </Select>
          </div>
          <div>
            <label className="field-label" htmlFor="finance-status">Status</label>
            <Select id="finance-status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 w-[150px]">
              <option value="">All statuses</option>
              {TRANSACTION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </div>
          <div className="relative">
            <label className="field-label" htmlFor="finance-search">Search</label>
            <Search size={14} className="pointer-events-none absolute left-3 top-[31px] text-[var(--muted)]" />
            <Input id="finance-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Description, reference, client" className="h-10 w-[220px] pl-9" />
          </div>
        </div>
      </div>

      {summaryFetch.error && !summary ? (
        <ErrorState message={summaryFetch.error} onRetry={summaryFetch.reload} />
      ) : !summary ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
      ) : (
        <>
          <p className="mb-2 text-[11.5px] text-[var(--muted)]">
            {summary.range.label} · {formatDateKey(summary.range.from)} – {formatDateKey(summary.range.to)} · totals converted to {base} using recorded exchange rates{currency ? ` · filtered to ${currency} originals` : ''}. Display preference: {(user?.displayCurrency || 'original') === 'original' ? 'original currency' : user?.displayCurrency}.
          </p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label={isIncome ? 'Total submitted' : 'Total claimed'} value={formatMoney(submittedTotal, base, { compact: true })} icon={TrendingUp} tone="neutral" sub={`${submittedCount} record${submittedCount === 1 ? '' : 's'} · converted estimate`} />
            {groups.map((g) => (
              <StatCard
                key={g.label}
                label={g.label}
                value={formatMoney(sumStatus(summary, isIncome ? 'income' : 'expense', g.statuses), base, { compact: true })}
                icon={g.icon}
                tone={g.tone}
                sub={`${countStatus(summary, isIncome ? 'income' : 'expense', g.statuses)} record${countStatus(summary, isIncome ? 'income' : 'expense', g.statuses) === 1 ? '' : 's'} · ${g.hint}`}
                title={g.hint}
              />
            ))}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1.45fr_0.55fr]">
            <Card className="min-w-0 p-5">
              <SectionTitle
                title={isIncome ? 'Earnings trend' : 'Expense trend'}
                subtitle="Verified revenue, verified expenses and verified net profit in the reporting currency. Hover for exact values."
              />
              <div className="mt-4">
                <PerformanceChart data={analyticsFetch.data?.series || []} baseCurrency={base} height={290} />
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-2)]">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#a1a1aa]" /> Verified revenue</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-zinc-300" /> Verified expenses</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-zinc-300" /> Verified profit</span>
              </div>
            </Card>
            <Card className="min-w-0 p-5">
              <SectionTitle title={isIncome ? 'Income by source' : 'Expenses by category'} subtitle="Verified amounts in reporting currency." />
              <div className="mt-4">
                <BreakdownDonut data={breakdown} currency={base} totalLabel={isIncome ? 'Verified revenue' : 'Verified expenses'} height={230} />
              </div>
            </Card>
          </div>

          <Card className="mt-4 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="font-display text-[14px] font-semibold">{isIncome ? 'Earnings records' : 'Expense records'}</h2>
                <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">{listFetch.data ? `${listFetch.data.total} record${listFetch.data.total === 1 ? '' : 's'}` : 'Loading records'}{debouncedQ ? ` matching “${debouncedQ}”` : ''}</p>
              </div>
              <Link to={`/app/transactions?type=${type}`} className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--violet)] hover:underline">Open full ledger <ArrowUpRight size={13} /></Link>
            </div>
            {listFetch.error && !listFetch.data ? (
              <div className="p-5"><ErrorState message={listFetch.error} onRetry={listFetch.reload} /></div>
            ) : listFetch.loading && !listFetch.data ? (
              <TableSkeleton rows={5} />
            ) : rows.length === 0 ? (
              <EmptyState
                icon={isIncome ? Wallet : Receipt}
                title={isIncome ? 'No earnings match these filters.' : 'No expenses match these filters.'}
                description="Change the date range or filters, or add a new record with private evidence."
                action={<Link to={`/app/transactions/new?type=${type}`}><Button size="sm" icon={Plus}>{isIncome ? 'New earning' : 'New expense'}</Button></Link>}
              />
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {rows.map((tx) => (
                  <li key={tx.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5 transition hover:bg-[var(--card-2)]/40 sm:px-5">
                    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border)]', isIncome ? 'bg-zinc-300/10 text-zinc-300' : 'bg-zinc-300/10 text-zinc-300')}>
                      {isIncome ? <Wallet size={16} /> : <Receipt size={16} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <Link to={`/app/transactions/${tx.id}`} className="block truncate text-[13px] font-semibold text-[var(--text)] hover:text-[var(--violet)]">{tx.description}</Link>
                      <span className="mt-0.5 block truncate text-[11px] text-[var(--muted)]">
                        {tx.ref} · {formatDateKey(tx.originalDate)} · {isIncome ? tx.source || 'Income' : tx.category || 'Expense'} · {tx.paymentMethod || '—'}{tx.projectName ? ` · ${tx.projectName}` : ''}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="tabular block text-[13px] font-semibold text-[var(--text)]">{formatMoney(tx.originalAmount ?? tx.amount, tx.originalCurrency || tx.currency)}</span>
                      {(tx.originalCurrency || tx.currency) !== base && tx.convertedAmount != null && (
                        <span className="tabular block text-[10.5px] text-[var(--muted)]">≈ {formatMoney(tx.convertedAmount, base)}</span>
                      )}
                    </span>
                    <StatusBadge status={tx.status} />
                  </li>
                ))}
              </ul>
            )}
            {listFetch.data && listFetch.data.pages > 1 && (
              <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3 text-[12px] text-[var(--text-2)] sm:px-5">
                <span>Page {listFetch.data.page} of {listFetch.data.pages}</span>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
                  <Button variant="secondary" size="sm" disabled={page >= listFetch.data.pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
                </div>
              </div>
            )}
          </Card>

          {isIncome ? (
            <Alert tone="purple" icon={ShieldCheck} title="How verification works" className="mt-4">
              New earnings stay <strong>Pending</strong> until an administrator reviews the private proof. Automated checks (duplicates, OCR text, amount and date comparison) only add signals; they never approve a record. Small or low-risk claims can also be checked automatically, but a human always makes the final decision. Claims above the admin-set value threshold always require manual review.
            </Alert>
          ) : (
            <ExpenseTools
              projects={[]}
              onGenerated={() => {
                listFetch.reload();
                summaryFetch.reload();
                analyticsFetch.reload();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

function ExpenseTools({ onGenerated }: { projects: Project[]; onGenerated: () => void }) {
  const toast = useToast();
  const budgetFetch = useFetch<BudgetResponse>('/api/budgets');
  const recurringFetch = useFetch<RecurringResponse>('/api/recurring-expenses');
  const projectsFetch = useFetch<{ projects: Project[] }>('/api/projects?scope=mine&includeArchived=1');
  const projects = projectsFetch.data?.projects || [];
  const [budgetCategory, setBudgetCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [budgetLimit, setBudgetLimit] = useState('');
  const [budgetCurrency, setBudgetCurrency] = useState<'INR' | 'USD'>('INR');
  const [budgetBusy, setBudgetBusy] = useState(false);
  const [showRecurringForm, setShowRecurringForm] = useState(false);
  const [recurringBusy, setRecurringBusy] = useState(false);
  const [recForm, setRecForm] = useState({
    category: EXPENSE_CATEGORIES[0] as string,
    amount: '',
    currency: 'INR' as 'INR' | 'USD',
    paymentMethod: PAYMENT_METHODS[0] as string,
    description: '',
    projectId: '',
    frequency: 'monthly' as 'weekly' | 'monthly' | 'yearly',
    nextDate: new Date().toISOString().slice(0, 10),
    endDate: '',
  });
  const generatedOnce = useMemo(() => ({ done: false }), []);

  useEffect(() => {
    if (recurringFetch.data && recurringFetch.data.created > 0 && !generatedOnce.done) {
      generatedOnce.done = true;
      toast.info('Recurring expenses generated', `${recurringFetch.data.created} pending expense${recurringFetch.data.created === 1 ? '' : 's'} created. Add receipts if needed and wait for review.`);
      onGenerated();
    }
  }, [recurringFetch.data, generatedOnce, onGenerated, toast]);

  const saveBudget = async (event: FormEvent) => {
    event.preventDefault();
    if (!budgetLimit || Number(budgetLimit) <= 0) {
      toast.error('Enter a budget limit greater than zero.');
      return;
    }
    setBudgetBusy(true);
    try {
      await api('/api/budgets', { method: 'PUT', body: { category: budgetCategory, monthlyLimit: budgetLimit, currency: budgetCurrency } });
      toast.success('Budget saved', `${budgetCategory} budget stored in the reporting currency.`);
      setBudgetLimit('');
      budgetFetch.reload();
    } catch (error) {
      toast.error('Could not save budget', errorMessage(error));
    } finally {
      setBudgetBusy(false);
    }
  };

  const removeBudget = async (id: string) => {
    try {
      await api(`/api/budgets/${id}`, { method: 'DELETE' });
      toast.success('Budget removed');
      budgetFetch.reload();
    } catch (error) {
      toast.error('Could not remove budget', errorMessage(error));
    }
  };

  const createRecurring = async (event: FormEvent) => {
    event.preventDefault();
    setRecurringBusy(true);
    try {
      const res = await api<RecurringResponse>('/api/recurring-expenses', {
        method: 'POST',
        body: {
          category: recForm.category,
          amount: recForm.amount,
          currency: recForm.currency,
          paymentMethod: recForm.paymentMethod,
          description: recForm.description,
          projectId: recForm.projectId || undefined,
          frequency: recForm.frequency,
          nextDate: recForm.nextDate,
          endDate: recForm.endDate || undefined,
        },
      });
      toast.success('Recurring expense saved', res.created > 0 ? `${res.created} due expense generated.` : 'It will create a Pending expense on its next date.');
      setShowRecurringForm(false);
      setRecForm({ ...recForm, amount: '', description: '', endDate: '', projectId: '' });
      recurringFetch.setData(res);
      if (res.created > 0) onGenerated();
    } catch (error) {
      toast.error('Could not save recurring expense', errorMessage(error));
    } finally {
      setRecurringBusy(false);
    }
  };

  const toggleRecurring = async (rule: RecurringItem) => {
    try {
      await api(`/api/recurring-expenses/${rule.id}`, {
        method: 'PATCH',
        body: {
          category: rule.category,
          amount: rule.amount,
          currency: rule.currency,
          paymentMethod: rule.paymentMethod,
          description: rule.description,
          projectId: rule.projectId || undefined,
          frequency: rule.frequency,
          nextDate: rule.nextDate,
          endDate: rule.endDate || undefined,
          isActive: !rule.isActive,
        },
      });
      toast.success(rule.isActive ? 'Recurring expense paused' : 'Recurring expense resumed');
      recurringFetch.reload();
    } catch (error) {
      toast.error('Could not update recurring expense', errorMessage(error));
    }
  };

  const deleteRecurring = async (id: string) => {
    try {
      await api(`/api/recurring-expenses/${id}`, { method: 'DELETE' });
      toast.success('Recurring expense deleted', 'Existing generated expenses stay in your ledger.');
      recurringFetch.reload();
    } catch (error) {
      toast.error('Could not delete recurring expense', errorMessage(error));
    }
  };

  const budgets = budgetFetch.data?.budgets || [];
  const recurring = recurringFetch.data?.recurring || [];
  const base = budgetFetch.data?.baseCurrency || 'INR';

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <Card className="min-w-0 p-5">
        <SectionTitle title="Monthly budgets" subtitle={`Budgets are tracked in ${base} (reporting currency) and compare against Verified expenses this month.`} icon={Target} />
        {budgetFetch.error && !budgetFetch.data ? (
          <div className="mt-3"><ErrorState message={budgetFetch.error} onRetry={budgetFetch.reload} /></div>
        ) : (
          <>
            <div className="mt-4 space-y-3">
              {budgets.length === 0 && <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-5 text-center text-[12px] text-[var(--muted)]">No budgets yet. Add a category limit below to track utilization.</p>}
              {budgets.map((b) => (
                <div key={b.id} className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[12.5px] font-semibold">{b.category}</p>
                    <div className="flex items-center gap-2">
                      <span className="tabular text-[11.5px] text-[var(--text-2)]">{formatMoney(b.verifiedSpent, b.currency, { compact: true })} / {formatMoney(b.monthlyLimit, b.currency, { compact: true })}</span>
                      <button type="button" onClick={() => void removeBudget(b.id)} className="rounded-lg p-1.5 text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400" aria-label={`Remove ${b.category} budget`}><Trash2 size={13} /></button>
                    </div>
                  </div>
                  <div className="mt-2"><Progress value={Math.min(100, b.utilization)} color={b.utilization > 100 ? '#52525b' : b.utilization > 80 ? '#a1a1aa' : '#e4e4e7'} /></div>
                  <p className="mt-1.5 text-[10.5px] text-[var(--muted)]">
                    {formatPercent(b.utilization, 0)} used · {b.utilization > 100 ? `${formatMoney(Math.abs(b.remaining), b.currency)} over budget` : `${formatMoney(b.remaining, b.currency)} remaining`} · pending {formatMoney(b.pendingSpent, b.currency, { compact: true })}
                  </p>
                </div>
              ))}
            </div>
            <form onSubmit={(e) => void saveBudget(e)} className="mt-4 grid gap-2 border-t border-[var(--border)] pt-4 sm:grid-cols-[1fr_120px_92px_auto]">
              <Field label="Category"><Select value={budgetCategory} onChange={(e) => setBudgetCategory(e.target.value)} className="h-10">{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
              <Field label="Monthly limit"><Input value={budgetLimit} onChange={(e) => setBudgetLimit(e.target.value)} inputMode="decimal" placeholder="10000" className="h-10" /></Field>
              <Field label="Currency"><Select value={budgetCurrency} onChange={(e) => setBudgetCurrency(e.target.value as 'INR' | 'USD')} className="h-10"><option value="INR">INR</option><option value="USD">USD</option></Select></Field>
              <div className="flex items-end"><Button type="submit" size="sm" loading={budgetBusy} className="h-10 w-full">Set budget</Button></div>
            </form>
          </>
        )}
      </Card>

      <Card className="min-w-0 p-5">
        <SectionTitle
          title="Recurring expenses"
          subtitle="Due templates create a Pending expense in your ledger. They never skip review or auto-verify."
          icon={Repeat}
          action={<Button variant="secondary" size="sm" icon={Plus} onClick={() => setShowRecurringForm((v) => !v)}>{showRecurringForm ? 'Close' : 'Add'}</Button>}
        />
        {recurringFetch.data?.blockedByReceiptRule && (
          <Alert tone="warning" className="mt-3">Automatic generation is paused because an administrator requires receipts for expenses. Add receipts manually.</Alert>
        )}
        {recurringFetch.error && !recurringFetch.data ? (
          <div className="mt-3"><ErrorState message={recurringFetch.error} onRetry={recurringFetch.reload} /></div>
        ) : (
          <>
            {recurringFetch.loading && !recurringFetch.data ? (
              <Skeleton className="mt-3 h-24 rounded-xl" />
            ) : recurring.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-[var(--border)] px-4 py-5 text-center text-[12px] text-[var(--muted)]">No recurring expenses yet. Add subscriptions, rent, tools or other repeating costs.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--border)]">
                {recurring.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 py-3">
                    <CalendarClock size={15} className="shrink-0 text-[var(--violet)]" />
                    <div className="min-w-0 flex-1">
                      <p className={cn('truncate text-[12.5px] font-semibold', !r.isActive && 'text-[var(--muted)] line-through')}>{r.description}</p>
                      <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{r.category} · {r.frequency} · {formatMoney(r.amount, r.currency)} · next {formatDateKey(r.nextDate)}{r.endDate ? ` · ends ${formatDateKey(r.endDate)}` : ''}{!r.isActive ? ' · paused' : ''}</p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => void toggleRecurring(r)}>{r.isActive ? 'Pause' : 'Resume'}</Button>
                    <button type="button" onClick={() => void deleteRecurring(r.id)} className="rounded-lg p-2 text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400" aria-label={`Delete recurring expense ${r.description}`}><Trash2 size={13} /></button>
                  </li>
                ))}
              </ul>
            )}
            {!showRecurringForm && recurring.length > 0 && (
              <Button variant="ghost" size="sm" icon={RefreshCw} className="mt-2" onClick={() => { recurringFetch.reload(); onGenerated(); }}>Check for due expenses</Button>
            )}
            {showRecurringForm && (
              <form onSubmit={(e) => void createRecurring(e)} className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Description" required><Input value={recForm.description} onChange={(e) => setRecForm({ ...recForm, description: e.target.value })} placeholder="Design software" className="h-10" required /></Field>
                  <Field label="Category"><Select value={recForm.category} onChange={(e) => setRecForm({ ...recForm, category: e.target.value })} className="h-10">{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
                  <Field label="Amount" required><Input value={recForm.amount} onChange={(e) => setRecForm({ ...recForm, amount: e.target.value })} inputMode="decimal" placeholder="1999" className="h-10" required /></Field>
                  <Field label="Currency"><Select value={recForm.currency} onChange={(e) => setRecForm({ ...recForm, currency: e.target.value as 'INR' | 'USD' })} className="h-10"><option value="INR">INR ₹</option><option value="USD">USD $</option></Select></Field>
                  <Field label="Frequency"><Select value={recForm.frequency} onChange={(e) => setRecForm({ ...recForm, frequency: e.target.value as 'weekly' | 'monthly' | 'yearly' })} className="h-10"><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></Select></Field>
                  <Field label="Payment method"><Select value={recForm.paymentMethod} onChange={(e) => setRecForm({ ...recForm, paymentMethod: e.target.value })} className="h-10">{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}</Select></Field>
                  <Field label="Next date" required><Input type="date" value={recForm.nextDate} onChange={(e) => setRecForm({ ...recForm, nextDate: e.target.value })} className="h-10" required /></Field>
                  <Field label="End date (optional)"><Input type="date" value={recForm.endDate} min={recForm.nextDate} onChange={(e) => setRecForm({ ...recForm, endDate: e.target.value })} className="h-10" /></Field>
                  <Field label="Project (optional)"><Select value={recForm.projectId} onChange={(e) => setRecForm({ ...recForm, projectId: e.target.value })} className="h-10"><option value="">No project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
                </div>
                <p className="text-[11px] text-[var(--muted)]">Generated expenses are Pending, use the recorded exchange rate, and never count until an admin verifies them.</p>
                <Button type="submit" loading={recurringBusy} icon={Plus}>Save recurring expense</Button>
              </form>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

function InfoIcon(props: { size?: number; className?: string }) {
  return <ShieldCheck {...props} />;
}

export function EarningsPage() {
  return <FinanceWorkspace type="income" />;
}

export function ExpensesPage() {
  return <FinanceWorkspace type="expense" />;
}

void ArrowLeftRight;
void Badge;
