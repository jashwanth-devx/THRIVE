import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Award,
  BadgeCheck,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  Crown,
  DollarSign,
  Flame,
  History,
  IndianRupee,
  ListChecks,
  Lock,
  Medal,
  ShieldCheck,
  Target,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { Avatar, Badge, Button, Card, EmptyState, Progress, Skeleton, StatCard } from '../../components/ui';
import { useFetch } from '../../lib/hooks';
import { useAuth } from '../../context/AuthContext';
import { formatDateKey, formatMoney, formatNumber, roleLabel } from '../../lib/format';

interface PublicProfileResponse {
  communityName: string;
  baseCurrency: string;
  profile: {
    id: string;
    displayName: string;
    username: string;
    bio: string | null;
    avatarColor: string | null;
    role: string;
    joinedAt: string;
    publicProfile: boolean;
    isSelf: boolean;
    status: string;
  };
  stats: {
    verifiedRevenue: number;
    verifiedExpenses: number;
    verifiedProfit: number;
    rank: number | null;
    level: number;
    xp: number;
    xpProgress: number;
    tasksCompleted: number;
    streakCurrent: number;
    streakBest: number;
  };
  projects: {
    id: string;
    name: string;
    description: string | null;
    category: string | null;
    kind: string;
    status: string;
    startDate: string;
    revenue: number;
    expenses: number;
    profit: number;
  }[];
  achievements: { code: string; title: string; description: string; icon: string; xp: number; tier: string; earnedAt: string }[];
  history: { label: string; periodType: string; periodKey: string; startsAt: string; rank: number; profit: number; finalizedAt: string }[];
}

const ACHIEVEMENT_ICONS: Record<string, LucideIcon> = {
  BadgeCheck,
  UserPlus,
  Briefcase,
  ListChecks,
  Flame,
  TrendingUp,
  DollarSign,
  IndianRupee,
  Trophy,
  Target,
  Crown,
  Medal,
  Award,
};

export function PublicProfilePage() {
  const { username = '' } = useParams();
  const { user } = useAuth();
  const { data, loading, error, errorObject, reload } = useFetch<PublicProfileResponse>(`/api/public/members/${encodeURIComponent(username)}`);

  const backTo = user ? '/app/leaderboard' : '/leaderboard';

  if (loading && !data) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <Skeleton className="h-4 w-28" />
        <div className="card mt-6 p-6">
          <div className="flex flex-col items-start gap-5 sm:flex-row">
            <Skeleton className="h-20 w-20 rounded-full" />
            <div className="flex-1"><Skeleton className="h-7 w-48" /><Skeleton className="mt-3 h-3.5 w-32" /><Skeleton className="mt-4 h-3 w-full max-w-md" /></div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
      </div>
    );
  }

  if (error || !data) {
    const isPrivate = errorObject?.code === 'PRIVATE_PROFILE';
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
        <Card className="px-6 py-12">
          <EmptyState
            icon={isPrivate ? Lock : Users}
            title={isPrivate ? 'This member keeps a private profile.' : 'Member profile not found.'}
            description={isPrivate ? 'Their verified results still count in the community, but their public profile is switched off.' : error || 'Check the username or go back to the leaderboard.'}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link to={backTo}><Button variant="secondary" icon={ArrowLeft}>Back to leaderboard</Button></Link>
                <Button variant="primary" onClick={reload}>Try again</Button>
              </div>
            }
          />
        </Card>
      </div>
    );
  }

  const { profile, stats, projects, achievements, history, baseCurrency } = data;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10 lg:px-8">
      <Link to={backTo} className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-2)] transition hover:text-[var(--violet)]">
        <ArrowLeft size={14} /> Back to leaderboard
      </Link>

      <Card className="relative mt-4 overflow-hidden">
        <div className="relative h-28 overflow-hidden border-b border-[var(--border)] bg-[var(--bg-2)] sm:h-36">
          <div className="absolute inset-0 bg-[radial-gradient(50rem_20rem_at_10%_0%,rgba(255,255,255,0.38),transparent_60%),radial-gradient(35rem_18rem_at_95%_30%,rgba(255,255,255,0.16),transparent_60%)]" aria-hidden="true" />
          <div className="dot-grid absolute inset-0 opacity-40" aria-hidden="true" />
          <div className="absolute right-4 top-4 flex items-center gap-2">
            {profile.isSelf && <Badge tone="purple">This is you</Badge>}
            {!profile.publicProfile && <Badge tone="amber" dot>Private profile · admin view</Badge>}
            <Badge tone={profile.role === 'owner' ? 'purple' : profile.role === 'admin' ? 'blue' : 'neutral'}>{roleLabel(profile.role)}</Badge>
          </div>
        </div>
        <div className="relative px-5 pb-6 sm:px-7">
          <div className="-mt-10 flex flex-col gap-5 sm:-mt-12 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="rounded-full border-4 border-[var(--card)] bg-[var(--card)] shadow-xl">
                <Avatar name={profile.displayName} color={profile.avatarColor} size="xl" />
              </div>
              <div className="pb-1">
                <h1 className="font-display text-[26px] font-bold leading-tight text-[var(--text)] sm:text-[32px]">{profile.displayName}</h1>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[var(--text-2)]">
                  <span>@{profile.username}</span>
                  <span className="inline-flex items-center gap-1"><CalendarDays size={12} /> Joined {formatDateKey(profile.joinedAt.slice(0, 10), { month: 'short' })}</span>
                  <span className="inline-flex items-center gap-1 text-zinc-300"><CheckCircle2 size={12} /> Verified member</span>
                </p>
              </div>
            </div>
            {profile.isSelf && (
              <Link to="/app/profile" className="pb-1">
                <Button variant="secondary" size="sm">Edit your profile</Button>
              </Link>
            )}
          </div>
          {profile.bio && <p className="mt-5 max-w-2xl text-[14px] leading-relaxed text-[var(--text-2)]">{profile.bio}</p>}

          <div className="mt-6 grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/45 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div>
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--text)]"><Medal size={14} className="text-[var(--violet)]" /> Level {stats.level} · Productivity XP</p>
                <span className="tabular text-[11.5px] text-[var(--muted)]">{formatNumber(stats.xp)} XP</span>
              </div>
              <Progress value={stats.xpProgress} className="mt-2.5" />
              <p className="mt-2 text-[10.5px] text-[var(--muted)]">XP rewards consistency and completed work. XP is never money and does not affect financial rankings.</p>
            </div>
            <div className="flex items-center gap-3 border-t border-[var(--border)] pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-300/10 text-zinc-300"><Flame size={19} /></span>
              <div>
                <p className="font-display text-lg font-bold leading-none text-[var(--text)]">{stats.streakCurrent} <span className="text-[11px] font-medium text-[var(--muted)]">day{stats.streakCurrent === 1 ? '' : 's'}</span></p>
                <p className="mt-1 text-[10.5px] text-[var(--muted)]">Current streak · best {stats.streakBest}</p>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        <StatCard label="Verified revenue" value={formatMoney(stats.verifiedRevenue, baseCurrency, { compact: true })} icon={TrendingUp} tone="purple" sub="Approved income − reversals" />
        <StatCard label="Verified expenses" value={formatMoney(stats.verifiedExpenses, baseCurrency, { compact: true })} icon={Wallet} tone="amber" sub="Approved costs only" />
        <StatCard label="Verified profit" value={formatMoney(stats.verifiedProfit, baseCurrency, { compact: true })} icon={BadgeCheck} tone="green" sub="Revenue minus expenses" />
        <StatCard label="Community rank" value={stats.rank ? `#${stats.rank}` : '—'} icon={Trophy} tone="amber" sub="All-time verified profit" />
        <StatCard label="Tasks completed" value={formatNumber(stats.tasksCompleted)} icon={ListChecks} tone="blue" sub="Across all projects" />
        <StatCard label="Best streak" value={`${stats.streakBest}d`} icon={Activity} tone="neutral" sub="Consecutive active days" />
      </div>

      <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--card)]/45 px-4 py-3 text-[11.5px] leading-relaxed text-[var(--muted)]">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[var(--violet)]" />
        <span>Only approved aggregates appear here, shown in {baseCurrency} using stored rates. Proof files, bank details, customer names, rejected submissions and private notes are never shown on public profiles.</span>
      </div>

      <div className="mt-8 grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="min-w-0 space-y-5">
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Active public projects</h2>
              <span className="text-[11px] text-[var(--muted)]">Verified figures only</span>
            </div>
            {projects.length === 0 ? (
              <Card className="p-0">
                <EmptyState icon={Briefcase} title="No public projects yet." description="Businesses or projects marked public will appear here once added." />
              </Card>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {projects.map((project) => (
                  <Card key={project.id} hover className="flex flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">{project.kind}{project.category ? ` · ${project.category}` : ''}</p>
                        <h3 className="mt-1 truncate font-display text-[15px] font-semibold text-[var(--text)]">{project.name}</h3>
                      </div>
                      <Badge tone={project.status === 'Active' ? 'green' : project.status === 'Completed' ? 'blue' : 'neutral'}>{project.status}</Badge>
                    </div>
                    {project.description && <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-[var(--text-2)]">{project.description}</p>}
                    <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3 text-xs">
                      <div><p className="text-[10px] text-[var(--muted)]">Verified revenue</p><p className="tabular mt-0.5 font-semibold text-[var(--text)]">{formatMoney(project.revenue, baseCurrency, { compact: true })}</p></div>
                      <div><p className="text-[10px] text-[var(--muted)]">Verified profit</p><p className={`tabular mt-0.5 font-semibold ${project.profit >= 0 ? 'text-zinc-300' : 'text-zinc-400'}`}>{formatMoney(project.profit, baseCurrency, { compact: true })}</p></div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Leaderboard history</h2>
              <span className="text-[11px] text-[var(--muted)]">Archived periods</span>
            </div>
            <Card className="overflow-hidden">
              {history.length === 0 ? (
                <EmptyState icon={History} title="No archived results yet." description="Weekly and monthly snapshots will appear after the first finalized period." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[460px] text-left text-[12.5px]">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-[0.14em] text-[var(--muted)]">
                        <th className="px-4 py-3 font-medium">Period</th>
                        <th className="px-3 py-3 font-medium">Type</th>
                        <th className="px-3 py-3 text-right font-medium">Rank</th>
                        <th className="px-4 py-3 text-right font-medium">Verified profit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((h) => (
                        <tr key={`${h.periodType}-${h.periodKey}`} className="border-t border-[var(--border)]">
                          <td className="px-4 py-3 font-medium text-[var(--text)]">{h.label}</td>
                          <td className="px-3 py-3"><Badge tone={h.periodType === 'weekly' ? 'purple' : 'blue'}>{h.periodType === 'weekly' ? 'Weekly' : 'Monthly'}</Badge></td>
                          <td className="px-3 py-3 text-right"><span className={h.rank === 1 ? 'font-bold text-zinc-300' : 'font-semibold'}>#{h.rank}</span></td>
                          <td className="tabular px-4 py-3 text-right font-semibold text-zinc-300">{formatMoney(h.profit, baseCurrency, { compact: true })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </section>
        </div>

        <section className="min-w-0">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Achievements</h2>
            <span className="text-[11px] text-[var(--muted)]">{achievements.length} earned</span>
          </div>
          {achievements.length === 0 ? (
            <Card className="p-0">
              <EmptyState icon={Medal} title="No badges yet." description="Productivity achievements will appear as this member completes verified work." />
            </Card>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {achievements.map((achievement) => {
                const Icon = ACHIEVEMENT_ICONS[achievement.icon] || Medal;
                return (
                  <Card key={achievement.code} hover className="flex items-start gap-3 p-3.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-300/20 bg-zinc-300/10 text-zinc-300">
                      <Icon size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold leading-snug text-[var(--text)]">{achievement.title}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-2)]">{achievement.description}</p>
                      <p className="mt-1.5 text-[10px] text-[var(--muted)]">+{achievement.xp} XP · {formatDateKey(achievement.earnedAt.slice(0, 10))}</p>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function HistoryIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </svg>
  );
}
