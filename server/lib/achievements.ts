import crypto from 'node:crypto';
import { all, get, run } from '../db';
import { createNotification, findProfileById, toMember } from './auth';
import { addDaysKey, nowIso, todayKey } from './time';
import type { Achievement } from '../../src/shared/types';

export const ACHIEVEMENT_DEFS = [
  { code: 'first_verified', title: 'First Verified Earning', description: 'Get your first income record verified by a reviewer.', icon: 'BadgeCheck', xp: 100, tier: 'bronze' },
  { code: 'first_customer', title: 'First Customer', description: 'Record a verified earning with a named customer.', icon: 'UserPlus', xp: 80, tier: 'bronze' },
  { code: 'first_business', title: 'First Business', description: 'Create your first business or project.', icon: 'Briefcase', xp: 60, tier: 'bronze' },
  { code: 'tasks_10', title: 'Ten Tasks Done', description: 'Complete ten tasks.', icon: 'ListChecks', xp: 100, tier: 'silver' },
  { code: 'streak_7', title: 'Seven-Day Consistency', description: 'Log work for seven days in a row.', icon: 'Flame', xp: 120, tier: 'silver' },
  { code: 'streak_30', title: 'Thirty-Day Consistency', description: 'Log work for thirty days in a row.', icon: 'Flame', xp: 300, tier: 'gold' },
  { code: 'first_profit', title: 'First Profit', description: 'Reach positive verified profit.', icon: 'TrendingUp', xp: 100, tier: 'bronze' },
  { code: 'first_usd_100', title: 'First $100', description: 'Verify $100 in USD earnings.', icon: 'DollarSign', xp: 80, tier: 'silver' },
  { code: 'first_inr_10000', title: 'First ₹10,000', description: 'Verify ₹10,000 in INR earnings.', icon: 'IndianRupee', xp: 80, tier: 'silver' },
  { code: 'first_inr_lakh', title: 'First ₹1 Lakh', description: 'Verify ₹1,00,000 in INR earnings.', icon: 'Trophy', xp: 250, tier: 'gold' },
  { code: 'goal_monthly', title: 'Monthly Goal Completed', description: 'Complete a monthly goal.', icon: 'Target', xp: 100, tier: 'silver' },
  { code: 'weekly_champion', title: 'Weekly Champion', description: 'Finish first on weekly verified profit.', icon: 'Crown', xp: 150, tier: 'gold' },
] as const;

export interface LevelInfo {
  level: number;
  xp: number;
  levelStartXp: number;
  nextLevelXp: number;
  progressPct: number;
}

export function levelFromXp(xp: number): LevelInfo {
  const safeXp = Math.max(0, Math.floor(xp));
  const level = Math.floor(Math.sqrt(safeXp / 100)) + 1;
  const levelStartXp = 100 * (level - 1) * (level - 1);
  const nextLevelXp = 100 * level * level;
  const span = Math.max(1, nextLevelXp - levelStartXp);
  return {
    level,
    xp: safeXp,
    levelStartXp,
    nextLevelXp,
    progressPct: Math.min(100, Math.round(((safeXp - levelStartXp) / span) * 100)),
  };
}

function toAchievement(row: {
  id: string;
  code: string;
  title: string;
  description: string;
  icon: string;
  xp: number;
  tier: string;
  earned_at?: string | null;
}): Achievement {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    icon: row.icon,
    xp: row.xp,
    tier: row.tier,
    earnedAt: row.earned_at ?? null,
  };
}

export function listAchievementsForMember(memberId: string): Achievement[] {
  const rows = all<{
    id: string;
    code: string;
    title: string;
    description: string;
    icon: string;
    xp: number;
    tier: string;
    earned_at: string | null;
  }>(
    `SELECT a.*, ma.earned_at FROM achievements a
     LEFT JOIN member_achievements ma ON ma.achievement_id = a.id AND ma.member_id = ?
     ORDER BY (ma.earned_at IS NULL), ma.earned_at DESC, a.xp DESC`,
    memberId
  );
  return rows.map(toAchievement);
}

export function syncXp(memberId: string): number {
  const row = get<{ xp: number | null }>(
    `SELECT COALESCE(SUM(a.xp), 0) AS xp FROM member_achievements ma JOIN achievements a ON a.id = ma.achievement_id WHERE ma.member_id = ?`,
    memberId
  );
  const xp = Math.round(row?.xp ?? 0);
  run('UPDATE profiles SET xp = ?, updated_at = ? WHERE id = ?', xp, nowIso(), memberId);
  return xp;
}

/** Award one achievement. Returns the achievement if it is newly earned, otherwise null. */
export function awardAchievementByCode(memberId: string, code: string, options?: { silent?: boolean }): Achievement | null {
  const def = get<{ id: string; code: string; title: string; description: string; icon: string; xp: number; tier: string }>(
    'SELECT * FROM achievements WHERE code = ?',
    code
  );
  if (!def) return null;
  const profile = findProfileById(memberId);
  if (!profile || profile.status !== 'active') return null;
  const inserted = run(
    'INSERT OR IGNORE INTO member_achievements (member_id, achievement_id, earned_at) VALUES (?, ?, ?)',
    memberId,
    def.id,
    nowIso()
  );
  if (inserted.changes === 0) return null;
  syncXp(memberId);
  const earned = { ...toAchievement({ ...def, earned_at: nowIso() }) };
  if (!options?.silent) {
    createNotification(
      memberId,
      'achievement',
      `Achievement unlocked: ${def.title}`,
      `${def.description} You earned ${def.xp} XP. XP is for productivity only and is not money.`,
      '/app/achievements'
    );
    if (profile.public_profile) {
      const member = toMember(findProfileById(memberId)!);
      const xp = levelFromXp(syncXp(memberId));
      run(
        'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
        crypto.randomUUID(),
        memberId,
        'achievement',
        `${member.displayName} unlocked “${def.title}”`,
        `Reached Level ${xp.level} and earned a new productivity badge.`,
        `/m/${member.username}`,
        nowIso()
      );
    }
  }
  return earned;
}

function verifiedRevenueInCurrency(memberId: string, currency: string): number {
  const row = get<{ total: number | null }>(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM transactions
     WHERE member_id = ? AND type = 'income' AND status = 'Verified' AND currency = ?`,
    memberId,
    currency
  );
  return row?.total ?? 0;
}

export function recomputeMemberStreak(memberId: string): { current: number; best: number; lastDate: string | null } {
  const rows = all<{ d: string }>(
    'SELECT DISTINCT activity_date AS d FROM activities WHERE member_id = ? ORDER BY activity_date DESC',
    memberId
  );
  const dates = rows.map((r) => r.d);
  if (dates.length === 0) {
    run('UPDATE profiles SET streak_current = 0, last_activity_date = NULL, updated_at = ? WHERE id = ?', nowIso(), memberId);
    return { current: 0, best: 0, lastDate: null };
  }
  const today = todayKey();
  const yesterday = addDaysKey(today, -1);
  let current = 0;
  if (dates[0] === today || dates[0] === yesterday) {
    let cursor = dates[0];
    for (const d of dates) {
      if (d === cursor) {
        current++;
        cursor = addDaysKey(cursor, -1);
      } else if (d < cursor) {
        break;
      }
    }
  }
  let bestRun = 1;
  let runLength = 1;
  for (let i = 1; i < dates.length; i++) {
    if (addDaysKey(dates[i], 1) === dates[i - 1]) runLength++;
    else runLength = 1;
    if (runLength > bestRun) bestRun = runLength;
  }
  const profile = findProfileById(memberId);
  const best = Math.max(profile?.streak_best ?? 0, bestRun, current);
  run(
    'UPDATE profiles SET streak_current = ?, streak_best = ?, last_activity_date = ?, updated_at = ? WHERE id = ?',
    current,
    best,
    dates[0],
    nowIso(),
    memberId
  );
  return { current, best, lastDate: dates[0] };
}

/** Recompute criteria-based achievements. Never treats XP as money. */
export function evaluateAchievements(memberId: string): Achievement[] {
  const newlyEarned: Achievement[] = [];
  const profile = findProfileById(memberId);
  if (!profile) return newlyEarned;

  const verifiedIncomeCount =
    get<{ c: number }>("SELECT COUNT(*) AS c FROM transactions WHERE member_id = ? AND type='income' AND status='Verified'", memberId)?.c ?? 0;
  const namedCustomers =
    get<{ c: number }>(
      "SELECT COUNT(DISTINCT lower(customer_name)) AS c FROM transactions WHERE member_id = ? AND type='income' AND status='Verified' AND customer_name IS NOT NULL AND trim(customer_name) <> ''",
      memberId
    )?.c ?? 0;
  const projects =
    get<{ c: number }>('SELECT COUNT(*) AS c FROM projects WHERE owner_id = ? AND archived_at IS NULL', memberId)?.c ?? 0;
  const tasksDone =
    get<{ c: number }>("SELECT COUNT(*) AS c FROM tasks WHERE member_id = ? AND status='Completed'", memberId)?.c ?? 0;
  const revenue =
    get<{ total: number | null }>(
      `SELECT COALESCE(SUM(CASE WHEN type='income' THEN converted_amount ELSE 0 END), 0) AS total
       FROM transactions WHERE member_id = ? AND status='Verified'`,
      memberId
    )?.total ?? 0;
  const expenses =
    get<{ total: number | null }>(
      "SELECT COALESCE(SUM(converted_amount), 0) AS total FROM transactions WHERE member_id = ? AND status='Verified' AND type='expense'",
      memberId
    )?.total ?? 0;
  const monthlyGoals =
    get<{ c: number }>(
      "SELECT COUNT(*) AS c FROM goals WHERE member_id = ? AND status='Completed' AND goal_type='Monthly'",
      memberId
    )?.c ?? 0;

  const criteria: Record<string, boolean> = {
    first_verified: verifiedIncomeCount >= 1,
    first_customer: namedCustomers >= 1,
    first_business: projects >= 1,
    tasks_10: tasksDone >= 10,
    streak_7: profile.streak_best >= 7,
    streak_30: profile.streak_best >= 30,
    first_profit: revenue - expenses > 0,
    first_usd_100: verifiedRevenueInCurrency(memberId, 'USD') >= 100,
    first_inr_10000: verifiedRevenueInCurrency(memberId, 'INR') >= 10000,
    first_inr_lakh: verifiedRevenueInCurrency(memberId, 'INR') >= 100000,
    goal_monthly: monthlyGoals >= 1,
  };

  for (const def of ACHIEVEMENT_DEFS) {
    if (criteria[def.code]) {
      const earned = awardAchievementByCode(memberId, def.code);
      if (earned) newlyEarned.push(earned);
    }
  }
  return newlyEarned;
}
