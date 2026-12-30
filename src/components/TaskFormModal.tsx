import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { ApiError, api, errorFields, errorMessage } from '../lib/api';
import { cn, todayKey } from '../lib/format';
import { Alert, Button, Field, Input, Modal, Select, Textarea } from './ui';
import { PRIORITIES, TASK_STATUSES, taskSchema } from '../shared/validation';
import type { Achievement, Project, TaskItem } from '../shared/types';

interface TaskResponse {
  task: TaskItem;
  newlyEarned?: Achievement[];
}

export function taskPayload(task: TaskItem) {
  return {
    title: task.title,
    description: task.description || undefined,
    dueDate: task.dueDate || undefined,
    priority: task.priority,
    projectId: task.projectId || undefined,
    status: task.status,
    estimatedMinutes: task.estimatedMinutes,
    actualMinutes: task.actualMinutes,
    privateNotes: task.privateNotes || undefined,
  };
}

export function TaskFormModal({
  open,
  onClose,
  initial,
  defaultProjectId,
  projects,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  initial?: TaskItem | null;
  defaultProjectId?: string;
  projects: Project[];
  onSaved: (task: TaskItem, newlyEarned?: Achievement[]) => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [status, setStatus] = useState('To Do');
  const [estimated, setEstimated] = useState('0');
  const [actual, setActual] = useState('0');
  const [privateNotes, setPrivateNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (initial) {
      setTitle(initial.title);
      setDescription(initial.description || '');
      setProjectId(initial.projectId || '');
      setDueDate(initial.dueDate || '');
      setPriority(initial.priority);
      setStatus(initial.status);
      setEstimated(String(initial.estimatedMinutes || 0));
      setActual(String(initial.actualMinutes || 0));
      setPrivateNotes(initial.privateNotes || '');
    } else {
      setTitle('');
      setDescription('');
      setProjectId(defaultProjectId || '');
      setDueDate(todayKey());
      setPriority('Medium');
      setStatus('To Do');
      setEstimated('0');
      setActual('0');
      setPrivateNotes('');
    }
  }, [open, initial, defaultProjectId]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const raw = {
      title: title.trim(),
      description: description.trim() || undefined,
      dueDate: dueDate || undefined,
      priority,
      projectId: projectId || undefined,
      status,
      estimatedMinutes: estimated === '' ? 0 : estimated,
      actualMinutes: actual === '' ? 0 : actual,
      privateNotes: privateNotes.trim() || undefined,
    };
    const parsed = taskSchema.safeParse(raw);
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
        ? await api<TaskResponse>(`/api/tasks/${initial.id}`, { method: 'PATCH', body: raw })
        : await api<TaskResponse>('/api/tasks', { method: 'POST', body: raw });
      toast.success(initial ? 'Task updated' : 'Task created', `“${response.task.title}” is ready.`);
      onSaved(response.task, response.newlyEarned);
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
      title={initial ? 'Edit task' : 'Add task'}
      subtitle={initial ? 'Update status, priority, due date or time spent.' : 'A clear next action with an owner, deadline and priority.'}
      size="md"
      hideClose={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="task-form" loading={saving} icon={CheckCircle2}>{initial ? 'Save task' : 'Create task'}</Button>
        </>
      }
    >
      <form id="task-form" onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
        {formError && <Alert tone="danger">{formError}</Alert>}
        <Field label="Title" error={errors.title} required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Send proposal to Horizon Labs" maxLength={140} className="h-11" disabled={saving} required />
        </Field>
        <Field label="Description" error={errors.description}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What does done look like? (optional)" rows={2} maxLength={1000} disabled={saving} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project" error={errors.projectId} hint="Only active or archived projects you can access are listed.">
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-11" disabled={saving}>
              <option value="">No project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.archivedAt ? ' (archived)' : ''}</option>)}
            </Select>
          </Field>
          <Field label="Due date" error={errors.dueDate}>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-11" disabled={saving} />
          </Field>
          <Field label="Priority" error={errors.priority}>
            <Select value={priority} onChange={(e) => setPriority(e.target.value)} className="h-11" disabled={saving}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
          </Field>
          <Field label="Status" error={errors.status}>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-11" disabled={saving}>
              {TASK_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </Field>
          <Field label="Estimated time (minutes)" error={errors.estimatedMinutes}>
            <Input type="number" min={0} step={5} value={estimated} onChange={(e) => setEstimated(e.target.value)} className="h-11" disabled={saving} />
          </Field>
          <Field label="Actual time (minutes)" error={errors.actualMinutes}>
            <Input type="number" min={0} step={5} value={actual} onChange={(e) => setActual(e.target.value)} className="h-11" disabled={saving} />
          </Field>
        </div>
        <Field label="Private notes" error={errors.privateNotes} hint="Only you (and administrators for audit) can read this. Never shown in the community feed.">
          <Textarea value={privateNotes} onChange={(e) => setPrivateNotes(e.target.value)} placeholder="Context, links, blockers..." rows={2} maxLength={1500} disabled={saving} />
        </Field>
        <div className={cn('rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 text-[11.5px] leading-relaxed text-[var(--muted)]')}>
          Marking a task Completed counts toward completed-task stats and XP. If the completion triggers a milestone, you will get a small celebration. Task completion is productivity only, never money.
        </div>
      </form>
    </Modal>
  );
}
