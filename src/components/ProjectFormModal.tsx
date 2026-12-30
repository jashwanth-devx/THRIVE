import { useEffect, useState, type FormEvent } from 'react';
import { useToast } from '../context/ToastContext';
import { ApiError, api, errorFields, errorMessage } from '../lib/api';
import { todayKey } from '../lib/format';
import { Alert, Button, Checkbox, Field, Input, Modal, Select, Textarea } from './ui';
import { CURRENCIES, PROJECT_STATUSES, projectSchema } from '../shared/validation';
import type { Achievement, Project } from '../shared/types';

interface ProjectResponse {
  project: Project;
  newlyEarned?: Achievement[];
}

const KIND_HELP: Record<string, string> = {
  Business: 'A venture that earns revenue, such as a studio, store or service.',
  Project: 'A focused initiative or product inside your work, such as a portfolio, course or app.',
};

export function ProjectFormModal({
  open,
  onClose,
  initial,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  initial?: Project | null;
  onSaved: (project: Project, newlyEarned?: Achievement[]) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<'Business' | 'Project'>('Business');
  const [category, setCategory] = useState('');
  const [logo, setLogo] = useState('');
  const [startDate, setStartDate] = useState(todayKey());
  const [status, setStatus] = useState('Active');
  const [startupCost, setStartupCost] = useState('0');
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR');
  const [isPublic, setIsPublic] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (initial) {
      setName(initial.name);
      setDescription(initial.description || '');
      setKind(initial.kind === 'Project' ? 'Project' : 'Business');
      setCategory(initial.category || '');
      setLogo(initial.logo || '');
      setStartDate(initial.startDate);
      setStatus(initial.status);
      setStartupCost(String(initial.startupCost ?? 0));
      setCurrency(initial.currency === 'USD' ? 'USD' : 'INR');
      setIsPublic(!!initial.isPublic);
    } else {
      setName('');
      setDescription('');
      setKind('Business');
      setCategory('');
      setLogo('');
      setStartDate(todayKey());
      setStatus('Active');
      setStartupCost('0');
      setCurrency('INR');
      setIsPublic(true);
    }
  }, [open, initial]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const raw = {
      name: name.trim(),
      description: description.trim() || undefined,
      category: category.trim() || undefined,
      kind,
      startDate,
      status,
      startupCost: startupCost === '' ? 0 : startupCost,
      currency,
      logo: logo.trim() || undefined,
      isPublic,
    };
    const parsed = projectSchema.safeParse(raw);
    const nextErrors: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSaving(true);
    try {
      const response = initial
        ? await api<ProjectResponse>(`/api/projects/${initial.id}`, { method: 'PATCH', body: raw })
        : await api<ProjectResponse>('/api/projects', { method: 'POST', body: raw });
      toast.success(initial ? 'Project updated' : `${kind} created`, initial ? `“${response.project.name}” was saved.` : `“${response.project.name}” is ready for transactions, tasks and goals.`);
      onSaved(response.project, response.newlyEarned);
      onClose();
    } catch (err) {
      setFormError(errorMessage(err));
      if (err instanceof ApiError) setErrors(errorFields(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title={initial ? 'Edit business or project' : 'Create business or project'}
      subtitle="Track verified revenue, expenses, profit, tasks and goals for each venture."
      size="lg"
      hideClose={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="project-form" loading={saving}>{initial ? 'Save changes' : `Create ${kind.toLowerCase()}`}</Button>
        </>
      }
    >
      <form id="project-form" onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
        {formError && <Alert tone="danger">{formError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" error={errors.name} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Northstar Studio" maxLength={80} className="h-11" disabled={saving} required />
          </Field>
          <Field label="Type" error={errors.kind} hint={KIND_HELP[kind]} required>
            <Select value={kind} onChange={(e) => setKind(e.target.value as 'Business' | 'Project')} className="h-11" disabled={saving}>
              <option value="Business">Business</option>
              <option value="Project">Project</option>
            </Select>
          </Field>
        </div>
        <Field label="Description" error={errors.description}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is it, who is it for, and what does success look like?" rows={3} maxLength={1000} disabled={saving} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Category" error={errors.category} hint="Optional, e.g. Agency, SaaS, Content.">
            <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Agency" maxLength={60} className="h-11" disabled={saving} />
          </Field>
          <Field label="Start date" error={errors.startDate} required>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-11" disabled={saving} required />
          </Field>
          <Field label="Status" error={errors.status} required>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-11" disabled={saving}>
              {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </Field>
          <Field label="Startup cost" error={errors.startupCost} hint="Informational only. It is not counted as a verified expense unless you record an expense.">
            <Input type="number" min={0} step="0.01" value={startupCost} onChange={(e) => setStartupCost(e.target.value)} className="h-11" disabled={saving} />
          </Field>
          <Field label="Currency" error={errors.currency} required>
            <Select value={currency} onChange={(e) => setCurrency(e.target.value as 'INR' | 'USD')} className="h-11" disabled={saving}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Logo URL" error={errors.logo} hint="Optional https image link. Initials are used when empty.">
            <Input value={logo} onChange={(e) => setLogo(e.target.value)} placeholder="https://..." className="h-11" disabled={saving} />
          </Field>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-3">
          <Checkbox checked={isPublic} onChange={setIsPublic}>
            Show this {kind.toLowerCase()} on my public profile (name, description and approved results only — never transactions, proof or private notes).
          </Checkbox>
        </div>
      </form>
    </Modal>
  );
}
