import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Flame,
  Lock,
  Medal,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { celebrate } from '../../components/CelebrationHost';
import { cn, formatDateTime, formatNumber } from '../../lib/format';
import { achievementIcon } from '../../lib/achievementIcons';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  PageHeader,
  Progress,
  SectionTitle,
  Skeleton,
} from '../../components/ui';
import type { Achievement } from '../../shared/types';

interface AchievementsResponse {
  achievements: Achievement[];
  newlyEarned: Achievement[];
  level: { level: number; xp: number; levelStartXp: number; nextLevelXp: number; progressPct: number };
  streak: { current: number; best: number };
}

function TierBadge({ tier }: { tier: string }) {
  if (tier === 'gold') return <Badge tone="amber"><Trophy size={10} /> Gold</Badge>;
  if (tier === 'silver') return <Badge tone="neutral"><Medal size={10} /> Silver</Badge>;
  if (tier === 'bronze') return <Badge tone="amber"><Medal size={10} /> Bronze</Badge>;
  return <Badge tone="purple"><Star size={10} /> {tier || 'Badge'}</Badge>;
}

export function AchievementsPage() {
  const { refresh } = useAuth();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<AchievementsResponse>('/api/achievements');
  const celebratedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!data) return;
    // XP / level may have changed since login; refresh the auth user quietly.
    void refresh();
    if (data.newlyEarned.length > 0) {
      const key = data.newlyEarned.map((a) => a.code).join(',');
      if (celebratedRef.current !== key) {
        celebratedRef.current = key;
        celebrate();
        toast.success('Achievement unlocked', data.newlyEarned.map((a) => `${a.title} (+${a.xp} XP)`).join(' · '));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const achievements = data?.achievements || [];
  const sorted = useMemo(() => {
    return [...achievements].sort((a, b) => {
      const ae = a.earnedAt ? 1 : 0;
      const be = b.earnedAt ? 1 : 0;
      if (ae !== be) return be - ae;
      if (ae === 1) return (b.earnedAt || '').localeCompare(a.earnedAt || '');
      return a.xp - b.xp;
    });
  }, [achievements]);
  const earned = achievements.filter((a) => a.earnedAt);
  const locked = achievements.filter((a) => !a.earnedAt);
  const level = data?.level;
  const streak = data?.streak;
  const xpInLevel = level ? Math.max(0, level.xp - level.levelStartXp) : 0;
  const xpForLevel = level ? Math.max(1, level.nextLevelXp - level.levelStartXp) : 1;

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Gamification"
        icon={Medal}
        title="Achievements"
        description="Badges for consistent, verified work. XP measures productivity only and is never money, never spends like money and never changes a financial total."
      />

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <>
          <Skeleton className="h-56 rounded-2xl" />
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}</div>
        </>
      ) : data && level && streak ? (
        <>
          {/* Level hero */}
          <Card className="relative overflow-hidden p-5 sm:p-6">
            <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-[var(--purple)]/20 blur-3xl" aria-hidden="true" />
            <div className="pointer-events-none absolute -bottom-24 left-1/3 h-52 w-52 rounded-full bg-zinc-300/10 blur-3xl" aria-hidden="true" />
            <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-5">
                <div className="relative flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-3xl border border-[var(--purple)]/35 bg-gradient-to-br from-[var(--purple)]/25 via-[var(--purple-soft)] to-transparent shadow-[0_20px_50px_-24px_rgba(255,255,255,0.9)]">
                  <span className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[var(--violet)]">Level</span>
                  <span className="font-display text-[38px] font-extrabold leading-none text-[var(--text)]">{level.level}</span>
                  <Sparkles size={15} className="absolute -right-2 -top-2 text-zinc-300" />
                </div>
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--violet)]"><Zap size={13} /> Productivity level</p>
                  <h2 className="mt-1.5 font-display text-[22px] font-bold leading-tight sm:text-[26px]">Level {level.level} builder</h2>
                  <p className="tabular mt-1 text-[12.5px] text-[var(--text-2)]">{formatNumber(level.xp)} XP total · {formatNumber(xpInLevel)} / {formatNumber(xpForLevel)} XP to level {level.level + 1}</p>
                  <div className="mt-3 max-w-sm">
                    <Progress value={level.progressPct} height={8} />
                    <div className="mt-1.5 flex justify-between text-[10.5px] text-[var(--muted)]"><span>Level {level.level}</span><span>{level.progressPct}% to level {level.level + 1}</span></div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:max-w-md lg:w-[340px]">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/45 p-3.5 text-center">
                  <Flame size={17} className="mx-auto text-zinc-300" />
                  <p className="tabular mt-1.5 font-display text-[22px] font-bold leading-none">{streak.current}</p>
                  <p className="mt-1 text-[10px] uppercase tracking-wider text-[var(--muted)]">Day streak</p>
                </div>
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/45 p-3.5 text-center">
                  <TrendingUp size={17} className="mx-auto text-zinc-300" />
                  <p className="tabular mt-1.5 font-display text-[22px] font-bold leading-none">{streak.best}</p>
                  <p className="mt-1 text-[10px] uppercase tracking-wider text-[var(--muted)]">Best streak</p>
                </div>
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/45 p-3.5 text-center">
                  <Medal size={17} className="mx-auto text-zinc-300" />
                  <p className="tabular mt-1.5 font-display text-[22px] font-bold leading-none">{earned.length}<span className="text-[12px] font-medium text-[var(--muted)]">/{achievements.length}</span></p>
                  <p className="mt-1 text-[10px] uppercase tracking-wider text-[var(--muted)]">Badges earned</p>
                </div>
              </div>
            </div>

            <div className="relative mt-5 flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-3 text-[11.5px] leading-relaxed text-[var(--text-2)] sm:flex-row sm:items-center sm:justify-between">
              <span><strong className="text-[var(--text)]">XP is not money.</strong> It comes from actions like logging work, completing tasks, finishing goals and getting earnings verified. It never appears in financial totals.</span>
              <Link to="/app/activity" className="shrink-0"><Button variant="secondary" size="sm" icon={Target}>Log work to build streak</Button></Link>
            </div>
          </Card>

          {data.newlyEarned.length > 0 && (
            <Card className="mt-4 border-zinc-300/30 bg-zinc-300/[0.04] p-4">
              <div className="flex items-start gap-3">
                <Sparkles size={18} className="mt-0.5 shrink-0 text-zinc-300" />
                <div>
                  <p className="font-display text-[13.5px] font-semibold text-[var(--text)]">New badge{data.newlyEarned.length === 1 ? '' : 's'} unlocked just now</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {data.newlyEarned.map((a) => {
                      const Icon = achievementIcon(a.icon);
                      return <Badge key={a.code} tone="amber"><Icon size={11} /> {a.title} · +{a.xp} XP</Badge>;
                    })}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* Earned */}
          <div className="mt-6 flex items-center justify-between gap-3">
            <SectionTitle title="Earned badges" subtitle={`${earned.length} unlocked · ${locked.length} still locked`} icon={Trophy} />
            <Badge tone="neutral">Productivity only</Badge>
          </div>
          {earned.length === 0 ? (
            <Card className="mt-4 p-5 text-center">
              <p className="text-[13px] text-[var(--text-2)]">No badges yet. Your first verified earning, first completed task streak and first finished goal will unlock badges automatically.</p>
            </Card>
          ) : (
            <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {earned.map((a) => {
                const Icon = achievementIcon(a.icon);
                return (
                  <Card key={a.code} hover className="relative overflow-hidden p-5">
                    <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-zinc-300/10 blur-2xl" aria-hidden="true" />
                    <div className="relative flex items-start gap-4">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-zinc-300/30 bg-gradient-to-br from-zinc-300/20 to-zinc-300/[0.04] text-zinc-300 shadow-[0_10px_24px_-14px_rgba(255,255,255,0.8)]">
                        <Icon size={22} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-display text-[14.5px] font-semibold text-[var(--text)]">{a.title}</h3>
                          <TierBadge tier={a.tier} />
                        </div>
                        <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-2)]">{a.description}</p>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-[11px]">
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--violet)]"><Zap size={12} /> +{a.xp} XP</span>
                          <span className="text-[var(--muted)]">{a.earnedAt ? `Earned ${formatDateTime(a.earnedAt)}` : ''}</span>
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          {/* Locked */}
          {locked.length > 0 && (
            <>
              <div className="mt-7">
                <SectionTitle title="Locked badges" subtitle="Keep building. These unlock automatically when the criteria are met." icon={Lock} />
              </div>
              <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {locked.map((a) => {
                  const Icon = achievementIcon(a.icon);
                  return (
                    <Card key={a.code} className="border-dashed p-5 opacity-80">
                      <div className="flex items-start gap-4">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/50 text-[var(--muted)]">
                          <Icon size={22} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-display text-[14.5px] font-semibold text-[var(--text-2)]">{a.title}</h3>
                            <Badge tone="neutral"><Lock size={10} /> Locked</Badge>
                          </div>
                          <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-2)]">{a.description}</p>
                          <div className="mt-3 flex items-center justify-between border-t border-[var(--border)] pt-2.5 text-[11px]">
                            <span className="inline-flex items-center gap-1 text-[var(--muted)]"><Zap size={12} /> +{a.xp} XP when earned</span>
                            <TierBadge tier={a.tier} />
                          </div>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}

void cn;
