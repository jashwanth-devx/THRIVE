import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Globe,
  ListTodo,
  Lock,
  Plus,
  RotateCcw,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { ApiError, api, errorFields, errorMessage } from '../../lib/api';
import { cn, daysUntil, formatDateKey, formatMinutes, timeAgo, todayKey } from '../../lib/format';
import { celebrate } from '../../components/CelebrationHost';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Progress,
  Select,
  Skeleton,
  StatusBadge,
  StatCard,
  Tabs,
  Textarea,
} from '../../components/ui';
import { TaskFormModal, taskPayload } from '../../components/TaskFormModal';
import { TaskViews } from '../../components/TaskViews';
import { HabitsPanel } from '../../components/HabitsPanel';
import { GOAL_STATUSES, GOAL_TYPES, goalSchema } from '../../shared/validation';
import type { Achievement, GoalItem, Project, TaskItem } from '../../shared/types';

interface GoalsResponse {
  goals: GoalItem[];
}

interface TasksResponse {
  tasks: TaskItem[];
}

interface GoalResponse {
  goal: GoalItem;
  newlyEarned?: Achievement[];
}

type TabKey = 'goals' | 'tasks' | 'habits' | 'challenges';

function visibilityIcon(visibility: string) {
  if (visibility === 'public') return Globe;
  if (visibility === 'community') return Users;
  return Lock;
}

function visibilityLabel(visibility: string): string {
  if (visibility === 'public') return 'Public event';
  if (visibility === 'community') return 'Community feed';
  return 'Private';
}

function GoalFormModal({
  open,
  onClose,
  goal,
  projects,
  defaultChallenge,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  goal: GoalItem | null;
  projects: Project[];
  defaultChallenge?: boolean;
  onSaved: (goal: GoalItem, newlyEarned?: Achievement[]) => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [goalType, setGoalType] = useState('Monthly');
  const [targetValue, setTargetValue] = useState('10');
  const [currentValue, setCurrentValue] = useState('0');
  const [unit, setUnit] = useState('tasks');
  const [deadline, setDeadline] = useState('');
  const [projectId, setProjectId] = useState('');
  const [visibility, setVisibility] = useState('community');
  const [isChallenge, setIsChallenge] = useState(false);
  const [status, setStatus] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (goal) {
      setTitle(goal.title);
      setDescription(goal.description || '');
      setGoalType(goal.goalType);
      setTargetValue(String(goal.targetValue));
      setCurrentValue(String(goal.currentValue));
      setUnit(goal.unit);
      setDeadline(goal.deadline || '');
      setProjectId(goal.projectId || '');
      setVisibility(goal.visibility);
      setIsChallenge(goal.isChallenge);
      setStatus(goal.status);
    } else {
      setTitle('');
      setDescription('');
      setGoalType('Weekly');
      setTargetValue('5');
      setCurrentValue('0');
      setUnit('tasks');
      setDeadline('');
      setProjectId('');
      setVisibility(defaultChallenge ? 'community' : 'private');
      setIsChallenge(!!defaultChallenge);
      setStatus('');
    }
  }, [open, goal, defaultChallenge]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const raw: Record<string, unknown> = {
      title: title.trim(),
      description: description.trim() || undefined,
      goalType,
      targetValue: targetValue === '' ? '' : targetValue,
      currentValue: currentValue === '' ? 0 : currentValue,
      unit: unit.trim(),
      deadline: deadline || undefined,
      projectId: projectId || undefined,
      visibility,
      isChallenge,
    };
    if (status) raw.status = status;
    const parsed = goalSchema.safeParse(raw);
    const nextErrors: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    if (isChallenge && visibility === 'private') nextErrors.visibility = 'A community challenge needs community or public visibility.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSaving(true);
    try {
      const response = goal
        ? await api<GoalResponse>(`/api/goals/${goal.id}`, { method: 'PATCH', body: raw })
        : await api<GoalResponse>('/api/goals', { method: 'POST', body: raw });
      toast.success(goal ? 'Goal updated' : isChallenge ? 'Community challenge created' : 'Goal created', `“${response.goal.title}” saved.`);
      onSaved(response.goal, response.newlyEarned);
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
      title={goal ? (goal.isChallenge ? 'Edit community challenge' : 'Edit goal') : isChallenge ? 'Create a community challenge' : 'Create a goal'}
      subtitle="Set a measurable target, a deadline, and how much of it is visible to the community."
      size="lg"
      hideClose={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="goal-form" loading={saving} icon={Target}>{goal ? 'Save goal' : isChallenge ? 'Create challenge' : 'Create goal'}</Button>
        </>
      }
    >
      <form id="goal-form" onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
        {formError && <Alert tone="danger">{formError}</Alert>}
        <Field label="Goal title" error={errors.title} required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={isChallenge ? 'e.g. 30-day deep work challenge' : 'e.g. Publish 8 long-form posts'} maxLength={140} className="h-11" disabled={saving} required />
        </Field>
        <Field label="Description" error={errors.description}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Why does this matter and what counts toward it?" rows={2} maxLength={1000} disabled={saving} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Goal type" error={errors.goalType} required>
            <Select value={goalType} onChange={(e) => setGoalType(e.target.value)} className="h-11" disabled={saving}>
              {GOAL_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Unit" error={errors.unit} required hint="e.g. tasks, posts, hours, INR, USD, clients, launches.">
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="tasks" maxLength={24} className="h-11" disabled={saving} required />
          </Field>
          <Field label="Target value" error={errors.targetValue} required>
            <Input type="number" min="0.01" step="any" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} className="h-11" disabled={saving} required />
          </Field>
          <Field label="Current progress" error={errors.currentValue} hint="You can update this anytime. Reaching the target marks the goal Completed.">
            <Input type="number" min="0" step="any" value={currentValue} onChange={(e) => setCurrentValue(e.target.value)} className="h-11" disabled={saving} />
          </Field>
          <Field label="Deadline" error={errors.deadline} hint="Optional. Used for countdowns and deadline reminders.">
            <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="h-11" disabled={saving} />
          </Field>
          <Field label="Linked project" error={errors.projectId}>
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-11" disabled={saving}>
              <option value="">No project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.archivedAt ? ' (archived)' : ''}</option>)}
            </Select>
          </Field>
          <Field label="Visibility" error={errors.visibility} hint={`${visibilityLabel(visibility)}: ${visibility === 'private' ? 'only you can see this goal.' : visibility === 'community' ? 'signed-in members see it and completion events, never private notes.' : 'completion may appear in public feed if your profile is public.'}`}>
            <Select
              value={visibility}
              onChange={(e) => { setVisibility(e.target.value); setErrors((prev) => ({ ...prev, visibility: '' })); }}
              className="h-11"
              disabled={saving}
            >
              <option value="private">Private — only me</option>
              <option value="community">Community — signed-in members</option>
              <option value="public">Public — may appear publicly</option>
            </Select>
          </Field>
          {goal && (
            <Field label="Status" error={errors.status}>
              <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-11" disabled={saving}>
                {GOAL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </Field>
          )}
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-3">
          <Checkbox
            checked={isChallenge}
            onChange={(value) => {
              setIsChallenge(value);
              if (value && visibility === 'private') setVisibility('community');
            }}
          >
            Make this a friendly community challenge. Other members can see it in Challenges and create their own version. {isChallenge && visibility === 'private' ? 'Visibility was switched to Community automatically.' : ''}
          </Checkbox>
          {errors.visibility && <p className="mt-1 text-[11.5px] font-medium text-zinc-400">{errors.visibility}</p>}
        </div>
        <p className="text-[11px] leading-relaxed text-[var(--muted)]">Completing a goal earns productivity XP, never money. If you enter a current value equal to or above the target, the goal completes on save.</p>
      </form>
    </Modal>
  );
}

export function GoalsPage() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const taskParam = searchParams.get('task');
  const goalParam = searchParams.get('goal');
  const tabParam = searchParams.get('tab');
  const initialTab: TabKey = taskParam ? 'tasks' : tabParam === 'tasks' || tabParam === 'habits' || tabParam === 'challenges' || tabParam === 'goals' ? tabParam : 'goals';
  const [tab, setTab] = useState<TabKey>(initialTab);

  const tasksFetch = useFetch<TasksResponse>('/api/tasks');
  const goalsFetch = useFetch<GoalsResponse>('/api/goals?scope=mine');
  const challengesFetch = useFetch<GoalsResponse>('/api/goals?scope=challenges');
  const projectsFetch = useFetch<{ projects: Project[] }>('/api/projects?scope=mine&includeArchived=1');

  const tasks = tasksFetch.data?.tasks || [];
  const goals = goalsFetch.data?.goals || [];
  const challenges = challengesFetch.data?.goals || [];
  const projects = projectsFetch.data?.projects || [];
  const today = todayKey();

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalItem | null>(null);
  const [challengeMode, setChallengeMode] = useState(false);
  const [completingTask, setCompletingTask] = useState<string | null>(null);
  const [updatingGoal, setUpdatingGoal] = useState<string | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<TaskItem | null>(null);
  const [goalToDelete, setGoalToDelete] = useState<GoalItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [taskGroup, setTaskGroup] = useState<'all' | 'open' | 'completed'>('all');
  const [taskProject, setTaskProject] = useState('');
  const [goalFilter, setGoalFilter] = useState<'all' | 'active' | 'completed'>('all');
  const handledTask = useRef<string | null>(null);
  const handledGoal = useRef<string | null>(null);

  const changeTab = (next: TabKey) => {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    params.delete('task');
    params.delete('goal');
    setSearchParams(params, { replace: true });
  };

  const updateUrlParam = (key: string) => {
    const params = new URLSearchParams(searchParams);
    params.delete(key);
    setSearchParams(params, { replace: true });
  };

  // Deep links from notifications: /app/goals?tab=tasks&task=ID or ?tab=goals&goal=ID
  useEffect(() => {
    if (!taskParam || handledTask.current === taskParam || tasks.length === 0) return;
    const found = tasks.find((t) => t.id === taskParam);
    if (found) {
      handledTask.current = taskParam;
      setTab('tasks');
      setEditingTask(found);
      setTaskModalOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskParam, tasks]);

  useEffect(() => {
    if (!goalParam || handledGoal.current === goalParam || goals.length === 0) return;
    const found = goals.find((g) => g.id === goalParam);
    if (found) {
      handledGoal.current = goalParam;
      setTab('goals');
      setEditingGoal(found);
      setChallengeMode(false);
      setGoalModalOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalParam, goals]);

  const celebrateIfNeeded = (newlyEarned?: Achievement[]) => {
    if (newlyEarned && newlyEarned.length > 0) {
      celebrate();
      toast.success('Achievement unlocked', newlyEarned.map((a) => a.title).join(', '));
    }
  };

  const reloadTasks = () => tasksFetch.reload();
  const reloadGoals = () => { goalsFetch.reload(); challengesFetch.reload(); };

  const toggleTask = async (task: TaskItem) => {
    setCompletingTask(task.id);
    try {
      const nextStatus = task.status === 'Completed' ? 'To Do' : 'Completed';
      const response = await api<{ task: TaskItem; newlyEarned?: Achievement[] }>(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: taskPayload({ ...task, status: nextStatus }),
      });
      toast.success(nextStatus === 'Completed' ? 'Task completed' : 'Task reopened', `“${task.title}”`);
      celebrateIfNeeded(response.newlyEarned);
      reloadTasks();
      void refresh();
    } catch (err) {
      toast.error('Could not update task', errorMessage(err));
    } finally {
      setCompletingTask(null);
    }
  };

  const changeTaskStatus = async (task: TaskItem, nextStatus: string) => {
    setCompletingTask(task.id);
    try {
      const response = await api<{ task: TaskItem; newlyEarned?: Achievement[] }>(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: taskPayload({ ...task, status: nextStatus }),
      });
      toast.success(nextStatus === 'Completed' ? 'Task completed' : `Task moved to ${nextStatus}`, `“${task.title}”`);
      celebrateIfNeeded(response.newlyEarned);
      reloadTasks();
      void refresh();
    } catch (err) {
      toast.error('Could not update task', errorMessage(err));
    } finally {
      setCompletingTask(null);
    }
  };

  const setGoalProgress = async (goal: GoalItem) => {
    setUpdatingGoal(goal.id);
    try {
      const completing = goal.status !== 'Completed';
      const body = {
        title: goal.title,
        description: goal.description || undefined,
        goalType: goal.goalType,
        targetValue: goal.targetValue,
        currentValue: completing ? Math.max(goal.currentValue, goal.targetValue) : goal.currentValue,
        unit: goal.unit,
        deadline: goal.deadline || undefined,
        projectId: goal.projectId || undefined,
        visibility: goal.visibility,
        isChallenge: goal.isChallenge,
        status: completing ? 'Completed' : 'Active',
      };
      const response = await api<GoalResponse>(`/api/goals/${goal.id}`, { method: 'PATCH', body });
      toast.success(completing ? 'Goal completed' : 'Goal reopened', completing ? `“${goal.title}” is done.` : `“${goal.title}” is active again.`);
      celebrateIfNeeded(response.newlyEarned);
      reloadGoals();
      void refresh();
    } catch (err) {
      toast.error('Could not update goal', errorMessage(err));
    } finally {
      setUpdatingGoal(null);
    }
  };

  const deleteTask = async () => {
    if (!taskToDelete) return;
    setDeleteBusy(true);
    try {
      await api(`/api/tasks/${taskToDelete.id}`, { method: 'DELETE' });
      toast.success('Task deleted', `“${taskToDelete.title}” was removed.`);
      setTaskToDelete(null);
      reloadTasks();
      void refresh();
    } catch (err) {
      toast.error('Could not delete task', errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const deleteGoal = async () => {
    if (!goalToDelete) return;
    setDeleteBusy(true);
    try {
      await api(`/api/goals/${goalToDelete.id}`, { method: 'DELETE' });
      toast.success('Goal deleted', `“${goalToDelete.title}” was removed.`);
      setGoalToDelete(null);
      reloadGoals();
      void refresh();
    } catch (err) {
      toast.error('Could not delete goal', errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const openNewTask = () => { setEditingTask(null); setTaskModalOpen(true); };
  const openNewGoal = () => { setEditingGoal(null); setChallengeMode(false); setGoalModalOpen(true); };
  const openNewChallenge = () => { setEditingGoal(null); setChallengeMode(true); setGoalModalOpen(true); };

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      const open = !['Completed', 'Cancelled'].includes(t.status);
      if (taskGroup === 'open' && !open) return false;
      if (taskGroup === 'completed' && open) return false;
      if (taskProject && t.projectId !== taskProject) return false;
      return true;
    });
  }, [tasks, taskGroup, taskProject]);
  const openTaskItems = filteredTasks.filter((t) => !['Completed', 'Cancelled'].includes(t.status));
  const closedTaskItems = filteredTasks.filter((t) => ['Completed', 'Cancelled'].includes(t.status));

  const filteredGoals = useMemo(() => {
    return goals.filter((g) => {
      if (goalFilter === 'active') return g.status === 'Active';
      if (goalFilter === 'completed') return g.status === 'Completed';
      return true;
    });
  }, [goals, goalFilter]);

  const stats = useMemo(() => ({
    activeGoals: goals.filter((g) => g.status === 'Active').length,
    completedGoals: goals.filter((g) => g.status === 'Completed').length,
    openTasks: tasks.filter((t) => !['Completed', 'Cancelled'].includes(t.status)).length,
    completedTasks: tasks.filter((t) => t.status === 'Completed').length,
  }), [goals, tasks]);

  const loading = (tasksFetch.loading && !tasksFetch.data) || (goalsFetch.loading && !goalsFetch.data);
  const error = (tasksFetch.error && !tasksFetch.data ? tasksFetch.error : null) || (goalsFetch.error && !goalsFetch.data ? goalsFetch.error : null);

  const tabs: { key: TabKey; label: string; count?: number; icon: typeof Target }[] = [
    { key: 'goals', label: 'My goals', count: goals.length, icon: Target },
    { key: 'tasks', label: 'Tasks', count: tasks.length, icon: ListTodo },
    { key: 'habits', label: 'Habits', icon: Flame },
    { key: 'challenges', label: 'Community challenges', count: challenges.length, icon: Users },
  ];

  const renderGoalCard = (goal: GoalItem, isChallengeView = false) => {
    const pct = Math.min(100, Math.round((goal.currentValue / goal.targetValue) * 100));
    const own = goal.memberId === user?.id;
    const due = daysUntil(goal.deadline);
    const VisIcon = visibilityIcon(goal.visibility);
    const overdue = goal.status === 'Active' && goal.deadline && goal.deadline < today;
    return (
      <Card key={goal.id} className="flex flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="purple">{goal.goalType}</Badge>
            <StatusBadge status={goal.status} />
            {goal.isChallenge && <Badge tone="amber"><Trophy size={10} /> Challenge</Badge>}
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] text-[var(--muted)]" title={visibilityLabel(goal.visibility)}>
            <VisIcon size={12} /> {visibilityLabel(goal.visibility)}
          </span>
        </div>
        <h3 className="mt-3 font-display text-[15.5px] font-semibold leading-snug text-[var(--text)]">{goal.title}</h3>
        {goal.description && <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-[var(--text-2)]">{goal.description}</p>}
        {isChallengeView && !own && goal.memberName && <p className="mt-2 text-[11px] text-[var(--muted)]">Created by <span className="font-medium text-[var(--text-2)]">{goal.memberName}</span></p>}
        <div className="mt-4">
          <div className="flex items-end justify-between gap-2">
            <p className="tabular font-display text-[23px] font-bold leading-none">
              {goal.currentValue}<span className="text-[13px] font-medium text-[var(--muted)]"> / {goal.targetValue} {goal.unit}</span>
            </p>
            <span className={cn('tabular text-[12px] font-semibold', pct >= 100 ? 'text-zinc-300' : 'text-[var(--violet)]')}>{pct}%</span>
          </div>
          <Progress value={pct} className="mt-2.5" height={7} color={pct >= 100 ? '#e4e4e7' : 'var(--purple)'} />
        </div>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--muted)]">
          <span className={cn('inline-flex items-center gap-1', overdue && 'font-medium text-zinc-400')}>
            <CalendarDays size={12} /> {goal.deadline ? (goal.status === 'Completed' ? `Deadline ${formatDateKey(goal.deadline)}` : due === null ? formatDateKey(goal.deadline) : due < 0 ? `${Math.abs(due)} day${Math.abs(due) === 1 ? '' : 's'} overdue` : due === 0 ? 'Due today' : `${due} day${due === 1 ? '' : 's'} left`) : 'No deadline'}
          </span>
          {goal.projectId && goal.projectName && <span>· <Link to={`/app/projects/${goal.projectId}`} className="font-medium text-[var(--violet)] hover:underline">{goal.projectName}</Link></span>}
          {goal.completedAt && <span>· Completed {timeAgo(goal.completedAt)}</span>}
        </p>
        {own && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3.5">
            {goal.status === 'Completed' ? (
              <Button variant="secondary" size="sm" icon={RotateCcw} loading={updatingGoal === goal.id} onClick={() => void setGoalProgress(goal)}>Reopen</Button>
            ) : (
              <Button variant="success" size="sm" icon={CheckCircle2} loading={updatingGoal === goal.id} onClick={() => void setGoalProgress(goal)}>Mark complete</Button>
            )}
            <Button variant="secondary" size="sm" icon={Edit3} onClick={() => { setEditingGoal(goal); setChallengeMode(false); setGoalModalOpen(true); }}>Edit</Button>
            <button type="button" onClick={() => setGoalToDelete(goal)} className="ml-auto rounded-lg p-2 text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400" title="Delete goal" aria-label={`Delete ${goal.title}`}><Trash2 size={14} /></button>
          </div>
        )}
      </Card>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Planning"
        icon={Target}
        title="Goals & Challenges"
        description="Turn ambitions into measurable targets and daily next actions. Set goals, manage tasks, and create friendly community challenges. Progress and XP are productivity signals — never money."
        actions={
          <>
            <Button variant="secondary" icon={ListTodo} onClick={openNewTask}>Add task</Button>
            <Button variant="secondary" icon={Users} onClick={openNewChallenge}>New challenge</Button>
            <Button variant="primary" icon={Plus} onClick={openNewGoal}>Create goal</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active goals" value={stats.activeGoals} icon={Target} tone="purple" sub={`${stats.completedGoals} completed in total`} />
        <StatCard label="Completed goals" value={stats.completedGoals} icon={Trophy} tone="green" sub="Goals marked Completed" />
        <StatCard label="Open tasks" value={stats.openTasks} icon={ListTodo} tone="amber" sub="To Do, In Progress or Blocked" />
        <StatCard label="Completed tasks" value={stats.completedTasks} icon={CheckCircle2} tone="green" sub="Productivity XP only — never money" />
      </div>

      <div className="mt-4">
        <Tabs tabs={tabs} active={tab} onChange={changeTab} />
      </div>

      {error ? (
        <div className="mt-4"><ErrorState message={error} onRetry={() => { tasksFetch.reload(); goalsFetch.reload(); }} /></div>
      ) : loading ? (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}</div>
      ) : (
        <>
          {/* GOALS */}
          {tab === 'goals' && (
            <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {([['all', 'All'], ['active', 'Active'], ['completed', 'Completed']] as const).map(([key, label]) => (
                    <button key={key} type="button" onClick={() => setGoalFilter(key)} className={cn('rounded-xl border px-3 py-1.5 text-[12px] font-medium transition', goalFilter === key ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)] text-[var(--text)]' : 'border-[var(--border)] bg-[var(--card-2)]/40 text-[var(--text-2)] hover:text-[var(--text)]')}>{label}</button>
                  ))}
                </div>
                <p className="text-[11.5px] text-[var(--muted)]">{filteredGoals.length} goal{filteredGoals.length === 1 ? '' : 's'}{goalFilter !== 'all' ? ` · ${goalFilter}` : ''}</p>
              </div>
              {filteredGoals.length === 0 ? (
                <Card className="mt-4">
                  <EmptyState
                    icon={Target}
                    title={goals.length === 0 ? 'No goals yet.' : 'No goals match this filter.'}
                    description={goals.length === 0 ? 'Start with a weekly target you can finish. Daily, weekly, monthly, annual, financial, business and productivity goals are all supported.' : 'Switch the filter to see your other goals.'}
                    action={goals.length === 0 ? <Button size="sm" icon={Plus} onClick={openNewGoal}>Create your first goal</Button> : <Button variant="secondary" size="sm" onClick={() => setGoalFilter('all')}>Show all goals</Button>}
                  />
                </Card>
              ) : (
                <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filteredGoals.map((g) => renderGoalCard(g))}</div>
              )}
            </>
          )}

          {/* TASKS */}
          {tab === 'tasks' && (
            <TaskViews
              tasks={tasks}
              projects={projects}
              completingId={completingTask}
              onAdd={openNewTask}
              onEdit={(task) => { setEditingTask(task); setTaskModalOpen(true); }}
              onDelete={(task) => setTaskToDelete(task)}
              onStatusChange={changeTaskStatus}
            />
          )}

          {tab === 'habits' && <HabitsPanel />}

          {/* CHALLENGES */}
          {tab === 'challenges' && (
            <>
              <Alert tone="purple" icon={Users} className="mt-4">
                Community challenges are shared goals created by members. Each member tracks their own progress, and completing a challenge posts an approved event. Create a challenge above or use the button below. {challenges.length === 0 ? 'No challenges have been created yet.' : `${challenges.length} active or shared challenge${challenges.length === 1 ? '' : 's'} available.`}
              </Alert>
              <div className="mt-4 flex justify-end">
                <Button variant="secondary" size="sm" icon={Plus} onClick={openNewChallenge}>Create a community challenge</Button>
              </div>
              {challengesFetch.loading && !challengesFetch.data ? (
                <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}</div>
              ) : challenges.length === 0 ? (
                <Card className="mt-4">
                  <EmptyState
                    icon={Trophy}
                    title="No community challenges yet."
                    description="Start a friendly challenge that other members can see. For example: “Log 20 focused work hours this week” or “Publish 6 posts this month”."
                    action={<Button size="sm" icon={Plus} onClick={openNewChallenge}>Create the first challenge</Button>}
                  />
                </Card>
              ) : (
                <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{challenges.map((g) => renderGoalCard(g, true))}</div>
              )}
            </>
          )}
        </>
      )}

      {/* Task modal */}
      <TaskFormModal
        open={taskModalOpen}
        initial={editingTask}
        projects={projects}
        onClose={() => {
          setTaskModalOpen(false);
          setEditingTask(null);
          if (searchParams.has('task')) updateUrlParam('task');
        }}
        onSaved={(_task, newlyEarned) => {
          celebrateIfNeeded(newlyEarned);
          reloadTasks();
          void refresh();
          if (searchParams.has('task')) updateUrlParam('task');
        }}
      />

      {/* Goal modal */}
      <GoalFormModal
        open={goalModalOpen}
        goal={editingGoal}
        projects={projects}
        defaultChallenge={challengeMode}
        onClose={() => {
          setGoalModalOpen(false);
          setEditingGoal(null);
          if (searchParams.has('goal')) updateUrlParam('goal');
        }}
        onSaved={(_goal, newlyEarned) => {
          celebrateIfNeeded(newlyEarned);
          reloadGoals();
          void refresh();
          if (searchParams.has('goal')) updateUrlParam('goal');
        }}
      />

      <ConfirmDialog
        open={taskToDelete !== null}
        title="Delete this task?"
        message={<>“<strong className="text-[var(--text)]">{taskToDelete?.title}</strong>” will be permanently removed. This cannot be undone.</>}
        confirmLabel="Delete task"
        danger
        loading={deleteBusy}
        onConfirm={() => void deleteTask()}
        onCancel={() => { if (!deleteBusy) setTaskToDelete(null); }}
      />
      <ConfirmDialog
        open={goalToDelete !== null}
        title="Delete this goal?"
        message={<>“<strong className="text-[var(--text)]">{goalToDelete?.title}</strong>” will be permanently removed, along with its progress. Completed goal events already posted to the community feed may remain. This cannot be undone.</>}
        confirmLabel="Delete goal"
        danger
        loading={deleteBusy}
        onConfirm={() => void deleteGoal()}
        onCancel={() => { if (!deleteBusy) setGoalToDelete(null); }}
      />
    </div>
  );
}

void TrendingUp;
void Flag;
void Eye;
void EyeOff;
