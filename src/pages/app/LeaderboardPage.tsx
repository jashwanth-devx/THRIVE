import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  ChevronDown,
  Crown,
  Info,
  Medal,
  ShieldCheck,
  Trophy,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useFetch } from '../../lib/hooks';
import { addDays, cn, formatDateKey, formatDateTime, formatHours, formatMoney, formatNumber, formatPercent } from '../../lib/format';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  RankDelta,
  Select,
  Skeleton,
} from '../../components/ui';
import {
  LEADERBOARD_METRICS,
  LEADERBOARD_PERIODS,
  METRIC_HINTS,
  METRIC_LABELS,
  type LeaderboardMetric,
  type LeaderboardPeriod,
} from '../../shared/validation';
import type { LeaderboardRow } from '../../shared/types';

interface PeriodInfo {
  type: string;
  key: string;
  label: string;
  startKey: string;
  endKeyExclusive: string;
  startsAt?: string;
  endsAt?: string;
  startIso?: string;
  endIso?: string;
  endsAtIso?: string;
  archived: boolean;
  isCurrent: boolean;
  canGoNext: boolean;
  finalizedAt?: string | null;
}

interface LeaderboardResponse {
  period: PeriodInfo;
  metric: LeaderboardMetric;
  metricLabel: string;
  metricHint: string;
  baseCurrency: string;
  scoring?: { weights: { earnings: number; growth: number; consistency: number; goals: number }; note: string };
  rows: LeaderboardRow[];
  myRow: LeaderboardRow | null;
  today: string;
}

const PERIOD_TABS: { key: LeaderboardPeriod; label: string; hint: string }[] = [
  { key: 'daily', label: 'Daily', hint: 'Today, 00:00–23:59 IST' },
  { key: 'weekly', label: 'Weekly', hint: 'Monday 00:00 to Sunday 23:59 IST' },
  { key: 'monthly', label: 'Monthly', hint: 'Calendar month in IST' },
  { key: 'quarterly', label: 'Quarterly', hint: 'Calendar quarter (Q1–Q4) in IST' },
  { key: 'all_time', label: 'All time', hint: 'Every verified record' },
];

export function LeaderboardPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const periodRaw = searchParams.get('period') || 'weekly';
  const metricRaw = searchParams.get('metric') || 'performance';
  const anchor = searchParams.get('anchor') || '';
  const period = (LEADERBOARD_PERIODS as readonly string[]).includes(periodRaw) ? (periodRaw as LeaderboardPeriod) : 'weekly';
  const metric = (LEADERBOARD_METRICS as readonly string[]).includes(metricRaw) ? (metricRaw as LeaderboardMetric) : 'performance';

  const [showAll, setShowAll] = useState(false);

  const query = useMemo(() => {
    const params = new URLSearchParams({ period, metric });
    if (anchor) params.set('anchor', anchor);
    return params.toString();
  }, [period, metric, anchor]);

  const { data, loading, error, reload } = useFetch<LeaderboardResponse>(`/api/leaderboards?${query}`);

  const updateParams = (next: Partial<{ period: LeaderboardPeriod; metric: LeaderboardMetric; anchor: string }>) => {
    const params = new URLSearchParams(searchParams);
    if (next.period) params.set('period', next.period);
    if (next.metric) params.set('metric', next.metric);
    if (next.anchor !== undefined) {
      if (next.anchor) params.set('anchor', next.anchor);
      else params.delete('anchor');
    }
    if (next.period && next.anchor === undefined) params.delete('anchor');
    setSearchParams(params);
  };

  const goPrev = () => {
    if (!data) return;
    if (period === 'all_time') return;
    updateParams({ anchor: addDays(data.period.startKey, -1) });
  };
  const goNext = () => {
    if (!data || !data.period.canGoNext) return;
    const nextAnchor = data.period.endKeyExclusive;
    if (nextAnchor > data.today) {
      updateParams({ anchor: '' });
    } else {
      updateParams({ anchor: nextAnchor });
    }
  };
  const goCurrent = () => updateParams({ anchor: '' });

  const rowHref = (row: LeaderboardRow): string | null => {
    if (row.memberId === user?.id) {
      return row.publicProfile ? `/m/${row.username}` : null;
    }
    return row.publicProfile ? `/m/${row.username}` : null;
  };

  const top3 = data?.rows.slice(0, 3) || [];
  const rest = data?.rows.slice(3) || [];
  const podiumOrder = top3.length >= 3 ? [top3[1], top3[0], top3[2]] : top3;

  const scoreHeading = data ? data.metricLabel : 'Score';

  const renderScore = (row: LeaderboardRow, m: LeaderboardMetric): string => {
    if (m === 'margin') return formatPercent(row.margin);
    if (m === 'consistency') return `${row.consistency} day${row.consistency === 1 ? '' : 's'}`;
    if (m === 'tasks') return formatNumber(row.tasksCompleted);
    if (m === 'clients') return formatNumber(row.clients);
    if (m === 'goals') return formatNumber(row.goalsCompleted);
    if (m === 'productivity') return formatNumber(row.productivity, 1);
    if (m === 'improvement') return row.scoreDisplay;
    return formatMoney(row.score, data?.baseCurrency || 'INR', { compact: true });
  };

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Competition"
        icon={Trophy}
        title="Leaderboard"
        description="Verified performance only. Pending, rejected, draft and reversed claims never raise a rank. The default board ranks by the transparent combined performance score, and you can switch metrics or periods at any time."
        actions={
          <Badge tone="purple" dot>Reporting currency: {data?.baseCurrency || 'INR'}</Badge>
        }
      />

      <Card className="mb-4 overflow-hidden">
        <div className="border-b border-[var(--border)] bg-gradient-to-r from-[var(--purple-soft)]/70 via-transparent to-transparent px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PERIOD_TABS.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => updateParams({ period: tab.key, anchor: '' })}
                    title={tab.hint}
                    className={cn(
                      'rounded-xl border px-4 py-2.5 text-left transition',
                      period === tab.key
                        ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)] text-[var(--text)] shadow-[0_10px_30px_-18px_rgba(255,255,255,0.9)]'
                        : 'border-[var(--border)] bg-[var(--card-2)]/40 text-[var(--text-2)] hover:border-[var(--purple)]/35 hover:text-[var(--text)]'
                    )}
                  >
                    <span className="block text-[13px] font-semibold">{tab.label}</span>
                    <span className="mt-0.5 hidden text-[10.5px] text-[var(--muted)] sm:block">{tab.hint}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="w-full xl:w-[330px]">
              <label className="field-label" htmlFor="leaderboard-metric">Ranking metric</label>
              <div className="relative">
                <Select
                  id="leaderboard-metric"
                  value={metric}
                  onChange={(event) => updateParams({ metric: event.target.value as LeaderboardMetric, anchor: '' })}
                  className="h-11 appearance-none pr-9 font-medium"
                >
                  {LEADERBOARD_METRICS.map((m) => (
                    <option key={m} value={m}>{METRIC_LABELS[m]}</option>
                  ))}
                </Select>
                <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              </div>
            </div>
          </div>
        </div>

        {/* Period navigator */}
        <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <CalendarClock size={15} className="text-[var(--violet)]" />
            {data ? (
              <>
                <span className="font-display text-[14px] font-semibold text-[var(--text)]">{data.period.label}</span>
                {data.period.archived ? (
                  <Badge tone="purple" dot>Finalized archive{data.period.finalizedAt ? ` · ${formatDateTime(data.period.finalizedAt)}` : ''}</Badge>
                ) : data.period.isCurrent ? (
                  <Badge tone="green" dot>Live period</Badge>
                ) : (
                  <Badge tone="amber" dot>Historical period</Badge>
                )}
              </>
            ) : (
              <Skeleton className="h-5 w-56" />
            )}
          </div>
          {period !== 'all_time' && (
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" size="sm" icon={ArrowLeft} onClick={goPrev} disabled={!data}>Previous</Button>
              <Button variant="ghost" size="sm" onClick={goCurrent} disabled={!data || data.period.isCurrent}>Current</Button>
              <Button variant="secondary" size="sm" onClick={goNext} disabled={!data || !data.period.canGoNext}>
                Next <ArrowRight size={13} />
              </Button>
            </div>
          )}
        </div>
      </Card>

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}
          </div>
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      ) : data ? (
        <>
          {/* Active metric banner — the ranking metric is always visible */}
          <Card className="mb-4 flex flex-col gap-2 border-[var(--purple)]/25 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--purple-soft)] text-[var(--violet)]">
                {metric === 'profit' ? <Trophy size={17} /> : <Medal size={17} />}
              </span>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">Ranking by</p>
                <p className="mt-0.5 font-display text-[16px] font-semibold text-[var(--text)]">{data.metricLabel}</p>
                <p className="mt-0.5 max-w-3xl text-[12px] leading-relaxed text-[var(--text-2)]">{data.metricHint}</p>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-1 text-[11px] text-[var(--muted)] sm:items-end">
              <span className="inline-flex items-center gap-1"><ShieldCheck size={12} className="text-zinc-300" /> Only Verified records count</span>
              {metric === 'profit' || metric === 'revenue' || metric === 'margin' ? (
                <span>Base currency: {data.baseCurrency} · recorded at approval</span>
              ) : null}
            </div>
          </Card>

          {metric === 'performance' && data.scoring && (
            <Card className="mb-4 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">How the performance score is calculated</p>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="purple">Earnings {Math.round(data.scoring.weights.earnings * 100)}%</Badge>
                  <Badge tone="purple">Growth {Math.round(data.scoring.weights.growth * 100)}%</Badge>
                  <Badge tone="purple">Consistency {Math.round(data.scoring.weights.consistency * 100)}%</Badge>
                  <Badge tone="purple">Goals {Math.round(data.scoring.weights.goals * 100)}%</Badge>
                </div>
              </div>
              <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">{data.scoring.note}</p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--muted)]">Weights are configured by the owner in Admin → Community settings. Private expense details are never exposed: only aggregate verified totals feed the score.</p>
            </Card>
          )}

          {data.rows.length === 0 ? (
            <Card>
              <EmptyState
                icon={Trophy}
                title="No ranked members in this period."
                description="A member appears once they have verified activity in this period. Pending submissions do not count."
                action={<Button variant="secondary" size="sm" onClick={goCurrent}>Back to current period</Button>}
              />
            </Card>
          ) : (
            <>
              {/* Podium */}
              <div className="mb-4 grid items-end gap-3 md:grid-cols-3">
                {podiumOrder.map((row) => {
                  const first = row.rank === 1;
                  const href = rowHref(row);
                  const rankStyles =
                    row.rank === 1
                      ? { ring: 'border-zinc-300/45', grad: 'from-zinc-300/[0.14] via-zinc-300/[0.03] to-transparent', text: 'text-zinc-300', icon: Crown, label: 'Champion' }
                      : row.rank === 2
                        ? { ring: 'border-zinc-300/30', grad: 'from-zinc-300/[0.10] via-transparent to-transparent', text: 'text-zinc-300', icon: Medal, label: 'Second place' }
                        : { ring: 'border-zinc-300/30', grad: 'from-zinc-300/[0.10] via-transparent to-transparent', text: 'text-zinc-300', icon: Medal, label: 'Third place' };
                  const RankIcon = rankStyles.icon;
                  return (
                    <div key={row.memberId} className={cn('relative', first && 'md:order-none')}>
                      <Card className={cn('relative overflow-hidden p-5 transition hover:-translate-y-0.5', rankStyles.ring, first && 'md:pb-7 md:pt-7')}>
                        <div className={cn('pointer-events-none absolute inset-0 bg-gradient-to-b opacity-90', rankStyles.grad)} aria-hidden="true" />
                        <div className="relative">
                          <div className="flex items-start justify-between gap-3">
                            <Badge tone={row.rank === 1 ? 'amber' : 'neutral'} className={cn('!border-current/30', rankStyles.text)}>
                              <RankIcon size={12} /> {rankStyles.label}
                            </Badge>
                            <span className="inline-flex items-center gap-1"><RankDelta change={row.rankChange} /></span>
                          </div>
                          <div className={cn('mt-4 flex items-center gap-3.5', first && 'md:flex-col md:text-center')}>
                            <div className="relative">
                              <Avatar name={row.displayName} color={row.avatarColor} size={first ? 'xl' : 'lg'} />
                              <span className={cn('absolute -bottom-1.5 -right-1 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] font-bold ring-2 ring-[var(--card)]', first ? 'bg-zinc-300 text-black' : 'bg-[var(--card-2)] text-[var(--text)]')}>
                                #{row.rank}
                              </span>
                            </div>
                            <div className={cn('min-w-0', first && 'md:text-center')}>
                              {href ? (
                                <Link to={href} className="block truncate font-display text-[17px] font-bold text-[var(--text)] hover:text-[var(--violet)]">{row.displayName}</Link>
                              ) : (
                                <p className="truncate font-display text-[17px] font-bold text-[var(--text)]">{row.displayName}</p>
                              )}
                              <p className="mt-0.5 truncate text-[11.5px] text-[var(--muted)]">@{row.username}{row.memberId === user?.id ? ' · you' : ''}</p>
                            </div>
                          </div>
                          <div className={cn('mt-4', first && 'md:text-center')}>
                            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">{scoreHeading}</p>
                            <p className={cn('tabular mt-1 font-display text-[27px] font-extrabold leading-none', row.rank === 1 ? 'text-zinc-300' : 'text-[var(--text)]')}>
                              {renderScore(row, data.metric)}
                            </p>
                          </div>
                          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[var(--border)] pt-3.5">
                            <div>
                              <p className="text-[9.5px] uppercase tracking-wider text-[var(--muted)]">Revenue</p>
                              <p className="tabular mt-0.5 truncate text-[12px] font-semibold text-[var(--text)]">{formatMoney(row.revenue, data.baseCurrency, { compact: true })}</p>
                            </div>
                            <div>
                              <p className="text-[9.5px] uppercase tracking-wider text-[var(--muted)]">Profit</p>
                              <p className={cn('tabular mt-0.5 truncate text-[12px] font-semibold', row.profit >= 0 ? 'text-zinc-300' : 'text-zinc-400')}>{formatMoney(row.profit, data.baseCurrency, { compact: true })}</p>
                            </div>
                            <div>
                              <p className="text-[9.5px] uppercase tracking-wider text-[var(--muted)]">Tasks</p>
                              <p className="tabular mt-0.5 truncate text-[12px] font-semibold text-[var(--text)]">{row.tasksCompleted}</p>
                            </div>
                          </div>
                        </div>
                      </Card>
                    </div>
                  );
                })}
              </div>

              {/* Table */}
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3.5 sm:px-5">
                  <div>
                    <h2 className="font-display text-[14px] font-semibold">Full standings</h2>
                    <p className="mt-0.5 text-[11.5px] text-[var(--text-2)]">
                      Ranked by {data.metricLabel.toLowerCase()} · {data.rows.length} member{data.rows.length === 1 ? '' : 's'} with verified activity
                    </p>
                  </div>
                  <Badge tone="neutral">{data.period.label}</Badge>
                </div>

                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[880px] text-left">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[10.5px] uppercase tracking-[0.12em] text-[var(--muted)]">
                        <th className="px-4 py-3 font-semibold sm:px-5">Rank</th>
                        <th className="px-3 py-3 font-semibold">Member</th>
                        <th className="px-3 py-3 text-right font-semibold">Verified revenue</th>
                        <th className="px-3 py-3 text-right font-semibold">Verified profit</th>
                        <th className="px-3 py-3 text-right font-semibold">Tasks</th>
                        <th className="px-3 py-3 text-right font-semibold">Consistency</th>
                        <th className="px-3 py-3 text-right font-semibold">{scoreHeading}</th>
                        <th className="px-4 py-3 text-right font-semibold sm:px-5">Change</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {data.rows.map((row) => {
                        const href = rowHref(row);
                        const mine = row.memberId === user?.id;
                        return (
                          <tr key={row.memberId} className={cn('group text-[12.5px] transition-colors hover:bg-[var(--purple-soft)]/30', mine && 'bg-[var(--purple-soft)]/25')}>
                            <td className="px-4 py-3.5 sm:px-5">
                              <span className={cn('inline-flex h-7 min-w-7 items-center justify-center rounded-lg px-2 font-display text-[12px] font-bold', row.rank === 1 ? 'bg-zinc-300/15 text-zinc-300' : row.rank === 2 ? 'bg-zinc-300/15 text-zinc-300' : row.rank === 3 ? 'bg-zinc-300/15 text-zinc-300' : 'bg-[var(--card-2)] text-[var(--text-2)]')}>
                                #{row.rank}
                              </span>
                            </td>
                            <td className="px-3 py-3.5">
                              <div className="flex items-center gap-2.5">
                                <Avatar name={row.displayName} color={row.avatarColor} size="sm" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    {href ? (
                                      <Link to={href} className="truncate font-medium text-[var(--text)] hover:text-[var(--violet)]">{row.displayName}</Link>
                                    ) : (
                                      <span className="truncate font-medium text-[var(--text)]">{row.displayName}</span>
                                    )}
                                    {mine && <Badge tone="purple" className="!py-0 !text-[9.5px]">You</Badge>}
                                  </div>
                                  <p className="truncate text-[10.5px] text-[var(--muted)]">@{row.username}</p>
                                </div>
                              </div>
                            </td>
                            <td className="tabular px-3 py-3.5 text-right text-[var(--text-2)]">{formatMoney(row.revenue, data.baseCurrency, { compact: true })}</td>
                            <td className={cn('tabular px-3 py-3.5 text-right font-semibold', row.profit >= 0 ? 'text-zinc-300' : 'text-zinc-400')}>{formatMoney(row.profit, data.baseCurrency, { compact: true })}</td>
                            <td className="tabular px-3 py-3.5 text-right text-[var(--text-2)]">{row.tasksCompleted}</td>
                            <td className="tabular px-3 py-3.5 text-right text-[var(--text-2)]">{row.consistency} {row.consistency === 1 ? 'day' : 'days'} · {formatHours(row.hours)}</td>
                            <td className={cn('tabular px-3 py-3.5 text-right font-semibold', data.metric === 'profit' || data.metric === 'revenue' ? 'text-[var(--text)]' : 'text-[var(--violet)]')}>{renderScore(row, data.metric)}</td>
                            <td className="px-4 py-3.5 text-right sm:px-5"><RankDelta change={row.rankChange} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <ul className="divide-y divide-[var(--border)] md:hidden">
                  {data.rows.map((row) => {
                    const href = rowHref(row);
                    const mine = row.memberId === user?.id;
                    return (
                      <li key={row.memberId} className={cn('px-4 py-3.5', mine && 'bg-[var(--purple-soft)]/25')}>
                        <div className="flex items-center gap-3">
                          <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl font-display text-[12px] font-bold', row.rank === 1 ? 'bg-zinc-300/15 text-zinc-300' : 'bg-[var(--card-2)] text-[var(--text-2)]')}>#{row.rank}</span>
                          <Avatar name={row.displayName} color={row.avatarColor} size="sm" />
                          <div className="min-w-0 flex-1">
                            {href ? <Link to={href} className="block truncate text-[13px] font-medium text-[var(--text)]">{row.displayName}{mine ? ' (you)' : ''}</Link> : <p className="truncate text-[13px] font-medium text-[var(--text)]">{row.displayName}{mine ? ' (you)' : ''}</p>}
                            <p className="text-[10.5px] text-[var(--muted)]">@{row.username}</p>
                          </div>
                          <div className="text-right">
                            <p className="tabular text-[13px] font-semibold text-zinc-300">{formatMoney(row.profit, data.baseCurrency, { compact: true })}</p>
                            <RankDelta change={row.rankChange} />
                          </div>
                        </div>
                        <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2 text-[10.5px]">
                          <div><span className="block text-[var(--muted)]">{data.metricLabel}</span><span className="tabular mt-0.5 block font-semibold text-[var(--text)]">{renderScore(row, data.metric)}</span></div>
                          <div><span className="block text-[var(--muted)]">Revenue</span><span className="tabular mt-0.5 block font-medium text-[var(--text-2)]">{formatMoney(row.revenue, data.baseCurrency, { compact: true })}</span></div>
                          <div><span className="block text-[var(--muted)]">Tasks</span><span className="tabular mt-0.5 block font-medium text-[var(--text-2)]">{row.tasksCompleted}</span></div>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {rest.length > 6 && (
                  <div className="border-t border-[var(--border)] px-4 py-3 text-center">
                    <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Collapse' : `Show ${rest.length} more`}</Button>
                  </div>
                )}
              </Card>

              {/* My position */}
              <Card className="mt-4 flex flex-col gap-3 border-[var(--purple)]/25 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--purple-soft)] text-[var(--violet)]"><Users size={18} /></span>
                  <div>
                    <p className="font-display text-[14px] font-semibold">Your position in this period</p>
                    {data.myRow ? (
                      <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-2)]">
                        You are <span className="font-semibold text-[var(--text)]">#{data.myRow.rank} of {data.rows.length}</span> by {data.metricLabel.toLowerCase()}. {scoreHeading}: <span className="font-semibold text-[var(--violet)]">{renderScore(data.myRow, data.metric)}</span>.
                      </p>
                    ) : (
                      <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-2)]">You have no count for this metric in this period yet. Submit proof-backed work and get it verified to enter the board.</p>
                    )}
                  </div>
                </div>
                <Link to="/app/finances" className="shrink-0"><Button variant="secondary" size="sm">Submit income</Button></Link>
              </Card>
            </>
          )}

          {/* How it works */}
          <Card className="mt-4 p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--purple-soft)] text-[var(--violet)]"><Info size={17} /></span>
              <div className="min-w-0">
                <h2 className="font-display text-[15px] font-semibold">How ranking and archives work</h2>
                <ul className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-[var(--text-2)]">
                  <li>• Weekly competition runs Monday 00:00 to Sunday 23:59 Asia/Kolkata. Every past week is finalized and archived, and old results are not rewritten.</li>
                  <li>• Financial metrics are counted on the approval time of a verified transaction. That is why a transaction received last week but approved this week counts in this week&apos;s competition.</li>
                  <li>• A reversal of a verified record lowers the verified totals and leaderboard score from the moment it is recorded. Reversed records stay visible for audit.</li>
                  <li>• INR and USD amounts are converted to the {data.baseCurrency} reporting currency with the rate stored on each record. Pending and rejected claims are excluded.</li>
                  <li>• Consistency = distinct days with logged work; clients = distinct named customers on verified income; productivity = hours × 2 + tasks × 8 + active days × 3 + goals × 10.</li>
                  <li>• Only members with public profiles appear on the public leaderboard. Signed-in members see all active members on this board.</li>
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  {LEADERBOARD_METRICS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => updateParams({ metric: m, anchor: '' })}
                      title={METRIC_HINTS[m]}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-[11px] font-medium transition',
                        metric === m ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)] text-[var(--violet)]' : 'border-[var(--border)] text-[var(--text-2)] hover:border-[var(--purple)]/40 hover:text-[var(--text)]'
                      )}
                    >
                      {METRIC_LABELS[m]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}

export default LeaderboardPage;
