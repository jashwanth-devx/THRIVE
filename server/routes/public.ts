import { Router } from 'express';
import { all, get, getSettings } from '../db';
import { asyncRoute, HttpError } from '../lib/http';
import { isAdmin } from '../lib/auth';
import {
  listAchievementsForMember,
  levelFromXp,
} from '../lib/achievements';
import { getBaseCurrency, getCommunityVerifiedTotals, getLeaderboard } from '../lib/finance';
import { todayKey } from '../lib/time';
import {
  projectSelect,
  publicMemberStats,
  serializeEvent,
  serializeProject,
} from '../lib/serializers';
import {
  LEADERBOARD_METRICS,
  LEADERBOARD_PERIODS,
  type LeaderboardMetric,
  type LeaderboardPeriod,
} from '../../src/shared/validation';

export const publicRouter = Router();

publicRouter.get(
  '/overview',
  asyncRoute(async (_req, res) => {
    const settings = getSettings();
    const today = todayKey();
    const totals = getCommunityVerifiedTotals();
    const activeMembers = get<{ c: number }>("SELECT COUNT(*) AS c FROM profiles WHERE status = 'active'")?.c ?? 0;
    const activeBusinesses =
      get<{ c: number }>("SELECT COUNT(*) AS c FROM projects WHERE status = 'Active' AND kind = 'Business' AND archived_at IS NULL")?.c ?? 0;
    const activeProjects =
      get<{ c: number }>("SELECT COUNT(*) AS c FROM projects WHERE status = 'Active' AND kind = 'Project' AND archived_at IS NULL")?.c ?? 0;
    const milestonesCount =
      get<{ c: number }>("SELECT COUNT(*) AS c FROM community_events WHERE is_public = 1 AND event_type = 'milestone'")?.c ?? 0;

    const stats = settings.publicStatsEnabled
      ? {
          verifiedRevenue: totals.revenue,
          verifiedExpenses: totals.expenses,
          verifiedProfit: totals.profit,
          activeMembers,
          activeBusinesses,
          activeProjects,
          completedMilestones: milestonesCount,
          baseCurrency: totals.baseCurrency,
        }
      : null;

    let leaderboard: ReturnType<typeof getLeaderboard> | null = null;
    if (settings.publicLeaderboardEnabled) {
      try {
        leaderboard = getLeaderboard('all_time', 'profit', today, { publicOnly: true });
      } catch {
        leaderboard = null;
      }
    }

    const milestones = all<Parameters<typeof serializeEvent>[0]>(
      `SELECT e.*, p.display_name, p.username, p.avatar_color FROM community_events e LEFT JOIN profiles p ON p.id = e.member_id
       WHERE e.is_public = 1 AND e.event_type = 'milestone' ORDER BY e.created_at DESC LIMIT 6`
    ).map(serializeEvent);

    res.json({
      communityName: settings.communityName,
      statsEnabled: settings.publicStatsEnabled,
      stats,
      leaderboardEnabled: settings.publicLeaderboardEnabled,
      leaderboard: leaderboard ? { ...leaderboard, rows: leaderboard.rows.slice(0, 5) } : null,
      milestones,
      registrationNote: settings.registrationNote,
      allowRegistration: settings.allowRegistration,
    });
  })
);

publicRouter.get(
  '/leaderboard',
  asyncRoute(async (req, res) => {
    const settings = getSettings();
    if (!settings.publicLeaderboardEnabled) {
      throw new HttpError(403, 'The public leaderboard is turned off by the community owner.', 'PUBLIC_LEADERBOARD_OFF');
    }
    const periodRaw = String(req.query.period || 'weekly');
    const metricRaw = String(req.query.metric || 'performance');
    if (!(LEADERBOARD_PERIODS as readonly string[]).includes(periodRaw) || periodRaw === 'season') {
      throw new HttpError(422, 'Unknown leaderboard period.', 'BAD_PERIOD');
    }
    if (!(LEADERBOARD_METRICS as readonly string[]).includes(metricRaw)) {
      throw new HttpError(422, 'Unknown leaderboard metric.', 'BAD_METRIC');
    }
    const anchor = typeof req.query.anchor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.anchor) ? req.query.anchor : todayKey();
    const periodType = (periodRaw === 'quarterly' ? 'season' : periodRaw) as 'daily' | 'weekly' | 'monthly' | 'season' | 'all_time';
    const result = getLeaderboard(periodType, metricRaw as LeaderboardMetric, anchor, { publicOnly: true });
    res.json({ ...result, communityName: settings.communityName, today: todayKey() });
  })
);

publicRouter.get(
  '/members/:username',
  asyncRoute(async (req, res) => {
    const settings = getSettings();
    const viewer = req.member;
    const profile = get<{
      id: string;
      display_name: string;
      username: string;
      bio: string | null;
      avatar_color: string | null;
      role: string;
      status: string;
      public_profile: number;
      joined_at: string;
      xp: number;
      streak_current: number;
      streak_best: number;
    }>(
      "SELECT id, display_name, username, bio, avatar_color, role, status, public_profile, joined_at, xp, streak_current, streak_best FROM profiles WHERE lower(username) = lower(?)",
      req.params.username
    );
    if (!profile || profile.status !== 'active') throw new HttpError(404, 'Member profile not found.', 'NOT_FOUND');
    const isSelf = viewer?.id === profile.id;
    const viewerAdmin = isAdmin(viewer);
    if (!profile.public_profile && !isSelf && !viewerAdmin) {
      throw new HttpError(404, 'This member keeps a private profile.', 'PRIVATE_PROFILE');
    }
    if (!settings.allowPublicProfiles && !isSelf && !viewerAdmin) {
      throw new HttpError(404, 'Public profiles are turned off.', 'PUBLIC_PROFILES_OFF');
    }
    const stats = publicMemberStats(profile.id);
    const level = levelFromXp(profile.xp);
    const status = profile.status === 'active' ? 'Active member' : 'Unavailable';
    const projects = all<Parameters<typeof serializeProject>[0]>(
      `${projectSelect()} WHERE pr.owner_id = ? AND pr.is_public = 1 AND pr.archived_at IS NULL ORDER BY pr.updated_at DESC LIMIT 8`,
      profile.id
    ).map((p) => {
      const project = serializeProject(p);
      // Public cards show approved verified figures only. They never include proof or private notes.
      return project;
    });
    const achievements = listAchievementsForMember(profile.id)
      .filter((a) => a.earnedAt)
      .map((a) => ({ code: a.code, title: a.title, description: a.description, icon: a.icon, xp: a.xp, tier: a.tier, earnedAt: a.earnedAt }));
    const history = all<{
      label: string;
      period_type: string;
      period_key: string;
      starts_at: string;
      rank: number;
      score: number;
      profit: number;
      finalized_at: string;
    }>(
      `SELECT lp.label, lp.period_type, lp.period_key, lp.starts_at, s.rank, s.score, s.profit, lp.finalized_at
       FROM leaderboard_snapshots s JOIN leaderboard_periods lp ON lp.id = s.period_id
       WHERE s.member_id = ? AND s.metric = 'profit' AND lp.finalized_at IS NOT NULL
       ORDER BY lp.starts_at DESC LIMIT 10`,
      profile.id
    ).map((h) => ({
      label: h.label,
      periodType: h.period_type,
      periodKey: h.period_key,
      startsAt: h.starts_at,
      rank: h.rank,
      profit: h.profit,
      finalizedAt: h.finalized_at,
    }));
    res.json({
      communityName: settings.communityName,
      baseCurrency: getBaseCurrency(),
      profile: {
        id: profile.id,
        displayName: profile.display_name,
        username: profile.username,
        bio: profile.bio,
        avatarColor: profile.avatar_color,
        role: profile.role,
        joinedAt: profile.joined_at,
        publicProfile: !!profile.public_profile,
        isSelf,
        status,
      },
      stats: {
        verifiedRevenue: stats.revenue,
        verifiedExpenses: stats.expenses,
        verifiedProfit: stats.profit,
        rank: stats.rank,
        level: level.level,
        xp: level.xp,
        xpProgress: level.progressPct,
        tasksCompleted: stats.tasksCompleted,
        streakCurrent: profile.streak_current,
        streakBest: profile.streak_best,
      },
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        category: p.category,
        kind: p.kind,
        status: p.status,
        startDate: p.startDate,
        revenue: p.revenue,
        expenses: p.expenses,
        profit: p.profit,
      })),
      achievements,
      history,
    });
  })
);

