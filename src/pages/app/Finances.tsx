import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileCheck2,
  Info,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Upload,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useFetch } from '../../lib/hooks';
import { cn, formatDateKey, formatMoney, formatPreferredMoney, todayKey } from '../../lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  SectionTitle,
  Skeleton,
  StatusBadge,
  StatCard,
  TableSkeleton,
} from '../../components/ui';
import { TransactionFormModal } from '../../components/TransactionFormModal';
import { ProofViewerButton } from '../../components/ProofViewer';
import type { AnalyticsPayload, Transaction } from '../../shared/types';

interface TxListResponse {
  rows: Transaction[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const FLOW_STEPS = [
  { n: '1', title: 'Enter real amount and date', text: 'Choose INR or USD. The original amount in its original currency is stored permanently.' },
  { n: '2', title: 'Select source and project', text: 'Link the record to a business or project so profit and analytics stay accurate.' },
  { n: '3', title: 'Upload private proof', text: 'JPG, PNG or PDF up to 8 MB. Proof is stored privately and only shared through short-lived signed links.' },
  { n: '4', title: 'Confirm and submit', text: 'You confirm the submission is accurate. It stays Pending until an administrator reviews the evidence.' },
];

function money(baseAmount: number, user: ReturnType<typeof useAuth>['user'], fx: ReturnType<typeof useAuth>['fx']) {
  return formatPreferredMoney(baseAmount, user, fx, { compact: true }).text;
}

export function FinancesPage() {
  const { user, fx } = useAuth();
  const [modal, setModal] = useState<'income' | 'expense' | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [type, setType] = useState<'income' | 'expense'>('income');
  const analyticsFetch = useFetch<AnalyticsPayload>('/api/analytics?range=month');
  const listFetch = useFetch<TxListResponse>(`/api/transactions?type=${type}&limit=15&sort=date_desc`);
  const base = analyticsFetch.data?.baseCurrency || 'INR';
  const summary = analyticsFetch.data?.summary;

  const reloadAll = () => {
    analyticsFetch.reload();
    listFetch.reload();
  };

  const openNew = (kind: 'income' | 'expense') => {
    setEditing(null);
    setModal(kind);
  };
  const openEdit = (tx: Transaction) => {
    setEditing(tx);
    setModal(tx.type === 'expense' ? 'expense' : 'income');
  };
  const closeModal = () => {
    setModal(null);
    setEditing(null);
  };

  const rows = listFetch.data?.rows || [];

  const statusCards = useMemo(() => {
    if (!summary) return [];
    return [
      { label: 'Verified earning', value: summary.verifiedRevenue, icon: CheckCircle2, tone: 'green' as const, hint: 'Approved income minus reversals. Counts toward profit and leaderboards.' },
      { label: 'Pending earnings', value: summary.pending, icon: Clock, tone: 'amber' as const, hint: 'Pending + Under Review income. Never counted in verified totals.' },
      { label: 'Rejected earnings', value: summary.rejected, icon: XCircle, tone: 'red' as const, hint: 'Rejected or disputed claims. Excluded from every verified total.' },
      { label: 'Reversed earnings', value: summary.reversed, icon: RotateCcw, tone: 'blue' as const, hint: 'Verified income later reversed. Reduces verified totals and stays in history.' },
    ];
  }, [summary]);

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Financial system"
        icon={Wallet}
        title="Income & Expenses"
        description="Submit every earning with private proof. Track expenses separately. Only Verified income counts toward your verified balance and verified leaderboards."
        actions={
          <>
            <Button variant="secondary" icon={Receipt} onClick={() => openNew('expense')}>Add expense</Button>
            <Button variant="primary" icon={Plus} onClick={() => openNew('income')}>Add income</Button>
          </>
        }
      />

      <Alert tone="purple" icon={ShieldCheck} title="Proof-based earnings" className="mb-4">
        Typing a number does not increase your verified balance. An income submission becomes <strong>Pending</strong> after upload, is reviewed by an administrator who is not the owner of the record, and only then becomes <strong>Verified</strong>. You can never approve your own submission.
      </Alert>

      {analyticsFetch.error && !analyticsFetch.data ? (
        <ErrorState message={analyticsFetch.error} onRetry={analyticsFetch.reload} />
      ) : !summary ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>
      ) : (
        <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11.5px] text-[var(--muted)]">Showing the current month · {formatDateKey(analyticsFetch.data!.range.from)} – {formatDateKey(analyticsFetch.data!.range.to)} · all figures in {base} reporting currency, display preference applied</p>
            <Link to="/app/dashboard" className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--violet)] hover:underline">Change range in Dashboard <ArrowUpRight size={13} /></Link>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {statusCards.map((card) => (
              <StatCard key={card.label} label={card.label} value={money(card.value, user, fx)} icon={card.icon} tone={card.tone} sub={card.hint} title={card.hint} />
            ))}
          </div>

          {/* Profit equation */}
          <Card className="mt-4 p-5">
            <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:items-center">
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-4">
                <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-300"><CheckCircle2 size={13} /> Verified revenue</p>
                <p className="tabular mt-2 font-display text-[26px] font-bold leading-none">{money(summary.verifiedRevenue, user, fx)}</p>
                <p className="mt-1.5 text-[11px] text-[var(--muted)]">Approved income minus verified reversals</p>
              </div>
              <span className="hidden text-center font-display text-2xl text-[var(--muted)] lg:block">−</span>
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-4">
                <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-300"><Receipt size={13} /> Verified expenses</p>
                <p className="tabular mt-2 font-display text-[26px] font-bold leading-none">{money(summary.verifiedExpenses, user, fx)}</p>
                <p className="mt-1.5 text-[11px] text-[var(--muted)]">Pending expenses excluded: {money(summary.pendingExpenses, user, fx)}</p>
              </div>
              <span className="hidden text-center font-display text-2xl text-[var(--muted)] lg:block">=</span>
              <div className="rounded-2xl border border-zinc-300/25 bg-zinc-300/[0.06] p-4">
                <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-300"><Wallet size={13} /> Verified profit</p>
                <p className={cn('tabular mt-2 font-display text-[26px] font-bold leading-none', summary.verifiedProfit >= 0 ? 'text-zinc-300' : 'text-zinc-400')}>{money(summary.verifiedProfit, user, fx)}</p>
                <p className="mt-1.5 text-[11px] text-[var(--muted)]">Margin {summary.verifiedRevenue > 0 ? ((summary.verifiedProfit / summary.verifiedRevenue) * 100).toFixed(1) : '0.0'}% · only verified records</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-[var(--muted)]">
              <span>Claimed income total: <span className="font-medium text-[var(--text-2)]">{money(summary.claimed, user, fx)}</span> (drafts {money(summary.draft, user, fx)} + pending {money(summary.pending, user, fx)} + rejected {money(summary.rejected, user, fx)})</span>
              <span>Draft income: {money(summary.draft, user, fx)}</span>
            </div>
          </Card>
        </>
      )}

      {/* Record list */}
      <div className="mt-4 grid gap-4 xl:grid-cols-[1.35fr_0.65fr]">
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex rounded-full border border-[var(--border)] bg-[var(--card-2)]/40 p-1">
              {(['income', 'expense'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition',
                    type === t ? 'bg-gradient-to-r from-white to-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  )}
                >
                  {t === 'income' ? <Wallet size={14} /> : <Receipt size={14} />}
                  {t === 'income' ? 'Income records' : 'Expense records'}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" icon={Plus} onClick={() => openNew(type)}>{type === 'income' ? 'Add income' : 'Add expense'}</Button>
              <Link to={`/app/transactions?type=${type}`} className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium text-[var(--violet)] hover:bg-[var(--purple-soft)]">All records <ArrowUpRight size={13} /></Link>
            </div>
          </div>

          {listFetch.loading && !listFetch.data ? (
            <TableSkeleton rows={5} />
          ) : listFetch.error && !listFetch.data ? (
            <div className="p-5"><ErrorState message={listFetch.error} onRetry={listFetch.reload} /></div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={type === 'income' ? Wallet : Receipt}
              title={`No ${type} records yet.`}
              description={type === 'income' ? 'Add your first earning with proof. It stays Pending until a reviewer verifies it.' : 'Record a business cost so verified profit reflects real spending.'}
              action={<Button size="sm" icon={Plus} onClick={() => openNew(type)}>{type === 'income' ? 'Add income' : 'Add expense'}</Button>}
            />
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {rows.map((tx) => {
                const proof = tx.proofs?.find((p) => p.kind === 'proof');
                return (
                  <li key={tx.id} className="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-[var(--purple-soft)]/20 sm:flex-row sm:items-center sm:px-5">
                    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', tx.type === 'income' ? 'bg-zinc-300/10 text-zinc-300' : 'bg-zinc-300/10 text-zinc-300')}>
                      {tx.type === 'income' ? <Wallet size={15} /> : <Receipt size={15} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link to={`/app/transactions/${tx.id}`} className="truncate text-[13px] font-medium text-[var(--text)] hover:text-[var(--violet)]">{tx.description}</Link>
                        <StatusBadge status={tx.status} />
                        {tx.isDemo && <Badge tone="neutral" className="!py-0 !text-[9.5px]">Demo</Badge>}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--muted)]">
                        <span className="font-mono">{tx.ref}</span>
                        <span>· {formatDateKey(tx.originalDate)}</span>
                        <span>· {tx.source || tx.category}</span>
                        {tx.projectName && <span>· {tx.projectName}</span>}
                        {tx.type === 'income' && !proof && <span className="font-medium text-zinc-400">· No proof attached</span>}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-3 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <p className={cn('tabular text-[13px] font-semibold', tx.type === 'income' ? 'text-zinc-300' : 'text-[var(--text)]')}>
                          {tx.type === 'income' ? '+' : '−'}{formatMoney(tx.amount, tx.currency)}
                        </p>
                        <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">
                          {tx.currency !== (tx.baseCurrency || base) ? `≈ ${formatMoney(tx.convertedAmount || tx.amount, tx.baseCurrency || base, { compact: true })} ${tx.baseCurrency || base}` : tx.paymentMethod}
                        </p>
                      </div>
                      {proof && <ProofViewerButton proof={proof} label="Proof" variant="ghost" size="sm" />}
                      {tx.status === 'Draft' && (
                        <Button variant="secondary" size="sm" onClick={() => openEdit(tx)}>Edit draft</Button>
                      )}
                      <Link to={`/app/transactions/${tx.id}`} className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">Details</Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {listFetch.data && listFetch.data.total > rows.length && (
            <div className="border-t border-[var(--border)] px-4 py-3 text-center">
              <Link to={`/app/transactions?type=${type}`} className="text-[12px] font-medium text-[var(--violet)] hover:underline">View all {listFetch.data.total} {type} records</Link>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <SectionTitle title="Proof submission flow" subtitle="Four clear steps. Nothing is counted until it is verified." icon={FileCheck2} />
            <ol className="mt-4 space-y-4">
              {FLOW_STEPS.map((step) => (
                <li key={step.n} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--purple-soft)] text-[11px] font-bold text-[var(--violet)]">{step.n}</span>
                  <div>
                    <p className="text-[12.5px] font-semibold text-[var(--text)]">{step.title}</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>

          <Card className="p-5">
            <SectionTitle title="Expense categories" subtitle="Expenses never count as revenue. Verified profit = verified revenue − verified expenses." icon={Receipt} />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {['Software', 'Marketing', 'Advertising', 'Hosting', 'Equipment', 'Contractors', 'Transportation', 'Education', 'Operations', 'Other'].map((c) => (
                <Badge key={c} tone="neutral">{c}</Badge>
              ))}
            </div>
            <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-3.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">
              <p className="flex gap-2"><Info size={13} className="mt-0.5 shrink-0 text-[var(--violet)]" /> Receipts are optional unless an administrator turns on “Expense receipts required” in Admin → Settings. If required, submission is blocked on the server without a receipt.</p>
              <p className="flex gap-2"><ArrowLeftRight size={13} className="mt-0.5 shrink-0 text-[var(--violet)]" /> INR and USD are never added directly. Each record stores its original amount, currency, conversion rate, rate date and base-currency estimate.</p>
              <p className="flex gap-2"><RotateCcw size={13} className="mt-0.5 shrink-0 text-[var(--violet)]" /> Refunds and reversals are recorded as linked reversal rows. Verified totals reduce immediately and the original record stays for audit.</p>
              <p className="flex gap-2"><Upload size={13} className="mt-0.5 shrink-0 text-[var(--violet)]" /> Accepted proof formats: JPG, JPEG, PNG, PDF. Maximum 8 MB. Type and content are validated again on the server.</p>
            </div>
          </Card>
        </div>
      </div>

      <TransactionFormModal
        open={modal !== null}
        initialType={modal || 'income'}
        initial={editing}
        onClose={closeModal}
        onSaved={() => reloadAll()}
      />
    </div>
  );
}

void todayKey;
