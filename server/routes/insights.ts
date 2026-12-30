import { Router } from 'express';
import { all, get } from '../db';
import { asyncRoute, HttpError } from '../lib/http';
import { ipOf, isAdmin, logAudit, requireAuth } from '../lib/auth';
import {
  TX_SELECT,
  attachTransactionDetails,
  serializeEvent,
  serializeTransaction,
  type TxRow,
} from '../lib/serializers';
import { getAnalytics, getLeaderboard, getMemberRank } from '../lib/finance';
import { listAchievementsForMember } from '../lib/achievements';
import { rangeFromPreset, todayKey } from '../lib/time';
import {
  LEADERBOARD_METRICS,
  LEADERBOARD_PERIODS,
  type LeaderboardMetric,
} from '../../src/shared/validation';
import type { DashboardPayload } from '../../src/shared/types';
import { checkDeadlineNotifications, goalFromRow, taskFromRow } from './workspace';

export const insightsRouter = Router();
insightsRouter.use(requireAuth);

function getRange(req: { query: Record<string, unknown> }) {
  return rangeFromPreset(
    String(req.query.range || 'month'),
    typeof req.query.from === 'string' ? req.query.from : undefined,
    typeof req.query.to === 'string' ? req.query.to : undefined
  );
}

insightsRouter.get(
  '/dashboard',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const admin = isAdmin(member);
    const range = getRange(req);
    const analytics = getAnalytics(member.id, null, range);
    const today = todayKey();
    const rank = getMemberRank(member.id);
    checkDeadlineNotifications(member.id);

    const todayTasks = all<Parameters<typeof taskFromRow>[0]>(
      `SELECT t.*, pr.name AS project_name FROM tasks t LEFT JOIN projects pr ON pr.id = t.project_id
       WHERE t.member_id = ? AND t.status NOT IN ('Completed','Cancelled') AND t.due_date IS NOT NULL AND t.due_date <= ?
       ORDER BY t.due_date ASC, CASE t.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END LIMIT 6`,
      member.id,
      today
    ).map(taskFromRow);

    const txRows = all<TxRow>(
      `${TX_SELECT} WHERE t.member_id = ? AND t.status <> 'Draft' ORDER BY t.created_at DESC LIMIT 6`,
      member.id
    );
    let recentTransactions = attachTransactionDetails(txRows.map(serializeTransaction), { includeFlags: false, includeOcr: false });
    recentTransactions = recentTransactions.map((t) => ({ ...t, verificationConfidence: null }));

    const pendingReviewCount = admin
      ? get<{ c: number }>("SELECT COUNT(*) AS c FROM transactions WHERE status IN ('Pending','Under Review') AND member_id <> ? AND status <> 'Draft'", member.id)?.c ?? 0
      : 0;
    const myPendingCount =
      get<{ c: number }>("SELECT COUNT(*) AS c FROM transactions WHERE member_id = ? AND status IN ('Pending','Under Review','Disputed')", member.id)?.c ?? 0;

    const weeklyGoals = all<Parameters<typeof goalFromRow>[0]>(
      `SELECT g.*, p.display_name AS member_name, pr.name AS project_name FROM goals g JOIN profiles p ON p.id = g.member_id LEFT JOIN projects pr ON pr.id = g.project_id
       WHERE g.member_id = ? AND g.goal_type = 'Weekly' AND g.status = 'Active' ORDER BY g.deadline IS NULL, g.deadline ASC LIMIT 4`,
      member.id
    ).map(goalFromRow);

    const recentAchievements = listAchievementsForMember(member.id)
      .filter((a) => a.earnedAt)
      .slice(0, 4);

    const community = all<Parameters<typeof serializeEvent>[0]>(
      `SELECT e.*, p.display_name, p.username, p.avatar_color FROM community_events e LEFT JOIN profiles p ON p.id = e.member_id
       WHERE ${admin ? '1 = 1' : '(e.is_public = 1 OR e.member_id = ?)'}
       ORDER BY e.created_at DESC LIMIT 5`,
      ...(admin ? [] : [member.id])
    ).map(serializeEvent);

    const nextMilestoneRow = get<Parameters<typeof goalFromRow>[0]>(
      `SELECT g.*, p.display_name AS member_name, pr.name AS project_name FROM goals g JOIN profiles p ON p.id = g.member_id LEFT JOIN projects pr ON pr.id = g.project_id
       WHERE g.member_id = ? AND g.status = 'Active' AND g.deadline IS NOT NULL AND g.deadline >= ? ORDER BY g.deadline ASC LIMIT 1`,
      member.id,
      today
    );
    const nextMilestone = nextMilestoneRow ? goalFromRow(nextMilestoneRow) : null;

    const payload: DashboardPayload = {
      analytics,
      leaderboard: { rank: rank.rank, total: rank.total, metric: 'Verified profit (all time)' },
      todayTasks,
      recentTransactions,
      pendingReviewCount,
      myPendingCount,
      weeklyGoals,
      recentAchievements,
      community,
      nextMilestone,
    };
    res.json(payload);
  })
);

insightsRouter.get(
  '/analytics',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const range = getRange(req);
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : null;
    if (projectId) {
      const project = get<{ id: string; owner_id: string }>('SELECT id, owner_id FROM projects WHERE id = ?', projectId);
      if (!project) throw new HttpError(404, 'Project not found.', 'NOT_FOUND');
      const collab = get<{ project_id: string }>('SELECT project_id FROM project_members WHERE project_id = ? AND member_id = ?', projectId, member.id);
      if (project.owner_id !== member.id && !collab) {
        throw new HttpError(403, 'You can only analyse projects you own or collaborate on.', 'FORBIDDEN');
      }
    }
    res.json(getAnalytics(member.id, projectId, range));
  })
);

insightsRouter.get(
  '/leaderboards',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const periodRaw = String(req.query.period || 'weekly');
    const metricRaw = String(req.query.metric || 'performance');
    if (!(LEADERBOARD_PERIODS as readonly string[]).includes(periodRaw)) {
      throw new HttpError(422, 'Unknown leaderboard period.', 'BAD_PERIOD');
    }
    if (!(LEADERBOARD_METRICS as readonly string[]).includes(metricRaw)) {
      throw new HttpError(422, 'Unknown leaderboard metric.', 'BAD_METRIC');
    }
    const anchor = typeof req.query.anchor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.anchor) ? req.query.anchor : todayKey();
    // Quarterly uses the stored three-month 'season' period buckets (Q1–Q4).
    const periodType = (periodRaw === 'quarterly' ? 'season' : periodRaw) as 'daily' | 'weekly' | 'monthly' | 'season' | 'all_time';
    const result = getLeaderboard(periodType, metricRaw as LeaderboardMetric, anchor);
    const myRow = result.rows.find((r) => r.memberId === member.id) || null;
    res.json({ ...result, myRow, today: todayKey() });
  })
);

insightsRouter.get(
  '/finance/summary',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const range = getRange(req);
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : null;
    if (projectId) {
      const project = get<{ id: string; owner_id: string }>('SELECT id, owner_id FROM projects WHERE id = ?', projectId);
      if (!project) throw new HttpError(404, 'Project not found.', 'NOT_FOUND');
      const collab = get<{ project_id: string }>('SELECT project_id FROM project_members WHERE project_id = ? AND member_id = ?', projectId, member.id);
      if (project.owner_id !== member.id && !collab) throw new HttpError(403, 'You can only summarise projects you own or collaborate on.', 'FORBIDDEN');
    }
    const currency = typeof req.query.currency === 'string' && ['INR', 'USD'].includes(req.query.currency) ? req.query.currency : null;
    const where = ['t.member_id = ?', 't.original_date >= ?', 't.original_date <= ?'];
    const params: (string | number)[] = [member.id, range.from, range.to];
    if (projectId) {
      where.push('t.project_id = ?');
      params.push(projectId);
    }
    if (currency) {
      where.push('t.original_currency = ?');
      params.push(currency);
    }
    const rows = all<{ type: string; status: string; currency: string; c: number; original_total: number; converted_total: number }>(
      `SELECT t.type, t.status, t.original_currency AS currency, COUNT(*) AS c,
              COALESCE(SUM(t.original_amount), 0) AS original_total,
              COALESCE(SUM(COALESCE(t.converted_amount, t.amount)), 0) AS converted_total
       FROM transactions t WHERE ${where.join(' AND ')} AND t.status <> 'Draft'
       GROUP BY t.type, t.status, t.original_currency`,
      ...params
    );
    const groups: Record<string, Record<string, { count: number; total: number; originals: Record<string, number> }>> = { income: {}, expense: {}, reversal: {} };
    for (const row of rows) {
      const group = (groups[row.type] ||= {});
      const entry = (group[row.status] ||= { count: 0, total: 0, originals: {} });
      entry.count += row.c;
      entry.total += row.converted_total;
      entry.originals[row.currency] = (entry.originals[row.currency] || 0) + row.original_total;
    }
    res.json({
      baseCurrency: getAnalytics(member.id, projectId, range).baseCurrency,
      range,
      currencyFilter: currency,
      groups,
    });
  })
);

insightsRouter.get(
  '/account/backup',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const profile = get<{
      id: string;
      email: string;
      display_name: string;
      username: string;
      bio: string | null;
      role: string;
      display_currency: string;
      timezone: string;
      joined_at: string;
    }>('SELECT id, email, display_name, username, bio, role, display_currency, timezone, joined_at FROM profiles WHERE id = ?', member.id);
    if (!profile) throw new HttpError(404, 'Profile not found.', 'NOT_FOUND');
    const transactions = all(
      `SELECT t.* FROM transactions t WHERE t.member_id = ? ORDER BY t.original_date DESC`,
      member.id
    );
    const backup = {
      exportedAt: new Date().toISOString(),
      format: 'thrive-account-backup-v1',
      notice: 'Personal account data export. Original financial records and proof metadata are included for your own records. Proof files themselves are not embedded in this JSON file; download them individually from the transaction page.',
      profile: {
        email: profile.email,
        displayName: profile.display_name,
        username: profile.username,
        bio: profile.bio,
        role: profile.role,
        displayCurrency: profile.display_currency,
        timezone: profile.timezone,
        joinedAt: profile.joined_at,
      },
      projects: all('SELECT * FROM projects WHERE owner_id = ? ORDER BY created_at ASC', member.id),
      transactions,
      tasks: all('SELECT * FROM tasks WHERE member_id = ? ORDER BY created_at ASC', member.id),
      goals: all('SELECT * FROM goals WHERE member_id = ? ORDER BY created_at ASC', member.id),
      activities: all('SELECT * FROM activities WHERE member_id = ? ORDER BY activity_date DESC', member.id),
      habits: all('SELECT * FROM habits WHERE member_id = ?', member.id),
      habitCheckins: all('SELECT habit_id, checkin_date FROM habit_checkins WHERE member_id = ? ORDER BY checkin_date DESC', member.id),
      budgets: all('SELECT category, monthly_limit, currency, updated_at FROM budgets WHERE member_id = ?', member.id),
      recurringExpenses: all('SELECT * FROM recurring_expenses WHERE member_id = ?', member.id),
    };
    logAudit(member.id, 'account.backup_export', 'profile', member.id, null, ipOf(req));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="thrive-backup-${todayKey()}.json"`);
    res.send(JSON.stringify(backup, null, 2));
  })
);

void ipOf;
