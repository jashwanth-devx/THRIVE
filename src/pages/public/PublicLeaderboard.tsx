import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Calendar,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  History,
  Info,
  Lock,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import {
  LEADERBOARD_METRICS,
  LEADERBOARD_PERIODS,
  METRIC_HINTS,
  METRIC_LABELS,
  type LeaderboardMetric,
  type LeaderboardPeriod,
} from '../../shared/validation';
import type { LeaderboardRow } from '../../shared/types';
import { useFetch } from '../../lib/hooks';
import { addDays, cn, formatDateKey, formatMoney, formatPercent, todayKey } from '../../lib/format';
import { Avatar, Badge, Button, Card, ErrorState, RankDelta, Select, Skeleton, Tabs } from '../../components/ui';

interface PublicLeaderboardResponse {
  period: {
    type: string;
    key: string;
    label: string;
    startKey: string;
    endKeyExclusive: string;
    archived: boolean;
    isCurrent: boolean;
    canGoNext: boolean;
  };
  metric: LeaderboardMetric;
  metricLabel: string;
  metricHint: string;
  baseCurrency: string;
  rows: LeaderboardRow[];
  communityName: string;
  today: string;
}

const PERIOD_TABS: { key: LeaderboardPeriod; label: string; icon: typeof Calendar }[] = [
  { key: 'daily', label: 'Daily', icon: CalendarDays },
  { key: 'weekly', label: 'Weekly', icon: CalendarRange },
  { key: 'monthly', label: 'Monthly', icon: Calendar },
  { key: 'quarterly', label: 'Quarterly', icon: CalendarRange },
  { key: 'all_time', label: 'All Time', icon: History },
];

function shiftAnchor(period: LeaderboardPeriod, anchor: string, delta: number): string {
  if (period === 'daily') return addDays(anchor, delta);
  if (period === 'weekly') return addDays(anchor, delta * 7);
  if (period === 'monthly' || period === 'quarterly') {
    const d = new Date(`${anchor.slice(0, 7)}-01T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + delta * (period === 'quarterly' ? 3 : 1), 1);
    return d.toISOString().slice(0, 10);
  }
  return anchor;
}

export function PublicLeaderboardPage() {
  const [params, setParams] = useSearchParams();
  const periodRaw = params.get('period') || 'weekly';
  const period = (LEADERBOARD_PERIODS as readonly string[]).includes(periodRaw) ? (periodRaw as LeaderboardPeriod) : 'weekly';
  const metricRaw = params.get('metric') || 'performance';
  const metric = (LEADERBOARD_METRICS as readonly string[]).includes(metricRaw) ? (metricRaw as LeaderboardMetric) : 'performance';
  const anchor = params.get('anchor') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('anchor') || '') ? (params.get('anchor') as string) : todayKey();

  const { data, loading, error, errorObject, reload } = useFetch<PublicLeaderboardResponse>(
    `/api/public/leaderboard?period=${period}&metric=${metric}&anchor=${anchor}`
  );

  const setParam = (key: string, value: string, resetAnchor = false) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    if (resetAnchor) next.delete('anchor');
    setParams(next, { replace: true });
  };

  const goToAnchor = (nextAnchor: string) => {
    const next = new URLSearchParams(params);
    next.set('anchor', nextAnchor);
    setParams(next, { replace: true });
  };

  const goToCurrent = () => {
    const next = new URLSearchParams(params);
    next.delete('anchor');
    setParams(next, { replace: true });
  };

  const isOff = errorObject?.code === 'PUBLIC_LEADERBOARD_OFF';
  const rows = data?.rows || [];
  const base = data?.baseCurrency || 'INR';
  const canPrev = period !== 'all_time';
  const canNext = period !== 'all_time' && !!data?.period.canGoNext;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-20 pt-10 sm:px-6 sm:pt-14 lg:px-8">
      <div className="mb-8 max-w-3xl">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)]/60 px-3 py-1.5 text-[11px] font-medium text-[var(--text-2)]">
          <Trophy size={12} className="text-zinc-300" /> Public scoreboard · verified numbers only
        </div>
        <h1 className="font-display text-[34px] font-extrabold leading-tight sm:text-[46px]">
          The public <span className="text-gradient">scoreboard.</span>
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-[var(--text-2)] sm:text-[15px]">
          Members compete on verified results. The primary ranking uses verified profit. Change the period or metric to see who is building momentum. Past competition weeks are preserved as archived snapshots.
        </p>
      </div>

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          tabs={PERIOD_TABS.map((t) => ({ key: t.key, label: t.label, icon: t.icon }))}
          active={period}
          onChange={(key) => setParam('period', key, true)}
          className="w-fit max-w-full"
        />
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="flex items-center gap-2 text-[12px] text-[var(--text-2)]">
            <span className="shrink-0">Ranking metric</span>
            <Select
              value={metric}
              onChange={(event) => setParam('metric', event.target.value)}
              className="h-10 min-w-[190px] py-2 text-[13px]"
              aria-label="Ranking metric"
            >
              {LEADERBOARD_METRICS.map((m) => (
                <option key={m} value={m}>{METRIC_LABELS[m]}</option>
              ))}
            </Select>
          </label>
        </div>
      </div>

      {isOff ? (
        <Card className="flex flex-col items-center px-6 py-16 text-center">
          <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--purple-soft)] text-[var(--violet)]"><Lock size={21} /></span>
          <h2 className="font-display text-lg font-semibold">The public leaderboard is private right now.</h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--text-2)]">The community owner has turned off public rankings. Members can still sign in to view the leaderboard.</p>
          <Link to="/login" className="mt-5"><Button variant="primary">Member Login</Button></Link>
        </Card>
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-[var(--border)] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="flex items-center gap-2">
                {canPrev && (
                  <button
                    type="button"
                    onClick={() => goToAnchor(shiftAnchor(period, anchor, -1))}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text-2)] transition hover:border-[var(--purple)] hover:text-[var(--violet)]"
                    aria-label="Previous period"
                  >
                    <ChevronLeft size={16} />
                  </button>
                )}
                <div className="min-w-0">
                  <p className="truncate font-display text-[15px] font-semibold text-[var(--text)]">{data?.period.label || 'Loading period...'}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                    {data?.period.archived ? 'Archived snapshot · results are frozen' : period === 'all_time' ? 'All-time standings · live' : 'Current period · live'}
                  </p>
                </div>
                {canNext && (
                  <button
                    type="button"
                    onClick={() => goToAnchor(shiftAnchor(period, anchor, 1))}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text-2)] transition hover:border-[var(--purple)] hover:text-[var(--violet)]"
                    aria-label="Next period"
                  >
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {data?.period.archived && <Badge tone="blue" dot>Archived</Badge>}
                {data?.period.archived && (
                  <Button variant="ghost" size="sm" icon={RotateCcw} onClick={goToCurrent}>
                    Back to current
                  </Button>
                )}
                <Badge tone="purple">{data?.metricLabel || METRIC_LABELS[metric]}</Badge>
              </div>
            </div>

            <div className="flex items-start gap-2.5 border-b border-[var(--border)] bg-[var(--purple-soft)]/35 px-4 py-3 text-[12px] leading-relaxed text-[var(--text-2)] sm:px-5">
              <Info size={14} className="mt-0.5 shrink-0 text-[var(--violet)]" />
              <span><span className="font-medium text-[var(--text)]">{METRIC_LABELS[metric]}:</span> {METRIC_HINTS[metric]} {metric !== 'profit' && metric !== 'margin' && metric !== 'consistency' ? ` Monetary values use the reporting currency (${base}).` : ''}</span>
            </div>

            {loading && !data ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-3 rounded-xl border border-[var(--border)] p-3">
                    <Skeleton className="h-9 w-9 rounded-lg" />
                    <Skeleton className="h-9 w-9 rounded-full" />
                    <div className="flex-1"><Skeleton className="h-3.5 w-36" /><Skeleton className="mt-2 h-2.5 w-24" /></div>
                    <Skeleton className="h-4 w-20" />
                  </div>
                ))}
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-16 text-center">
                <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--purple-soft)] text-[var(--violet)]"><Trophy size={20} /></span>
                <p className="font-display text-base font-semibold">No public results for this period.</p>
                <p className="mt-1 max-w-sm text-sm leading-relaxed text-[var(--text-2)]">Try another period. Members with private profiles are hidden from the public board.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] border-collapse text-left">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-[0.13em] text-[var(--muted)]">
                      <th className="px-4 py-3 font-medium sm:px-5">Rank</th>
                      <th className="px-3 py-3 font-medium">Member</th>
                      <th className="px-3 py-3 text-right font-medium text-[var(--violet)]">{METRIC_LABELS[metric]}</th>
                      <th className="px-3 py-3 text-right font-medium">Verified revenue</th>
                      <th className="px-3 py-3 text-right font-medium">Verified profit</th>
                      <th className="px-3 py-3 text-right font-medium">Margin</th>
                      <th className="px-3 py-3 text-right font-medium">Tasks</th>
                      <th className="px-3 py-3 text-right font-medium">Active days</th>
                      <th className="px-4 py-3 text-right font-medium sm:px-5">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <motion.tr
                        key={row.memberId}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.24, delay: Math.min(index * 0.03, 0.25) }}
                        className={cn(
                          'border-t border-[var(--border)] transition-colors hover:bg-[var(--purple-soft)]/60',
                          row.rank === 1 && 'bg-zinc-300/[0.055]',
                          row.rank === 2 && 'bg-zinc-300/[0.04]',
                          row.rank === 3 && 'bg-zinc-300/[0.04]'
                        )}
                      >
                        <td className="px-4 py-3.5 sm:px-5">
                          <span className={cn(
                            'flex h-9 w-9 items-center justify-center rounded-xl font-display text-[13px] font-bold',
                            row.rank === 1 ? 'bg-zinc-300/15 text-zinc-300 ring-1 ring-zinc-300/30' : row.rank === 2 ? 'bg-zinc-300/10 text-zinc-300 ring-1 ring-zinc-300/20' : row.rank === 3 ? 'bg-zinc-300/10 text-zinc-300 ring-1 ring-zinc-300/20' : 'border border-[var(--border)] text-[var(--text-2)]'
                          )}>
                            {row.rank}
                          </span>
                        </td>
                        <td className="px-3 py-3.5">
                          <Link to={`/m/${row.username}`} className="group inline-flex items-center gap-2.5">
                            <Avatar name={row.displayName} color={row.avatarColor} size="sm" />
                            <span>
                              <span className="block text-[13px] font-semibold text-[var(--text)] transition group-hover:text-[var(--violet)]">{row.displayName}</span>
                              <span className="block text-[10.5px] text-[var(--muted)]">@{row.username}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="tabular px-3 py-3.5 text-right text-[13.5px] font-bold text-[var(--violet)]">{row.scoreDisplay}</td>
                        <td className="tabular px-3 py-3.5 text-right text-[12.5px] text-[var(--text-2)]">{formatMoney(row.revenue, base, { compact: true })}</td>
                        <td className={cn('tabular px-3 py-3.5 text-right text-[12.5px] font-semibold', row.profit >= 0 ? 'text-zinc-300' : 'text-zinc-400')}>{formatMoney(row.profit, base, { compact: true })}</td>
                        <td className="tabular px-3 py-3.5 text-right text-[12.5px] text-[var(--text-2)]">{formatPercent(row.margin, 1)}</td>
                        <td className="tabular px-3 py-3.5 text-right text-[12.5px] text-[var(--text-2)]">{row.tasksCompleted}</td>
                        <td className="tabular px-3 py-3.5 text-right text-[12.5px] text-[var(--text-2)]">{row.consistency}</td>
                        <td className="px-4 py-3.5 text-right sm:px-5"><RankDelta change={row.rankChange} /></td>
                      </motion.tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3 text-[11px] text-[var(--muted)] sm:px-5">
              <span>Reporting currency: {base}. Cross-currency values are estimates stored at each record&apos;s rate.</span>
              <span>Week runs Monday 00:00 – Sunday 23:59 IST.</span>
            </div>
          </Card>

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <Card className="p-4">
              <p className="text-[12px] font-semibold text-[var(--text)]">How ties are broken</p>
              <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-2)]">Higher score wins. Ties go to verified profit, then verified revenue, then display name order.</p>
            </Card>
            <Card className="p-4">
              <p className="text-[12px] font-semibold text-[var(--text)]">What counts in a period</p>
              <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-2)]">Money enters the board on its approval timestamp. Reversals are subtracted in the period when they are recorded.</p>
            </Card>
            <Card className="p-4">
              <p className="text-[12px] font-semibold text-[var(--text)]">Private profiles</p>
              <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-2)]">Members can hide their profile from public pages. They still keep their place inside the private member leaderboard.</p>
            </Card>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)]/50 px-4 py-4 sm:px-5">
            <div>
              <p className="text-sm font-semibold text-[var(--text)]">Want your own name on this board?</p>
              <p className="mt-0.5 text-xs text-[var(--text-2)]">Membership is by invitation only. Member login opens your private dashboard.</p>
            </div>
            <Link to="/login">
              <Button variant="primary" icon={ArrowRight}>Member Login</Button>
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
