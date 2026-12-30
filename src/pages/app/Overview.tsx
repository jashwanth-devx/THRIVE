import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Activity,
  BarChart3,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  Plus,
  Receipt,
  ShieldCheck,
  Target,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { api, errorMessage } from '../../lib/api';
import { addDays, cn, daysUntil, formatDateKey, formatHours, formatMoney, formatPreferredMoney, greeting, timeAgo } from '../../lib/format';
import { achievementIcon } from '../../lib/achievementIcons';
import { celebrate } from '../../components/CelebrationHost';
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Page, Progress, SectionTitle, Skeleton, StatCard } from '../../components/ui';
import { PerformanceChart } from '../../components/charts';
import { TransactionFormModal } from '../../components/TransactionFormModal';
import type { Achievement, CommunityEvent, DashboardPayload, Project, TaskItem } from '../../shared/types';

interface CommunityResponse {
  events: CommunityEvent[];
}

export function OverviewPage() {
  const { user, fx } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const dashboard = useFetch<DashboardPayload>('/api/dashboard?range=week');
  const projectsFetch = useFetch<{ projects: Project[] }>('/api/projects?scope=mine');
  const communityFetch = useFetch<CommunityResponse>('/api/community?limit=5');
  const [modal, setModal] = useState<'income' | 'expense' | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const data = dashboard.data;
  const analytics = data?.analytics;
  const base = analytics?.baseCurrency || 'INR';
  const isAdmin = user?.role === 'owner' || user?.role === 'admin';

  const todayLabel = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  const completeTask = async (task: TaskItem) => {
    setCompleting(task.id);
    try {
      const response = await api<{ task: TaskItem; newlyEarned?: Achievement[] }>(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: {
          title: task.title,
          description: task.description || undefined,
          dueDate: task.dueDate || undefined,
          priority: task.priority,
          projectId: task.projectId || undefined,
          status: 'Completed',
          estimatedMinutes: task.estimatedMinutes,
          actualMinutes: task.actualMinutes,
          privateNotes: task.privateNotes || undefined,
        },
      });
      toast.success('Task completed', `“${task.title}” is done.`);
      if (response.newlyEarned && response.newlyEarned.length > 0) {
        celebrate();
        toast.success('Achievement unlocked', response.newlyEarned.map((a) => a.title).join(', '));
      }
      dashboard.reload();
    } catch (error) {
      toast.error('Could not complete task', errorMessage(error));
    } finally {
      setCompleting(null);
    }
  };

  if (dashboard.loading && !data) {
    return (
      <Page>
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mt-3 h-4 w-80" />
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3"><Skeleton className="h-80 rounded-2xl lg:col-span-2" /><Skeleton className="h-80 rounded-2xl" /></div>
      </Page>
    );
  }

  if (dashboard.error || !data || !analytics) {
    return (
      <Page>
        <ErrorState message={dashboard.error || 'Dashboard data is unavailable.'} onRetry={dashboard.reload} />
      </Page>
    );
  }

  const summary = analytics.summary;
  const topProjects = (projectsFetch.data?.projects || []).slice(0, 3);
  const events = communityFetch.data?.events || data.community;
  const weeklyGoal = data.weeklyGoals[0];
  const milestone = data.nextMilestone;
  const daysLeft = milestone ? daysUntil(milestone.deadline) : null;

  const money = (value: number, compact = true) => formatPreferredMoney(value, user, fx, { compact }).text;

  return (
    <Page>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--violet)]">
            <CalendarDays size={13} /> {todayLabel}
          </p>
          <h1 className="mt-2 font-display text-[28px] font-bold leading-tight sm:text-[34px]">
            {greeting()}, {user?.displayName.split(' ')[0]}.
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-2)]">
            Here is where your build stands this week. Verified numbers only — pending money is shown separately.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={Receipt} onClick={() => setModal('expense')}>Add expense</Button>
          <Button variant="primary" icon={Plus} onClick={() => setModal('income')}>Add income</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Verified profit · this week" value={money(summary.verifiedProfit)} icon={TrendingUp} tone="green" sub={`Revenue ${money(summary.verifiedRevenue)} − expenses ${money(summary.verifiedExpenses)}`} onClick={() => navigate('/app/dashboard')} />
        <StatCard label="Verified revenue · this week" value={money(summary.verifiedRevenue)} icon={Wallet} tone="purple" sub="Approved income minus reversals" onClick={() => navigate('/app/analytics')} />
        <StatCard label="Pending earnings" value={money(summary.pending)} icon={Clock} tone="amber" sub="Waiting for review. Not in verified totals." onClick={() => navigate('/app/transactions?status=Pending,Under%20Review')} />
        <StatCard label="Hours worked · this week" value={formatHours(summary.workHours)} icon={Activity} tone="blue" sub={`${summary.completedTasks} task${summary.completedTasks === 1 ? '' : 's'} completed`} onClick={() => navigate('/app/activity')} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="min-w-0 p-5 lg:col-span-2">
          <SectionTitle
            title="This week's verified performance"
            subtitle="Only approved income, approved expenses and their reversals appear here."
            action={<Link to="/app/dashboard" className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--violet)] hover:underline">Open dashboard <ArrowUpRight size={13} /></Link>}
          />
          <div className="mt-4">
            <PerformanceChart data={analytics.series} baseCurrency={base} height={250} emptyLabel="No verified activity this week yet." />
          </div>
          {user?.displayCurrency !== 'original' && user?.displayCurrency !== base && (
            <p className="mt-2 text-[10.5px] text-[var(--muted)]">Figures shown in {base} reporting currency ({fx?.baseCurrency || base}).</p>
          )}
        </Card>

        <Card className="flex flex-col p-5">
          <SectionTitle
            title="Today's focus"
            subtitle={`${data.todayTasks.length} open task${data.todayTasks.length === 1 ? '' : 's'} due today or overdue.`}
            icon={CheckCircle2}
            action={<Link to="/app/goals?tab=tasks" className="text-[12px] font-medium text-[var(--violet)] hover:underline">All tasks</Link>}
          />
          {data.todayTasks.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="Nothing due today." description="Your open tasks with a future due date are waiting in Goals & Challenges." action={<Link to="/app/goals?tab=tasks"><Button variant="secondary" size="sm">Open tasks</Button></Link>} className="flex-1" />
          ) : (
            <ul className="mt-3 flex-1 space-y-2">
              {data.todayTasks.slice(0, 5).map((task) => {
                const overdue = !!task.dueDate && task.dueDate < todayKeyClient();
                return (
                  <li key={task.id} className="flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-2.5">
                    <button
                      type="button"
                      onClick={() => void completeTask(task)}
                      disabled={completing === task.id}
                      className="mt-0.5 shrink-0 text-[var(--muted)] transition hover:text-zinc-300 disabled:opacity-50"
                      aria-label={`Mark “${task.title}” complete`}
                    >
                      {completing === task.id ? <span className="block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Circle size={16} />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => navigate(`/app/goals?tab=tasks&task=${task.id}`)} className="block w-full truncate text-left text-[12.5px] font-medium text-[var(--text)] hover:text-[var(--violet)]">
                        {task.title}
                      </button>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10.5px] text-[var(--muted)]">
                        <span className={overdue ? 'font-medium text-zinc-400' : ''}>{overdue ? 'Overdue' : 'Due today'} · {task.dueDate ? formatDateKey(task.dueDate, { year: false }) : ''}</span>
                        {task.projectName && <span>· {task.projectName}</span>}
                        <Badge tone={task.priority === 'Urgent' || task.priority === 'High' ? 'red' : 'neutral'} className="!py-0 !text-[9.5px]">{task.priority}</Badge>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="min-w-0 p-5">
          <SectionTitle title="Weekly goal" subtitle={weeklyGoal ? weeklyGoal.title : 'No weekly goal set'} icon={Target} action={<Link to="/app/goals" className="text-[12px] font-medium text-[var(--violet)] hover:underline">Goals</Link>} />
          {weeklyGoal ? (
            <div className="mt-4">
              <div className="flex items-end justify-between gap-2">
                <p className="tabular font-display text-[28px] font-bold leading-none">{weeklyGoal.currentValue}<span className="text-[15px] font-medium text-[var(--muted)]"> / {weeklyGoal.targetValue} {weeklyGoal.unit}</span></p>
                <span className="tabular text-[12px] font-semibold text-[var(--violet)]">{Math.min(100, Math.round((weeklyGoal.currentValue / weeklyGoal.targetValue) * 100))}%</span>
              </div>
              <Progress value={(weeklyGoal.currentValue / weeklyGoal.targetValue) * 100} className="mt-3" height={8} />
              <p className="mt-2 text-[11.5px] text-[var(--muted)]">{weeklyGoal.deadline ? `Due ${formatDateKey(weeklyGoal.deadline)}${daysLeft !== null && weeklyGoal.id === milestone?.id ? '' : ''}` : `${weeklyGoal.goalType} goal`}</p>
              {weeklyGoal.projectName && <p className="mt-1 text-[11.5px] text-[var(--text-2)]">Linked to {weeklyGoal.projectName}</p>}
            </div>
          ) : (
            <p className="mt-4 text-[12.5px] leading-relaxed text-[var(--text-2)]">Set a weekly target to keep your sprint visible on the overview.</p>
          )}
          <div className="mt-4 border-t border-[var(--border)] pt-3">
            {milestone ? (
              <div className="flex items-start gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-zinc-300/10 text-zinc-300"><Clock size={15} /></span>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Next milestone countdown</p>
                  <p className="mt-0.5 truncate text-[12.5px] font-medium text-[var(--text)]">{milestone.title}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-2)]">
                    {daysLeft === null ? 'No deadline' : daysLeft < 0 ? `${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} past deadline` : daysLeft === 0 ? 'Due today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`} · {milestone.deadline ? formatDateKey(milestone.deadline) : ''}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-[11.5px] text-[var(--muted)]">No upcoming deadline. Add a deadline to a goal to see a countdown here.</p>
            )}
          </div>
        </Card>

        <Card className="min-w-0 p-5">
          <SectionTitle title="Pending attention" subtitle={isAdmin ? 'Review queue and your own submissions.' : 'Submissions waiting for a reviewer.'} icon={ShieldCheck} />
          <div className="mt-4 space-y-2.5">
            {isAdmin && (
              <Link to="/app/admin?tab=review" className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3.5 py-3 transition hover:border-[var(--purple)]/40">
                <span>
                  <span className="block text-[12.5px] font-medium text-[var(--text)]">Proof reviews waiting</span>
                  <span className="mt-0.5 block text-[11px] text-[var(--muted)]">Include income and expense submissions from other members.</span>
                </span>
                <Badge tone={data.pendingReviewCount > 0 ? 'amber' : 'green'}>{data.pendingReviewCount}</Badge>
              </Link>
            )}
            <Link to="/app/transactions?status=Pending,Under%20Review" className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3.5 py-3 transition hover:border-[var(--purple)]/40">
              <span>
                <span className="block text-[12.5px] font-medium text-[var(--text)]">Your open submissions</span>
                <span className="mt-0.5 block text-[11px] text-[var(--muted)]">Pending, under review or disputed.</span>
              </span>
              <Badge tone={data.myPendingCount > 0 ? 'amber' : 'neutral'}>{data.myPendingCount}</Badge>
            </Link>
          </div>
          {data.recentAchievements.length > 0 && (
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Recent achievements</p>
              <div className="flex flex-wrap gap-2">
                {data.recentAchievements.slice(0, 3).map((a) => {
                  const Icon = achievementIcon(a.icon);
                  return (
                    <Link key={a.code} to="/app/achievements" className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300/20 bg-zinc-300/[0.07] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-300/15">
                      <Icon size={12} /> {a.title}
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        <Card className="min-w-0 p-5">
          <SectionTitle title="Your businesses" subtitle="Verified performance by project." icon={Briefcase} action={<Link to="/app/projects" className="text-[12px] font-medium text-[var(--violet)] hover:underline">All projects</Link>} />
          {projectsFetch.loading && !projectsFetch.data ? (
            <div className="mt-4 space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
          ) : topProjects.length === 0 ? (
            <EmptyState icon={Briefcase} title="No businesses or projects yet." description="Create one to connect income and expenses to real work." action={<Link to="/app/projects"><Button variant="secondary" size="sm">Create project</Button></Link>} />
          ) : (
            <ul className="mt-3 space-y-2">
              {topProjects.map((p) => (
                <li key={p.id}>
                  <Link to={`/app/projects/${p.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 transition hover:border-[var(--purple)]/40">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--text)]"><span className="truncate">{p.name}</span><Badge tone={p.status === 'Active' ? 'green' : 'neutral'} className="!py-0 !text-[9.5px]">{p.status}</Badge></p>
                      <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{p.kind} · revenue {formatMoney(p.revenue || 0, base, { compact: true })}</p>
                    </div>
                    <span className={cn('tabular shrink-0 text-[12px] font-semibold', (p.profit || 0) >= 0 ? 'text-zinc-300' : 'text-zinc-400')}>{formatMoney(p.profit || 0, base, { compact: true })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.05fr_0.95fr]">
        <Card className="min-w-0 p-5">
          <SectionTitle title="Recent transactions" subtitle="Latest submissions across your workspace." icon={Wallet} action={<Link to="/app/transactions" className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--violet)] hover:underline">View all <ArrowRight size={12} /></Link>} />
          {data.recentTransactions.length === 0 ? (
            <EmptyState icon={Receipt} title="No transactions yet." description="Add your first income or expense to start your verified record." action={<Button size="sm" onClick={() => setModal('income')}>Add income</Button>} />
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {data.recentTransactions.map((tx) => (
                <li key={tx.id}>
                  <Link to={`/app/transactions/${tx.id}`} className="flex items-center gap-3 py-2.5 transition hover:opacity-80">
                    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', tx.type === 'income' ? 'bg-zinc-300/10 text-zinc-300' : 'bg-zinc-300/10 text-zinc-300')}>
                      {tx.type === 'income' ? <TrendingUp size={14} /> : <Receipt size={14} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-[var(--text)]">{tx.description}</span>
                      <span className="mt-0.5 block truncate text-[10.5px] text-[var(--muted)]">{tx.ref} · {formatDateKey(tx.originalDate)}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={cn('tabular block text-[12.5px] font-semibold', tx.type === 'income' ? 'text-zinc-300' : 'text-[var(--text)]')}>{tx.type === 'income' ? '+' : '−'}{formatMoney(tx.amount, tx.currency)}</span>
                      <span className="mt-1 block"><Badge tone={tx.status === 'Verified' ? 'green' : tx.status === 'Rejected' || tx.status === 'Disputed' ? 'red' : 'amber'} className="!py-0 !text-[9.5px]">{tx.status}</Badge></span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="min-w-0 p-5">
          <SectionTitle title="Latest from the community" subtitle="Approved events. Private notes and proof never appear here." icon={Users} action={<Link to="/app/community" className="text-[12px] font-medium text-[var(--violet)] hover:underline">Open feed</Link>} />
          {events.length === 0 ? (
            <EmptyState icon={Users} title="No community activity yet." description="Verified milestones and approved member events will show up here." />
          ) : (
            <ul className="mt-3 space-y-3">
              {events.slice(0, 5).map((event) => (
                <li key={event.id} className="flex items-start gap-3">
                  {event.memberName ? <Avatar name={event.memberName} color={event.avatarColor} size="sm" /> : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-300/10 text-zinc-300"><Trophy size={14} /></span>}
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-medium leading-snug text-[var(--text)]">{event.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">{event.body}</p>
                  </div>
                  <span className="shrink-0 text-[10.5px] text-[var(--muted)]">{timeAgo(event.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-[var(--border)] bg-[var(--card)]/45 px-4 py-3 text-[11.5px] text-[var(--muted)]">
        <span className="inline-flex items-center gap-1.5"><Flame size={13} className="text-zinc-300" /> Current streak: <span className="font-semibold text-[var(--text)]">{user?.streakCurrent || 0} days</span></span>
        <span className="inline-flex items-center gap-1.5"><Trophy size={13} className="text-zinc-300" /> All-time verified profit rank: <span className="font-semibold text-[var(--text)]">{data.leaderboard.rank ? `#${data.leaderboard.rank} of ${data.leaderboard.total}` : '—'}</span></span>
        <Link to="/app/analytics" className="inline-flex items-center gap-1 font-medium text-[var(--violet)] hover:underline"><BarChart3 size={13} /> Full analytics</Link>
      </div>

      <TransactionFormModal open={modal !== null} initialType={modal || 'income'} onClose={() => setModal(null)} onSaved={() => { dashboard.reload(); projectsFetch.reload(); }} />
    </Page>
  );
}

function todayKeyClient(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
