import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Globe,
  LayoutDashboard,
  Medal,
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
import {
  addDays,
  cn,
  daysUntil,
  formatDateKey,
  formatHours,
  formatMoney,
  formatPreferredMoney,
  timeAgo,
  todayKey,
} from '../../lib/format';
import { achievementIcon } from '../../lib/achievementIcons';
import { celebrate } from '../../components/CelebrationHost';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Page,
  Progress,
  SectionTitle,
  Select,
  Skeleton,
  StatCard,
} from '../../components/ui';
import {
  ActivityChart,
  BreakdownDonut,
  PerformanceChart,
  ProjectBars,
} from '../../components/charts';
import { TransactionFormModal } from '../../components/TransactionFormModal';
import type { Achievement, DashboardPayload, TaskItem } from '../../shared/types';

const RANGE_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: '3m', label: 'Last 3 months' },
  { key: 'year', label: 'This year' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom' },
];

interface AnalyticsResponse extends Omit<DashboardPayload, 'analytics'> {
  // not used directly; analytics page has its own type
}

export function DashboardPage() {
  const { user, fx } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [range, setRange] = useState('month');
  const [from, setFrom] = useState(addDays(todayKey(), -30));
  const [to, setTo] = useState(todayKey());
  const [appliedCustom, setAppliedCustom] = useState({ from: addDays(todayKey(), -30), to: todayKey() });
  const [chartTab, setChartTab] = useState<'trend' | 'monthly'>('trend');
  const [modal, setModal] = useState<'income' | 'expense' | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const query = useMemo(() => {
    const params = new URLSearchParams({ range });
    if (range === 'custom') {
      params.set('from', appliedCustom.from);
      params.set('to', appliedCustom.to);
    }
    return params.toString();
  }, [range, appliedCustom]);

  const { data, loading, error, reload } = useFetch<DashboardPayload>(`/api/dashboard?${query}`);
  const analytics = data?.analytics;
  const base = analytics?.baseCurrency || 'INR';
  const isAdmin = user?.role === 'owner' || user?.role === 'admin';
  const [customError, setCustomError] = useState<string | null>(null);

  const money = (value: number | null | undefined, compact = true) => formatPreferredMoney(value, user, fx, { compact }).text;
  const convertedNote = user?.displayCurrency === 'USD' && base !== 'USD';

  const applyCustom = () => {
    setCustomError(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      setCustomError('Choose both dates.');
      return;
    }
    if (from > to) {
      setCustomError('The start date must be before the end date.');
      return;
    }
    if (to > todayKey()) {
      setCustomError('The end date cannot be in the future.');
      return;
    }
    setAppliedCustom({ from, to });
  };

  const changeRange = (next: string) => {
    setRange(next);
    setCustomError(null);
  };

  const completeTask = async (task: TaskItem) => {
    setCompleting(task.id);
    try {
      const response = await api<{ newlyEarned?: Achievement[] }>(`/api/tasks/${task.id}`, {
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
      reload();
    } catch (err) {
      toast.error('Could not complete task', errorMessage(err));
    } finally {
      setCompleting(null);
    }
  };

  return (
    <Page>
      <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--violet)]"><LayoutDashboard size={13} /> Dashboard</p>
          <h1 className="mt-2 font-display text-[28px] font-bold leading-tight sm:text-[34px]">Your numbers, without the noise.</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-2)]">
            Claimed, pending, verified and rejected money are always shown separately. Only Verified records count toward profit and the leaderboard.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={Receipt} onClick={() => setModal('expense')}>Add expense</Button>
          <Button variant="primary" icon={Plus} onClick={() => setModal('income')}>Add income</Button>
        </div>
      </div>

      {/* Date filters */}
      <Card className="mb-4 p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => changeRange(option.key)}
                className={cn(
                  'shrink-0 rounded-xl px-3 py-1.5 text-[12px] font-medium transition',
                  range === option.key
                    ? 'bg-gradient-to-r from-white to-white text-black shadow-[0_8px_20px_-12px_rgba(255,255,255,0.9)]'
                    : 'border border-[var(--border)] bg-[var(--card-2)]/40 text-[var(--text-2)] hover:border-[var(--purple)]/40 hover:text-[var(--text)]'
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--muted)]">
            <CalendarDays size={13} className="text-[var(--violet)]" />
            {analytics ? (
              <span>{analytics.range.label}: <span className="font-medium text-[var(--text-2)]">{formatDateKey(analytics.range.from)} – {formatDateKey(analytics.range.to)}</span></span>
            ) : (
              <Skeleton className="h-3 w-40" />
            )}
          </div>
        </div>
        {range === 'custom' && (
          <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border)] pt-3 sm:flex-row sm:items-end">
            <label className="text-[11.5px] text-[var(--text-2)]">
              <span className="mb-1 block">From</span>
              <Input type="date" value={from} max={to || todayKey()} onChange={(e) => setFrom(e.target.value)} className="h-9 w-full py-1.5 sm:w-[160px]" />
            </label>
            <label className="text-[11.5px] text-[var(--text-2)]">
              <span className="mb-1 block">To</span>
              <Input type="date" value={to} max={todayKey()} onChange={(e) => setTo(e.target.value)} className="h-9 w-full py-1.5 sm:w-[160px]" />
            </label>
            <Button variant="secondary" size="sm" className="h-9" onClick={applyCustom}>Apply range</Button>
            {customError && <span className="text-[11.5px] text-zinc-400 sm:ml-2">{customError}</span>}
          </div>
        )}
      </Card>

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="card p-4"><Skeleton className="h-8 w-8 rounded-xl" /><Skeleton className="mt-4 h-3 w-20" /><Skeleton className="mt-2 h-7 w-28" /><Skeleton className="mt-3 h-2.5 w-24" /></div>
            ))}
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3"><Skeleton className="h-96 rounded-2xl lg:col-span-2" /><Skeleton className="h-96 rounded-2xl" /></div>
        </>
      ) : data && analytics ? (
        <>
          {/* 10 overview cards */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <StatCard label="Verified revenue" value={money(analytics.summary.verifiedRevenue)} icon={TrendingUp} tone="purple" sub="Approved income − reversals" />
            <StatCard label="Verified expenses" value={money(analytics.summary.verifiedExpenses)} icon={Wallet} tone="amber" sub="Approved business costs" />
            <StatCard label="Verified profit" value={money(analytics.summary.verifiedProfit)} icon={TrendingUp} tone="green" sub={`Margin ${analytics.summary.verifiedRevenue > 0 ? ((analytics.summary.verifiedProfit / analytics.summary.verifiedRevenue) * 100).toFixed(1) : '0.0'}%`} />
            <StatCard label="Pending earnings" value={money(analytics.summary.pending)} icon={Clock} tone="amber" sub={`Claimed total: ${money(analytics.summary.claimed)}`} title="Pending = Pending + Under Review income. Claimed includes drafts and rejected/disputed claims too." />
            <StatCard label="Rejected earnings" value={money(analytics.summary.rejected)} icon={Receipt} tone="red" sub="Rejected or disputed claims" />
            <StatCard label="Active businesses" value={analytics.summary.activeBusinesses} icon={Building2} tone="blue" sub="Status Active · kind Business" />
            <StatCard label="Active projects" value={analytics.summary.activeProjects} icon={Briefcase} tone="purple" sub="Status Active · kind Project" />
            <StatCard label="Work hours" value={formatHours(analytics.summary.workHours)} icon={Activity} tone="blue" sub={`${analytics.summary.activeDays} active day${analytics.summary.activeDays === 1 ? '' : 's'}`} />
            <StatCard label="Completed tasks" value={analytics.summary.completedTasks} icon={CheckCircle2} tone="green" sub="Completed in selected range" />
            <StatCard label="Leaderboard position" value={data.leaderboard.rank ? `#${data.leaderboard.rank}` : '—'} icon={Trophy} tone="amber" sub={`of ${data.leaderboard.total} · all-time verified profit`} onClick={() => navigate('/app/leaderboard')} />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--muted)]">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-zinc-300" /> Verified revenue − verified expenses = verified profit</span>
            <span>Claimed total: {money(analytics.summary.claimed)} (draft {money(analytics.summary.draft)} + pending {money(analytics.summary.pending)} + rejected {money(analytics.summary.rejected)})</span>
            <span>Pending expenses: {money(analytics.summary.pendingExpenses)} (not in profit)</span>
            {convertedNote && <span>≈ Converted display estimate from {base} reporting currency.</span>}
          </div>

          {/* Charts row 1 */}
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="min-w-0 p-5 lg:col-span-2">
              <SectionTitle
                title={chartTab === 'trend' ? 'Verified performance over time' : 'Monthly performance'}
                subtitle="Only Verified income, expenses and reversals. Pending and rejected records are excluded."
                action={
                  <div className="flex rounded-full border border-[var(--border)] bg-[var(--card-2)]/40 p-0.5">
                    {(['trend', 'monthly'] as const).map((tab) => (
                      <button key={tab} type="button" onClick={() => setChartTab(tab)} className={cn('rounded-md px-2.5 py-1 text-[11px] font-medium transition', chartTab === tab ? 'bg-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]')}>
                        {tab === 'trend' ? 'Summary' : 'Monthly'}
                      </button>
                    ))}
                  </div>
                }
              />
              <div className="mt-4">
                {chartTab === 'trend' ? (
                  <PerformanceChart data={analytics.series} baseCurrency={base} height={290} />
                ) : (
                  <PerformanceChart data={analytics.monthly} baseCurrency={base} variant="bars" height={290} />
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-2)]">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#a1a1aa]" /> Verified revenue</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-zinc-300" /> Verified expenses</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-zinc-300" /> Verified profit</span>
                <span className="ml-auto text-[10.5px] text-[var(--muted)]">Chart uses received/spent date. Leaderboard uses approval time.</span>
              </div>
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Income source breakdown" subtitle="Verified revenue in reporting currency, by source." icon={Globe} />
              <div className="mt-3">
                <BreakdownDonut data={analytics.sourceBreakdown} currency={base} totalLabel="Verified revenue" height={215} />
              </div>
            </Card>
          </div>

          {/* Charts row 2 */}
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card className="min-w-0 p-5">
              <SectionTitle title="Daily activity" subtitle="Hours logged from My Activity. Short ranges show days; long ranges group by month." icon={Activity} />
              <div className="mt-4">
                <ActivityChart data={analytics.dailyActivity} height={235} />
              </div>
            </Card>
            <Card className="min-w-0 p-5">
              <SectionTitle title="Project performance" subtitle="Verified revenue against verified profit for your projects." icon={Briefcase} action={<Link to="/app/projects" className="text-[12px] font-medium text-[var(--violet)] hover:underline">Projects</Link>} />
              <div className="mt-4">
                <ProjectBars data={analytics.projectPerformance} currency={base} height={235} />
              </div>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="min-w-0 p-5">
              <SectionTitle title="INR vs USD" subtitle="Original currency totals never get added directly." icon={Globe} />
              <div className="mt-4 space-y-2.5">
                {analytics.currencyBreakdown.map((row) => {
                  const totalConverted = analytics.currencyBreakdown.reduce((sum, c) => sum + Math.max(0, c.convertedTotal), 0);
                  const share = totalConverted > 0 ? Math.max(0, row.convertedTotal) / totalConverted * 100 : 0;
                  return (
                    <div key={row.currency} className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <span className={cn('flex h-8 w-8 items-center justify-center rounded-xl text-[12px] font-bold', row.currency === 'INR' ? 'bg-zinc-300/10 text-zinc-300' : 'bg-zinc-300/10 text-zinc-300')}>{row.currency === 'INR' ? '₹' : '$'}</span>
                          <div>
                            <p className="text-[12.5px] font-semibold text-[var(--text)]">{row.currency}</p>
                            <p className="text-[10.5px] text-[var(--muted)]">{row.count} verified {row.count === 1 ? 'record' : 'records'}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="tabular text-[13px] font-semibold text-[var(--text)]">{formatMoney(row.originalTotal, row.currency, { compact: true })}</p>
                          <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">≈ {formatMoney(row.convertedTotal, base, { compact: true })} {base}</p>
                        </div>
                      </div>
                      <Progress value={share} className="mt-3" color={row.currency === 'INR' ? '#a1a1aa' : '#e4e4e7'} height={5} />
                    </div>
                  );
                })}
                <p className="text-[10.5px] leading-relaxed text-[var(--muted)]">Converted amounts are estimates using the exchange rate stored with each record. Pending and rejected income is excluded.</p>
              </div>
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Business performance" subtitle="Verified revenue, expenses and profit by project." icon={Building2} />
              {analytics.projectPerformance.length === 0 ? (
                <EmptyState icon={Briefcase} title="No project performance yet." description="Link income and expenses to a business or project to compare them here." action={<Link to="/app/projects"><Button variant="secondary" size="sm">Open projects</Button></Link>} />
              ) : (
                <ul className="mt-3 space-y-2">
                  {analytics.projectPerformance.slice(0, 5).map((p) => (
                    <li key={p.projectId}>
                      <Link to={`/app/projects/${p.projectId}`} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 transition hover:border-[var(--purple)]/40">
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-medium text-[var(--text)]">{p.name}</p>
                          <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">Revenue {formatMoney(p.revenue, base, { compact: true })} · Expenses {formatMoney(p.expenses, base, { compact: true })}</p>
                        </div>
                        <span className={cn('tabular shrink-0 text-[12px] font-semibold', p.profit >= 0 ? 'text-zinc-300' : 'text-zinc-400')}>{formatMoney(p.profit, base, { compact: true })}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Current ranking" subtitle="All-time verified profit leaderboard." icon={Trophy} action={<Link to="/app/leaderboard" className="text-[12px] font-medium text-[var(--violet)] hover:underline">View board</Link>} />
              <div className="mt-4 flex items-center gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/40 p-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-zinc-300/10 font-display text-[22px] font-extrabold text-zinc-300">
                  {data.leaderboard.rank ? `#${data.leaderboard.rank}` : '—'}
                </span>
                <div>
                  <p className="font-display text-[16px] font-semibold">{data.leaderboard.rank === 1 ? 'You are on top.' : data.leaderboard.rank ? `You are #${data.leaderboard.rank} of ${data.leaderboard.total}.` : 'Not ranked yet.'}</p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-2)]">Keep submitting proof-backed work. Weekly competition resets Monday 00:00 IST; all-time history stays.</p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Link to="/app/leaderboard?period=weekly" className="rounded-xl border border-[var(--border)] px-3 py-2 text-center text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">Weekly board</Link>
                <Link to="/app/leaderboard?period=all_time" className="rounded-xl border border-[var(--border)] px-3 py-2 text-center text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">All-time board</Link>
              </div>
            </Card>
          </div>

          {/* Widgets */}
          <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <Card className="min-w-0 p-5">
              <SectionTitle title="Today's tasks" subtitle="Due today or overdue. Complete them without leaving the dashboard." icon={CheckCircle2} action={<Link to="/app/goals?tab=tasks" className="text-[12px] font-medium text-[var(--violet)] hover:underline">All tasks</Link>} />
              {data.todayTasks.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="No tasks due today." description="Enjoy the clear runway, or add your next task." action={<Link to="/app/goals?tab=tasks"><Button size="sm" variant="secondary">Add a task</Button></Link>} />
              ) : (
                <ul className="mt-3 space-y-2">
                  {data.todayTasks.slice(0, 5).map((task) => (
                    <li key={task.id} className="flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-2.5">
                      <button type="button" onClick={() => void completeTask(task)} disabled={completing === task.id} className="mt-0.5 shrink-0 text-[var(--muted)] transition hover:text-zinc-300 disabled:opacity-50" aria-label={`Complete ${task.title}`}>
                        {completing === task.id ? <span className="block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Circle size={16} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <button type="button" onClick={() => navigate(`/app/goals?tab=tasks&task=${task.id}`)} className="block w-full truncate text-left text-[12.5px] font-medium text-[var(--text)] hover:text-[var(--violet)]">{task.title}</button>
                        <p className="mt-0.5 truncate text-[10.5px] text-[var(--muted)]">{task.dueDate && task.dueDate < todayKey() ? 'Overdue' : 'Due today'} · {task.projectName || 'No project'} · {task.priority}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Weekly goals" subtitle="Progress on your active weekly targets." icon={Target} action={<Link to="/app/goals" className="text-[12px] font-medium text-[var(--violet)] hover:underline">Goals</Link>} />
              {data.weeklyGoals.length === 0 ? (
                <EmptyState icon={Target} title="No weekly goals set." description="Create a weekly goal so your sprint has a visible target." action={<Link to="/app/goals"><Button size="sm" variant="secondary">Create a goal</Button></Link>} />
              ) : (
                <ul className="mt-3 space-y-4">
                  {data.weeklyGoals.map((goal) => {
                    const pct = Math.min(100, Math.round((goal.currentValue / goal.targetValue) * 100));
                    return (
                      <li key={goal.id}>
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-[12.5px] font-medium text-[var(--text)]">{goal.title}</p>
                          <span className="tabular shrink-0 text-[11.5px] font-semibold text-[var(--violet)]">{pct}%</span>
                        </div>
                        <Progress value={pct} className="mt-2" />
                        <p className="tabular mt-1.5 text-[10.5px] text-[var(--muted)]">{goal.currentValue} / {goal.targetValue} {goal.unit}{goal.deadline ? ` · due ${formatDateKey(goal.deadline, { year: false })}` : ''}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
              {data.nextMilestone && (
                <div className="mt-4 flex items-start gap-2.5 border-t border-[var(--border)] pt-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-zinc-300/10 text-zinc-300"><Clock size={15} /></span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Next milestone</p>
                    <p className="mt-0.5 truncate text-[12.5px] font-medium text-[var(--text)]">{data.nextMilestone.title}</p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-2)]">
                      {(() => { const d = daysUntil(data.nextMilestone?.deadline); return d === null ? '' : d === 0 ? 'Due today' : d > 0 ? `${d} day${d === 1 ? '' : 's'} left` : `${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} overdue`; })()}
                      {data.nextMilestone.deadline ? ` · ${formatDateKey(data.nextMilestone.deadline)}` : ''}
                    </p>
                  </div>
                </div>
              )}
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Recent transactions" subtitle="Your latest income and expense records." icon={Wallet} action={<Link to="/app/transactions" className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--violet)] hover:underline">View all <ArrowRight size={12} /></Link>} />
              {data.recentTransactions.length === 0 ? (
                <EmptyState icon={Receipt} title="No transactions yet." description="Add income with proof, or record a business expense." action={<Button size="sm" onClick={() => setModal('income')}>Add income</Button>} />
              ) : (
                <ul className="mt-3 divide-y divide-[var(--border)]">
                  {data.recentTransactions.map((tx) => (
                    <li key={tx.id}>
                      <Link to={`/app/transactions/${tx.id}`} className="flex items-center justify-between gap-3 py-2.5 transition hover:opacity-80">
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-medium text-[var(--text)]">{tx.description}</p>
                          <p className="mt-0.5 truncate text-[10.5px] text-[var(--muted)]">{tx.ref} · {formatDateKey(tx.originalDate)}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className={cn('tabular text-[12.5px] font-semibold', tx.type === 'income' ? 'text-zinc-300' : 'text-[var(--text)]')}>{tx.type === 'income' ? '+' : '−'}{formatMoney(tx.amount, tx.currency)}</p>
                          <Badge tone={tx.status === 'Verified' ? 'green' : tx.status === 'Rejected' || tx.status === 'Disputed' ? 'red' : 'amber'} className="mt-1 !py-0 !text-[9.5px]">{tx.status}</Badge>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="min-w-0 p-5">
              <SectionTitle title="Pending proof reviews" subtitle={isAdmin ? 'Submissions from other members that need a decision.' : 'Admins review each submission. You cannot approve your own.'} icon={ShieldCheck} />
              <div className="mt-4 flex items-center justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/40 px-4 py-3.5">
                <div>
                  <p className="font-display text-[26px] font-bold leading-none">{isAdmin ? data.pendingReviewCount : data.myPendingCount}</p>
                  <p className="mt-1 text-[11.5px] text-[var(--muted)]">{isAdmin ? 'waiting for review by you or another admin' : 'of your submissions waiting for review'}</p>
                </div>
                <Link to={isAdmin ? '/app/admin?tab=review' : '/app/transactions?status=Pending,Under%20Review'}>
                  <Button variant="secondary" size="sm">{isAdmin ? 'Open queue' : 'View submissions'}</Button>
                </Link>
              </div>
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Recent achievements" subtitle="Productivity badges. XP is never money." icon={Medal} action={<Link to="/app/achievements" className="text-[12px] font-medium text-[var(--violet)] hover:underline">All badges</Link>} />
              {data.recentAchievements.length === 0 ? (
                <EmptyState icon={Medal} title="No badges yet." description="Complete verified work, log consistent days and finish goals to earn achievements." />
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {data.recentAchievements.map((a) => {
                    const Icon = achievementIcon(a.icon);
                    return (
                      <li key={a.code} className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-300/20 bg-zinc-300/10 text-zinc-300"><Icon size={16} /></span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[12.5px] font-medium text-[var(--text)]">{a.title}</p>
                          <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">+{a.xp} XP · {a.earnedAt ? timeAgo(a.earnedAt) : ''}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Recent community activity" subtitle="Approved feed events only." icon={Users} action={<Link to="/app/community" className="text-[12px] font-medium text-[var(--violet)] hover:underline">Feed</Link>} />
              {data.community.length === 0 ? (
                <EmptyState icon={Users} title="The feed is quiet." description="Community events appear after verified results and completed goals." />
              ) : (
                <ul className="mt-3 space-y-3">
                  {data.community.slice(0, 4).map((event) => (
                    <li key={event.id} className="flex items-start gap-2.5">
                      {event.memberName ? <Avatar name={event.memberName} color={event.avatarColor} size="xs" className="mt-0.5" /> : <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-300/10 text-zinc-300"><Trophy size={10} /></span>}
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-medium leading-snug text-[var(--text)]">{event.title}</p>
                        <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{timeAgo(event.createdAt)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      ) : null}

      <TransactionFormModal open={modal !== null} initialType={modal || 'income'} onClose={() => setModal(null)} onSaved={() => reload()} />
    </Page>
  );
}

// Keep unused imports referenced for type-only helpers; they are safe to remove in a later cleanup.
void ({} as AnalyticsResponse);
