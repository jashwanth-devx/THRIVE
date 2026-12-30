import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CalendarDays,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Info,
  Landmark,
  Loader2,
  Receipt,
  ShieldCheck,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  Alert,
  Badge,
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
import { cn, fileSize, formatMoney, todayKey } from '../lib/format';
import {
  EXPENSE_CATEGORIES,
  INCOME_SOURCES,
  PAYMENT_METHODS,
  expenseSchema,
  incomeSchema,
} from '../shared/validation';
import type { Project, Transaction } from '../shared/types';

const MAX_BYTES = 8 * 1024 * 1024;
const ACCEPT = '.jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf';

function validatePickedFile(file: File | null): string | null {
  if (!file) return null;
  const ext = file.name.toLowerCase().split('.').pop() || '';
  if (!['jpg', 'jpeg', 'png', 'pdf'].includes(ext)) return 'Use a JPG, JPEG, PNG or PDF file.';
  if (file.size > MAX_BYTES) return 'File is too large. Maximum size is 8 MB.';
  if (file.size === 0) return 'The selected file is empty.';
  return null;
}

function FileDrop({
  id,
  label,
  hint,
  file,
  onPick,
  error,
  existingName,
  required,
}: {
  id: string;
  label: string;
  hint: string;
  file: File | null;
  onPick: (file: File | null) => void;
  error?: string;
  existingName?: string;
  required?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const isImage = !!file && file.type.startsWith('image/');

  useEffect(() => {
    if (!file || !isImage) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, isImage]);

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="field-label !mb-0">
          {label}
          {required && <span className="ml-0.5 text-[var(--red)]">*</span>}
        </span>
        {file && (
          <button type="button" onClick={() => onPick(null)} className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-2)] hover:text-zinc-400">
            <X size={12} /> Remove
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(event) => {
          const picked = event.target.files?.[0] || null;
          onPick(picked);
          event.target.value = '';
        }}
      />
      {!file ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={cn(
            'flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed px-4 py-5 text-center transition hover:border-[var(--purple)] hover:bg-[var(--purple-soft)]/40',
            error ? 'border-zinc-400/60' : 'border-[var(--border-strong)]'
          )}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--purple-soft)] text-[var(--violet)]"><Upload size={16} /></span>
          <span className="text-[12.5px] font-medium text-[var(--text)]">Click to choose a file</span>
          <span className="text-[11px] text-[var(--muted)]">{hint} · JPG, PNG or PDF · up to 8 MB</span>
          {existingName && <span className="mt-1 text-[11px] text-zinc-300">Current file: {existingName} (add a new file only to replace it)</span>}
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/50 p-3">
          {isImage && previewUrl ? (
            <img src={previewUrl} alt="Selected proof preview" className="h-16 w-16 shrink-0 rounded-xl border border-[var(--border)] object-cover" />
          ) : (
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--violet)]">
              {file.type === 'application/pdf' ? <FileText size={22} /> : <ImageIcon size={22} />}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-medium text-[var(--text)]">{file.name}</p>
            <p className="mt-0.5 text-[11px] text-[var(--muted)]">{fileSize(file.size)} · Ready to upload privately</p>
            <button type="button" onClick={() => inputRef.current?.click()} className="mt-1 text-[11px] font-medium text-[var(--violet)] hover:underline">
              Choose a different file
            </button>
          </div>
        </div>
      )}
      {error && <p className="mt-1 text-[11.5px] font-medium text-zinc-400" role="alert">{error}</p>}
    </div>
  );
}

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
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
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
    setProofFile(null);
    setInvoiceFile(null);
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
  const existingProof = initial?.proofs?.find((p) => p.kind === 'proof');
  const existingInvoice = initial?.proofs?.find((p) => p.kind === 'invoice');

  const numericAmount = Number(amount);
  const base = fx?.baseCurrency || 'INR';
  const estimatedBase =
    Number.isFinite(numericAmount) && numericAmount > 0 && currency !== base && fx?.rates?.[currency]
      ? numericAmount * fx.rates[currency]
      : null;

  const pickProof = (file: File | null) => {
    const err = validatePickedFile(file);
    setErrors((prev) => ({ ...prev, proof: err || '' }));
    if (err) return;
    setProofFile(file);
  };
  const pickInvoice = (file: File | null) => {
    const err = validatePickedFile(file);
    setErrors((prev) => ({ ...prev, invoice: err || '' }));
    if (err) return;
    setInvoiceFile(file);
  };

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
    if (chosen === 'submit' && type === 'income' && !proofFile && !existingProof) nextErrors.proof = 'Upload proof of payment before submitting.';
    if (chosen === 'submit' && !verifyAccurate) nextErrors.verifyAccurate = 'Confirm that the information is accurate.';
    if (errors.proof) nextErrors.proof = errors.proof;
    if (errors.invoice) nextErrors.invoice = errors.invoice;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setIntent(null);
      return;
    }
    setIntent(chosen);

    const form = new FormData();
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined || value === null) continue;
      form.append(key, value instanceof Date ? value.toISOString() : String(value));
    }
    if (proofFile) form.append('proof', proofFile);
    if (invoiceFile) form.append('invoice', invoiceFile);

    try {
      const response = isEdit
        ? await api<{ transaction: Transaction }>(`/api/transactions/${initial!.id}`, { method: 'PATCH', body: form })
        : await api<{ transaction: Transaction }>('/api/transactions', { method: 'POST', body: form });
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
      subtitle={isEdit ? `${initial?.ref} · Draft` : 'Step 1–4: enter the real amount, connect it to a project, attach proof and confirm.'}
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
                  type === t ? 'bg-gradient-to-r from-white to-white text-black shadow-[0_8px_22px_-12px_rgba(255,255,255,0.9)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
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

        {/* 3 Proof */}
        <section>
          <div className="mb-3 flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--purple-soft)] text-[11px] font-bold text-[var(--violet)]">3</span>
            <h3 className="font-display text-[14px] font-semibold">Proof and confirmation</h3>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FileDrop
              id="proof-upload"
              label={type === 'income' ? 'Proof of payment' : 'Receipt or invoice'}
              hint={type === 'income' ? 'Required to submit. Bank, UPI, processor or invoice proof.' : 'Optional unless the community requires receipts.'}
              file={proofFile}
              onPick={pickProof}
              error={errors.proof}
              existingName={existingProof?.fileName}
              required={type === 'income'}
            />
            <FileDrop
              id="invoice-upload"
              label="Supporting invoice or receipt"
              hint="Optional extra document for the reviewer."
              file={invoiceFile}
              onPick={pickInvoice}
              error={errors.invoice}
              existingName={existingInvoice?.fileName}
            />
          </div>
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[var(--violet)]" />
            <span>Proof files stay private. Only you and authorized reviewers can open them through short-lived links. Never upload a bank password, OTP, card PIN or full card number.</span>
          </div>
          <div className="mt-3">
            <Checkbox checked={verifyAccurate} onChange={(value) => { setVerifyAccurate(value); setErrors((prev) => ({ ...prev, verifyAccurate: '' })); }}>
              I confirm that the amount, currency, date, source and attached proof are accurate and belong to this {type}. I understand that a false submission can be rejected, reversed or flagged.
            </Checkbox>
            {errors.verifyAccurate && <p className="mt-1 text-[11.5px] font-medium text-zinc-400" role="alert">{errors.verifyAccurate}</p>}
          </div>
          {errors.form && <p className="mt-2 text-[11.5px] text-zinc-400">{errors.form}</p>}
        </section>

        {busy && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3 py-2.5 text-[12px] text-[var(--text-2)]">
            <Loader2 size={14} className="animate-spin text-[var(--violet)]" />
            {intent === 'draft' ? 'Saving draft...' : 'Uploading proof securely and saving submission...'}
          </div>
        )}
      </form>
    </Modal>
  );
}
