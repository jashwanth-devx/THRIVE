import crypto from 'node:crypto';
import { Router } from 'express';
import { all, get, getSettings, run, tx } from '../db';
import { asyncRoute, HttpError, parseBody } from '../lib/http';
import { createNotification, ipOf, logAudit, requireAuth } from '../lib/auth';
import { convertToBase, round2 } from '../lib/finance';
import { queueRiskScan } from '../lib/verification';
import { addDaysKey, addMonthsKey, monthStartKey, nowIso, todayKey } from '../lib/time';
import { budgetSchema, habitCheckinSchema, habitSchema, recurringExpenseSchema } from '../../src/shared/validation';

function safeTimezone(tz: string | null | undefined): string {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Asia/Kolkata' }).format(new Date());
    return tz || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

function dayOfWeek(key: string): number {
  return (new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
}

function monthStartFor(dateKey: string): string {
  return monthStartKey(dateKey);
}

// ---------------------------------------------------------------------------
// Habits
// ---------------------------------------------------------------------------

export const habitsRouter = Router();
habitsRouter.use(requireAuth);

type HabitRow = {
  id: string;
  member_id: string;
  name: string;
  description: string | null;
  color: string;
  target_per_week: number;
  created_at: string;
  updated_at: string;
};

function computeHabitStats(dates: string[], createdDate: string, today: string, targetPerWeek: number) {
  const set = new Set(dates);
  const sorted = [...set].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    run = prev && addDaysKey(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  // Current streak counts from today, or from yesterday when today is not checked in yet.
  let cursor = set.has(today) ? today : set.has(addDaysKey(today, -1)) ? addDaysKey(today, -1) : null;
  let current = 0;
  while (cursor && set.has(cursor)) {
    current += 1;
    cursor = addDaysKey(cursor, -1);
  }
  const monday = addDaysKey(today, -dayOfWeek(today));
  const weeklyDone = dates.filter((d) => d >= monday && d <= today).length;
  const last30Start = addDaysKey(today, -29);
  const checkedLast30 = dates.filter((d) => d >= last30Start && d <= today).length;
  const createdKey = createdDate.slice(0, 10);
  const baseStart = createdKey > last30Start ? createdKey : last30Start;
  const activeDays = Math.max(1, Math.min(30, Math.round((new Date(`${today}T12:00:00Z`).getTime() - new Date(`${baseStart}T12:00:00Z`).getTime()) / 86400000) + 1));
  return {
    currentStreak: current,
    bestStreak: best,
    weeklyDone,
    weeklyTarget: targetPerWeek,
    weeklyMet: weeklyDone >= targetPerWeek,
    todayChecked: set.has(today),
    totalCheckins: dates.length,
    completionRate30: Math.min(100, Math.round((checkedLast30 / activeDays) * 100)),
  };
}

function listHabits(memberId: string, timezone: string) {
  const tz = safeTimezone(timezone);
  const today = todayKey(tz);
  const from = addDaysKey(today, -120);
  const rows = all<HabitRow>('SELECT * FROM habits WHERE member_id = ? AND archived_at IS NULL ORDER BY created_at ASC', memberId);
  const checkins = all<{ habit_id: string; checkin_date: string }>(
    'SELECT habit_id, checkin_date FROM habit_checkins WHERE member_id = ? AND checkin_date >= ? AND checkin_date <= ? ORDER BY checkin_date ASC',
    memberId,
    from,
    today
  );
  const byHabit = new Map<string, string[]>();
  for (const c of checkins) {
    const list = byHabit.get(c.habit_id) || [];
    list.push(c.checkin_date);
    byHabit.set(c.habit_id, list);
  }
  return {
    today,
    timezone: tz,
    habits: rows.map((h) => {
      const dates = byHabit.get(h.id) || [];
      return {
        id: h.id,
        name: h.name,
        description: h.description,
        color: h.color,
        targetPerWeek: h.target_per_week,
        createdAt: h.created_at,
        checkins: dates,
        stats: computeHabitStats(dates, h.created_at, today, h.target_per_week),
      };
    }),
  };
}

habitsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    res.json(listHabits(req.member!.id, req.member!.timezone));
  })
);

habitsRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(habitSchema, req.body ?? {});
    if (all('SELECT id FROM habits WHERE member_id = ? AND archived_at IS NULL', member.id).length >= 40) {
      throw new HttpError(422, 'You can track up to 40 active habits.', 'LIMIT_REACHED');
    }
    const id = crypto.randomUUID();
    const now = nowIso();
    run(
      'INSERT INTO habits (id, member_id, name, description, color, target_per_week, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id,
      member.id,
      body.name,
      body.description || null,
      body.color || '#a1a1aa',
      body.targetPerWeek,
      now,
      now
    );
    logAudit(member.id, 'habit.create', 'habit', id, { name: body.name }, ipOf(req));
    res.status(201).json(listHabits(member.id, member.timezone));
  })
);

habitsRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<HabitRow>('SELECT * FROM habits WHERE id = ? AND member_id = ? AND archived_at IS NULL', req.params.id, member.id);
    if (!existing) throw new HttpError(404, 'Habit not found.', 'NOT_FOUND');
    const body = parseBody(habitSchema, req.body ?? {});
    run(
      'UPDATE habits SET name = ?, description = ?, color = ?, target_per_week = ?, updated_at = ? WHERE id = ?',
      body.name,
      body.description || null,
      body.color || existing.color,
      body.targetPerWeek,
      nowIso(),
      existing.id
    );
    logAudit(member.id, 'habit.update', 'habit', existing.id, { name: body.name }, ipOf(req));
    res.json(listHabits(member.id, member.timezone));
  })
);

habitsRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<HabitRow>('SELECT * FROM habits WHERE id = ? AND member_id = ?', req.params.id, member.id);
    if (!existing) throw new HttpError(404, 'Habit not found.', 'NOT_FOUND');
    run('DELETE FROM habits WHERE id = ?', existing.id);
    logAudit(member.id, 'habit.delete', 'habit', existing.id, { name: existing.name }, ipOf(req));
    res.json(listHabits(member.id, member.timezone));
  })
);

habitsRouter.post(
  '/:id/checkins',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const habit = get<HabitRow>('SELECT * FROM habits WHERE id = ? AND member_id = ? AND archived_at IS NULL', req.params.id, member.id);
    if (!habit) throw new HttpError(404, 'Habit not found.', 'NOT_FOUND');
    const body = parseBody(habitCheckinSchema, req.body ?? {});
    const tz = safeTimezone(member.timezone);
    const today = todayKey(tz);
    const date = body.date || today;
    if (date > today) throw new HttpError(422, 'You cannot check in a habit for a future date in your timezone.', 'FUTURE_DATE');
    run(
      'INSERT INTO habit_checkins (id, habit_id, member_id, checkin_date, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(habit_id, checkin_date) DO NOTHING',
      crypto.randomUUID(),
      habit.id,
      member.id,
      date,
      nowIso()
    );
    res.json(listHabits(member.id, member.timezone));
  })
);

habitsRouter.delete(
  '/:id/checkins/:date',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const habit = get<HabitRow>('SELECT * FROM habits WHERE id = ? AND member_id = ?', req.params.id, member.id);
    if (!habit) throw new HttpError(404, 'Habit not found.', 'NOT_FOUND');
    const date = String(req.params.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(422, 'Invalid check-in date.', 'BAD_DATE');
    run('DELETE FROM habit_checkins WHERE habit_id = ? AND member_id = ? AND checkin_date = ?', habit.id, member.id, date);
    res.json(listHabits(member.id, member.timezone));
  })
);

// ---------------------------------------------------------------------------
// Budgets (tracked in the reporting currency)
// ---------------------------------------------------------------------------

export const budgetsRouter = Router();
budgetsRouter.use(requireAuth);

function budgetSummary(memberId: string, timezone: string) {
  const tz = safeTimezone(timezone);
  const today = todayKey(tz);
  const from = monthStartFor(today);
  const to = addMonthsKey(from, 1);
  const baseCurrency = getSettings().baseCurrency;
  const rows = all<{ id: string; category: string; monthly_limit: number; currency: string; updated_at: string }>(
    'SELECT id, category, monthly_limit, currency, updated_at FROM budgets WHERE member_id = ? ORDER BY category ASC',
    memberId
  );
  const spent = all<{ category: string | null; status: string; total: number }>(
    `SELECT category, status, COALESCE(SUM(COALESCE(converted_amount, amount)), 0) AS total
     FROM transactions
     WHERE member_id = ? AND type = 'expense' AND original_date >= ? AND original_date < ? AND status IN ('Pending','Under Review','Verified')
     GROUP BY category, status`,
    memberId,
    from,
    to
  );
  const spentMap = new Map<string, { verified: number; pending: number }>();
  for (const s of spent) {
    if (!s.category) continue;
    const entry = spentMap.get(s.category) || { verified: 0, pending: 0 };
    if (s.status === 'Verified') entry.verified += s.total;
    else entry.pending += s.total;
    spentMap.set(s.category, entry);
  }
  return {
    baseCurrency,
    month: from.slice(0, 7),
    range: { from, to: addDaysKey(to, -1) },
    budgets: rows.map((b) => {
      const used = spentMap.get(b.category) || { verified: 0, pending: 0 };
      const limit = round2(b.monthly_limit);
      return {
        id: b.id,
        category: b.category,
        monthlyLimit: limit,
        currency: b.currency,
        verifiedSpent: round2(used.verified),
        pendingSpent: round2(used.pending),
        utilization: limit > 0 ? round2((used.verified / limit) * 100) : 0,
        remaining: round2(limit - used.verified),
        updatedAt: b.updated_at,
      };
    }),
  };
}

budgetsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    res.json(budgetSummary(req.member!.id, req.member!.timezone));
  })
);

budgetsRouter.put(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(budgetSchema, req.body ?? {});
    const baseCurrency = getSettings().baseCurrency;
    const converted = await convertToBase(body.monthlyLimit, body.currency, baseCurrency);
    const now = nowIso();
    run(
      `INSERT INTO budgets (id, member_id, category, monthly_limit, currency, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(member_id, category) DO UPDATE SET monthly_limit = excluded.monthly_limit, currency = excluded.currency, updated_at = excluded.updated_at`,
      crypto.randomUUID(),
      member.id,
      body.category,
      converted.convertedAmount,
      baseCurrency,
      now,
      now
    );
    logAudit(member.id, 'budget.set', 'budget', null, { category: body.category, baseLimit: converted.convertedAmount, entered: { amount: body.monthlyLimit, currency: body.currency } }, ipOf(req));
    res.json(budgetSummary(member.id, member.timezone));
  })
);

budgetsRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; category: string }>('SELECT id, category FROM budgets WHERE id = ? AND member_id = ?', req.params.id, member.id);
    if (!existing) throw new HttpError(404, 'Budget not found.', 'NOT_FOUND');
    run('DELETE FROM budgets WHERE id = ?', existing.id);
    logAudit(member.id, 'budget.delete', 'budget', existing.id, { category: existing.category }, ipOf(req));
    res.json(budgetSummary(member.id, member.timezone));
  })
);

// ---------------------------------------------------------------------------
// Recurring expenses
// ---------------------------------------------------------------------------

export const recurringRouter = Router();
recurringRouter.use(requireAuth);

type RecurringRow = {
  id: string;
  member_id: string;
  project_id: string | null;
  category: string;
  amount: number;
  currency: 'INR' | 'USD';
  payment_method: string;
  description: string;
  frequency: 'weekly' | 'monthly' | 'yearly';
  next_date: string;
  end_date: string | null;
  is_active: number;
  last_run_date: string | null;
  created_at: string;
  updated_at: string;
};

function advanceDate(dateKey: string, frequency: 'weekly' | 'monthly' | 'yearly'): string {
  if (frequency === 'weekly') return addDaysKey(dateKey, 7);
  const [y, m, d] = dateKey.split('-').map(Number);
  const months = frequency === 'yearly' ? 12 : 1;
  const targetMonthIndex = m - 1 + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const daysInTarget = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const day = Math.min(d, daysInTarget);
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function makeRecurringRef(): string {
  return `REC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function generateDueRecurring(memberId: string, timezone: string): Promise<{ created: number; blockedByReceiptRule: boolean }> {
  const tz = safeTimezone(timezone);
  const today = todayKey(tz);
  const settings = getSettings();
  const due = all<RecurringRow>(
    "SELECT * FROM recurring_expenses WHERE member_id = ? AND is_active = 1 AND next_date <= ? AND (end_date IS NULL OR next_date <= end_date) ORDER BY next_date ASC",
    memberId,
    today
  );
  if (due.length === 0) return { created: 0, blockedByReceiptRule: false };
  // Recurring templates do not carry receipts. If receipts are mandatory, hold generation until the member adds them manually.
  if (settings.expenseRequireProof) return { created: 0, blockedByReceiptRule: true };
  let created = 0;
  for (const rule of due) {
    let next = rule.next_date;
    let occurrences = 0;
    while (next <= today && (!rule.end_date || next <= rule.end_date) && occurrences < 12) {
      const money = await convertToBase(rule.amount, rule.currency, settings.baseCurrency);
      const id = crypto.randomUUID();
      const now = nowIso();
      const ref = makeRecurringRef();
      tx(() => {
        run(
          `INSERT INTO transactions
           (id, ref, member_id, type, amount, currency, original_amount, original_currency, original_date, source, category, project_id, payment_method,
            description, notes, status, rate_to_base, rate_date, converted_amount, base_currency, created_at, updated_at)
           VALUES (?, ?, ?, 'expense', ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?, ?, ?)`,
          id,
          ref,
          memberId,
          rule.amount,
          rule.currency,
          rule.amount,
          rule.currency,
          next,
          rule.category,
          rule.project_id,
          rule.payment_method,
          `Recurring: ${rule.description}`,
          `Generated from recurring expense template ${rule.id}. Edit the template to change future entries.`,
          money.rateToBase,
          money.rateDate,
          money.convertedAmount,
          money.baseCurrency,
          now,
          now
        );
        next = advanceDate(next, rule.frequency);
        run(
          'UPDATE recurring_expenses SET next_date = ?, last_run_date = ?, is_active = CASE WHEN end_date IS NOT NULL AND ? > end_date THEN 0 ELSE is_active END, updated_at = ? WHERE id = ?',
          next,
          next,
          next,
          now,
          rule.id
        );
      });
      logAudit(memberId, 'recurring.generate', 'transaction', id, { templateId: rule.id, date: next, ref }, undefined);
      queueRiskScan(id);
      created += 1;
      occurrences += 1;
    }
    if (next > today) {
      run('UPDATE recurring_expenses SET next_date = ?, updated_at = ? WHERE id = ?', next, nowIso(), rule.id);
    }
  }
  if (created > 0) {
    createNotification(
      memberId,
      'proof',
      `${created} recurring expense${created === 1 ? '' : 's'} created`,
      'Generated recurring expenses are Pending until you add any required receipt and an administrator reviews them.',
      '/app/expenses'
    );
  }
  return { created, blockedByReceiptRule: false };
}

function listRecurring(memberId: string) {
  const rows = all<RecurringRow & { project_name?: string | null }>(
    `SELECT r.*, p.name AS project_name FROM recurring_expenses r LEFT JOIN projects p ON p.id = r.project_id
     WHERE r.member_id = ? ORDER BY r.is_active DESC, r.next_date ASC`,
    memberId
  );
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name || null,
    category: r.category,
    amount: r.amount,
    currency: r.currency,
    paymentMethod: r.payment_method,
    description: r.description,
    frequency: r.frequency,
    nextDate: r.next_date,
    endDate: r.end_date,
    isActive: !!r.is_active,
    lastRunDate: r.last_run_date,
    createdAt: r.created_at,
  }));
}

async function recurringPayload(memberId: string, timezone: string) {
  const result = await generateDueRecurring(memberId, timezone);
  return { recurring: listRecurring(memberId), ...result, receiptsRequired: getSettings().expenseRequireProof };
}

recurringRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    res.json(await recurringPayload(req.member!.id, req.member!.timezone));
  })
);

recurringRouter.post(
  '/run',
  asyncRoute(async (req, res) => {
    res.json(await recurringPayload(req.member!.id, req.member!.timezone));
  })
);

recurringRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(recurringExpenseSchema, req.body ?? {});
    if (body.projectId) {
      const project = get<{ id: string; owner_id: string }>('SELECT id, owner_id FROM projects WHERE id = ?', body.projectId);
      const collab = get<{ project_id: string }>('SELECT project_id FROM project_members WHERE project_id = ? AND member_id = ?', body.projectId, member.id);
      if (!project || (project.owner_id !== member.id && !collab)) throw new HttpError(403, 'You cannot link this project.', 'FORBIDDEN');
    }
    if (body.endDate && body.endDate < body.nextDate) {
      throw new HttpError(422, 'The end date cannot be before the next date.', 'VALIDATION_ERROR', { endDate: 'End date must be on or after the next date.' });
    }
    const id = crypto.randomUUID();
    const now = nowIso();
    run(
      `INSERT INTO recurring_expenses (id, member_id, project_id, category, amount, currency, payment_method, description, frequency, next_date, end_date, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      id,
      member.id,
      body.projectId || null,
      body.category,
      body.amount,
      body.currency,
      body.paymentMethod,
      body.description,
      body.frequency,
      body.nextDate,
      body.endDate || null,
      now,
      now
    );
    logAudit(member.id, 'recurring.create', 'recurring_expense', id, { category: body.category, amount: body.amount, currency: body.currency, frequency: body.frequency }, ipOf(req));
    res.status(201).json(await recurringPayload(member.id, member.timezone));
  })
);

recurringRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<RecurringRow>('SELECT * FROM recurring_expenses WHERE id = ? AND member_id = ?', req.params.id, member.id);
    if (!existing) throw new HttpError(404, 'Recurring expense not found.', 'NOT_FOUND');
    const body = parseBody(recurringExpenseSchema, req.body ?? {});
    if (body.endDate && body.endDate < body.nextDate) {
      throw new HttpError(422, 'The end date cannot be before the next date.', 'VALIDATION_ERROR', { endDate: 'End date must be on or after the next date.' });
    }
    run(
      `UPDATE recurring_expenses SET project_id = ?, category = ?, amount = ?, currency = ?, payment_method = ?, description = ?, frequency = ?,
         next_date = ?, end_date = ?, is_active = ?, updated_at = ? WHERE id = ?`,
      body.projectId || null,
      body.category,
      body.amount,
      body.currency,
      body.paymentMethod,
      body.description,
      body.frequency,
      body.nextDate,
      body.endDate || null,
      body.isActive === false ? 0 : 1,
      nowIso(),
      existing.id
    );
    logAudit(member.id, 'recurring.update', 'recurring_expense', existing.id, { isActive: body.isActive !== false }, ipOf(req));
    res.json(await recurringPayload(member.id, member.timezone));
  })
);

recurringRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<RecurringRow>('SELECT * FROM recurring_expenses WHERE id = ? AND member_id = ?', req.params.id, member.id);
    if (!existing) throw new HttpError(404, 'Recurring expense not found.', 'NOT_FOUND');
    run('DELETE FROM recurring_expenses WHERE id = ?', existing.id);
    logAudit(member.id, 'recurring.delete', 'recurring_expense', existing.id, { description: existing.description }, ipOf(req));
    res.json(await recurringPayload(member.id, member.timezone));
  })
);
