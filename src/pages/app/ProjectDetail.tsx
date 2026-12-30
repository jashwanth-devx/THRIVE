import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Activity as ActivityIcon,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Edit3,
  FileText,
  FolderKanban,
  Info,
  Landmark,
  ListTodo,
  Plus,
  Receipt,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  Archive,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { api, errorMessage } from '../../lib/api';
import {
  cn,
  daysUntil,
  formatDateKey,
  formatDateTime,
  formatHours,
  formatMinutes,
  formatMoney,
  formatPreferredMoney,
  timeAgo,
} from '../../lib/format';
import { celebrate } from '../../components/CelebrationHost';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Progress,
  SectionTitle,
  Skeleton,
  StatusBadge,
  StatCard,
  Tabs,
} from '../../components/ui';
import { ActivityChart, BreakdownDonut, PerformanceChart } from '../../components/charts';
import { ProofViewerButton } from '../../components/ProofViewer';
import { ProjectFormModal } from '../../components/ProjectFormModal';
import { TaskFormModal, taskPayload } from '../../components/TaskFormModal';
import { TransactionFormModal } from '../../components/TransactionFormModal';
import { ProjectMark } from './Projects';
import type { Achievement, ActivityItem, AnalyticsPayload, GoalItem, Project, TaskItem, Transaction } from '../../shared/types';

interface ProjectDetailResponse {
  project: Project;
  tasks: TaskItem[];
  transactions: Transaction[];
  analytics: AnalyticsPayload | null;
  canManage: boolean;
  canSeePrivate: boolean;
}

type TabKey = 'overview' | 'tasks' | 'transactions' | 'analytics' | 'activity';

const TAB_KEYS: TabKey[] = ['overview', 'tasks', 'transactions', 'analytics', 'activity'];

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') as TabKey | null;
  const [tab, setTab] = useState<TabKey>(tabParam && TAB_KEYS.includes(tabParam) ? tabParam : 'overview');
  const { user, fx } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'owner' || user?.role === 'admin';

  const detailFetch = useFetch<ProjectDetailResponse>(id ? `/api/projects/${id}` : null);
  const activitiesFetch = useFetch<{ activities: ActivityItem[] }>(id ? `/api/activities?projectId=${id}${isAdmin ? '&scope=all' : ''}` : null);
  const goalsFetch = useFetch<{ goals: GoalItem[] }>(id ? `/api/goals?projectId=${id}${isAdmin ? '&scope=all' : ''}` : null);

  const [editOpen, setEditOpen] = useState(false);
  const [txModal, setTxModal] = useState<'income' | 'expense' | null>(null);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [completingTask, setCompletingTask] = useState<string | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<TaskItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [projectAction, setProjectAction] = useState<'archive' | 'delete' | null>(null);
  const [projectActionBusy, setProjectActionBusy] = useState(false);
  const [projectActionError, setProjectActionError] = useState<string | null>(null);
  const [chartView, setChartView] = useState<'trend' | 'monthly'>('trend');
  const [analyticsTab, setAnalyticsTab] = useState<'revenue' | 'expenses'>('revenue');

  useEffect(() => {
    if (tabParam && TAB_KEYS.includes(tabParam) && tabParam !== tab) setTab(tabParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam]);

  const changeTab = (next: TabKey) => {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'overview') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const data = detailFetch.data;
  const project = data?.project;
  const analytics = data?.analytics;
  const base = analytics?.baseCurrency || 'INR';
  const canManage = !!data?.canManage;
  const isOwner = !!project && project.ownerId === user?.id;
  const archived = !!project?.archivedAt;
  const canAddLinked = isOwner && !archived;

  const money = (value: number | null | undefined) => formatPreferredMoney(value, user, fx, { compact: true }).text;

  const reloadAll = () => {
    detailFetch.reload();
    activitiesFetch.reload();
    goalsFetch.reload();
  };

  const celebrateIfNeeded = (newlyEarned?: Achievement[]) => {
    if (newlyEarned && newlyEarned.length > 0) {
      celebrate();
      toast.success('Achievement unlocked', newlyEarned.map((a) => a.title).join(', '));
    }
  };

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
      detailFetch.reload();
    } catch (err) {
      toast.error('Could not update task', errorMessage(err));
    } finally {
      setCompletingTask(null);
    }
  };

  const deleteTask = async () => {
    if (!taskToDelete) return;
    setDeleteBusy(true);
    try {
      await api(`/api/tasks/${taskToDelete.id}`, { method: 'DELETE' });
      toast.success('Task deleted', `“${taskToDelete.title}” was removed.`);
      setTaskToDelete(null);
      detailFetch.reload();
    } catch (err) {
      toast.error('Could not delete task', errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const runProjectAction = async () => {
    if (!project || !projectAction) return;
    setProjectActionBusy(true);
    setProjectActionError(null);
    try {
      if (projectAction === 'archive') {
        await api(`/api/projects/${project.id}/archive`, { method: 'POST' });
        toast.success('Project archived', 'It is now read-only for new linked records. History stays available.');
        setProjectAction(null);
        reloadAll();
      } else {
        await api(`/api/projects/${project.id}`, { method: 'DELETE' });
        toast.success('Project deleted', `“${project.name}” was removed.`);
        navigate('/app/projects');
      }
    } catch (err) {
      setProjectActionError(errorMessage(err));
    } finally {
      setProjectActionBusy(false);
    }
  };

  const tasks = data?.tasks || [];
  const openTasks = tasks.filter((t) => !['Completed', 'Cancelled'].includes(t.status));
  const closedTasks = tasks.filter((t) => ['Completed', 'Cancelled'].includes(t.status));
  const goals = goalsFetch.data?.goals || [];
  const activities = activitiesFetch.data?.activities || [];
  const activityHours = activities.reduce((sum, a) => sum + a.durationMinutes, 0) / 60;

  const upcomingGoal = useMemo(() => {
    return goals
      .filter((g) => g.status === 'Active' && g.deadline)
      .sort((a, b) => (a.deadline || '').localeCompare(b.deadline || ''))[0];
  }, [goals]);

  if (detailFetch.loading && !data) {
    return (
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="mt-4 h-48 rounded-2xl" />
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>
        <Skeleton className="mt-4 h-80 rounded-2xl" />
      </div>
    );
  }

  if (detailFetch.error || !data || !project) {
    return (
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8">
        <Link to="/app/projects" className="mb-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"><ArrowLeft size={14} /> Back to projects</Link>
        <ErrorState message={detailFetch.error || 'Project not found.'} onRetry={detailFetch.reload} />
      </div>
    );
  }

  const tabs: { key: TabKey; label: string; count?: number; icon: typeof FileText }[] = [
    { key: 'overview', label: 'Overview', icon: Info },
    { key: 'tasks', label: 'Tasks', count: tasks.length, icon: ListTodo },
    { key: 'transactions', label: 'Transactions', count: data.transactions.length, icon: Receipt },
    { key: 'analytics', label: 'Analytics', icon: BarChart3 },
    { key: 'activity', label: 'Activity', count: activities.length, icon: ActivityIcon },
  ];

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 lg:px-8">
      <Link to="/app/projects" className="mb-4 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-2)] transition hover:text-[var(--text)]">
        <ArrowLeft size={14} /> Back to businesses & projects
      </Link>

      {/* Header */}
      <Card className="relative overflow-hidden p-5 sm:p-6">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[var(--purple-soft)] to-transparent" aria-hidden="true" />
        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <ProjectMark project={project} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="purple">{project.kind || 'Business'}</Badge>
                <StatusBadge status={project.status} />
                {archived && <Badge tone="neutral" dot>Archived</Badge>}
                <Badge tone={project.isPublic ? 'green' : 'neutral'}>{project.isPublic ? 'Public profile' : 'Private'}</Badge>
                {project.category && <Badge tone="neutral">{project.category}</Badge>}
              </div>
              <h1 className="mt-2.5 font-display text-[26px] font-bold leading-tight sm:text-[32px]">{project.name}</h1>
              <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-[var(--text-2)]">{project.description || 'No description added yet.'}</p>
              <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1"><Users size={12} /> {project.ownerName || 'Owner'}</span>
                <span>· Started {formatDateKey(project.startDate)}</span>
                <span>· Created {formatDateTime(project.createdAt)}</span>
                {archived && project.archivedAt && <span>· Archived {formatDateTime(project.archivedAt)}</span>}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 xl:max-w-[360px] xl:justify-end">
            {canManage && <Button variant="secondary" size="sm" icon={Edit3} onClick={() => setEditOpen(true)}>Edit project</Button>}
            {canAddLinked && <Button variant="secondary" size="sm" icon={Receipt} onClick={() => setTxModal('expense')}>Add expense</Button>}
            {canAddLinked && <Button variant="primary" size="sm" icon={Plus} onClick={() => setTxModal('income')}>Add income</Button>}
            {canManage && !archived && (
              <Button variant="ghost" size="sm" icon={Archive} onClick={() => { setProjectActionError(null); setProjectAction('archive'); }} className="!text-zinc-300 hover:!bg-zinc-300/10">Archive</Button>
            )}
            {canManage && (
              <Button variant="ghost" size="sm" icon={Trash2} onClick={() => { setProjectActionError(null); setProjectAction('delete'); }} className="!text-zinc-400 hover:!bg-zinc-400/10">Delete</Button>
            )}
          </div>
        </div>

        {archived && (
          <Alert tone="info" icon={Info} className="relative mt-4">
            This project is archived. It is read-only for new transactions, tasks, activities and goals. Existing records, verified totals and reports stay available.
          </Alert>
        )}
        {!data.canSeePrivate && (
          <Alert tone="info" icon={Info} className="relative mt-4">
            You can see this project because it is public. Financial details, tasks and private records are visible only to the owner, collaborators and administrators.
          </Alert>
        )}
      </Card>

      {/* Stats */}
      {analytics ? (
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Verified revenue" value={money(analytics.summary.verifiedRevenue)} icon={TrendingUp} tone="purple" sub={`${analytics.summary.activeDays} active day${analytics.summary.activeDays === 1 ? '' : 's'} · all time`} />
          <StatCard label="Verified expenses" value={money(analytics.summary.verifiedExpenses)} icon={Receipt} tone="amber" sub="Approved costs linked to this project" />
          <StatCard label="Verified profit" value={money(analytics.summary.verifiedProfit)} icon={Wallet} tone="green" sub={`Margin ${analytics.summary.verifiedRevenue > 0 ? ((analytics.summary.verifiedProfit / analytics.summary.verifiedRevenue) * 100).toFixed(1) : '0.0'}%`} />
          <StatCard label="Pending income" value={money(analytics.summary.pending)} icon={Clock} tone="amber" sub="Not counted until verified" />
        </div>
      ) : (
        <Alert tone="info" icon={Info} className="mt-4">Approved financial performance for this project is visible to its owner, collaborators and administrators only.</Alert>
      )}

      <div className="mt-4">
        <Tabs tabs={tabs} active={tab} onChange={changeTab} />
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-4">
            <Card className="p-5">
              <SectionTitle title="About this project" subtitle="Core details and how it is counted." icon={Info} />
              <dl className="mt-4 grid gap-x-6 gap-y-4 text-[12.5px] sm:grid-cols-2">
                <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Name</dt><dd className="mt-1 font-medium">{project.name}</dd></div>
                <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Type</dt><dd className="mt-1 inline-flex items-center gap-1.5 font-medium">{project.kind === 'Project' ? <FolderKanban size={13} /> : <Building2 size={13} />}{project.kind || 'Business'}</dd></div>
                <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Category</dt><dd className="mt-1 font-medium">{project.category || '—'}</dd></div>
                <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Status</dt><dd className="mt-1"><StatusBadge status={project.status} /></dd></div>
                <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Start date</dt><dd className="mt-1 flex items-center gap-1.5 font-medium"><CalendarDays size={13} className="text-[var(--muted)]" />{formatDateKey(project.startDate, { month: 'long' })}</dd></div>
                <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Startup cost (informational)</dt><dd className="tabular mt-1 font-medium">{formatMoney(project.startupCost || 0, project.currency || 'INR')}</dd></div>
                <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Public profile</dt><dd className="mt-1 font-medium">{project.isPublic ? 'Shown on the owner’s public profile' : 'Hidden from public pages'}</dd></div>
                <div><dt className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Owner</dt><dd className="mt-1 font-medium">{project.ownerName || '—'}</dd></div>
              </dl>
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-3 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                <Landmark size={14} className="mt-0.5 shrink-0 text-[var(--violet)]" />
                <span>Revenue, expenses and profit on this page include only Verified transactions linked to this project, minus linked reversals. Startup cost is a reference figure and is not deducted automatically. Record an expense if it should reduce verified profit.</span>
              </div>
            </Card>

            <Card className="p-5">
              <SectionTitle
                title="Linked transactions"
                subtitle={data.canSeePrivate ? 'Latest 25 income, expense and reversal records for this project.' : 'Approved public information only.'}
                icon={Receipt}
                action={<button type="button" onClick={() => changeTab('transactions')} className="text-[12px] font-medium text-[var(--violet)] hover:underline">View all</button>}
              />
              {data.transactions.length === 0 ? (
                <EmptyState icon={Receipt} title="No transactions linked yet." description={canAddLinked ? 'Add income or an expense and choose this project so its profit stays accurate.' : 'Linked income and expenses will appear here.'} action={canAddLinked ? <Button size="sm" icon={Plus} onClick={() => setTxModal('income')}>Add income</Button> : undefined} />
              ) : (
                <ul className="mt-3 divide-y divide-[var(--border)]">
                  {data.transactions.slice(0, 5).map((tx) => (
                    <li key={tx.id}>
                      <Link to={`/app/transactions/${tx.id}`} className="flex items-center justify-between gap-3 py-2.5 transition hover:opacity-80">
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-medium text-[var(--text)]">{tx.description}</p>
                          <p className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--muted)]">{tx.ref} · {formatDateKey(tx.originalDate)} · {tx.memberName}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className={cn('tabular text-[12.5px] font-semibold', tx.type === 'income' ? 'text-zinc-300' : tx.type === 'expense' ? 'text-[var(--text)]' : 'text-zinc-300')}>{tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : ''}{formatMoney(tx.amount, tx.currency)}</p>
                          <StatusBadge status={tx.status} className="mt-1 !py-0 !text-[9.5px]" />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="space-y-4">
            <Card className="p-5">
              <SectionTitle title="At a glance" subtitle="Work and progress connected to this project." icon={BarChart3} />
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Open tasks</p><p className="tabular mt-1 font-display text-[22px] font-bold leading-none">{openTasks.length}</p><p className="mt-1 text-[10.5px] text-[var(--muted)]">{closedTasks.length} closed</p></div>
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Linked records</p><p className="tabular mt-1 font-display text-[22px] font-bold leading-none">{project.txCount ?? data.transactions.length}</p><p className="mt-1 text-[10.5px] text-[var(--muted)]">transactions</p></div>
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Hours logged</p><p className="tabular mt-1 font-display text-[22px] font-bold leading-none">{formatHours(activityHours)}</p><p className="mt-1 text-[10.5px] text-[var(--muted)]">{activities.length} entr{activities.length === 1 ? 'y' : 'ies'}</p></div>
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Goals</p><p className="tabular mt-1 font-display text-[22px] font-bold leading-none">{goals.filter((g) => g.status === 'Active').length}</p><p className="mt-1 text-[10.5px] text-[var(--muted)]">active · {goals.filter((g) => g.status === 'Completed').length} completed</p></div>
              </div>
              {canAddLinked && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" icon={ListTodo} onClick={() => { setEditingTask(null); setTaskModalOpen(true); }}>Add task</Button>
                  <Button variant="secondary" size="sm" icon={ActivityIcon} onClick={() => navigate('/app/activity')}>Log activity</Button>
                </div>
              )}
            </Card>

            <Card className="p-5">
              <SectionTitle title="Goals on this project" subtitle="Progress on linked targets." icon={CheckCircle2} action={<Link to="/app/goals" className="text-[12px] font-medium text-[var(--violet)] hover:underline">Goals</Link>} />
              {goalsFetch.loading && !goalsFetch.data ? (
                <div className="mt-3 space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
              ) : goals.length === 0 ? (
                <p className="mt-3 text-[12px] leading-relaxed text-[var(--text-2)]">No goals are linked to this project yet. Link a goal when creating or editing it to track progress here.</p>
              ) : (
                <ul className="mt-3 space-y-3.5">
                  {goals.slice(0, 4).map((g) => {
                    const pct = Math.min(100, Math.round((g.currentValue / g.targetValue) * 100));
                    return (
                      <li key={g.id}>
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[12.5px] font-medium text-[var(--text)]">{g.title}</p>
                          <Badge tone={g.status === 'Completed' ? 'green' : g.status === 'Active' ? 'amber' : 'neutral'} className="!py-0 !text-[9.5px]">{g.status}</Badge>
                        </div>
                        <Progress value={pct} className="mt-2" />
                        <p className="tabular mt-1 text-[10.5px] text-[var(--muted)]">{g.goalType} · {g.currentValue} / {g.targetValue} {g.unit} ({pct}%){g.deadline ? ` · due ${formatDateKey(g.deadline, { year: false })}` : ''}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card className="p-5">
              <SectionTitle title="Open tasks" subtitle="Next actions on this project." icon={ListTodo} action={<button type="button" onClick={() => changeTab('tasks')} className="text-[12px] font-medium text-[var(--violet)] hover:underline">All tasks</button>} />
              {openTasks.length === 0 ? (
                <p className="mt-3 text-[12px] leading-relaxed text-[var(--text-2)]">No open tasks. Add one to define the next step.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {openTasks.slice(0, 4).map((task) => (
                    <li key={task.id} className="flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-2.5">
                      {task.memberId === user?.id ? (
                        <button type="button" onClick={() => void toggleTask(task)} disabled={completingTask === task.id} className="mt-0.5 shrink-0 text-[var(--muted)] transition hover:text-zinc-300 disabled:opacity-50" aria-label={`Complete ${task.title}`}>
                          {completingTask === task.id ? <span className="block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Circle size={15} />}
                        </button>
                      ) : <Circle size={15} className="mt-0.5 shrink-0 text-[var(--muted)]" />}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium text-[var(--text)]">{task.title}</p>
                        <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{task.status} · {task.dueDate ? formatDateKey(task.dueDate, { year: false }) : 'No due date'} · {task.priority}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* TASKS */}
      {tab === 'tasks' && (
        <Card className="mt-4 overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h2 className="font-display text-[15px] font-semibold">Project tasks</h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-2)]">{openTasks.length} open · {closedTasks.length} completed or cancelled. {data.canSeePrivate ? 'You can edit tasks you own.' : 'Read-only view.'}</p>
            </div>
            {canAddLinked && <Button variant="primary" size="sm" icon={Plus} onClick={() => { setEditingTask(null); setTaskModalOpen(true); }}>Add task</Button>}
          </div>
          {tasks.length === 0 ? (
            <EmptyState icon={ListTodo} title="No tasks for this project yet." description={canAddLinked ? 'Break the work into clear next actions with due dates and priorities.' : 'Tasks added by the project owner will appear here.'} action={canAddLinked ? <Button size="sm" icon={Plus} onClick={() => { setEditingTask(null); setTaskModalOpen(true); }}>Add task</Button> : undefined} />
          ) : (
            <div>
              {[{ title: 'Open', items: openTasks }, { title: 'Completed & cancelled', items: closedTasks }].map((group) => group.items.length > 0 && (
                <div key={group.title}>
                  <p className="border-b border-[var(--border)] bg-[var(--card-2)]/30 px-4 py-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)] sm:px-5">{group.title} · {group.items.length}</p>
                  <ul className="divide-y divide-[var(--border)]">
                    {group.items.map((task) => {
                      const own = task.memberId === user?.id;
                      const overdue = task.dueDate && task.dueDate < new Date().toISOString().slice(0, 10) && task.status !== 'Completed';
                      return (
                        <li key={task.id} className="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-[var(--purple-soft)]/20 sm:flex-row sm:items-center sm:px-5">
                          {own ? (
                            <button type="button" onClick={() => void toggleTask(task)} disabled={completingTask === task.id} className={cn('shrink-0 transition disabled:opacity-50', task.status === 'Completed' ? 'text-zinc-300' : 'text-[var(--muted)] hover:text-zinc-300')} aria-label={task.status === 'Completed' ? `Reopen ${task.title}` : `Complete ${task.title}`}>
                              {completingTask === task.id ? <span className="block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : task.status === 'Completed' ? <CheckCircle2 size={19} /> : <Circle size={19} />}
                            </button>
                          ) : <Circle size={19} className="shrink-0 text-[var(--muted)]" />}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className={cn('text-[13px] font-medium', task.status === 'Completed' ? 'text-[var(--text-2)] line-through' : 'text-[var(--text)]')}>{task.title}</p>
                              <StatusBadge status={task.status} className="!py-0 !text-[9.5px]" />
                              <Badge tone={task.priority === 'Urgent' ? 'red' : task.priority === 'High' ? 'amber' : 'neutral'} className="!py-0 !text-[9.5px]">{task.priority}</Badge>
                              {!own && <Badge tone="neutral" className="!py-0 !text-[9.5px]">Other member</Badge>}
                            </div>
                            {task.description && <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">{task.description}</p>}
                            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[var(--muted)]">
                              <span className={cn('inline-flex items-center gap-1', overdue && 'font-medium text-zinc-400')}><Clock size={11} />{task.dueDate ? `${overdue ? 'Overdue · ' : ''}${formatDateKey(task.dueDate)}` : 'No due date'}</span>
                              <span>· Est. {formatMinutes(task.estimatedMinutes)} · Actual {formatMinutes(task.actualMinutes)}</span>
                              {task.completedAt && <span>· Completed {timeAgo(task.completedAt)}</span>}
                            </p>
                          </div>
                          {own && (
                            <div className="flex shrink-0 items-center gap-1">
                              <Button variant="secondary" size="sm" icon={Edit3} onClick={() => { setEditingTask(task); setTaskModalOpen(true); }}>Edit</Button>
                              <button type="button" onClick={() => setTaskToDelete(task)} className="rounded-lg p-2 text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400" title="Delete task" aria-label={`Delete ${task.title}`}><Trash2 size={14} /></button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* TRANSACTIONS */}
      {tab === 'transactions' && (
        <Card className="mt-4 overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h2 className="font-display text-[15px] font-semibold">Linked transactions</h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-2)]">{data.canSeePrivate ? 'Latest 25 records linked to this project. Drafts are visible only to their owner.' : 'Approved public records linked to this project.'}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {data.canSeePrivate && <Link to={`/app/transactions?projectId=${project.id}`}><Button variant="secondary" size="sm" icon={BarChart3}>All transactions</Button></Link>}
              {canAddLinked && <Button variant="primary" size="sm" icon={Plus} onClick={() => setTxModal('income')}>Add income</Button>}
            </div>
          </div>
          {data.transactions.length === 0 ? (
            <EmptyState icon={Receipt} title="No linked transactions." description="Only records linked to this project count toward its verified revenue, expenses and profit." action={canAddLinked ? <Button size="sm" icon={Plus} onClick={() => setTxModal('income')}>Add income</Button> : undefined} />
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[760px] text-left">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[10.5px] uppercase tracking-[0.12em] text-[var(--muted)]">
                      <th className="px-4 py-3 font-semibold sm:px-5">Transaction</th>
                      <th className="px-3 py-3 font-semibold">Date</th>
                      <th className="px-3 py-3 font-semibold">Type</th>
                      <th className="px-3 py-3 text-right font-semibold">Amount</th>
                      <th className="px-3 py-3 font-semibold">Member</th>
                      <th className="px-3 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 text-right font-semibold sm:px-5">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {data.transactions.map((tx) => {
                      const proof = tx.proofs?.find((p) => p.kind === 'proof');
                      return (
                        <tr key={tx.id} className="text-[12.5px] transition hover:bg-[var(--purple-soft)]/20">
                          <td className="max-w-[280px] px-4 py-3 sm:px-5">
                            <Link to={`/app/transactions/${tx.id}`} className="block truncate font-medium text-[var(--text)] hover:text-[var(--violet)]">{tx.description}</Link>
                            <span className="font-mono text-[10.5px] text-[var(--muted)]">{tx.ref}</span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-[var(--text-2)]">{formatDateKey(tx.originalDate)}</td>
                          <td className="px-3 py-3 capitalize text-[var(--text-2)]">{tx.type}</td>
                          <td className={cn('tabular whitespace-nowrap px-3 py-3 text-right font-semibold', tx.type === 'income' ? 'text-zinc-300' : 'text-[var(--text)]')}>
                            {tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : ''}{formatMoney(tx.amount, tx.currency)}
                            {tx.currency !== (tx.baseCurrency || 'INR') && <span className="tabular block text-[10px] font-normal text-[var(--muted)]">≈ {formatMoney(tx.convertedAmount ?? tx.amount, tx.baseCurrency || 'INR', { compact: true })}</span>}
                          </td>
                          <td className="px-3 py-3 text-[var(--text-2)]">{tx.memberName || '—'}</td>
                          <td className="px-3 py-3"><StatusBadge status={tx.status} /></td>
                          <td className="px-4 py-3 sm:px-5">
                            <div className="flex items-center justify-end gap-1.5">
                              {proof && <ProofViewerButton proof={proof} label="Proof" variant="ghost" size="sm" />}
                              <Link to={`/app/transactions/${tx.id}`} className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] px-2.5 text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">Details</Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ul className="divide-y divide-[var(--border)] md:hidden">
                {data.transactions.map((tx) => (
                  <li key={tx.id} className="px-4 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <Link to={`/app/transactions/${tx.id}`} className="min-w-0 text-[13px] font-medium text-[var(--text)] hover:text-[var(--violet)]">{tx.description}</Link>
                      <span className={cn('tabular shrink-0 text-[13px] font-semibold', tx.type === 'income' ? 'text-zinc-300' : 'text-[var(--text)]')}>{tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : ''}{formatMoney(tx.amount, tx.currency)}</span>
                    </div>
                    <p className="mt-1 font-mono text-[10.5px] text-[var(--muted)]">{tx.ref} · {formatDateKey(tx.originalDate)} · {tx.memberName}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5"><StatusBadge status={tx.status} /><Badge tone="neutral" className="capitalize">{tx.type}</Badge></div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {/* ANALYTICS */}
      {tab === 'analytics' && (
        analytics ? (
          <div className="mt-4 space-y-4">
            <div className="grid gap-4 lg:grid-cols-3">
              <Card className="p-5 lg:col-span-2">
                <SectionTitle
                  title="Verified performance for this project"
                  subtitle="All time. Only Verified income, expenses and linked reversals are included."
                  action={
                    <div className="flex rounded-full border border-[var(--border)] bg-[var(--card-2)]/40 p-0.5">
                      {(['trend', 'monthly'] as const).map((v) => (
                        <button key={v} type="button" onClick={() => setChartView(v)} className={cn('rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition', chartView === v ? 'bg-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]')}>{v === 'trend' ? 'Summary' : 'Monthly'}</button>
                      ))}
                    </div>
                  }
                />
                <div className="mt-4">
                  {chartView === 'trend'
                    ? <PerformanceChart data={analytics.series} baseCurrency={base} height={280} />
                    : <PerformanceChart data={analytics.monthly} baseCurrency={base} variant="bars" height={280} />}
                </div>
              </Card>
              <Card className="p-5">
                <SectionTitle title="Work on this project" subtitle="Hours logged by you (and all members for admins)." icon={ActivityIcon} />
                <div className="mt-4">
                  <ActivityChart data={analytics.dailyActivity} height={200} />
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3"><p className="text-[10px] uppercase tracking-wider text-[var(--muted)]">Hours logged</p><p className="tabular mt-1 font-display text-[19px] font-bold">{formatHours(analytics.summary.workHours)}</p></div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3"><p className="text-[10px] uppercase tracking-wider text-[var(--muted)]">Tasks completed</p><p className="tabular mt-1 font-display text-[19px] font-bold">{analytics.summary.completedTasks}</p></div>
                </div>
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-[15px] font-semibold">Breakdown</h2>
                    <p className="mt-0.5 text-[12px] text-[var(--text-2)]">Verified amounts by {analyticsTab === 'revenue' ? 'income source' : 'expense category'}.</p>
                  </div>
                  <div className="flex rounded-full border border-[var(--border)] bg-[var(--card-2)]/40 p-0.5">
                    {(['revenue', 'expenses'] as const).map((v) => (
                      <button key={v} type="button" onClick={() => setAnalyticsTab(v)} className={cn('rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition', analyticsTab === v ? 'bg-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]')}>{v === 'revenue' ? 'Income source' : 'Expense category'}</button>
                    ))}
                  </div>
                </div>
                <BreakdownDonut data={analyticsTab === 'revenue' ? analytics.sourceBreakdown : analytics.categoryBreakdown} currency={base} totalLabel={analyticsTab === 'revenue' ? 'Verified revenue' : 'Verified expenses'} height={215} />
              </Card>
              <Card className="p-5">
                <SectionTitle title="Currency and pending" subtitle="INR and USD are never added directly." icon={Landmark} />
                <div className="mt-4 space-y-2">
                  {analytics.currencyBreakdown.map((row) => (
                    <div key={row.currency} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-3">
                      <div><p className="text-[12.5px] font-semibold">{row.currency}</p><p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{row.count} verified record{row.count === 1 ? '' : 's'}</p></div>
                      <div className="text-right"><p className="tabular text-[12.5px] font-semibold">{formatMoney(row.originalTotal, row.currency, { compact: true })}</p><p className="tabular mt-0.5 text-[10.5px] text-[var(--muted)]">≈ {formatMoney(row.convertedTotal, base, { compact: true })} {base}</p></div>
                    </div>
                  ))}
                  {analytics.currencyBreakdown.length === 0 && <p className="text-[12px] text-[var(--muted)]">No verified income in this project yet.</p>}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 text-[11.5px]">
                  <div className="rounded-xl border border-zinc-300/20 bg-zinc-300/[0.05] p-3"><p className="text-[10px] uppercase tracking-wider text-zinc-300">Pending income</p><p className="tabular mt-1 font-semibold">{money(analytics.summary.pending)}</p><p className="mt-0.5 text-[10px] text-[var(--muted)]">Not in verified totals</p></div>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3"><p className="text-[10px] uppercase tracking-wider text-[var(--muted)]">Pending expenses</p><p className="tabular mt-1 font-semibold">{money(analytics.summary.pendingExpenses)}</p><p className="mt-0.5 text-[10px] text-[var(--muted)]">Not deducted yet</p></div>
                </div>
                <p className="mt-3 text-[10.5px] leading-relaxed text-[var(--muted)]">Converted values are estimates at the exchange rate stored with each record. Historical conversions do not change when rates move.</p>
              </Card>
            </div>

            <div className="flex justify-end">
              <Link to={`/app/analytics?projectId=${project.id}`}><Button variant="secondary" size="sm" icon={BarChart3}>Open full analytics for this project</Button></Link>
            </div>
          </div>
        ) : (
          <Alert tone="info" icon={Info} className="mt-4">Analytics for this project are private to its owner, collaborators and administrators.</Alert>
        )
      )}

      {/* ACTIVITY */}
      {tab === 'activity' && (
        <Card className="mt-4 overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h2 className="font-display text-[15px] font-semibold">Work activity</h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-2)]">{isAdmin ? 'Work entries from all members linked to this project.' : 'Your work entries linked to this project.'} {formatHours(activityHours)} logged across {activities.length} entr{activities.length === 1 ? 'y' : 'ies'}.</p>
            </div>
            <Link to="/app/activity"><Button variant="secondary" size="sm" icon={ActivityIcon}>Open My Activity</Button></Link>
          </div>
          {activitiesFetch.loading && !activitiesFetch.data ? (
            <div className="space-y-2 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
          ) : activities.length === 0 ? (
            <EmptyState icon={ActivityIcon} title="No activity linked to this project yet." description="Log work entries in My Activity and select this project so hours and outputs roll up here." action={<Link to="/app/activity"><Button variant="secondary" size="sm" icon={ActivityIcon}>Log activity</Button></Link>} />
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {activities.map((a) => (
                <li key={a.id} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="purple">{a.category}</Badge>
                      <StatusBadge status={a.status} className="!py-0 !text-[9.5px]" />
                      <span className="text-[11px] text-[var(--muted)]">{formatDateKey(a.activityDate)}{a.activityTime ? ` · ${a.activityTime}` : ''}</span>
                    </div>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text)]">{a.description}</p>
                    {(a.leads > 0 || a.contacts > 0 || a.sales > 0 || a.productsLaunched > 0) && (
                      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-[var(--text-2)]">
                        {a.leads > 0 && <span>{a.leads} lead{a.leads === 1 ? '' : 's'}</span>}
                        {a.contacts > 0 && <span>{a.contacts} contact{a.contacts === 1 ? '' : 's'}</span>}
                        {a.sales > 0 && <span>{a.sales} sale{a.sales === 1 ? '' : 's'}</span>}
                        {a.productsLaunched > 0 && <span>{a.productsLaunched} launch{a.productsLaunched === 1 ? '' : 'es'}</span>}
                      </p>
                    )}
                  </div>
                  <span className="tabular shrink-0 rounded-lg border border-[var(--border)] bg-[var(--card-2)]/40 px-2.5 py-1 text-[11.5px] font-semibold text-[var(--text)]">{formatMinutes(a.durationMinutes)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {/* Modals */}
      <ProjectFormModal open={editOpen} initial={project} onClose={() => setEditOpen(false)} onSaved={() => { reloadAll(); }} />
      <TransactionFormModal
        open={txModal !== null}
        initialType={txModal || 'income'}
        defaultProjectId={project.id}
        onClose={() => setTxModal(null)}
        onSaved={() => { reloadAll(); }}
      />
      <TaskFormModal
        open={taskModalOpen}
        initial={editingTask}
        defaultProjectId={project.id}
        projects={[project]}
        onClose={() => { setTaskModalOpen(false); setEditingTask(null); }}
        onSaved={(_task, newlyEarned) => { celebrateIfNeeded(newlyEarned); detailFetch.reload(); }}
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
        open={projectAction !== null}
        title={projectAction === 'archive' ? 'Archive this project?' : 'Delete this project?'}
        message={
          projectAction === 'archive' ? (
            <>“<strong className="text-[var(--text)]">{project.name}</strong>” will be archived and become read-only for new linked records. Existing verified history stays intact. Archived projects cannot be restored from the interface.</>
          ) : (
            <>Delete “<strong className="text-[var(--text)]">{project.name}</strong>” permanently? If any transaction, task, activity or goal is linked, the server refuses and asks you to archive instead.</>
          )
        }
        confirmLabel={projectAction === 'archive' ? 'Archive project' : 'Delete permanently'}
        danger={projectAction === 'delete'}
        loading={projectActionBusy}
        onConfirm={() => void runProjectAction()}
        onCancel={() => { if (!projectActionBusy) { setProjectAction(null); setProjectActionError(null); } }}
      >
        {projectActionError && <Alert tone="danger" icon={AlertTriangle} className="mt-3">{projectActionError}</Alert>}
      </ConfirmDialog>
    </div>
  );
}
