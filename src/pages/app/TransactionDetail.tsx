import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileEdit,
  FileSearch,
  History,
  Info,
  Landmark,
  MessageSquareWarning,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Undo2,
  User,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { ApiError, api, errorFields, errorMessage } from '../../lib/api';
import { cn, formatDateKey, formatDateTime, formatMoney, formatPercent, txDisplayAmount } from '../../lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ErrorState,
  Field,
  Input,
  Modal,
  SectionTitle,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
} from '../../components/ui';
import { ProofList } from '../../components/ProofViewer';
import { TransactionFormModal } from '../../components/TransactionFormModal';
import { ReviewModal, type TransactionDetail as Detail } from '../../components/ReviewModal';
import { EXPENSE_CATEGORIES, INCOME_SOURCES } from '../../shared/validation';

const STATUS_GUIDE: Record<string, { text: string; tone: 'neutral' | 'amber' | 'green' | 'red' | 'blue'; icon: typeof Clock }> = {
  Draft: { text: 'Private to you. Not submitted and not counted anywhere.', tone: 'neutral', icon: FileEdit },
  Pending: { text: 'Submitted. Waiting for an administrator to review the proof.', tone: 'amber', icon: Clock },
  'Under Review': { text: 'A reviewer is checking details or has asked you for more information.', tone: 'amber', icon: FileSearch },
  Verified: { text: 'Proof accepted by an administrator. Counts in verified totals and leaderboards.', tone: 'green', icon: CheckCircle2 },
  Rejected: { text: 'Not accepted. Read the review reason below. You can dispute the decision if you disagree.', tone: 'red', icon: XCircle },
  Disputed: { text: 'A dispute is open. An administrator will review it and record a resolution.', tone: 'red', icon: MessageSquareWarning },
  Reversed: { text: 'A verified record was reversed. It reduces the relevant verified total from now on and stays here for audit.', tone: 'blue', icon: RotateCcw },
};

const REVIEW_LABELS: Record<string, string> = {
  approve: 'Approved',
  reject: 'Rejected',
  request_info: 'More information requested',
  under_review: 'Marked under review',
  flag: 'Flagged for investigation',
  dispute: 'Dispute submitted',
  dispute_uphold: 'Dispute reviewed — rejection upheld',
  dispute_reopen: 'Dispute accepted for more review',
  dispute_overturned: 'Dispute accepted — rejection overturned',
  correction_approved: 'Correction approved',
  correction_rejected: 'Correction rejected',
  reverse: 'Record reversed',
  reversal_recorded: 'Reversal recorded',
};

function renderChanges(changes: unknown): string[] {
  if (!changes || typeof changes !== 'object') return [];
  return Object.entries(changes as Record<string, unknown>)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}: ${String(v)}`);
}

export function TransactionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, fx } = useAuth();
  const toast = useToast();
  const { data, loading, error, reload, setData } = useFetch<Detail>(id ? `/api/transactions/${id}` : null);
  const [modal, setModal] = useState<'dispute' | 'correction' | 'reverse' | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  // Dispute / reversal form
  const [reason, setReason] = useState('');
  const [reverseAck, setReverseAck] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Correction form
  const [cAmount, setCAmount] = useState('');
  const [cDate, setCDate] = useState('');
  const [cSource, setCSource] = useState('');
  const [cCategory, setCCategory] = useState('');
  const [cDescription, setCDescription] = useState('');
  const [cCustomer, setCCustomer] = useState('');
  const [cReason, setCReason] = useState('');

  const tx = data?.transaction;
  const isOwner = !!tx && tx.memberId === user?.id;
  const isAdmin = user?.role === 'owner' || user?.role === 'admin';
  const guide = tx ? STATUS_GUIDE[tx.status] : null;
  const GuideIcon = guide?.icon || Clock;
  const openDispute = useMemo(() => data?.disputes.find((d) => d.status === 'Open'), [data]);
  const openCorrection = useMemo(() => data?.corrections.find((c) => c.status === 'Open'), [data]);
  const reversalRow = useMemo(() => data?.related.find((r) => r.parentTransactionId === tx?.id || r.type === 'reversal'), [data, tx]);
  const reversalTarget = useMemo(() => (tx?.parentTransactionId ? data?.related.find((r) => r.id === tx.parentTransactionId) : null), [data, tx]);

  const closeModal = (force = false) => {
    if (busy && !force) return;
    setModal(null);
    setReason('');
    setReverseAck(false);
    setConfirmChecked(false);
    setFormError(null);
    setFieldErrors({});
  };

  const openCorrectionModal = () => {
    if (!tx) return;
    setCAmount(String(tx.originalAmount ?? tx.amount));
    setCDate(tx.originalDate);
    setCSource(tx.source || INCOME_SOURCES[0]);
    setCCategory(tx.category || EXPENSE_CATEGORIES[0]);
    setCDescription(tx.description);
    setCCustomer(tx.customerName || '');
    setCReason('');
    setFormError(null);
    setFieldErrors({});
    setModal('correction');
  };

  const submitDispute = async () => {
    if (!tx) return;
    setFormError(null);
    setFieldErrors({});
    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setFieldErrors({ reason: 'Explain why this decision should be reviewed (at least 10 characters).' });
      return;
    }
    setBusy(true);
    try {
      const result = await api<Detail>(`/api/transactions/${tx.id}/dispute`, { method: 'POST', body: { reason: trimmed } });
      setData(result);
      toast.success('Dispute submitted', 'An administrator will review your dispute. You will get a notification when it is resolved.');
      setBusy(false);
      closeModal(true);
    } catch (err) {
      setFormError(errorMessage(err));
      setFieldErrors(errorFields(err));
      if (err instanceof ApiError && err.status === 409) reload();
    } finally {
      setBusy(false);
    }
  };

  const submitCorrection = async () => {
    if (!tx) return;
    setFormError(null);
    setFieldErrors({});
    const nextErrors: Record<string, string> = {};
    const trimmedReason = cReason.trim();
    if (trimmedReason.length < 10) nextErrors.reason = 'Explain why this record needs a correction (at least 10 characters).';
    const changes: Record<string, string | number> = {};
    const originalAmount = tx.originalAmount ?? tx.amount;
    const parsedAmount = Number(cAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) nextErrors.amount = 'Enter an amount greater than zero.';
    else if (Math.round(parsedAmount * 100) !== parsedAmount * 100) nextErrors.amount = 'Use at most 2 decimal places.';
    else if (parsedAmount !== originalAmount) changes.amount = parsedAmount;
    if (!cDate) nextErrors.originalDate = 'Choose a date.';
    else if (cDate !== tx.originalDate) changes.originalDate = cDate;
    if (tx.type === 'income' && cSource !== (tx.source || '') && cSource.trim()) changes.source = cSource.trim();
    if (tx.type === 'expense' && cCategory !== (tx.category || '') && cCategory.trim()) changes.category = cCategory.trim();
    if (cDescription.trim().length < 5) nextErrors.description = 'Description needs at least 5 characters.';
    else if (cDescription.trim() !== tx.description) changes.description = cDescription.trim();
    if (cCustomer.trim() !== (tx.customerName || '')) {
      if (cCustomer.trim()) changes.customerName = cCustomer.trim();
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }
    if (Object.keys(changes).length === 0) {
      setFormError('Change at least one field before requesting a correction.');
      return;
    }
    setBusy(true);
    try {
      const result = await api<Detail>(`/api/transactions/${tx.id}/correction`, {
        method: 'POST',
        body: { ...changes, reason: trimmedReason },
      });
      setData(result);
      toast.success('Correction requested', 'An administrator will review the requested changes. Your original submitted values stay preserved.');
      setBusy(false);
      closeModal(true);
    } catch (err) {
      setFormError(errorMessage(err));
      setFieldErrors(errorFields(err));
      if (err instanceof ApiError && err.status === 409) reload();
    } finally {
      setBusy(false);
    }
  };

  const submitReversal = async () => {
    if (!tx) return;
    setFormError(null);
    setFieldErrors({});
    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setFieldErrors({ reason: 'Explain why this record is reversed (at least 10 characters).' });
      return;
    }
    if (!reverseAck) {
      setFieldErrors({ ack: 'Confirm that you understand the effect on verified totals.' });
      return;
    }
    setBusy(true);
    try {
      const result = await api<Detail & { reversalId: string }>(`/api/transactions/${tx.id}/reverse`, { method: 'POST', body: { reason: trimmed } });
      toast.success('Reversal recorded', 'The verified totals and leaderboards now exclude this record. A linked reversal entry was created.');
      setBusy(false);
      setModal(null);
      if (result.reversalId) navigate(`/app/transactions/${result.reversalId}`);
      else setData(result);
    } catch (err) {
      setFormError(errorMessage(err));
      setFieldErrors(errorFields(err));
      if (err instanceof ApiError && err.status === 409) reload();
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="mt-4 h-40 rounded-2xl" />
        <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_0.7fr]"><Skeleton className="h-96 rounded-2xl" /><Skeleton className="h-72 rounded-2xl" /></div>
      </div>
    );
  }

  if (error || !data || !tx || !guide) {
    return (
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8">
        <Link to="/app/transactions" className="mb-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"><ArrowLeft size={14} /> Back to transactions</Link>
        <ErrorState message={error || 'This transaction was not found or you do not have access to it.'} onRetry={reload} />
      </div>
    );
  }

  const display = txDisplayAmount(tx, user, fx);
  const base = tx.baseCurrency || 'INR';
  const originalChanged = (tx.originalAmount ?? tx.amount) !== tx.amount;
  const sameCurrency = tx.originalCurrency === base || !tx.originalCurrency;
  const reviewable = isAdmin && !isOwner && ['Pending', 'Under Review'].includes(tx.status);
  const canDispute = isOwner && tx.status === 'Rejected' && !openDispute;
  const canCorrect = isOwner && ['Verified', 'Pending', 'Under Review'].includes(tx.status) && !openCorrection;
  const canReverse = isAdmin && tx.status === 'Verified' && ['income', 'expense'].includes(tx.type);
  const canEditDraft = isOwner && tx.status === 'Draft';

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 lg:px-8">
      <Link to="/app/transactions" className="mb-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-2)] transition hover:text-[var(--text)]">
        <ArrowLeft size={14} /> Back to transactions
      </Link>

      {/* Header card */}
      <Card className="relative overflow-hidden p-5 sm:p-6">
        <div className={cn('pointer-events-none absolute inset-x-0 top-0 h-28 opacity-70', tx.type === 'income' ? 'bg-gradient-to-b from-zinc-300/[0.10] to-transparent' : tx.type === 'expense' ? 'bg-gradient-to-b from-zinc-300/[0.09] to-transparent' : 'bg-gradient-to-b from-zinc-300/[0.10] to-transparent')} aria-hidden="true" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card-2)]/50 px-2.5 py-1 text-[10.5px] font-medium capitalize text-[var(--text-2)]">
                {tx.type === 'income' ? <Wallet size={12} className="text-zinc-300" /> : tx.type === 'expense' ? <Receipt size={12} className="text-zinc-300" /> : <RotateCcw size={12} className="text-zinc-300" />}
                {tx.type === 'reversal' ? `Reversal of ${tx.reversalOfType || 'record'}` : tx.type}
              </span>
              <StatusBadge status={tx.status} />
              {tx.isDemo && <Badge tone="amber">Demo data · synthetic sample</Badge>}
              {tx.parentTransactionId && <Badge tone="blue">Reversal entry</Badge>}
            </div>
            <h1 className="mt-3 font-display text-[22px] font-bold leading-tight break-words sm:text-[28px]">{tx.description}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--text-2)]">
              <span className="font-mono text-[11.5px]">{tx.ref}</span>
              <span>·</span>
              <span>{formatDateKey(tx.originalDate, { month: 'long' })}</span>
              {tx.projectId && tx.projectName && (
                <><span>·</span><Link to={`/app/projects/${tx.projectId}`} className="font-medium text-[var(--violet)] hover:underline">{tx.projectName}</Link></>
              )}
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Original submitted amount</p>
                <p className={cn('tabular mt-1 font-display text-[32px] font-extrabold leading-none sm:text-[38px]', tx.type === 'income' ? 'text-zinc-300' : tx.type === 'expense' ? 'text-[var(--text)]' : 'text-zinc-300')}>
                  {tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : ''}{formatMoney(tx.originalAmount ?? tx.amount, tx.originalCurrency || tx.currency)}
                </p>
                <p className="mt-1.5 text-[11px] text-[var(--muted)]">Original amount and currency are stored permanently.</p>
              </div>
              {!sameCurrency && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3.5 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Converted estimate</p>
                  <p className="tabular mt-1 text-[16px] font-semibold text-[var(--text)]">≈ {formatMoney(tx.convertedAmount ?? tx.amount, base)}</p>
                  <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">Rate {tx.rateToBase} · {tx.rateDate || 'stored rate'} · {base}</p>
                </div>
              )}
              {user?.displayCurrency && user.displayCurrency !== 'original' && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3.5 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Shown in your display currency</p>
                  <p className="tabular mt-1 text-[16px] font-semibold text-[var(--text)]">{formatMoney(display.amount, display.currency)} <span className="text-[10.5px] font-normal text-[var(--muted)]">{display.converted ? '≈ estimate' : ''}</span></p>
                  {display.secondary && <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{display.secondary}</p>}
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2 lg:max-w-[320px] lg:justify-end">
            {canEditDraft && <Button variant="primary" size="sm" icon={FileEdit} onClick={() => setEditOpen(true)}>Edit draft</Button>}
            {reviewable && <Button variant="primary" size="sm" icon={ShieldCheck} onClick={() => setReviewOpen(true)}>Review submission</Button>}
            {canDispute && <Button variant="secondary" size="sm" icon={MessageSquareWarning} onClick={() => { setFormError(null); setModal('dispute'); }}>Dispute rejection</Button>}
            {canCorrect && <Button variant="secondary" size="sm" icon={FileEdit} onClick={openCorrectionModal}>Request correction</Button>}
            {canReverse && <Button variant="danger" size="sm" icon={Undo2} onClick={() => { setFormError(null); setModal('reverse'); }}>Reverse record</Button>}
          </div>
        </div>

        <div className="relative mt-5 flex items-start gap-3 rounded-2xl border p-3.5" style={{ borderColor: `color-mix(in srgb, var(--${guide.tone === 'neutral' ? 'muted' : guide.tone === 'amber' ? 'amber' : guide.tone === 'green' ? 'green' : guide.tone === 'red' ? 'red' : 'blue'}) 30%, transparent)`, background: `color-mix(in srgb, var(--${guide.tone === 'neutral' ? 'muted' : guide.tone === 'amber' ? 'amber' : guide.tone === 'green' ? 'green' : guide.tone === 'red' ? 'red' : 'blue'}) 7%, transparent)` }}>
          <GuideIcon size={17} className="mt-0.5 shrink-0" style={{ color: `var(--${guide.tone === 'neutral' ? 'muted' : guide.tone === 'amber' ? 'amber' : guide.tone === 'green' ? 'green' : guide.tone === 'red' ? 'red' : 'blue'})` }} />
          <div className="text-[12.5px] leading-relaxed text-[var(--text-2)]">
            <span className="font-semibold text-[var(--text)]">{tx.status}: </span>{guide.text}
            {tx.status === 'Verified' && tx.verifiedAt && <span> Verified {formatDateTime(tx.verifiedAt)}{tx.verifiedByName ? ` by ${tx.verifiedByName}` : ''}.</span>}
            {openDispute && <span className="mt-1 block">Open dispute: “{openDispute.reason}”</span>}
            {openCorrection && <span className="mt-1 block">Correction request is open and waiting for an administrator.</span>}
            {tx.status === 'Disputed' && isOwner && <span className="mt-1 block">You cannot resolve your own dispute. Another administrator will review it.</span>}
          </div>
        </div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
        {/* Left column */}
        <div className="space-y-4">
          <Card className="p-5">
            <SectionTitle title="Submitted details" subtitle="What the member entered, what was stored, and how it was converted." icon={FileSearch} />
            <dl className="mt-4 grid gap-x-6 gap-y-4 text-[12.5px] sm:grid-cols-2">
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Member</dt><dd className="mt-1 flex items-center gap-2 font-medium"><User size={13} className="text-[var(--muted)]" />{tx.memberName || '—'} {tx.memberUsername && <span className="text-[var(--muted)]">@{tx.memberUsername}</span>}{isOwner && <Badge tone="purple" className="!py-0 !text-[9.5px]">You</Badge>}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Original date</dt><dd className="mt-1 flex items-center gap-2 font-medium"><CalendarDays size={13} className="text-[var(--muted)]" />{formatDateKey(tx.originalDate, { month: 'long' })}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{tx.type === 'income' ? 'Income source' : tx.type === 'expense' ? 'Expense category' : 'Source / category'}</dt><dd className="mt-1 font-medium">{tx.source || tx.category || '—'}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Business / project</dt><dd className="mt-1 font-medium">{tx.projectId && tx.projectName ? <Link to={`/app/projects/${tx.projectId}`} className="text-[var(--violet)] hover:underline">{tx.projectName}</Link> : 'No project linked'}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Payment method</dt><dd className="mt-1 flex items-center gap-2 font-medium"><Landmark size={13} className="text-[var(--muted)]" />{tx.paymentMethod || '—'}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Customer / vendor</dt><dd className="mt-1 font-medium">{tx.customerName || '—'}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Transaction reference</dt><dd className="mt-1 break-all font-mono text-[11.5px] font-medium">{tx.txnReference || '—'}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Invoice number</dt><dd className="mt-1 font-mono text-[11.5px] font-medium">{tx.invoiceNumber || '—'}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Original amount</dt><dd className="tabular mt-1 font-medium">{formatMoney(tx.originalAmount ?? tx.amount, tx.originalCurrency || tx.currency)} ({tx.originalCurrency || tx.currency})</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Working amount</dt><dd className="tabular mt-1 font-medium">{formatMoney(tx.amount, tx.currency)} ({tx.currency}){originalChanged ? ' · corrected' : ''}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Base conversion</dt><dd className="tabular mt-1 font-medium">{tx.convertedAmount != null ? `${formatMoney(tx.convertedAmount, base)} ${base}` : '—'} <span className="font-normal text-[var(--muted)]">· rate {tx.rateToBase ?? '—'} · {tx.rateDate || '—'}</span></dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Submitted at</dt><dd className="mt-1 font-medium">{formatDateTime(tx.createdAt)}</dd></div>
              <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Last updated</dt><dd className="mt-1 font-medium">{formatDateTime(tx.updatedAt)}</dd></div>
              {tx.verifiedAt && <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{tx.verifiedByName ? 'Reviewed / verified by' : 'Verified at'}</dt><dd className="mt-1 font-medium">{tx.verifiedByName ? `${tx.verifiedByName} · ${formatDateTime(tx.verifiedAt)}` : formatDateTime(tx.verifiedAt)}</dd></div>}
              {isAdmin && tx.verificationConfidence != null && (
                <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Evidence score (admin only)</dt><dd className="mt-1 font-medium">{formatPercent(tx.verificationConfidence, 0)} <span className="font-normal text-[var(--muted)]">· a risk signal, never automatic approval</span></dd></div>
              )}
            </dl>
            <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Description</p>
              <p className="mt-1 text-[13px] leading-relaxed text-[var(--text)]">{tx.description}</p>
            </div>
            {tx.notes && (
              <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Private notes (member + reviewers only)</p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-2)]">{tx.notes}</p>
              </div>
            )}
            {originalChanged && (
              <Alert tone="info" icon={Info} className="mt-4">
                A correction was applied. The permanently stored original values were {formatMoney(tx.originalAmount ?? tx.amount, tx.originalCurrency || tx.currency)} on {formatDateKey(tx.originalDate)}. Working values and conversion were updated through an audited correction request.
              </Alert>
            )}
          </Card>

          <Card className="p-5">
            <SectionTitle title="Proof and supporting documents" subtitle="Private files. Access is limited to the owner and authorized reviewers through short-lived signed links." icon={ShieldCheck} />
            <div className="mt-4">
              <ProofList proofs={tx.proofs} emptyText="No proof or receipt is attached to this record." />
            </div>

            {isAdmin && tx.proofs && tx.proofs.some((p) => p.ocrText || p.ocrAmount != null || p.ocrConfidence != null) && (
              <div className="mt-5">
                <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">OCR-extracted information · admin view · signals only</p>
                <div className="space-y-2">
                  {tx.proofs.map((p) => (
                    <div key={p.id} className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3 text-[11.5px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="truncate font-medium text-[var(--text)]">{p.fileName}</span>
                        <span className="text-[var(--muted)]">
                          {p.ocrConfidence != null ? `OCR confidence ${formatPercent(p.ocrConfidence, 0)}` : 'OCR not run'}
                          {p.ocrAmount != null ? ` · detected amount ${p.ocrAmount}` : ''}
                          {p.ocrDate ? ` · detected date ${p.ocrDate}` : ''}
                        </span>
                      </div>
                      {p.ocrText ? (
                        <pre className="scrollbar-thin mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/20 p-2 font-mono text-[10.5px] leading-relaxed text-[var(--text-2)]">{p.ocrText}</pre>
                      ) : (
                        <p className="mt-1.5 text-[var(--muted)]">No text was extracted from this file. Review it manually.</p>
                      )}
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--muted)]">OCR, amount matching and duplicate detection are risk signals. They cannot guarantee authenticity and never mark a record Verified automatically.</p>
              </div>
            )}

            {isAdmin && tx.flags && tx.flags.length > 0 && (
              <div className="mt-5">
                <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Verification flags</p>
                <ul className="space-y-2">
                  {tx.flags.map((flag) => (
                    <li key={flag.id} className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text)]"><AlertTriangle size={13} className={flag.severity === 'high' ? 'text-zinc-400' : 'text-zinc-300'} />{flag.label}</span>
                        <div className="flex gap-1.5">
                          <Badge tone={flag.severity === 'high' ? 'red' : flag.severity === 'medium' ? 'amber' : 'neutral'}>{flag.severity} risk</Badge>
                          {flag.resolved && <Badge tone="green">Resolved</Badge>}
                        </div>
                      </div>
                      {flag.detail && <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-2)]">{flag.detail}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          {/* Disputes */}
          {data.disputes.length > 0 && (
            <Card className="p-5">
              <SectionTitle title="Disputes" subtitle="Only rejected submissions can be disputed. Resolutions are recorded in the audit log." icon={MessageSquareWarning} />
              <div className="mt-4 space-y-3">
                {data.disputes.map((d) => (
                  <div key={d.id} className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[12px] font-semibold text-[var(--text)]">Dispute opened {formatDateTime(d.createdAt)}</p>
                      <Badge tone={d.status === 'Open' ? 'amber' : 'green'} dot>{d.status}</Badge>
                    </div>
                    <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-2)]"><span className="font-medium text-[var(--muted)]">Reason:</span> {d.reason}</p>
                    {d.resolution && (
                      <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--card)]/60 p-3">
                        <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Resolution {d.resolverName ? `· ${d.resolverName}` : ''} {d.resolvedAt ? `· ${formatDateTime(d.resolvedAt)}` : ''}</p>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text)]">{d.resolution}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Corrections */}
          {data.corrections.length > 0 && (
            <Card className="p-5">
              <SectionTitle title="Correction requests" subtitle="Verified records are never silently edited. Each request is reviewed by another administrator." icon={FileEdit} />
              <div className="mt-4 space-y-3">
                {data.corrections.map((c) => (
                  <div key={c.id} className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[12px] font-semibold text-[var(--text)]">Requested {formatDateTime(c.createdAt)}</p>
                      <Badge tone={c.status === 'Open' ? 'amber' : c.status === 'Approved' ? 'green' : 'red'} dot>{c.status}</Badge>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {renderChanges(c.requestedChanges).map((change) => <Badge key={change} tone="neutral" className="max-w-full truncate">{change}</Badge>)}
                      {renderChanges(c.requestedChanges).length === 0 && <span className="text-[11.5px] text-[var(--muted)]">No field details recorded.</span>}
                    </div>
                    <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-2)]"><span className="font-medium text-[var(--muted)]">Reason:</span> {c.reason}</p>
                    {c.reviewNote && (
                      <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-2)]"><span className="font-medium text-[var(--muted)]">Reviewer {c.reviewerName || ''}:</span> {c.reviewNote}</p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Audit */}
          <Card className="p-5">
            <SectionTitle title="Audit history" subtitle="Who did what and when. Entries are append-only." icon={History} />
            {data.audit.length === 0 ? (
              <p className="mt-4 text-[12px] leading-relaxed text-[var(--muted)]">No audit entries were recorded for this record yet. New review, correction, reversal and proof-view actions are logged automatically.</p>
            ) : (
              <ol className="mt-4 space-y-3">
                {data.audit.map((a) => (
                  <li key={a.id} className="flex items-start gap-3">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--purple)]" />
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-[var(--text)]">{a.action.replace(/[._]/g, ' ')}</p>
                      <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{a.actorName || 'System'} · {formatDateTime(a.createdAt)}</p>
                      {a.details != null && <p className="mt-1 break-words font-mono text-[10.5px] leading-relaxed text-[var(--text-2)]">{JSON.stringify(a.details)}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        {/* Right column */}
        <div className="space-y-4">
          <Card className="p-5">
            <SectionTitle title="Verification history" subtitle="Every reviewer action is kept with its note." icon={ShieldCheck} />
            {(!tx.reviews || tx.reviews.length === 0) ? (
              <p className="mt-4 text-[12px] leading-relaxed text-[var(--muted)]">No review actions yet.</p>
            ) : (
              <ol className="mt-4 space-y-4">
                {tx.reviews.map((review, index) => (
                  <li key={review.id} className="relative border-l-2 border-[var(--purple)]/30 pl-4">
                    <span className={cn('absolute -left-[5px] top-1 h-2 w-2 rounded-full', index === 0 ? 'bg-[var(--violet)]' : 'bg-[var(--border-strong)]')} />
                    <p className="text-[12px] font-semibold text-[var(--text)]">{REVIEW_LABELS[review.action] || review.action.replace(/_/g, ' ')}</p>
                    <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{review.reviewerName || 'Member'} · {formatDateTime(review.createdAt)}</p>
                    {review.note && <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-2)]">{review.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>

          {(reversalRow || reversalTarget) && (
            <Card className="border-zinc-300/25 p-5">
              <SectionTitle title="Linked reversal" subtitle="Refunds and reversals are recorded as linked entries. Original records stay." icon={RotateCcw} />
              <div className="mt-3 space-y-2">
                {reversalRow && reversalRow.id !== tx.id && (
                  <Link to={`/app/transactions/${reversalRow.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3 py-2.5 text-[12px] transition hover:border-[var(--purple)]/40">
                    <span><span className="block font-medium">Reversal entry</span><span className="mt-0.5 block font-mono text-[10.5px] text-[var(--muted)]">{reversalRow.ref}</span></span>
                    <span className="tabular font-semibold text-zinc-300">−{formatMoney(reversalRow.amount, reversalRow.currency)}</span>
                  </Link>
                )}
                {reversalTarget && (
                  <Link to={`/app/transactions/${reversalTarget.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3 py-2.5 text-[12px] transition hover:border-[var(--purple)]/40">
                    <span><span className="block font-medium">Original record reversed</span><span className="mt-0.5 block font-mono text-[10.5px] text-[var(--muted)]">{reversalTarget.ref}</span></span>
                    <span className="tabular font-semibold text-[var(--text-2)]">{formatMoney(reversalTarget.amount, reversalTarget.currency)}</span>
                  </Link>
                )}
                {data.related.filter((r) => r.id !== tx.id && r.id !== reversalRow?.id && r.id !== reversalTarget?.id).map((r) => (
                  <Link key={r.id} to={`/app/transactions/${r.id}`} className="block rounded-xl border border-[var(--border)] px-3 py-2 text-[12px] hover:border-[var(--purple)]/40">
                    <span className="font-mono text-[11px]">{r.ref}</span> · {r.description}
                  </Link>
                ))}
              </div>
            </Card>
          )}

          <Card className="p-5">
            <SectionTitle title="Rules that apply" subtitle="Enforced by the backend, not just hidden in the interface." icon={Info} />
            <ul className="mt-3 space-y-2.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">
              <li className="flex gap-2"><CheckCircle2 size={13} className="mt-0.5 shrink-0 text-zinc-300" /> Only Verified records count toward verified revenue, verified profit and verified leaderboards. Pending, rejected and draft claims never count.</li>
              <li className="flex gap-2"><CheckCircle2 size={13} className="mt-0.5 shrink-0 text-zinc-300" /> A member cannot approve their own submission. The API returns 403 for self-review.</li>
              <li className="flex gap-2"><CheckCircle2 size={13} className="mt-0.5 shrink-0 text-zinc-300" /> Verified values cannot be edited directly. Use a correction request (reviewed by another administrator) or a reversal (creates a linked negative entry).</li>
              <li className="flex gap-2"><CheckCircle2 size={13} className="mt-0.5 shrink-0 text-zinc-300" /> Rejected submissions can be disputed once while a dispute is open. The dispute is resolved by an administrator other than the record owner.</li>
              <li className="flex gap-2"><CheckCircle2 size={13} className="mt-0.5 shrink-0 text-zinc-300" /> Original amount, original currency and submitted values stay stored. Proof files are never public and each view is audit-logged.</li>
            </ul>
          </Card>

          <Card className="p-5">
            <SectionTitle title="Quick links" icon={ArrowLeftRight} />
            <div className="mt-3 grid gap-2">
              <Link to="/app/transactions" className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3 py-2.5 text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">All transactions <ArrowLeftRight size={13} /></Link>
              {tx.projectId && <Link to={`/app/projects/${tx.projectId}`} className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3 py-2.5 text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">Open project <Receipt size={13} /></Link>}
              <Link to="/app/leaderboard" className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3 py-2.5 text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">Leaderboard <CheckCircle2 size={13} /></Link>
            </div>
          </Card>
        </div>
      </div>

      {/* Dispute modal */}
      <Modal
        open={modal === 'dispute'}
        onClose={() => closeModal()}
        title="Dispute this rejection"
        subtitle="Explain why you believe this decision is wrong. An administrator other than you will review it."
        size="md"
        hideClose={busy}
        footer={
          <>
            <Button variant="secondary" onClick={() => closeModal()} disabled={busy}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={() => void submitDispute()} icon={MessageSquareWarning}>Submit dispute</Button>
          </>
        }
      >
        <div className="space-y-3">
          {formError && <Alert tone="danger" icon={AlertTriangle}>{formError}</Alert>}
          <Alert tone="info" icon={Info}>While a dispute is open the record shows as Disputed and stays excluded from verified totals. If the dispute is accepted, a reviewing administrator can overturn the rejection and verify the record.</Alert>
          <Field label="Why should this rejection be reviewed?" error={fieldErrors.reason || fieldErrors.form} required hint="Minimum 10 characters. Include any extra context the reviewer should know.">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={5} maxLength={1500} placeholder="e.g. The proof shows the full payment, and the amount difference is the processing fee deducted by the processor." disabled={busy} />
          </Field>
        </div>
      </Modal>

      {/* Correction modal */}
      <Modal
        open={modal === 'correction'}
        onClose={() => closeModal()}
        title="Request a correction"
        subtitle="Verified records are never edited silently. An administrator will review these changes and keep the audit trail."
        size="lg"
        hideClose={busy}
        footer={
          <>
            <Button variant="secondary" onClick={() => closeModal()} disabled={busy}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={() => void submitCorrection()} icon={FileEdit}>Send correction request</Button>
          </>
        }
      >
        <div className="space-y-4">
          {formError && <Alert tone="danger" icon={AlertTriangle}>{formError}</Alert>}
          <Alert tone="info" icon={Info}>Change only the fields that need correction. Fields left as they are will not be included. The original submitted amount, currency and date stay stored permanently.</Alert>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Correct amount" error={fieldErrors.amount} hint={`Current: ${formatMoney(tx.amount, tx.currency)} (${tx.currency})`}>
              <Input type="number" min="0.01" step="0.01" value={cAmount} onChange={(e) => setCAmount(e.target.value)} className="h-11" disabled={busy} />
            </Field>
            <Field label="Correct date" error={fieldErrors.originalDate} hint={`Current: ${formatDateKey(tx.originalDate)}`}>
              <Input type="date" value={cDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setCDate(e.target.value)} className="h-11" disabled={busy} />
            </Field>
            {tx.type === 'income' ? (
              <Field label="Income source" error={fieldErrors.source}>
                <Select value={cSource} onChange={(e) => setCSource(e.target.value)} className="h-11" disabled={busy}>
                  {Array.from(new Set([tx.source || '', ...INCOME_SOURCES])).filter(Boolean).map((s) => <option key={s} value={s}>{s}</option>)}
                </Select>
              </Field>
            ) : (
              <Field label="Expense category" error={fieldErrors.category}>
                <Select value={cCategory} onChange={(e) => setCCategory(e.target.value)} className="h-11" disabled={busy}>
                  {Array.from(new Set([tx.category || '', ...EXPENSE_CATEGORIES])).filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Customer / vendor" error={fieldErrors.customerName} hint="Leave empty to keep unchanged.">
              <Input value={cCustomer} onChange={(e) => setCCustomer(e.target.value)} maxLength={100} className="h-11" disabled={busy} />
            </Field>
          </div>
          <Field label="Description" error={fieldErrors.description}>
            <Input value={cDescription} onChange={(e) => setCDescription(e.target.value)} maxLength={600} className="h-11" disabled={busy} />
          </Field>
          <Field label="Reason for correction" error={fieldErrors.reason || fieldErrors.form} required hint="Minimum 10 characters. Tell the reviewer what was entered incorrectly and why.">
            <Textarea value={cReason} onChange={(e) => setCReason(e.target.value)} rows={3} maxLength={1500} placeholder="e.g. The UPI ref was correct, but the amount was entered as 18,000 instead of 19,500. The proof shows 19,500." disabled={busy} />
          </Field>
        </div>
      </Modal>

      {/* Reversal modal */}
      <Modal
        open={modal === 'reverse'}
        onClose={() => closeModal()}
        title="Reverse this verified record"
        subtitle="Use this for refunds, chargebacks or records verified by mistake. This action cannot be undone."
        size="md"
        hideClose={busy}
        footer={
          <>
            <Button variant="secondary" onClick={() => closeModal()} disabled={busy}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={() => void submitReversal()} icon={Undo2}>Record reversal</Button>
          </>
        }
      >
        <div className="space-y-3">
          {formError && <Alert tone="danger" icon={AlertTriangle}>{formError}</Alert>}
          <Alert tone="warning" icon={AlertTriangle} title="What a reversal does">
            The original record becomes <strong>Reversed</strong> and stays in history. A new linked reversal entry is created for {formatMoney(tx.amount, tx.currency)}, reducing verified {tx.type === 'income' ? 'revenue and profit' : 'expenses (which changes profit)'} immediately. Leaderboards and snapshots recalculate from verified records and linked reversals. The member is notified.
          </Alert>
          <Field label="Reason for reversal" error={fieldErrors.reason || fieldErrors.form} required hint="Minimum 10 characters. Recorded in the audit log and shown to the member.">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={1000} placeholder="e.g. Customer refunded the full amount on 28 Dec; bank statement confirms the debit." disabled={busy} />
          </Field>
          <div>
            <Checkbox checked={reverseAck} onChange={(v) => { setReverseAck(v); setFieldErrors((prev) => ({ ...prev, ack: '' })); }}>
              I understand this reduces verified totals for this member and creates a permanent audit record.
            </Checkbox>
            {fieldErrors.ack && <p className="mt-1 text-[11.5px] font-medium text-zinc-400">{fieldErrors.ack}</p>}
          </div>
        </div>
      </Modal>

      <TransactionFormModal
        open={editOpen}
        initialType={tx.type === 'expense' ? 'expense' : 'income'}
        initial={tx}
        onClose={() => setEditOpen(false)}
        onSaved={() => { reload(); }}
      />

      <ReviewModal
        txId={reviewOpen ? tx.id : null}
        onClose={() => setReviewOpen(false)}
        onDone={(next) => { setData(next); }}
      />
    </div>
  );
}

