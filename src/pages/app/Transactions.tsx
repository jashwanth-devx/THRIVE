import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  ChevronDown,
  Download,
  Eye,
  Filter,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebounced, useFetch } from '../../lib/hooks';
import { downloadFromApi, errorMessage } from '../../lib/api';
import { cn, formatDateKey, formatDateTime, formatMoney, txDisplayAmount } from '../../lib/format';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  TableSkeleton,
} from '../../components/ui';
import { ProofViewerButton } from '../../components/ProofViewer';
import { TransactionFormModal } from '../../components/TransactionFormModal';
import { ReviewModal, type TransactionDetail } from '../../components/ReviewModal';
import { TRANSACTION_STATUSES } from '../../shared/validation';
import type { Member, Project, Transaction } from '../../shared/types';

interface TxListResponse {
  rows: Transaction[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const SORTS = [
  { key: 'date_desc', label: 'Newest first' },
  { key: 'date_asc', label: 'Oldest first' },
  { key: 'amount_desc', label: 'Amount: high to low' },
  { key: 'amount_asc', label: 'Amount: low to high' },
  { key: 'created_desc', label: 'Recently submitted' },
  { key: 'created_asc', label: 'Earliest submitted' },
  { key: 'status', label: 'Status' },
];

export function TransactionsPage() {
  const { user, fx } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isAdmin = user?.role === 'owner' || user?.role === 'admin';

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [status, setStatus] = useState(() => searchParams.get('status') || '');
  const [type, setType] = useState(() => searchParams.get('type') || '');
  const [currency, setCurrency] = useState(() => searchParams.get('currency') || '');
  const [projectId, setProjectId] = useState(() => searchParams.get('projectId') || '');
  const [memberId, setMemberId] = useState(() => searchParams.get('memberId') || '');
  const [from, setFrom] = useState(() => searchParams.get('from') || '');
  const [to, setTo] = useState(() => searchParams.get('to') || '');
  const [sort, setSort] = useState(() => searchParams.get('sort') || 'date_desc');
  const [page, setPage] = useState(() => Math.max(1, Number(searchParams.get('page')) || 1));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [modal, setModal] = useState<'income' | 'expense' | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const debouncedQ = useDebounced(q, 300);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ]);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
    if (status) params.set('status', status);
    if (type) params.set('type', type);
    if (currency) params.set('currency', currency);
    if (projectId) params.set('projectId', projectId);
    if (isAdmin && memberId) params.set('memberId', memberId);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (sort) params.set('sort', sort);
    params.set('page', String(page));
    params.set('limit', '20');
    return params.toString();
  }, [debouncedQ, status, type, currency, projectId, memberId, from, to, sort, page, isAdmin]);

  const { data, loading, error, reload } = useFetch<TxListResponse>(`/api/transactions?${query}`);
  const membersFetch = useFetch<{ members: Member[] }>(isAdmin ? '/api/admin/members' : null);
  const projectsFetch = useFetch<{ projects: Project[] }>(isAdmin ? '/api/projects?scope=all&includeArchived=1' : '/api/projects?scope=mine&includeArchived=1');
  const members = membersFetch.data?.members || [];
  const projects = projectsFetch.data?.projects || [];

  const applyPatchToUrl = (patch: Record<string, string>) => {
    const params = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const next = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
  };

  const change = (setter: (value: string) => void, key: string, value: string) => {
    setter(value);
    setPage(1);
    applyPatchToUrl({ [key]: value, page: '' });
  };

  const activeFilters: { label: string; clear: () => void }[] = [];
  if (q) activeFilters.push({ label: `Search: “${q}”`, clear: () => change(setQ, 'q', '') });
  if (status) activeFilters.push({ label: status === 'review' ? 'Needs review' : `Status: ${status}`, clear: () => change(setStatus, 'status', '') });
  if (type) activeFilters.push({ label: `Type: ${type}`, clear: () => change(setType, 'type', '') });
  if (currency) activeFilters.push({ label: `Currency: ${currency}`, clear: () => change(setCurrency, 'currency', '') });
  if (projectId) activeFilters.push({ label: `Project: ${projects.find((p) => p.id === projectId)?.name || projectId}`, clear: () => change(setProjectId, 'projectId', '') });
  if (isAdmin && memberId) activeFilters.push({ label: `Member: ${members.find((m) => m.id === memberId)?.displayName || memberId}`, clear: () => change(setMemberId, 'memberId', '') });
  if (from) activeFilters.push({ label: `From ${formatDateKey(from)}`, clear: () => change(setFrom, 'from', '') });
  if (to) activeFilters.push({ label: `To ${formatDateKey(to)}`, clear: () => change(setTo, 'to', '') });
  if (sort !== 'date_desc') activeFilters.push({ label: `Sort: ${SORTS.find((s) => s.key === sort)?.label || sort}`, clear: () => change(setSort, 'sort', 'date_desc') });

  const clearAll = () => {
    setQ('');
    setStatus('');
    setType('');
    setCurrency('');
    setProjectId('');
    setMemberId('');
    setFrom('');
    setTo('');
    setSort('date_desc');
    setPage(1);
    window.history.replaceState({}, '', window.location.pathname);
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (status) params.set('status', status);
      if (type) params.set('type', type);
      if (currency) params.set('currency', currency);
      if (projectId) params.set('projectId', projectId);
      if (isAdmin && memberId) params.set('memberId', memberId);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (sort) params.set('sort', sort);
      await downloadFromApi(`/api/transactions/export.csv?${params.toString()}`, 'thrive-transactions.csv');
      toast.success('CSV exported', 'The export uses the same filters and permissions as this table. The export is recorded in the audit log.');
    } catch (err) {
      toast.error('Export failed', errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const exportExcel = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (status) params.set('status', status);
      if (type) params.set('type', type);
      if (currency) params.set('currency', currency);
      if (projectId) params.set('projectId', projectId);
      if (isAdmin && memberId) params.set('memberId', memberId);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (sort) params.set('sort', sort);
      await downloadFromApi(`/api/transactions/export.xls?${params.toString()}`, 'thrive-transactions.xls');
      toast.success('Excel exported', 'The spreadsheet uses the same filters and permissions as this table. The export is recorded in the audit log.');
    } catch (err) {
      toast.error('Export failed', errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const rows = data?.rows || [];
  const dateInvalid = !!from && !!to && from > to;

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Ledger"
        icon={ArrowLeftRight}
        title="Transactions"
        description={isAdmin ? 'Every non-draft record across the community, plus your own drafts. Search, filter, export and open full verification history.' : 'Your income, expense and reversal records. Drafts stay private to you; verified records need a correction or reversal to change.'}
        actions={
          <>
            <Button variant="secondary" icon={Download} loading={exporting} onClick={() => void exportCsv()}>CSV</Button>
            <Button variant="secondary" icon={Download} loading={exporting} onClick={() => void exportExcel()}>Excel</Button>
            <Button variant="secondary" icon={Receipt} onClick={() => setModal('expense')}>Add expense</Button>
            <Button variant="primary" icon={Plus} onClick={() => setModal('income')}>Add income</Button>
          </>
        }
      />

      {/* Search + filter toolbar */}
      <Card className="mb-4 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <Input
              value={q}
              onChange={(e) => { setQ(e.target.value); }}
              placeholder="Search reference, description, source, customer, project, member..."
              className="h-11 pl-10 pr-9"
              aria-label="Search transactions"
            />
            {q && (
              <button type="button" onClick={() => change(setQ, 'q', '')} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]" aria-label="Clear search"><X size={15} /></button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" icon={Filter} onClick={() => setFiltersOpen((v) => !v)} className="lg:hidden">
              Filters{activeFilters.length > 0 ? ` (${activeFilters.length})` : ''}
            </Button>
            <div className="hidden items-center gap-2 lg:flex">
              <label className="sr-only" htmlFor="sort-quick">Sort</label>
              <Select id="sort-quick" value={sort} onChange={(e) => change(setSort, 'sort', e.target.value)} className="h-10 w-[170px]">
                {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </Select>
            </div>
          </div>
        </div>

        <div className={cn('mt-4 grid gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6', filtersOpen ? 'grid' : 'hidden lg:grid')}>
          <div>
            <label className="field-label" htmlFor="f-type">Type</label>
            <div className="relative">
              <Select id="f-type" value={type} onChange={(e) => change(setType, 'type', e.target.value)} className="h-10 appearance-none pr-8">
                <option value="">All types</option>
                <option value="income">Income</option>
                <option value="expense">Expense</option>
                <option value="reversal">Reversal</option>
              </Select>
              <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="f-status">Status</label>
            <div className="relative">
              <Select id="f-status" value={status} onChange={(e) => change(setStatus, 'status', e.target.value)} className="h-10 appearance-none pr-8">
                <option value="">All statuses</option>
                <option value="review">Needs review (Pending / Under Review)</option>
                <option value="Pending,Under Review">Pending + Under Review</option>
                {TRANSACTION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
              <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="f-currency">Currency</label>
            <div className="relative">
              <Select id="f-currency" value={currency} onChange={(e) => change(setCurrency, 'currency', e.target.value)} className="h-10 appearance-none pr-8">
                <option value="">INR + USD</option>
                <option value="INR">INR only</option>
                <option value="USD">USD only</option>
              </Select>
              <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="f-project">Project</label>
            <div className="relative">
              <Select id="f-project" value={projectId} onChange={(e) => change(setProjectId, 'projectId', e.target.value)} className="h-10 appearance-none pr-8">
                <option value="">All projects</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
              <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            </div>
          </div>
          {isAdmin && (
            <div>
              <label className="field-label" htmlFor="f-member">Member</label>
              <div className="relative">
                <Select id="f-member" value={memberId} onChange={(e) => change(setMemberId, 'memberId', e.target.value)} className="h-10 appearance-none pr-8">
                  <option value="">All members</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.displayName}{m.isDemo ? ' (demo)' : ''}</option>)}
                </Select>
                <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              </div>
            </div>
          )}
          <div>
            <label className="field-label" htmlFor="f-sort">Sort</label>
            <div className="relative">
              <Select id="f-sort" value={sort} onChange={(e) => change(setSort, 'sort', e.target.value)} className="h-10 appearance-none pr-8">
                {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </Select>
              <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            </div>
          </div>
          <div>
            <label className="field-label" htmlFor="f-from">From (received / spent)</label>
            <Input id="f-from" type="date" value={from} max={to || undefined} onChange={(e) => change(setFrom, 'from', e.target.value)} className="h-10" />
          </div>
          <div>
            <label className="field-label" htmlFor="f-to">To</label>
            <Input id="f-to" type="date" value={to} min={from || undefined} onChange={(e) => change(setTo, 'to', e.target.value)} className="h-10" />
          </div>
          <div className="flex items-end">
            <Button variant="ghost" size="sm" icon={X} onClick={clearAll} disabled={activeFilters.length === 0} className="h-10">Clear filters</Button>
          </div>
        </div>

        {activeFilters.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--muted)]">Active:</span>
            {activeFilters.map((f) => (
              <button key={f.label} type="button" onClick={f.clear} className="inline-flex items-center gap-1 rounded-full border border-[var(--purple)]/30 bg-[var(--purple-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--violet)] transition hover:bg-[var(--purple-soft)]/80">
                {f.label} <X size={11} />
              </button>
            ))}
            <button type="button" onClick={clearAll} className="ml-1 text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)]">Clear all</button>
          </div>
        )}
        {dateInvalid && <p className="mt-2 text-[11.5px] font-medium text-zinc-400">The “From” date is after the “To” date, so no records can match.</p>}
      </Card>

      {/* Results */}
      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <TableSkeleton rows={7} />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={ArrowLeftRight}
            title="No transactions match these filters."
            description={activeFilters.length > 0 ? 'Clear one or more filters to widen the search.' : 'Add income with proof, or record a business expense to get started.'}
            action={activeFilters.length > 0 ? <Button variant="secondary" size="sm" onClick={clearAll}>Clear filters</Button> : <Button size="sm" icon={Plus} onClick={() => setModal('income')}>Add income</Button>}
          />
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3 sm:px-5">
              <p className="text-[12px] text-[var(--text-2)]">
                <span className="font-semibold text-[var(--text)]">{data?.total ?? 0}</span> record{data?.total === 1 ? '' : 's'} found
                {loading && <span className="ml-2 inline-block h-3 w-3 animate-spin rounded-full border-2 border-[var(--violet)] border-t-transparent align-middle" />}
              </p>
              <p className="text-[10.5px] text-[var(--muted)]">Amount shows original currency · converted estimate shown beneath when different</p>
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[1080px] text-left">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10.5px] uppercase tracking-[0.12em] text-[var(--muted)]">
                    <th className="px-4 py-3 font-semibold sm:px-5">Transaction</th>
                    <th className="px-3 py-3 font-semibold">Date</th>
                    <th className="px-3 py-3 font-semibold">Type</th>
                    <th className="px-3 py-3 text-right font-semibold">Amount</th>
                    <th className="px-3 py-3 font-semibold">Source / category</th>
                    <th className="px-3 py-3 font-semibold">Project</th>
                    {isAdmin && <th className="px-3 py-3 font-semibold">Member</th>}
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="px-3 py-3 font-semibold">Verified</th>
                    <th className="px-4 py-3 text-right font-semibold sm:px-5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {rows.map((tx) => {
                    const display = txDisplayAmount(tx, user, fx);
                    const proof = tx.proofs?.find((p) => p.kind === 'proof');
                    const canReview = isAdmin && tx.memberId !== user?.id && ['Pending', 'Under Review'].includes(tx.status);
                    return (
                      <tr key={tx.id} className="text-[12.5px] transition-colors hover:bg-[var(--purple-soft)]/25">
                        <td className="max-w-[260px] px-4 py-3.5 sm:px-5">
                          <Link to={`/app/transactions/${tx.id}`} className="block truncate font-medium text-[var(--text)] hover:text-[var(--violet)]">{tx.description}</Link>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span className="font-mono text-[10.5px] text-[var(--muted)]">{tx.ref}</span>
                            {tx.isDemo && <Badge tone="neutral" className="!py-0 !text-[9px]">Demo</Badge>}
                            {tx.flags && tx.flags.some((f) => !f.resolved) && <Badge tone="amber" className="!py-0 !text-[9px]">{tx.flags.filter((f) => !f.resolved).length} flag{tx.flags.filter((f) => !f.resolved).length === 1 ? '' : 's'}</Badge>}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-[var(--text-2)]">{formatDateKey(tx.originalDate)}</td>
                        <td className="px-3 py-3.5">
                          <span className={cn('inline-flex items-center gap-1.5 capitalize', tx.type === 'income' ? 'text-zinc-300' : tx.type === 'expense' ? 'text-zinc-300' : 'text-zinc-300')}>
                            {tx.type === 'income' ? <Wallet size={12} /> : tx.type === 'expense' ? <Receipt size={12} /> : <RotateCcw size={12} />}
                            {tx.type}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right">
                          <span className={cn('tabular block font-semibold', tx.type === 'income' ? 'text-zinc-300' : tx.type === 'expense' ? 'text-[var(--text)]' : 'text-zinc-300')}>
                            {tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : ''}{formatMoney(display.amount, display.currency)}
                          </span>
                          {(display.secondary || display.converted) && (
                            <span className="mt-0.5 block text-[10px] text-[var(--muted)]">
                              {display.currency !== tx.currency ? `${tx.currency} ${tx.amount.toLocaleString('en-IN')} original` : display.secondary || (tx.convertedAmount != null ? `≈ ${formatMoney(tx.convertedAmount, tx.baseCurrency || 'INR', { compact: true })}` : '')}
                            </span>
                          )}
                        </td>
                        <td className="max-w-[140px] truncate px-3 py-3.5 text-[var(--text-2)]">{tx.source || tx.category || '—'}</td>
                        <td className="max-w-[150px] truncate px-3 py-3.5 text-[var(--text-2)]">
                          {tx.projectId ? <Link to={`/app/projects/${tx.projectId}`} className="hover:text-[var(--violet)]">{tx.projectName || 'View project'}</Link> : '—'}
                        </td>
                        {isAdmin && <td className="max-w-[130px] truncate px-3 py-3.5 text-[var(--text-2)]">{tx.memberName || '—'}</td>}
                        <td className="px-3 py-3.5">
                          <StatusBadge status={tx.status} />
                          {tx.parentTransactionId && <span className="mt-1 block text-[9.5px] text-[var(--muted)]">Reversal entry</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-[11px] text-[var(--muted)]">{tx.status === 'Verified' || tx.status === 'Reversed' ? (tx.verifiedAt ? formatDateTime(tx.verifiedAt) : '—') : '—'}</td>
                        <td className="px-4 py-3.5 sm:px-5">
                          <div className="flex items-center justify-end gap-1.5">
                            {proof && <ProofViewerButton proof={proof} label="Proof" variant="ghost" size="sm" />}
                            {canReview && (
                              <Button variant="secondary" size="sm" icon={ShieldCheck} onClick={() => setReviewId(tx.id)}>Review</Button>
                            )}
                            <Button variant="ghost" size="sm" icon={Eye} onClick={() => navigate(`/app/transactions/${tx.id}`)} aria-label={`View details for ${tx.ref}`} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <ul className="divide-y divide-[var(--border)] lg:hidden">
              {rows.map((tx) => {
                const display = txDisplayAmount(tx, user, fx);
                const proof = tx.proofs?.find((p) => p.kind === 'proof');
                const canReview = isAdmin && tx.memberId !== user?.id && ['Pending', 'Under Review'].includes(tx.status);
                return (
                  <li key={tx.id} className="px-4 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link to={`/app/transactions/${tx.id}`} className="block text-[13px] font-medium text-[var(--text)] hover:text-[var(--violet)]">{tx.description}</Link>
                        <p className="mt-1 font-mono text-[10.5px] text-[var(--muted)]">{tx.ref} · {formatDateKey(tx.originalDate)}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={cn('tabular text-[13px] font-semibold', tx.type === 'income' ? 'text-zinc-300' : tx.type === 'expense' ? 'text-[var(--text)]' : 'text-zinc-300')}>
                          {tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : ''}{formatMoney(display.amount, display.currency)}
                        </p>
                        <p className="mt-0.5 text-[10px] text-[var(--muted)]">{tx.currency}</p>
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={tx.status} />
                      <Badge tone="neutral" className="capitalize">{tx.type}</Badge>
                      {tx.source || tx.category ? <Badge tone="neutral">{tx.source || tx.category}</Badge> : null}
                      {tx.projectName && <Badge tone="neutral">{tx.projectName}</Badge>}
                      {isAdmin && tx.memberName && <Badge tone="neutral">{tx.memberName}</Badge>}
                      {tx.isDemo && <Badge tone="neutral">Demo</Badge>}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button variant="secondary" size="sm" icon={Eye} onClick={() => navigate(`/app/transactions/${tx.id}`)}>Details</Button>
                      {proof && <ProofViewerButton proof={proof} label="Preview proof" variant="ghost" size="sm" />}
                      {canReview && <Button variant="secondary" size="sm" icon={ShieldCheck} onClick={() => setReviewId(tx.id)}>Review</Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>

          <div className="mt-4">
            <Pagination page={data?.page || 1} pages={data?.pages || 1} total={data?.total} onPage={(next) => { setPage(next); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
          </div>
        </>
      )}

      <TransactionFormModal
        open={modal !== null}
        initialType={modal || 'income'}
        onClose={() => setModal(null)}
        onSaved={() => reload()}
      />
      <ReviewModal
        txId={reviewId}
        onClose={() => setReviewId(null)}
        onDone={(_detail: TransactionDetail) => reload()}
      />
    </div>
  );
}
