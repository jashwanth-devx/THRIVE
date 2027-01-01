import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Info,
  Loader2,
  Receipt,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  Alert,
  Button,
  Checkbox,
  Field,
  Input,
  Modal,
  Select,
  Textarea,
} from './ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, api, errorFields, errorMessage } from '../lib/api';
import { useFetch } from '../lib/hooks';
import { cn, formatMoney, todayKey } from '../lib/format';
import {
  EXPENSE_CATEGORIES,
  INCOME_SOURCES,
  PAYMENT_METHODS,
  expenseSchema,
  incomeSchema,
} from '../shared/validation';
import type { Project, Transaction } from '../shared/types';

export function TransactionFormModal({
  open,
  onClose,
  initialType = 'income',
  initial,
  defaultProjectId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  initialType?: 'income' | 'expense';
  initial?: Transaction | null;
  defaultProjectId?: string;
  onSaved: (tx: Transaction) => void;
}) {
  const { fx } = useAuth();
  const toast = useToast();
  const [type, setType] = useState<'income' | 'expense'>(initialType);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR');
  const [originalDate, setOriginalDate] = useState(todayKey());
  const [source, setSource] = useState<string>(INCOME_SOURCES[0]);
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [projectId, setProjectId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [txnReference, setTxnReference] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [verifyAccurate, setVerifyAccurate] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [intent, setIntent] = useState<'draft' | 'submit' | null>(null);

  const isEdit = !!initial;
  const projectsFetch = useFetch<{ projects: Project[] }>(open ? '/api/projects?scope=mine' : null);
  const projects = projectsFetch.data?.projects || [];
  const today = todayKey();
  const maxDate = today;

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setIntent(null);
    if (initial) {
      setType(initial.type === 'expense' ? 'expense' : 'income');
      setAmount(String(initial.amount));
      setCurrency(initial.currency === 'USD' ? 'USD' : 'INR');
      setOriginalDate(initial.originalDate);
      setSource(initial.source || INCOME_SOURCES[0]);
      setCategory(initial.category || EXPENSE_CATEGORIES[0]);
      setProjectId(initial.projectId || '');
      setPaymentMethod(initial.paymentMethod || PAYMENT_METHODS[0]);
      setTxnReference(initial.txnReference || '');
      setInvoiceNumber(initial.invoiceNumber || '');
      setCustomerName(initial.customerName || '');
      setDescription(initial.description || '');
      setNotes(initial.notes || '');
      setVerifyAccurate(false);
    } else {
      setType(initialType);
      setAmount('');
      setCurrency('INR');
      setOriginalDate(todayKey());
      setSource(INCOME_SOURCES[0]);
      setCategory(EXPENSE_CATEGORIES[0]);
      setProjectId(defaultProjectId || '');
      setPaymentMethod(PAYMENT_METHODS[0]);
      setTxnReference('');
      setInvoiceNumber('');
      setCustomerName('');
      setDescription('');
      setNotes('');
      setVerifyAccurate(false);
    }
  }, [open, initial, initialType, defaultProjectId]);

  const selectedProject = useMemo(() => projects.find((p) => p.id === projectId), [projects, projectId]);

  const numericAmount = Number(amount);
  const base = fx?.baseCurrency || 'INR';
  const estimatedBase =
    Number.isFinite(numericAmount) && numericAmount > 0 && currency !== base && fx?.rates?.[currency]
      ? numericAmount * fx.rates[currency]
      : null;

  const submit = async (chosen: 'draft' | 'submit') => {
    setFormError(null);
    const data: Record<string, unknown> = {
      type,
      amount,
      currency,
      originalDate,
      projectId: projectId || undefined,
      paymentMethod,
      txnReference: txnReference.trim() || undefined,
      invoiceNumber: invoiceNumber.trim() || undefined,
      customerName: customerName.trim() || undefined,
      description: description.trim(),
      notes: notes.trim() || undefined,
      action: chosen,
      verifyAccurate,
      ...(type === 'income' ? { source } : { category }),
    };
    const schema = type === 'income' ? incomeSchema : expenseSchema;
    const parsed = schema.safeParse(data);
    const nextErrors: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    if (chosen === 'submit' && (!amount || Number(amount) <= 0)) nextErrors.amount = 'Enter an amount greater than zero.';
    if (chosen === 'submit' && !verifyAccurate) nextErrors.verifyAccurate = 'Confirm that the information is accurate.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setIntent(null);
      return;
    }
    setIntent(chosen);

    try {
      const response = isEdit
        ? await api<{ transaction: Transaction }>(`/api/transactions/${initial!.id}`, { method: 'PATCH', body: data })
        : await api<{ transaction: Transaction }>('/api/transactions', { method: 'POST', body: data });
      toast.success(
        chosen === 'draft' ? 'Draft saved' : type === 'income' ? 'Income submitted for verification' : 'Expense submitted for review',
        chosen === 'draft'
          ? 'You can edit this draft until you submit it.'
          : type === 'income'
            ? 'It stays Pending until an administrator reviews the proof.'
            : 'It stays Pending until an administrator reviews the expense.'
      );
      onSaved(response.transaction);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setErrors((prev) => ({ ...prev, ...errorFields(err) }));
      } else {
        setFormError(errorMessage(err));
      }
    } finally {
      setIntent(null);
    }
  };

  const busy = intent !== null;

  return (
    <Modal
      open={open}
      onClose={busy ? () => undefined : onClose}
      title={isEdit ? 'Edit draft' : type === 'income' ? 'Add income' : 'Add expense'}
      subtitle={isEdit ? `${initial?.ref} · Draft` : 'Step 1–4: Enter the amount, add context and confirm.'}
      size="lg"
      hideClose={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          {(!isEdit || initial?.status === 'Draft') && (
            <>
              <Button variant="secondary" type="button" onClick={() => void submit('draft')} disabled={busy} loading={intent === 'draft'}>
                Save draft
              </Button>
              <Button variant="primary" type="button" onClick={() => void submit('submit')} disabled={busy} loading={intent === 'submit'} icon={intent === 'submit' ? undefined : ShieldCheck}>
                {intent === 'submit' ? 'Submitting...' : type === 'income' ? 'Submit for verification' : 'Submit expense'}
              </Button>
            </>
          )}
        </>
      }
    >
      <form id="transaction-form" onSubmit={(event) => { event.preventDefault(); void submit('submit'); }} className="space-y-6" noValidate>
        {formError && <Alert tone="danger" icon={Info}>{formError}</Alert>}

        {!isEdit && (
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/40 p-1.5">
            {(['income', 'expense'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => { setType(t); setErrors({}); setFormError(null); }}
                disabled={busy}
                className={cn(
                  'flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium transition',
                  type === t ? 'bg-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]'
                )}
              >
                {t === 'income' ? <Wallet size={15} /> : <Receipt size={15} />}
                {t === 'income' ? 'Income received' : 'Expense paid'}
              </button>
            ))}
          </div>
        )}

        {/* 1 Amount */}
        <section>
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--purple-soft)] text-[11px] font-bold text-[var(--violet)]">1</span>
            <h3 className="font-display text-[14px] font-semibold">Amount and date</h3>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1.15fr_0.65fr_1fr]">
            <Field label={type === 'income' ? 'Amount received' : 'Amount paid'} error={errors.amount} required>
              <Input
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
                className="h-11 tabular text-[15px] font-semibold"
                aria-invalid={!!errors.amount}
                required
              />
            </Field>
            <Field label="Currency" error={errors.currency} required>
              <Select value={currency} onChange={(event) => setCurrency(event.target.value as 'INR' | 'USD')} className="h-11" aria-invalid={!!errors.currency}>
                <option value="INR">INR ₹</option>
                <option value="USD">USD $</option>
              </Select>
            </Field>
            <Field label={type === 'income' ? 'Date received' : 'Date paid'} error={errors.originalDate} required>
              <Input type="date" value={originalDate} max={maxDate} onChange={(event) => setOriginalDate(event.target.value)} className="h-11" aria-invalid={!!errors.originalDate} required />
            </Field>
          </div>
          {estimatedBase !== null && (
            <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
              <ArrowLeftRight size={13} className="mt-0.5 shrink-0 text-[var(--violet)]" />
              <span>Reporting estimate: <span className="tabular font-semibold text-[var(--text)]">≈ {formatMoney(estimatedBase, base)}</span>. The original {currency} amount is stored permanently, and the rate used at submission is saved with the record.</span>
            </div>
          )}
          {originalDate > today && <p className="mt-1.5 text-[11.5px] text-zinc-400">The date cannot be in the future.</p>}
        </section>

        {/* 2 Context */}
        <section>
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--purple-soft)] text-[11px] font-bold text-[var(--violet)]">2</span>
            <h3 className="font-display text-[14px] font-semibold">Source and project</h3>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {type === 'income' ? (
              <Field label="Income source" error={errors.source} required>
                <Select value={source} onChange={(event) => setSource(event.target.value)} className="h-11" aria-invalid={!!errors.source}>
                  {INCOME_SOURCES.map((item) => <option key={item} value={item}>{item}</option>)}
                </Select>
              </Field>
            ) : (
              <Field label="Expense category" error={errors.category} required>
                <Select value={category} onChange={(event) => setCategory(event.target.value)} className="h-11" aria-invalid={!!errors.category}>
                  {EXPENSE_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Business or project" error={errors.projectId} hint={selectedProject ? selectedProject.kind : 'Optional. Link this record to track project profit.'}>
              <Select value={projectId} onChange={(event) => setProjectId(event.target.value)} className="h-11" aria-invalid={!!errors.projectId}>
                <option value="">No project</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>{project.name} · {project.kind}</option>
                ))}
              </Select>
            </Field>
            <Field label="Payment method" error={errors.paymentMethod} required>
              <Select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} className="h-11">
                {PAYMENT_METHODS.map((item) => <option key={item} value={item}>{item}</option>)}
              </Select>
            </Field>
            <Field label={type === 'income' ? 'Customer name or ID' : 'Vendor or payee'} error={errors.customerName} hint="Optional. Used for client counts on verified income, never shown publicly.">
              <Input value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder={type === 'income' ? 'e.g. Acme Labs' : 'e.g. Figma'} maxLength={100} className="h-11" />
            </Field>
            <Field label="Payment reference" error={errors.txnReference} hint="UPI, UTR, bank or processor reference. Duplicate references are flagged.">
              <Input value={txnReference} onChange={(event) => setTxnReference(event.target.value)} placeholder="e.g. UTR / invoice reference" maxLength={100} className="h-11 font-mono text-[12.5px]" />
            </Field>
            <Field label="Invoice number" error={errors.invoiceNumber}>
              <Input value={invoiceNumber} onChange={(event) => setInvoiceNumber(event.target.value)} placeholder="Optional" maxLength={80} className="h-11" />
            </Field>
          </div>
          <Field label="Short description" error={errors.description} required className="mt-4">
            <Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder={type === 'income' ? 'e.g. Website redesign — Acme Labs' : 'e.g. Figma + Adobe subscriptions'} maxLength={600} className="h-11" aria-invalid={!!errors.description} required />
          </Field>
          <Field label="Additional notes" error={errors.notes} hint="Private. Only you and reviewers can read this." className="mt-4">
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Anything a reviewer should know (optional)" rows={2} maxLength={1500} />
          </Field>
        </section>

        <section>
          <h3 className="font-display text-[14px] font-semibold">Confirmation</h3>
          <div className="mt-3">
            <Checkbox checked={verifyAccurate} onChange={(value) => { setVerifyAccurate(value); setErrors((prev) => ({ ...prev, verifyAccurate: '' })); }}>
              I confirm that the amount, currency, date, source are accurate and belong to this {type}. I understand that a false submission can be rejected, reversed or flagged.
            </Checkbox>
            {errors.verifyAccurate && <p className="mt-1 text-[11.5px] font-medium text-zinc-400" role="alert">{errors.verifyAccurate}</p>}
          </div>
          {errors.form && <p className="mt-2 text-[11.5px] text-zinc-400">{errors.form}</p>}
        </section>

        {busy && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3 py-2.5 text-[12px] text-[var(--text-2)]">
            <Loader2 size={14} className="animate-spin text-[var(--violet)]" />
            {intent === 'draft' ? 'Saving draft...' : 'Saving submission...'}
          </div>
        )}
      </form>
    </Modal>
  );
}
