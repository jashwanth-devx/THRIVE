import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FileText, Info, ShieldCheck, Upload, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { ApiError, api, errorFields, errorMessage } from '../../lib/api';
import { formatDateKey, formatMoney, todayKey } from '../../lib/format';
import { Alert, Button, Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from '../../components/ui';
import { EXPENSE_CATEGORIES, INCOME_SOURCES, PAYMENT_METHODS, expenseSchema, incomeSchema } from '../../shared/validation';
import type { Project, Transaction } from '../../shared/types';

function validatePickedFile(file: File | null): string | null {
  if (!file) return null;
  const ext = file.name.toLowerCase().split('.').pop() || '';
  if (!['jpg', 'jpeg', 'png', 'pdf'].includes(ext)) return 'Use a JPG, JPEG, PNG or PDF file.';
  if (file.size > 8 * 1024 * 1024) return 'File is larger than 8 MB.';
  return null;
}

export function TransactionNewPage() {
  const { fx, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const typeParam = searchParams.get('type') === 'expense' ? 'expense' : 'income';
  const [type, setType] = useState<'income' | 'expense'>(typeParam);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR');
  const [originalDate, setOriginalDate] = useState(todayKey());
  const [source, setSource] = useState<string>(INCOME_SOURCES[0]);
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [projectId, setProjectId] = useState(searchParams.get('projectId') || '');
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
  const proofInput = useRef<HTMLInputElement | null>(null);
  const invoiceInput = useRef<HTMLInputElement | null>(null);

  const projectsFetch = useFetch<{ projects: Project[] }>('/api/projects?scope=mine');
  const projects = projectsFetch.data?.projects || [];
  useEffect(() => setType(typeParam), [typeParam]);

  const base = fx?.baseCurrency || 'INR';
  const numericAmount = Number(amount);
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
    if (chosen === 'submit' && type === 'income' && !proofFile) nextErrors.proof = 'Upload proof of payment before submitting.';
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
      form.append(key, String(value));
    }
    if (proofFile) form.append('proof', proofFile);
    if (invoiceFile) form.append('invoice', invoiceFile);

    try {
      const response = await api<{ transaction: Transaction }>('/api/transactions', { method: 'POST', body: form });
      toast.success(
        chosen === 'draft' ? 'Draft saved' : type === 'income' ? 'Income submitted for verification' : 'Expense submitted for review',
        chosen === 'draft' ? 'You can edit this draft until you submit it.' : 'It stays Pending until an administrator reviews the evidence.'
      );
      navigate(`/app/transactions/${response.transaction.id}`);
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
    <div className="mx-auto w-full max-w-[1080px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Ledger"
        icon={type === 'income' ? Wallet : FileText}
        title={type === 'income' ? 'Add an earning' : 'Add an expense'}
        description="Enter the real amount, attach private evidence and submit for review. Nothing counts as verified until an administrator approves it."
        actions={<Link to={type === 'income' ? '/app/earnings' : '/app/expenses'} className="inline-flex h-10 items-center gap-2 rounded-full border border-[var(--border)] px-5 text-[13px] font-medium text-[var(--text-2)] transition hover:border-[var(--border-strong)] hover:text-[var(--text)]"><ArrowLeft size={15} /> Back</Link>}
      />

      <form onSubmit={(e) => { e.preventDefault(); void submit('submit'); }} className="grid gap-4 lg:grid-cols-[1.35fr_0.65fr]" noValidate>
        <div className="min-w-0 space-y-4">
          <Card className="p-5">
            <div className="grid grid-cols-2 gap-2 rounded-full border border-[var(--border)] bg-[var(--card-2)]/40 p-1.5">
              {(['income', 'expense'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  disabled={busy}
                  className={`rounded-full px-3 py-2.5 text-[13px] font-semibold transition ${type === t ? 'bg-gradient-to-r from-white to-white text-black shadow-[0_10px_28px_-14px_rgba(255,255,255,0.9)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'}`}
                >
                  {t === 'income' ? 'Income received' : 'Expense paid'}
                </button>
              ))}
            </div>

            {formError && <Alert tone="danger" icon={Info} className="mt-4">{formError}</Alert>}

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label={type === 'income' ? 'Amount received' : 'Amount paid'} error={errors.amount} required>
                <Input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className="h-11" disabled={busy} aria-invalid={!!errors.amount} required />
              </Field>
              <Field label="Currency" error={errors.currency} required hint="The original amount and currency are stored permanently.">
                <Select value={currency} onChange={(e) => setCurrency(e.target.value as 'INR' | 'USD')} className="h-11" disabled={busy} aria-invalid={!!errors.currency}>
                  <option value="INR">INR ₹</option>
                  <option value="USD">USD $</option>
                </Select>
              </Field>
              <Field label={type === 'income' ? 'Date received' : 'Date paid'} error={errors.originalDate} required>
                <Input type="date" max={todayKey()} value={originalDate} onChange={(e) => setOriginalDate(e.target.value)} className="h-11" disabled={busy} aria-invalid={!!errors.originalDate} required />
              </Field>
              {type === 'income' ? (
                <Field label="Income source" error={errors.source} required>
                  <Select value={source} onChange={(e) => setSource(e.target.value)} className="h-11" disabled={busy}>
                    {INCOME_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </Select>
                </Field>
              ) : (
                <Field label="Expense category" error={errors.category} required>
                  <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-11" disabled={busy}>
                    {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </Select>
                </Field>
              )}
              <Field label="Payment method" error={errors.paymentMethod} required>
                <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="h-11" disabled={busy}>
                  {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                </Select>
              </Field>
              <Field label="Project or business" error={errors.projectId} hint="Link it to keep project profit accurate.">
                <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-11" disabled={busy}>
                  <option value="">No project</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>
              <Field label={type === 'income' ? 'Customer or client' : 'Vendor or payee'} error={errors.customerName}>
                <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder={type === 'income' ? 'Client name' : 'Vendor name'} className="h-11" maxLength={100} disabled={busy} />
              </Field>
              <Field label="Payment reference" error={errors.txnReference} hint="UTR, invoice or processor ID. Duplicate references are flagged.">
                <Input value={txnReference} onChange={(e) => setTxnReference(e.target.value)} placeholder="UPI / bank / processor reference" className="h-11" maxLength={100} disabled={busy} />
              </Field>
              {type === 'income' && (
                <Field label="Invoice number (optional)" error={errors.invoiceNumber}>
                  <Input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="INV-2026-014" className="h-11" maxLength={80} disabled={busy} />
                </Field>
              )}
            </div>
            <div className="mt-4">
              <Field label="Description" error={errors.description} required hint={type === 'income' ? 'What was delivered and why was it paid?' : 'What was bought and why is it a business cost?'}>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={type === 'income' ? 'Website redesign milestone 1 for Acme Studio' : 'Annual hosting plan for the client dashboard'} className="min-h-[88px]" maxLength={600} disabled={busy} aria-invalid={!!errors.description} required />
              </Field>
            </div>
            <div className="mt-4">
              <Field label="Private notes (optional)" error={errors.notes}>
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Only you and reviewers can read this." className="min-h-[70px]" maxLength={1500} disabled={busy} />
              </Field>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="font-display text-[14px] font-semibold">Supporting evidence</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-2)]">JPG, JPEG, PNG or PDF up to 8 MB. Files are stored privately outside the web root. File type and content are validated by the server.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="field-label">{type === 'income' ? 'Proof of payment' : 'Receipt'} {type === 'income' && <span className="text-[var(--red)]">*</span>}</p>
                <input ref={proofInput} id="page-proof-upload" type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" className="sr-only" disabled={busy} onChange={(e) => pickProof(e.target.files?.[0] || null)} />
                <label htmlFor="page-proof-upload" className={`flex min-h-[108px] cursor-pointer flex-col items-center justify-center rounded-[24px] border border-dashed px-4 py-4 text-center transition ${errors.proof ? 'border-zinc-400/60 bg-zinc-400/[0.04]' : 'border-[var(--border-strong)] bg-[var(--card-2)]/35 hover:border-[var(--purple)]/60'}`}>
                  <Upload size={19} className="text-[var(--violet)]" />
                  <span className="mt-2 text-[12.5px] font-medium">{proofFile ? proofFile.name : 'Choose proof file'}</span>
                  <span className="mt-1 text-[10.5px] text-[var(--muted)]">{proofFile ? `${(proofFile.size / 1024 / 1024).toFixed(2)} MB · click to change` : type === 'income' ? 'Required to submit income' : 'Optional unless receipts are required'}</span>
                </label>
                {errors.proof && <p className="mt-1.5 text-[11.5px] text-zinc-400">{errors.proof}</p>}
              </div>
              <div>
                <p className="field-label">Invoice or supporting document (optional)</p>
                <input ref={invoiceInput} id="page-invoice-upload" type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" className="sr-only" disabled={busy} onChange={(e) => pickInvoice(e.target.files?.[0] || null)} />
                <label htmlFor="page-invoice-upload" className={`flex min-h-[108px] cursor-pointer flex-col items-center justify-center rounded-[24px] border border-dashed px-4 py-4 text-center transition ${errors.invoice ? 'border-zinc-400/60 bg-zinc-400/[0.04]' : 'border-[var(--border-strong)] bg-[var(--card-2)]/35 hover:border-[var(--purple)]/60'}`}>
                  <FileText size={19} className="text-[var(--violet)]" />
                  <span className="mt-2 text-[12.5px] font-medium">{invoiceFile ? invoiceFile.name : 'Choose invoice file'}</span>
                  <span className="mt-1 text-[10.5px] text-[var(--muted)]">{invoiceFile ? `${(invoiceFile.size / 1024 / 1024).toFixed(2)} MB · click to change` : 'Extra context for the reviewer'}</span>
                </label>
                {errors.invoice && <p className="mt-1.5 text-[11.5px] text-zinc-400">{errors.invoice}</p>}
              </div>
            </div>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card className="p-5">
            <h2 className="font-display text-[14px] font-semibold">Summary</h2>
            <dl className="mt-3 space-y-2.5 text-[12px]">
              <div className="flex items-center justify-between gap-3"><dt className="text-[var(--muted)]">Type</dt><dd className="font-medium capitalize">{type}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-[var(--muted)]">Original amount</dt><dd className="tabular font-semibold">{Number.isFinite(numericAmount) && numericAmount > 0 ? formatMoney(numericAmount, currency, { decimals: true }) : '—'}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-[var(--muted)]">Date</dt><dd className="font-medium">{originalDate ? formatDateKey(originalDate) : '—'}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt className="text-[var(--muted)]">Project</dt><dd className="truncate font-medium">{projects.find((p) => p.id === projectId)?.name || 'None'}</dd></div>
              <div className="border-t border-[var(--border)] pt-2.5">
                <div className="flex items-center justify-between gap-3"><dt className="text-[var(--muted)]">Converted estimate ({base})</dt><dd className="tabular font-semibold">{estimatedBase != null ? formatMoney(estimatedBase, base) : Number.isFinite(numericAmount) && numericAmount > 0 ? formatMoney(numericAmount, currency) : '—'}</dd></div>
                <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--muted)]">
                  {currency === base
                    ? 'The original currency matches the reporting currency, so the rate is 1.'
                    : estimatedBase != null
                      ? `Uses the current stored rate (${fx?.rates?.[currency]} ${base} per ${currency}). The exact rate is recorded again when you submit.`
                      : 'The live rate is unavailable. The server will use a stored rate and record it, or block the conversion clearly.'}
                </p>
              </div>
            </dl>
            <div className="mt-4 rounded-[22px] border border-[var(--border)] bg-[var(--card-2)]/35 p-3 text-[11px] leading-relaxed text-[var(--text-2)]">
              <ShieldCheck size={13} className="mr-1 inline text-[var(--violet)]" /> {type === 'income' ? 'Income needs proof. It stays Pending until review and can never be self-approved.' : 'Expenses are private. Pending expenses are not deducted from profit until Verified.'}
            </div>
            <div className="mt-4">
              {errors.verifyAccurate && <p className="mb-1.5 text-[11.5px] text-zinc-400">{errors.verifyAccurate}</p>}
              <Checkbox checked={verifyAccurate} onChange={(value) => setVerifyAccurate(value)}>{`I confirm that the amount, currency, date, source and attached proof are accurate and belong to this ${type}. I understand that a false submission can be rejected, reversed or flagged.`}</Checkbox>
            </div>
            <div className="mt-5 flex flex-col gap-2">
              <Button type="button" variant="primary" size="lg" icon={ShieldCheck} loading={intent === 'submit'} disabled={busy} onClick={() => void submit('submit')} className="w-full">
                {type === 'income' ? 'Submit for verification' : 'Submit expense'}
              </Button>
              <Button type="button" variant="secondary" loading={intent === 'draft'} disabled={busy} onClick={() => void submit('draft')} className="w-full">
                Save draft
              </Button>
            </div>
            <p className="mt-2 text-center text-[10.5px] text-[var(--muted)]">Submitting as {user?.displayName || 'you'} · {busy ? 'Uploading proof securely...' : 'Nothing is verified automatically.'}</p>
          </Card>
        </div>
      </form>
    </div>
  );
}
