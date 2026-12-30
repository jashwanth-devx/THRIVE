import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Briefcase,
  Building2,
  CheckCircle2,
  FileCheck2,
  Flag,
  Globe,
  Hammer,
  IndianRupee,
  Lock,
  Medal,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { Avatar, Badge, Card, Skeleton } from '../../components/ui';
import { useFetch } from '../../lib/hooks';
import { cn, formatDateKey, formatMoney, formatNumber, timeAgo } from '../../lib/format';
import type { CommunityEvent, LeaderboardRow } from '../../shared/types';

interface OverviewResponse {
  communityName: string;
  statsEnabled: boolean;
  stats: {
    verifiedRevenue: number;
    verifiedExpenses: number;
    verifiedProfit: number;
    activeMembers: number;
    activeBusinesses: number;
    activeProjects: number;
    completedMilestones: number;
    baseCurrency: string;
  } | null;
  leaderboardEnabled: boolean;
  leaderboard: {
    period: { label: string; key: string };
    rows: LeaderboardRow[];
    baseCurrency: string;
  } | null;
  milestones: CommunityEvent[];
  registrationNote: string;
  allowRegistration?: boolean;
}

const STEPS = [
  { icon: UserPlus, title: 'Join by invitation', text: 'Membership is private. The owner or an admin sends a one-time link that expires.' },
  { icon: Hammer, title: 'Build and work', text: 'Track projects, tasks, work hours, goals and business expenses in one workspace.' },
  { icon: FileCheck2, title: 'Submit earning proof', text: 'Every income record needs its real amount, date and a private proof attachment.' },
  { icon: ShieldCheck, title: 'Get verified', text: 'An administrator reviews the evidence. OCR and risk flags help, but a human decides.' },
  { icon: BarChart3, title: 'Track progress', text: 'See verified revenue, profit, margin, activity and goals move over time.' },
  { icon: Trophy, title: 'Compete and grow', text: 'Climb the weekly and all-time boards. Only verified profit counts for the main rank.' },
];

const PRINCIPLES = [
  'Proof before payout',
  'Verified profit is the score',
  'XP is never money',
  'INR and USD never mixed',
  'Weekly results archived',
  'Private proof stays private',
];

function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-70px' }}
      transition={{ duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function HomePage() {
  const { data, loading, error } = useFetch<OverviewResponse>('/api/public/overview');
  const stats = data?.stats || null;
  const base = stats?.baseCurrency || 'INR';
  const rows = data?.leaderboard?.rows || [];

  return (
    <div className="overflow-hidden">
      {/* HERO */}
      <section className="relative">
        <div className="dot-grid pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_top,black,transparent_72%)]" aria-hidden="true" />
        <div className="relative mx-auto grid w-full max-w-7xl items-center gap-14 px-4 pb-16 pt-14 sm:px-6 sm:pb-24 sm:pt-20 lg:grid-cols-[1.06fr_0.94fr] lg:gap-10 lg:px-8">
          <div className="relative z-10">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)]/60 py-1.5 pl-2 pr-3.5 text-[11.5px] font-medium text-[var(--text-2)] backdrop-blur"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--purple-soft)] text-[var(--violet)]">
                <Lock size={11} />
              </span>
              {data?.allowRegistration ? 'Open registration · admin-approved access' : 'A private, proof-based community'}
              <span className="ml-1 flex gap-1">
                <span className="h-1 w-1 rounded-full bg-[var(--violet)]" />
                <span className="h-1 w-1 rounded-full bg-[var(--violet)]/60" />
                <span className="h-1 w-1 rounded-full bg-[var(--violet)]/30" />
              </span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
              className="mt-6 max-w-[640px] font-display text-[42px] font-extrabold leading-[1.04] tracking-[-0.035em] text-[var(--text)] sm:text-[58px] lg:text-[66px]"
            >
              Your ambition <br className="hidden sm:block" />
              deserves a <span className="text-gradient">scoreboard.</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.13, ease: [0.22, 1, 0.36, 1] }}
              className="mt-6 max-w-xl text-[15.5px] leading-relaxed text-[var(--text-2)] sm:text-[17px]"
            >
              Track your work. Verify your earnings. Build businesses. Compete with people who are building alongside you.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center"
            >
              <Link
                to="/leaderboard"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-white to-white px-6 text-[14.5px] font-semibold text-black shadow-[0_16px_42px_-14px_rgba(255,255,255,0.85)] transition hover:brightness-110 active:scale-[0.98]"
              >
                <Trophy size={17} /> Explore Leaderboard
              </Link>
              {data?.allowRegistration && (
                <Link
                  to="/register"
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-[var(--purple)]/50 bg-[var(--purple-soft)]/45 px-6 text-[14.5px] font-semibold text-[var(--text)] backdrop-blur transition hover:border-[var(--violet)] hover:text-[var(--violet)] active:scale-[0.98]"
                >
                  Create account <ArrowUpRight size={16} />
                </Link>
              )}
              <Link
                to="/login"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--card)]/55 px-6 text-[14.5px] font-semibold text-[var(--text)] backdrop-blur transition hover:border-[var(--purple)] hover:text-[var(--violet)] active:scale-[0.98]"
              >
                Member Login <ArrowUpRight size={16} />
              </Link>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.32 }}
              className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11.5px] text-[var(--muted)]"
            >
              <span className="inline-flex items-center gap-1.5"><BadgeCheck size={13} className="text-zinc-300" /> {data?.allowRegistration ? 'Admin-approved members' : 'Invitation-only members'}</span>
              <span className="inline-flex items-center gap-1.5"><ShieldCheck size={13} className="text-[var(--violet)]" /> Human-reviewed proof</span>
              <span className="inline-flex items-center gap-1.5"><Lock size={13} className="text-[var(--text-2)]" /> Private files, public results</span>
            </motion.div>
          </div>

          {/* Hero visual using real approved leaderboard data */}
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.7, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
            className="relative mx-auto w-full max-w-[540px] lg:mx-0"
          >
            <div className="pointer-events-none absolute -inset-12 rounded-full bg-[radial-gradient(circle_at_55%_45%,rgba(255,255,255,0.28),transparent_65%)] blur-2xl" aria-hidden="true" />
            <div className="relative">
              <Card className="relative overflow-hidden p-5 sm:p-6">
                <div className="pointer-events-none absolute -right-16 -top-24 h-52 w-52 rounded-full bg-[var(--purple)]/20 blur-3xl" aria-hidden="true" />
                <div className="relative flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[var(--violet)]">Community standings</p>
                    <h2 className="mt-1 font-display text-xl font-bold text-[var(--text)]">Verified profit leaderboard</h2>
                  </div>
                  <Badge tone="green" dot>Live</Badge>
                </div>

                <div className="relative mt-5 space-y-2">
                  {loading && !data ? (
                    [0, 1, 2].map((i) => (
                      <div key={i} className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/50 p-3">
                        <Skeleton className="h-8 w-8 rounded-lg" />
                        <Skeleton className="h-9 w-9 rounded-full" />
                        <div className="flex-1"><Skeleton className="h-3 w-28" /><Skeleton className="mt-2 h-2.5 w-20" /></div>
                        <Skeleton className="h-5 w-16" />
                      </div>
                    ))
                  ) : rows.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--border-strong)] px-4 py-8 text-center text-xs text-[var(--text-2)]">
                      {data?.leaderboardEnabled === false ? 'The public leaderboard is currently private.' : 'Verified results will appear here when the first records are approved.'}
                    </div>
                  ) : (
                    rows.slice(0, 3).map((row, index) => (
                      <motion.div
                        key={row.memberId}
                        initial={{ opacity: 0, x: 14 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.45, delay: 0.3 + index * 0.08 }}
                        className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/55 p-3 backdrop-blur transition hover:border-[var(--purple)]/35"
                      >
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-display text-[12px] font-bold ${index === 0 ? 'bg-zinc-300/15 text-zinc-300' : index === 1 ? 'bg-zinc-300/10 text-zinc-300' : 'bg-zinc-300/10 text-zinc-300'}`}>
                          #{row.rank}
                        </span>
                        <Avatar name={row.displayName} color={row.avatarColor} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold text-[var(--text)]">{row.displayName}</p>
                          <p className="truncate text-[11px] text-[var(--muted)]">@{row.username}</p>
                        </div>
                        <div className="text-right">
                          <p className="tabular font-display text-[15px] font-bold text-[var(--text)]">{row.scoreDisplay}</p>
                          <p className="text-[10px] text-[var(--muted)]">verified profit</p>
                        </div>
                      </motion.div>
                    ))
                  )}
                </div>

                <div className="relative mt-5 flex items-end justify-between gap-4 rounded-2xl border border-[var(--border)] bg-black/10 px-4 py-3.5">
                  <div>
                    <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Community verified profit</p>
                    {loading && !data ? (
                      <Skeleton className="mt-2 h-7 w-32" />
                    ) : stats ? (
                      <p className="tabular mt-1 font-display text-[26px] font-bold leading-none text-[var(--text)]">{formatMoney(stats.verifiedProfit, base, { compact: true })}</p>
                    ) : (
                      <p className="mt-1 text-sm text-[var(--text-2)]">Private</p>
                    )}
                    <p className="mt-1.5 text-[10.5px] text-[var(--muted)]">Only approved records · pending money excluded</p>
                  </div>
                  <div className="hidden h-14 items-end gap-1.5 sm:flex" aria-hidden="true">
                    {[38, 52, 45, 68, 60, 84, 72, 96, 88, 110].map((h, i) => (
                      <motion.span
                        key={i}
                        initial={{ height: 0 }}
                        animate={{ height: h * 0.5 }}
                        transition={{ delay: 0.45 + i * 0.04, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                        className="w-2 rounded-t-full bg-gradient-to-t from-[#a1a1aa]/30 to-[#d4d4d8]"
                      />
                    ))}
                  </div>
                </div>
              </Card>

              <motion.div
                initial={{ opacity: 0, x: -14, y: 8 }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                transition={{ delay: 0.55, duration: 0.5 }}
                className="glass absolute -bottom-7 -left-2 hidden items-center gap-2.5 rounded-2xl border border-[var(--border-strong)] px-3.5 py-2.5 shadow-xl sm:flex"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-300/10 text-zinc-300"><CheckCircle2 size={17} /></span>
                <div>
                  <p className="text-[11.5px] font-semibold text-[var(--text)]">Proof approved</p>
                  <p className="text-[10px] text-[var(--muted)]">Human review, not an AI guess</p>
                </div>
              </motion.div>
              <motion.div
                initial={{ opacity: 0, x: 14, y: -8 }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                transition={{ delay: 0.65, duration: 0.5 }}
                className="glass absolute -right-2 -top-6 hidden items-center gap-2 rounded-2xl border border-[var(--border-strong)] px-3.5 py-2.5 shadow-xl md:flex"
              >
                <Trophy size={15} className="text-zinc-300" />
                <div>
                  <p className="text-[11.5px] font-semibold text-[var(--text)]">Weekly results archived</p>
                  <p className="text-[10px] text-[var(--muted)]">Monday 00:00 – Sunday 23:59 IST</p>
                </div>
              </motion.div>
            </div>
          </motion.div>
        </div>

        {/* Principle ticker */}
        <div className="relative border-y border-[var(--border)] bg-[var(--bg-2)]/40">
          <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-center gap-x-8 gap-y-2 px-4 py-4 text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--muted)] sm:px-6 lg:px-8">
            {PRINCIPLES.map((item) => (
              <span key={item} className="inline-flex items-center gap-2">
                <span className="h-1 w-1 rounded-full bg-[var(--violet)]" /> {item}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* STATS */}
      <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <Reveal className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--violet)]">Verified by the community</p>
            <h2 className="mt-2 font-display text-[28px] font-bold text-[var(--text)] sm:text-[36px]">Numbers that passed review.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-2)]">
              Every public figure below comes from approved records only. Pending, disputed, rejected and unverified money never appears here.
            </p>
          </div>
          <Badge tone="green" dot className="w-fit">Live aggregate · {base}</Badge>
        </Reveal>

        {loading && !data ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="card p-4"><Skeleton className="h-8 w-8 rounded-xl" /><Skeleton className="mt-4 h-3 w-20" /><Skeleton className="mt-2 h-7 w-28" /></div>
            ))}
          </div>
        ) : !stats ? (
          <Card className="p-8 text-center">
            <Lock size={22} className="mx-auto mb-3 text-[var(--muted)]" />
            <p className="font-display text-base font-semibold">Community statistics are private right now.</p>
            <p className="mt-1 text-sm text-[var(--text-2)]">The owner can turn public totals back on from community settings.</p>
          </Card>
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Verified earnings', value: formatMoney(stats.verifiedRevenue, base, { compact: true }), icon: IndianRupee, tone: 'text-zinc-300', sub: 'Revenue minus reversals' },
              { label: 'Verified expenses', value: formatMoney(stats.verifiedExpenses, base, { compact: true }), icon: Wallet, tone: 'text-zinc-300', sub: 'Approved business costs' },
              { label: 'Verified profit', value: formatMoney(stats.verifiedProfit, base, { compact: true }), icon: TrendingUp, tone: 'text-[var(--violet)]', sub: 'Revenue − expenses' },
              { label: 'Active members', value: formatNumber(stats.activeMembers), icon: Users, tone: 'text-[var(--blue)]', sub: 'Invitation-only accounts' },
              { label: 'Active businesses', value: formatNumber(stats.activeBusinesses), icon: Building2, tone: 'text-[var(--violet)]', sub: `${stats.activeProjects} active project${stats.activeProjects === 1 ? '' : 's'}` },
              { label: 'Milestones reached', value: formatNumber(stats.completedMilestones), icon: Flag, tone: 'text-zinc-300', sub: 'Approved community moments' },
            ].map((item, i) => (
              <Reveal key={item.label} delay={i * 0.05}>
                <Card hover className="h-full p-4">
                  <span className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--card-2)] ${item.tone}`}>
                    <item.icon size={15} />
                  </span>
                  <p className="tabular mt-4 font-display text-[24px] font-bold leading-none text-[var(--text)]">{item.value}</p>
                  <p className="mt-2 text-[12px] font-medium text-[var(--text-2)]">{item.label}</p>
                  <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{item.sub}</p>
                </Card>
              </Reveal>
            ))}
          </div>
        )}
      </section>

      {/* HOW IT WORKS */}
      <section id="how-it-works" className="relative scroll-mt-24 border-y border-[var(--border)] bg-[var(--bg-2)]/35">
        <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <Reveal className="mx-auto mb-11 max-w-2xl text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--violet)]">How it works</p>
            <h2 className="mt-2 font-display text-[28px] font-bold text-[var(--text)] sm:text-[36px]">From work to verified result.</h2>
            <p className="mt-3 text-sm leading-relaxed text-[var(--text-2)]">Six steps. No shortcuts. Every verified rupee or dollar has evidence and a human decision behind it.</p>
          </Reveal>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {STEPS.map((step, i) => (
              <Reveal key={step.title} delay={i * 0.05}>
                <Card hover className="group relative h-full overflow-hidden p-5">
                  <span className="absolute right-4 top-4 font-display text-[40px] font-extrabold leading-none text-[var(--text)]/[0.045] transition group-hover:text-[var(--purple)]/10">0{i + 1}</span>
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--purple-soft)] text-[var(--violet)]">
                    <step.icon size={18} />
                  </span>
                  <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">Step {i + 1}</p>
                  <h3 className="mt-1 font-display text-[16px] font-semibold text-[var(--text)]">{step.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-2)]">{step.text}</p>
                </Card>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* LEADERBOARD PREVIEW */}
      <section id="members" className="mx-auto w-full max-w-7xl scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
          <Reveal>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--violet)]">The public scoreboard</p>
            <h2 className="mt-2 font-display text-[28px] font-bold leading-tight text-[var(--text)] sm:text-[36px]">The scoreboard rewards proof, not promises.</h2>
            <p className="mt-4 text-sm leading-relaxed text-[var(--text-2)]">
              Verified profit is the main ranking because revenue alone can hide a weak business. Members can also compare verified revenue, margin, consistency, completed tasks, new clients, goals and improvement.
            </p>
            <ul className="mt-6 space-y-3">
              {[
                'Weekly, monthly and all-time views with archived history.',
                'Separate metrics, so one busy week does not tell the whole story.',
                'Private profiles stay out of the public board automatically.',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[var(--text-2)]">
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-zinc-300" /> {line}
                </li>
              ))}
            </ul>
            <Link to="/leaderboard" className="mt-7 inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-white to-white px-5 text-[13.5px] font-semibold text-black shadow-[0_14px_34px_-14px_rgba(255,255,255,0.85)] transition hover:brightness-110">
              Explore full leaderboard <ArrowRight size={15} />
            </Link>
          </Reveal>

          <Reveal delay={0.08}>
            <Card className="overflow-hidden p-2 sm:p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-2">
                <div>
                  <p className="font-display text-[15px] font-semibold">Top members</p>
                  <p className="mt-0.5 text-[11px] text-[var(--muted)]">All-time verified profit · public profiles only</p>
                </div>
                <Badge tone="purple">Primary metric: verified profit</Badge>
              </div>
              {loading && !data ? (
                <div className="space-y-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}</div>
              ) : rows.length === 0 ? (
                <div className="px-4 py-12 text-center text-sm text-[var(--text-2)]">
                  {data?.leaderboardEnabled === false ? 'The public leaderboard is turned off.' : 'No public verified results yet. Check back after the first review.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] border-collapse text-left">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-[0.14em] text-[var(--muted)]">
                        <th className="px-3 py-2.5 font-medium">Rank</th>
                        <th className="px-3 py-2.5 font-medium">Member</th>
                        <th className="px-3 py-2.5 text-right font-medium">Verified revenue</th>
                        <th className="px-3 py-2.5 text-right font-medium">Verified profit</th>
                        <th className="px-3 py-2.5 text-right font-medium">Tasks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, index) => (
                        <tr key={row.memberId} className={`${index < 3 ? 'bg-[var(--card-2)]/40' : ''} border-t border-[var(--border)] transition hover:bg-[var(--purple-soft)]`}>
                          <td className="px-3 py-3">
                            <span className={`flex h-8 w-8 items-center justify-center rounded-lg font-display text-[12px] font-bold ${row.rank === 1 ? 'bg-zinc-300/15 text-zinc-300' : row.rank === 2 ? 'bg-zinc-300/10 text-zinc-300' : row.rank === 3 ? 'bg-zinc-300/10 text-zinc-300' : 'text-[var(--muted)]'}`}>
                              {row.rank}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <Link to={`/m/${row.username}`} className="inline-flex items-center gap-2.5 hover:text-[var(--violet)]">
                              <Avatar name={row.displayName} color={row.avatarColor} size="sm" />
                              <span>
                                <span className="block text-[13px] font-semibold text-[var(--text)]">{row.displayName}</span>
                                <span className="block text-[10.5px] text-[var(--muted)]">@{row.username}</span>
                              </span>
                            </Link>
                          </td>
                          <td className="tabular px-3 py-3 text-right text-[12.5px] text-[var(--text-2)]">{formatMoney(row.revenue, data?.leaderboard?.baseCurrency || base, { compact: true })}</td>
                          <td className="tabular px-3 py-3 text-right text-[13px] font-semibold text-zinc-300">{formatMoney(row.profit, data?.leaderboard?.baseCurrency || base, { compact: true })}</td>
                          <td className="tabular px-3 py-3 text-right text-[12.5px] text-[var(--text-2)]">{row.tasksCompleted}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </Reveal>
        </div>
      </section>

      {/* FEATURE BENTO */}
      <section className="mx-auto w-full max-w-7xl px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8">
        <div className="grid gap-3.5 md:grid-cols-3">
          <Reveal className="md:col-span-2">
            <Card className="relative flex h-full flex-col justify-between overflow-hidden p-6 sm:p-7">
              <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[var(--purple)]/15 blur-3xl" aria-hidden="true" />
              <div className="relative">
                <span className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card-2)]/60 px-3 py-1 text-[10.5px] font-medium text-[var(--text-2)]">
                  <ShieldCheck size={12} className="text-[var(--violet)]" /> Proof-based money
                </span>
                <h3 className="mt-5 max-w-md font-display text-[24px] font-bold leading-tight sm:text-[28px]">A number on a screen is a claim. A reviewed proof is a result.</h3>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-[var(--text-2)]">
                  Income needs a private proof file. OCR checks the amount and date, duplicate detection looks for repeated evidence, and risk flags help admins prioritize. None of it auto-approves money. A reviewer always decides.
                </p>
              </div>
              <div className="relative mt-7 grid gap-2.5 sm:grid-cols-3">
                {[
                  { icon: FileCheck2, title: 'Private files', text: 'JPG, PNG or PDF. Never on a public URL.' },
                  { icon: ShieldCheck, title: 'Human decision', text: 'No self-approval. Every action is audited.' },
                  { icon: RotateIcon, title: 'Reversals', text: 'Mistakes are corrected without deleting history.' },
                ].map((f) => (
                  <div key={f.title} className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/45 p-3.5">
                    <f.icon size={16} className="text-[var(--violet)]" />
                    <p className="mt-2.5 text-[12.5px] font-semibold text-[var(--text)]">{f.title}</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">{f.text}</p>
                  </div>
                ))}
              </div>
            </Card>
          </Reveal>
          <Reveal delay={0.06}>
            <Card hover className="flex h-full flex-col p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--purple-soft)] text-[var(--violet)]"><Globe size={18} /></span>
              <p className="mt-5 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">INR + USD</p>
              <h3 className="mt-1.5 font-display text-[19px] font-bold leading-snug">Two currencies. One honest base.</h3>
              <p className="mt-2.5 text-[13px] leading-relaxed text-[var(--text-2)]">
                Original amounts stay in their own currency forever. Cross-currency totals use a stored exchange rate, so history never changes when the rate moves.
              </p>
              <div className="mt-auto pt-6">
                <div className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/45 px-4 py-3">
                  <div><p className="text-[10px] text-[var(--muted)]">Original</p><p className="tabular text-sm font-semibold">$1,250.00 USD</p></div>
                  <ArrowRight size={15} className="text-[var(--violet)]" />
                  <div className="text-right"><p className="text-[10px] text-[var(--muted)]">Reporting estimate</p><p className="tabular text-sm font-semibold">₹1,10,625</p></div>
                </div>
                <p className="mt-2 text-[10.5px] text-[var(--muted)]">Example only. Converted values are always labelled as estimates.</p>
              </div>
            </Card>
          </Reveal>
          <Reveal>
            <Card hover className="flex h-full flex-col p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--purple-soft)] text-[var(--violet)]"><Briefcase size={18} /></span>
              <p className="mt-5 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">Build in public</p>
              <h3 className="mt-1.5 font-display text-[19px] font-bold leading-snug">Businesses, projects, work and goals in one place.</h3>
              <p className="mt-2.5 text-[13px] leading-relaxed text-[var(--text-2)]">Connect income and expenses to real projects. Log the hours. Finish the tasks. Let the scoreboard reflect the whole effort.</p>
            </Card>
          </Reveal>
          <Reveal delay={0.06} className="md:col-span-2">
            <Card hover className="flex h-full flex-col justify-between gap-6 overflow-hidden p-6 sm:flex-row sm:items-center">
              <div className="max-w-lg">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-zinc-300/10 text-zinc-300"><Trophy size={18} /></span>
                <h3 className="mt-4 font-display text-[21px] font-bold">Every week ends with a record, not a reset.</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-2)]">
                  The competition week runs Monday 00:00 to Sunday 23:59 IST. When it closes, the ranking is archived as an immutable snapshot and the weekly champion earns a badge.
                </p>
              </div>
              <div className="grid shrink-0 grid-cols-3 gap-2 text-center">
                {[{ n: '7', l: 'days' }, { n: '9', l: 'rankings' }, { n: '∞', l: 'archives' }].map((x) => (
                  <div key={x.l} className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/50 px-3 py-3">
                    <p className="font-display text-xl font-bold text-[var(--text)]">{x.n}</p>
                    <p className="mt-0.5 text-[10px] uppercase tracking-wider text-[var(--muted)]">{x.l}</p>
                  </div>
                ))}
              </div>
            </Card>
          </Reveal>
        </div>
      </section>

      {/* MILESTONES */}
      <section id="milestones" className="scroll-mt-24 border-y border-[var(--border)] bg-[var(--bg-2)]/35">
        <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <Reveal className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--violet)]">Community milestones</p>
              <h2 className="mt-2 font-display text-[28px] font-bold sm:text-[36px]">Small wins, marked properly.</h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-2)]">Approved moments from the community. No private proof, no sensitive transaction details.</p>
            </div>
            <Sparkles size={22} className="hidden text-zinc-300 md:block" />
          </Reveal>
          {loading && !data ? (
            <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>
          ) : !data || data.milestones.length === 0 ? (
            <Card className="flex flex-col items-center px-6 py-12 text-center">
              <Flag size={22} className="mb-3 text-[var(--muted)]" />
              <p className="font-display text-base font-semibold">No public milestones yet.</p>
              <p className="mt-1 text-sm text-[var(--text-2)]">Approved community moments will appear here.</p>
            </Card>
          ) : (
            <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">
              {data.milestones.map((m, i) => (
                <Reveal key={m.id} delay={i * 0.06}>
                  <Card hover className="relative flex h-full flex-col overflow-hidden p-5">
                    <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-zinc-300/10 blur-2xl" aria-hidden="true" />
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-300/10 text-zinc-300"><Medal size={17} /></span>
                      <span className="text-[10.5px] text-[var(--muted)]">{timeAgo(m.createdAt)}</span>
                    </div>
                    <h3 className="relative mt-4 font-display text-[16px] font-semibold leading-snug text-[var(--text)]">{m.title}</h3>
                    <p className="relative mt-2 text-[12.5px] leading-relaxed text-[var(--text-2)]">{m.body}</p>
                    <p className="relative mt-auto pt-4 text-[10.5px] text-[var(--muted)]">Approved on {formatDateKey(m.createdAt.slice(0, 10))}</p>
                  </Card>
                </Reveal>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <Reveal>
          <div className="relative overflow-hidden rounded-[28px] border border-[var(--border-strong)] bg-[var(--card)] px-6 py-10 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.8)] sm:px-10 sm:py-12">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60rem_30rem_at_10%_120%,rgba(255,255,255,0.25),transparent_60%),radial-gradient(40rem_25rem_at_95%_-10%,rgba(255,255,255,0.12),transparent_60%)]" aria-hidden="true" />
            <div className="relative flex flex-col items-start justify-between gap-7 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--violet)]">Your next verified week</p>
                <h2 className="mt-3 font-display text-[28px] font-bold leading-tight text-[var(--text)] sm:text-[38px]">Build. Earn. Verify. Compete. Grow.</h2>
                <p className="mt-3 text-sm leading-relaxed text-[var(--text-2)]">
                  {data?.allowRegistration
                    ? 'Create an account in under a minute. Every new registration is reviewed by an administrator before workspace access is opened, so the scoreboard stays trustworthy.'
                    : 'Membership is by invitation only right now. If you already have an account, sign in and get back to work. If not, ask the community owner for a one-time invitation link.'}
                </p>
              </div>
              <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
                {data?.allowRegistration && (
                  <Link to="/register" className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-white to-white px-6 text-sm font-semibold text-black shadow-[0_16px_40px_-14px_rgba(255,255,255,0.9)] transition hover:brightness-110">
                    Create account <ArrowRight size={16} />
                  </Link>
                )}
                <Link to="/login" className={cn('inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-sm font-semibold transition', data?.allowRegistration ? 'border border-[var(--border-strong)] bg-[var(--card-2)]/60 text-[var(--text)] hover:border-[var(--purple)]' : 'bg-gradient-to-r from-white to-white text-black shadow-[0_16px_40px_-14px_rgba(255,255,255,0.9)] hover:brightness-110')}>
                  Member Login <ArrowRight size={16} />
                </Link>
                <Link to="/leaderboard" className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--card-2)]/60 px-6 text-sm font-semibold text-[var(--text)] transition hover:border-[var(--purple)]">
                  View leaderboard
                </Link>
              </div>
            </div>
            {data?.registrationNote && <p className="relative mt-5 text-[11.5px] text-[var(--muted)]">{data.registrationNote}</p>}
          </div>
        </Reveal>
      </section>
    </div>
  );
}

// Simple reversal icon wrapper to avoid adding another lucide import name collision.
function RotateIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}
