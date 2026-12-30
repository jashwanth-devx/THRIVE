import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSearch,
  Flag,
  History,
  Info,
  MessageSquareWarning,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, api, errorFields, errorMessage } from '../lib/api';
import { cn, formatDateKey, formatDateTime, formatMoney, formatPercent } from '../lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Modal,
  Select,
  StatusBadge,
  Textarea,
} from './ui';
import { ProofList } from './ProofViewer';
import type { Member, Transaction } from '../shared/types';

type ReviewAction = 'approve' | 'reject' | 'request_info' | 'under_review' | 'flag';

export interface TransactionDetail {
  transaction: Transaction;
  disputes: {
    id: string;
    transactionId: string;
    memberId: string;
    memberName?: string;
    reason: string;
    status: string;
    resolution: string | null;
    resolverName?: string | null;
    createdAt: string;
    resolvedAt: string | null;
  }[];
  corrections: {
    id: string;
    transactionId: string;
    memberId: string;
    memberName?: string;
    requestedChanges: unknown;
    reason: string;
    status: string;
    reviewerName?: string | null;
    reviewNote: string | null;
    createdAt: string;
    resolvedAt: string | null;
  }[];
  audit: {
    id: string;
    actorName?: string | null;
    action: string;
    details: unknown;
    createdAt: string;
  }[];
  related: Transaction[];
}

const ACTIONS: { key: ReviewAction; label: string; desc: string; icon: typeof CheckCircle2; tone: string }[] = [
  { key: 'approve', label: 'Approve', desc: 'Mark as Verified. Counts toward verified totals and leaderboards.', icon: CheckCircle2, tone: 'emerald' },
  { key: 'reject', label: 'Reject', desc: 'Reject with a clear reason. The member can dispute.', icon: XCircle, tone: 'red' },
  { key: 'request_info', label: 'Request info', desc: 'Ask the member for more information. Moves to Under Review.', icon: MessageSquareWarning, tone: 'amber' },
  { key: 'under_review', label: 'Under review', desc: 'Keep in the queue while checking details.', icon: Clock, tone: 'blue' },
  { key: 'flag', label: 'Flag', desc: 'Add a manual risk flag. Moves to Under Review.', icon: Flag, tone: 'orange' },
];

export function ReviewModal({
  txId,
  onClose,
  onDone,
}: {
  txId: string | null;
  onClose: () => void;
  onDone?: (detail: TransactionDetail) => void;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const [detail, setDetail] = useState<TransactionDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [action, setAction] = useState<ReviewAction>('approve');
  const [note, setNote] = useState('');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high'>('medium');
  const [override, setOverride] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = async (id: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api<TransactionDetail>(`/api/transactions/${id}`);
      setDetail(data);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!txId) {
      setDetail(null);
      return;
    }
    setAction('approve');
    setNote('');
    setOverride(false);
    setSeverity('medium');
    setFields({});
    setFormError(null);
    void load(txId);
  }, [txId]);

  const tx = detail?.transaction;
  const isOwn = !!tx && tx.memberId === user?.id;
  const reviewable = !!tx && ['Pending', 'Under Review'].includes(tx.status);
  const highFlags = (tx?.flags || []).filter((f) => !f.resolved && f.severity === 'high');

  const submit = async () => {
    if (!tx) return;
    setFormError(null);
    const nextFields: Record<string, string> = {};
    const trimmed = note.trim();
    if (action === 'reject' && trimmed.length < 3) nextFields.note = 'Add a clear reason for the member.';
    if (action === 'request_info' && trimmed.length < 3) nextFields.note = 'Describe the information you need from the member.';
    if (action === 'flag' && trimmed.length < 3) nextFields.note = 'Describe the risk you are flagging.';
    if (action === 'approve' && highFlags.length > 0) {
      if (!override) nextFields.override = 'Confirm that you reviewed the high-risk flags before approving.';
      if (trimmed.length < 3) nextFields.note = 'Explain why you are approving despite the high-risk flags.';
    }
    if (Object.keys(nextFields).length > 0) {
      setFields(nextFields);
      return;
    }
    setFields({});
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = { action, note: trimmed || undefined };
      if (action === 'flag') payload.flagSeverity = severity;
      if (action === 'approve' && highFlags.length > 0) payload.overrideHighRisk = override;
      const result = await api<TransactionDetail>(`/api/transactions/${tx.id}/review`, { method: 'POST', body: payload });
      const messages: Record<ReviewAction, string> = {
        approve: 'Submission approved and marked Verified.',
        reject: 'Submission rejected. The member was notified.',
        request_info: 'Information requested from the member.',
        under_review: 'Submission marked Under Review.',
        flag: 'Risk flag added and submission marked Under Review.',
      };
      toast.success('Review saved', messages[action]);
      setDetail(result);
      onDone?.(result);
      onClose();
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        setFields(errorFields(error));
        if (error.code === 'HIGH_RISK_FLAGS') {
          // surface override control automatically below
        }
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={txId !== null}
      onClose={submitting ? () => undefined : onClose}
      title="Review submission"
      subtitle={tx ? `${tx.ref} · ${tx.memberName} · ${tx.type === 'reversal' ? 'Reversal' : tx.type}` : 'Private verification screen'}
      size="full"
      hideClose={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Close</Button>
          {tx && reviewable && !isOwn && (
            <Button
              variant={action === 'reject' ? 'danger' : 'primary'}
              loading={submitting}
              onClick={() => void submit()}
              icon={action === 'approve' ? CheckCircle2 : action === 'reject' ? XCircle : undefined}
            >
              {action === 'approve' ? 'Approve and verify' : action === 'reject' ? 'Reject submission' : action === 'request_info' ? 'Send request' : action === 'flag' ? 'Add flag' : 'Save status'}
            </Button>
          )}
        </>
      }
    >
      {loading && !detail ? (
        <div className="flex items-center justify-center py-20 text-sm text-[var(--text-2)]">
          <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-[var(--violet)] border-t-transparent" /> Loading submission...
        </div>
      ) : loadError && !detail ? (
        <Alert tone="danger" title="Could not load this submission">{loadError}</Alert>
      ) : detail && tx ? (
        <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          {/* Left: submission */}
          <div className="space-y-4">
            {isOwn && (
              <Alert tone="warning" icon={AlertTriangle} title="This is your own submission">
                You cannot review or approve your own record. Another administrator must review it. The server enforces this rule.
              </Alert>
            )}
            {tx.status === 'Disputed' && (
              <Alert tone="warning" icon={AlertTriangle} title="Open dispute">
                This record has an open dispute. Resolve the dispute from Admin → Disputes instead of this review screen.
              </Alert>
            )}

            <Card className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className={cn('flex h-11 w-11 items-center justify-center rounded-2xl', tx.type === 'income' ? 'bg-zinc-300/10 text-zinc-300' : tx.type === 'expense' ? 'bg-zinc-300/10 text-zinc-300' : 'bg-zinc-300/10 text-zinc-300')}>
                    {tx.type === 'income' ? <FileSearch size={19} /> : <ShieldAlert size={19} />}
                  </span>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">{tx.type === 'reversal' ? `Reversal of ${tx.reversalOfType || 'record'}` : `${tx.type} submission`}</p>
                    <p className="tabular mt-0.5 font-display text-[24px] font-bold leading-none">{formatMoney(tx.amount, tx.currency)}</p>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">{tx.currency} original · {formatDateKey(tx.originalDate)} · <span className="font-mono">{tx.ref}</span></p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <StatusBadge status={tx.status} />
                  {tx.verificationConfidence != null && (
                    <Badge tone={tx.verificationConfidence >= 70 ? 'green' : tx.verificationConfidence >= 40 ? 'amber' : 'red'}>
                      Evidence score {formatPercent(tx.verificationConfidence, 0)}
                    </Badge>
                  )}
                </div>
              </div>

              <dl className="mt-4 grid gap-x-5 gap-y-3 border-t border-[var(--border)] pt-4 text-[12px] sm:grid-cols-2">
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Member</dt><dd className="mt-0.5 font-medium">{tx.memberName} <span className="text-[var(--muted)]">@{tx.memberUsername}</span></dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Source / category</dt><dd className="mt-0.5 font-medium">{tx.source || tx.category || '—'}</dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Project</dt><dd className="mt-0.5 font-medium">{tx.projectName || 'No project linked'}</dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Payment method</dt><dd className="mt-0.5 font-medium">{tx.paymentMethod || '—'}</dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Reference</dt><dd className="mt-0.5 break-all font-mono text-[11.5px]">{tx.txnReference || '—'}</dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Customer / vendor</dt><dd className="mt-0.5 font-medium">{tx.customerName || '—'}</dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Converted estimate</dt><dd className="mt-0.5 font-medium">{tx.convertedAmount != null ? `${formatMoney(tx.convertedAmount, tx.baseCurrency || 'INR')} at rate ${tx.rateToBase ?? '—'} (${tx.rateDate || '—'})` : '—'}</dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Submitted</dt><dd className="mt-0.5 font-medium">{formatDateTime(tx.createdAt)}</dd></div>
              </dl>
              <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3">
                <p className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Description</p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text)]">{tx.description}</p>
                {tx.notes && <p className="mt-2 border-t border-[var(--border)] pt-2 text-[12px] leading-relaxed text-[var(--text-2)]"><span className="font-medium text-[var(--muted)]">Member notes:</span> {tx.notes}</p>}
              </div>
              {tx.isDemo && <p className="mt-3 text-[11px] text-zinc-300">Demo record: seeded sample data, not a real payment.</p>}
            </Card>

            <Card className="p-4">
              <h3 className="mb-3 flex items-center gap-2 font-display text-[13.5px] font-semibold"><FileSearch size={15} className="text-[var(--violet)]" /> Proof attachments</h3>
              <ProofList proofs={tx.proofs} emptyText="No proof or receipt is attached to this submission." />
              {tx.proofs && tx.proofs.length > 0 && (
                <div className="mt-4 space-y-2">
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">OCR-extracted information · signals only</p>
                  {tx.proofs.map((p) => (
                    <div key={p.id} className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3 text-[11.5px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="truncate font-medium text-[var(--text)]">{p.fileName}</span>
                        <span className="text-[var(--muted)]">
                          {p.ocrConfidence != null ? `OCR confidence ${formatPercent(p.ocrConfidence, 0)}` : 'OCR not run'}
                          {p.ocrAmount != null ? ` · amount ${p.ocrAmount}` : ''}
                          {p.ocrDate ? ` · date ${p.ocrDate}` : ''}
                        </span>
                      </div>
                      {p.ocrText ? (
                        <pre className="scrollbar-thin mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/20 p-2 font-mono text-[10.5px] leading-relaxed text-[var(--text-2)]">{p.ocrText}</pre>
                      ) : (
                        <p className="mt-1.5 text-[var(--muted)]">No text was extracted. The proof may be unreadable or image-only. Review it manually.</p>
                      )}
                    </div>
                  ))}
                  <p className="text-[10.5px] leading-relaxed text-[var(--muted)]">OCR and automated checks are risk signals, not proof of payment. They never approve a record automatically. Human review is required.</p>
                </div>
              )}
            </Card>

            {(tx.flags?.length || 0) > 0 && (
              <Card className="border-zinc-300/25 p-4">
                <h3 className="mb-3 flex items-center gap-2 font-display text-[13.5px] font-semibold text-zinc-300"><AlertTriangle size={15} /> Verification flags</h3>
                <ul className="space-y-2">
                  {tx.flags!.map((flag) => (
                    <li key={flag.id} className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-[var(--text)]">{flag.label}</span>
                        <div className="flex items-center gap-1.5">
                          <Badge tone={flag.severity === 'high' ? 'red' : flag.severity === 'medium' ? 'amber' : 'neutral'}>{flag.severity} risk</Badge>
                          {flag.resolved && <Badge tone="green">Resolved</Badge>}
                        </div>
                      </div>
                      {flag.detail && <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-2)]">{flag.detail}</p>}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>

          {/* Right: history + decision */}
          <div className="space-y-4">
            <Card className="p-4">
              <h3 className="mb-3 flex items-center gap-2 font-display text-[13.5px] font-semibold"><History size={15} className="text-[var(--violet)]" /> Submission history</h3>
              {(tx.reviews?.length || 0) === 0 ? (
                <p className="text-[12px] text-[var(--muted)]">No review actions yet. This submission is waiting for a first decision.</p>
              ) : (
                <ol className="space-y-3">
                  {tx.reviews!.map((review) => (
                    <li key={review.id} className="border-l-2 border-[var(--purple)]/35 pl-3">
                      <p className="text-[12px] font-medium capitalize text-[var(--text)]">{review.action.replace(/_/g, ' ')}</p>
                      <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{review.reviewerName || 'Member'} · {formatDateTime(review.createdAt)}</p>
                      {review.note && <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-2)]">{review.note}</p>}
                    </li>
                  ))}
                </ol>
              )}
              <Link to={`/app/transactions/${tx.id}`} className="mt-3 inline-block text-[11.5px] font-medium text-[var(--violet)] hover:underline">Open full record and audit trail →</Link>
            </Card>

            {tx && reviewable && !isOwn ? (
              <Card className="border-[var(--purple)]/30 p-4">
                <h3 className="mb-1 flex items-center gap-2 font-display text-[13.5px] font-semibold"><ShieldAlert size={15} className="text-[var(--violet)]" /> Your decision</h3>
                <p className="mb-3 text-[11.5px] leading-relaxed text-[var(--text-2)]">Every action is recorded in the audit log and notifies the member. You cannot approve your own submission.</p>

                {formError && <Alert tone="danger" icon={Info} className="mb-3">{formError}</Alert>}

                <div className="space-y-1.5" role="radiogroup" aria-label="Review decision">
                  {ACTIONS.map((a) => {
                    const Icon = a.icon;
                    const active = action === a.key;
                    return (
                      <button
                        key={a.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => { setAction(a.key); setFields({}); setFormError(null); }}
                        disabled={submitting}
                        className={cn(
                          'flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition',
                          active ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)]/70' : 'border-[var(--border)] bg-[var(--card-2)]/30 hover:border-[var(--border-strong)]'
                        )}
                      >
                        <Icon size={15} className={cn('mt-0.5 shrink-0', active ? 'text-[var(--violet)]' : 'text-[var(--muted)]')} />
                        <span>
                          <span className="block text-[12.5px] font-semibold text-[var(--text)]">{a.label}</span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-[var(--text-2)]">{a.desc}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {action === 'flag' && (
                  <Field label="Flag severity" className="mt-3">
                    <Select value={severity} onChange={(e) => setSeverity(e.target.value as 'low' | 'medium' | 'high')} className="h-10">
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </Select>
                  </Field>
                )}

                <Field
                  label={action === 'approve' ? 'Review note (optional)' : action === 'under_review' ? 'Note (optional)' : action === 'reject' ? 'Rejection reason' : action === 'request_info' ? 'What does the member need to provide?' : 'Flag detail'}
                  error={fields.note}
                  hint={action === 'reject' ? 'Required. The member sees this reason and can dispute the decision.' : action === 'flag' ? 'Becomes the flag label and note.' : undefined}
                  className="mt-3"
                  required={action !== 'approve' && action !== 'under_review'}
                >
                  <Textarea
                    value={note}
                    onChange={(e) => { setNote(e.target.value); setFields((prev) => ({ ...prev, note: '' })); }}
                    placeholder={
                      action === 'approve' ? 'What did you check?' : action === 'reject' ? 'Explain exactly what is wrong or missing...' : action === 'request_info' ? 'Describe the extra proof or detail you need...' : action === 'flag' ? 'Describe the risk you see...' : 'Optional note for the history...'
                    }
                    rows={3}
                    maxLength={1000}
                    disabled={submitting}
                  />
                </Field>

                {action === 'approve' && highFlags.length > 0 && (
                  <div className="mt-3 rounded-xl border border-zinc-400/30 bg-zinc-400/[0.06] p-3">
                    <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-zinc-400" />
                      <span>This submission has {highFlags.length} unresolved high-risk flag{highFlags.length === 1 ? '' : 's'}: {highFlags.map((f) => f.label).join(', ')}. Approval is blocked unless you explicitly override and explain why.</span>
                    </p>
                    <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-[12px] leading-relaxed text-[var(--text)]">
                      <input type="checkbox" checked={override} onChange={(e) => { setOverride(e.target.checked); setFields((prev) => ({ ...prev, override: '' })); }} className="mt-0.5 h-4 w-4" />
                      <span>I reviewed the high-risk flags and the proof, and I confirm this record should be verified.</span>
                    </label>
                    {fields.override && <p className="mt-1 text-[11.5px] font-medium text-zinc-400">{fields.override}</p>}
                  </div>
                )}

                {action === 'approve' && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 text-[11px] leading-relaxed text-[var(--muted)]">
                    <Info size={13} className="mt-0.5 shrink-0 text-[var(--violet)]" />
                    <span>Approval requires an attached proof for income (and for expenses when receipts are required). Automated checks never replace this human decision.</span>
                  </div>
                )}
              </Card>
            ) : tx && !reviewable && !isOwn ? (
              <Card className="p-4">
                <p className="text-[12px] leading-relaxed text-[var(--text-2)]">This record is <StatusBadge status={tx.status} /> and cannot be reviewed here. {tx.status === 'Disputed' ? 'Resolve the dispute from the Disputes tab.' : tx.status === 'Verified' ? 'Use a correction request or a reversal for changes.' : ''}</p>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

export type { Member };
