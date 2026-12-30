import crypto from 'node:crypto';
import { Router } from 'express';
import { all, get, run } from '../db';
import { asyncRoute, HttpError, parseBody } from '../lib/http';
import { createNotification, getPrefs, ipOf, isAdmin, logAudit, requireAuth } from '../lib/auth';
import {
  TX_SELECT,
  attachTransactionDetails,
  projectSelect,
  serializeEvent,
  serializeNotification,
  serializeProject,
  serializeTransaction,
  type TxRow,
} from '../lib/serializers';
import { getAnalytics, getBaseCurrency } from '../lib/finance';
import {
  evaluateAchievements,
  levelFromXp,
  listAchievementsForMember,
  recomputeMemberStreak,
} from '../lib/achievements';
import { addDaysKey, daysBetween, getPeriod, nowIso, todayKey, zonedDateTimeToUtc } from '../lib/time';
import {
  activitySchema,
  communityCommentSchema,
  communityLikeSchema,
  goalSchema,
  projectSchema,
  taskSchema,
} from '../../src/shared/validation';
import type { ActivityItem, GoalItem, TaskItem } from '../../src/shared/types';

// ---------------------------------------------------------------------------
// Small serializers + access helpers
// ---------------------------------------------------------------------------

export function taskFromRow(row: {
  id: string;
  member_id: string;
  project_id: string | null;
  project_name?: string | null;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: string;
  status: string;
  estimated_minutes: number;
  actual_minutes: number;
  private_notes: string | null;
  completed_at: string | null;
  created_at: string;
}): TaskItem {
  return {
    id: row.id,
    memberId: row.member_id,
    projectId: row.project_id,
    projectName: row.project_name || null,
    title: row.title,
    description: row.description,
    dueDate: row.due_date,
    priority: row.priority,
    status: row.status,
    estimatedMinutes: row.estimated_minutes,
    actualMinutes: row.actual_minutes,
    privateNotes: row.private_notes,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

export function activityFromRow(row: {
  id: string;
  member_id: string;
  activity_date: string;
  activity_time: string | null;
  category: string;
  description: string;
  project_id: string | null;
  project_name?: string | null;
  duration_minutes: number;
  status: string;
  private_notes: string | null;
  leads: number;
  contacts: number;
  sales: number;
  products_launched: number;
  created_at: string;
}): ActivityItem {
  return {
    id: row.id,
    memberId: row.member_id,
    activityDate: row.activity_date,
    activityTime: row.activity_time,
    category: row.category,
    description: row.description,
    projectId: row.project_id,
    projectName: row.project_name || null,
    durationMinutes: row.duration_minutes,
    status: row.status,
    privateNotes: row.private_notes,
    leads: row.leads,
    contacts: row.contacts,
    sales: row.sales,
    productsLaunched: row.products_launched,
    createdAt: row.created_at,
  };
}

export function goalFromRow(row: {
  id: string;
  member_id: string;
  member_name?: string;
  project_id: string | null;
  project_name?: string | null;
  title: string;
  description: string | null;
  goal_type: string;
  target_value: number;
  current_value: number;
  unit: string;
  deadline: string | null;
  status: string;
  visibility: string;
  is_challenge: number;
  completed_at: string | null;
  created_at: string;
}): GoalItem {
  return {
    id: row.id,
    memberId: row.member_id,
    memberName: row.member_name,
    projectId: row.project_id,
    projectName: row.project_name || null,
    title: row.title,
    description: row.description,
    goalType: row.goal_type,
    targetValue: row.target_value,
    currentValue: row.current_value,
    unit: row.unit,
    deadline: row.deadline,
    status: row.status,
    visibility: row.visibility,
    isChallenge: !!row.is_challenge,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

function assertProjectAccess(memberId: string, projectId: string | undefined, allowArchived = false): void {
  if (!projectId) return;
  const project = get<{ id: string; owner_id: string; archived_at: string | null }>(
    'SELECT id, owner_id, archived_at FROM projects WHERE id = ?',
    projectId
  );
  if (!project || (!allowArchived && project.archived_at)) {
    throw new HttpError(422, 'Choose an active business or project.', 'VALIDATION_ERROR', {
      projectId: 'Choose an active business or project.',
    });
  }
  if (project.owner_id === memberId) return;
  const collab = get<{ project_id: string }>('SELECT project_id FROM project_members WHERE project_id = ? AND member_id = ?', projectId, memberId);
  if (!collab) {
    throw new HttpError(403, 'You can only link records to projects you own or collaborate on.', 'PROJECT_ACCESS');
  }
}

function activityProjectIds(projectId: string | undefined): void {
  // placeholder to keep the access helper close to routes
  void projectId;
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export const projectsRouter = Router();
projectsRouter.use(requireAuth);

projectsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const admin = isAdmin(member);
    const scope = String(req.query.scope || 'mine');
    const includeArchived = String(req.query.includeArchived || '') === '1' || String(req.query.includeArchived) === 'true';
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (scope === 'all' && admin) {
      // all projects
    } else if (scope === 'public') {
      where.push("pr.is_public = 1 AND pr.archived_at IS NULL");
    } else {
      where.push('(pr.owner_id = ? OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = pr.id AND pm.member_id = ?))');
      params.push(member.id, member.id);
      if (admin && scope === 'mine') {
        // admin's own projects only
      }
    }
    if (!includeArchived) where.push('pr.archived_at IS NULL');
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    if (status) {
      where.push('pr.status = ?');
      params.push(status);
    }
    const rows = all<Parameters<typeof serializeProject>[0]>(
      `${projectSelect()} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY pr.archived_at IS NOT NULL, pr.updated_at DESC`,
      ...params
    );
    res.json({ projects: rows.map(serializeProject) });
  })
);

projectsRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(projectSchema, req.body ?? {});
    const id = crypto.randomUUID();
    const now = nowIso();
    run(
      `INSERT INTO projects (id, owner_id, name, description, logo, category, kind, start_date, status, startup_cost, currency, is_public, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      member.id,
      body.name,
      body.description || null,
      body.logo || null,
      body.category || null,
      body.kind,
      body.startDate,
      body.status,
      body.startupCost,
      body.currency,
      body.isPublic ? 1 : 0,
      now,
      now
    );
    logAudit(member.id, 'project.create', 'project', id, { name: body.name, kind: body.kind }, ipOf(req));
    const profile = get<{ public_profile: number; username: string }>('SELECT public_profile, username FROM profiles WHERE id = ?', member.id);
    if (profile?.public_profile) {
      run(
        'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
        crypto.randomUUID(),
        member.id,
        body.kind === 'Business' ? 'business_launched' : 'project_launched',
        `${member.displayName} launched a new ${body.kind === 'Business' ? 'business' : 'project'}: ${body.name}`,
        body.description ? body.description.slice(0, 180) : `${body.kind} added to their workspace.`,
        `/m/${profile.username}`,
        now
      );
    }
    const newlyEarned = evaluateAchievements(member.id);
    res.status(201).json({ project: serializeProject({ ...get<Parameters<typeof serializeProject>[0]>('SELECT * FROM projects WHERE id = ?', id)!, owner_name: member.displayName }), newlyEarned });
  })
);

projectsRouter.get(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const project = get<Parameters<typeof serializeProject>[0]>(`${projectSelect()} WHERE pr.id = ?`, req.params.id);
    if (!project) throw new HttpError(404, 'Project not found.', 'NOT_FOUND');
    const isOwner = project.owner_id === member.id;
    const admin = isAdmin(member);
    const collab = get<{ project_id: string }>('SELECT project_id FROM project_members WHERE project_id = ? AND member_id = ?', project.id, member.id);
    const canManage = isOwner || admin;
    const canSeePrivate = isOwner || admin || !!collab;
    if (!canSeePrivate && (!project.is_public || project.archived_at)) {
      throw new HttpError(404, 'Project not found.', 'NOT_FOUND');
    }
    const serialized = serializeProject(project);
    let tasks: TaskItem[] = [];
    let transactions: ReturnType<typeof serializeTransaction>[] = [];
    let analytics = null;
    if (canSeePrivate) {
      tasks = all<Parameters<typeof taskFromRow>[0]>(
        `SELECT t.*, pr.name AS project_name FROM tasks t LEFT JOIN projects pr ON pr.id = t.project_id WHERE t.project_id = ? ORDER BY (t.status = 'Completed'), t.due_date IS NULL, t.due_date ASC, t.created_at DESC`,
        project.id
      ).map(taskFromRow);
      const txRows = all<TxRow>(
        `${TX_SELECT} WHERE t.project_id = ? AND (t.status <> 'Draft' OR t.member_id = ?) ORDER BY t.original_date DESC, t.created_at DESC LIMIT 25`,
        project.id,
        member.id
      );
      transactions = attachTransactionDetails(txRows.map(serializeTransaction), { includeFlags: admin, includeOcr: admin });
      if (!admin) transactions = transactions.map((t) => ({ ...t, verificationConfidence: null }));
      analytics = getAnalytics(project.owner_id, project.id, {
        key: 'all',
        from: '2000-01-01',
        to: todayKey(),
        label: 'All time',
      });
    }
    res.json({ project: serialized, tasks, transactions, analytics, canManage, canSeePrivate });
  })
);

projectsRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; owner_id: string }>('SELECT id, owner_id FROM projects WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Project not found.', 'NOT_FOUND');
    if (existing.owner_id !== member.id && !isAdmin(member)) {
      throw new HttpError(403, 'You can only edit your own projects.', 'FORBIDDEN');
    }
    const body = parseBody(projectSchema, req.body ?? {});
    run(
      `UPDATE projects SET name = ?, description = ?, logo = ?, category = ?, kind = ?, start_date = ?, status = ?, startup_cost = ?, currency = ?, is_public = ?, updated_at = ? WHERE id = ?`,
      body.name,
      body.description || null,
      body.logo || null,
      body.category || null,
      body.kind,
      body.startDate,
      body.status,
      body.startupCost,
      body.currency,
      body.isPublic ? 1 : 0,
      nowIso(),
      existing.id
    );
    logAudit(member.id, existing.owner_id === member.id ? 'project.update' : 'admin.project_update', 'project', existing.id, { name: body.name, status: body.status }, ipOf(req));
    const row = get<Parameters<typeof serializeProject>[0]>(`${projectSelect()} WHERE pr.id = ?`, existing.id)!;
    res.json({ project: serializeProject(row) });
  })
);

projectsRouter.post(
  '/:id/archive',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; owner_id: string; archived_at: string | null; name: string }>('SELECT id, owner_id, archived_at, name FROM projects WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Project not found.', 'NOT_FOUND');
    if (existing.owner_id !== member.id && !isAdmin(member)) {
      throw new HttpError(403, 'You can only archive your own projects.', 'FORBIDDEN');
    }
    run('UPDATE projects SET archived_at = ?, updated_at = ? WHERE id = ?', nowIso(), nowIso(), existing.id);
    logAudit(member.id, 'project.archive', 'project', existing.id, { name: existing.name }, ipOf(req));
    const row = get<Parameters<typeof serializeProject>[0]>(`${projectSelect()} WHERE pr.id = ?`, existing.id)!;
    res.json({ project: serializeProject(row) });
  })
);

projectsRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; owner_id: string; name: string }>('SELECT id, owner_id, name FROM projects WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Project not found.', 'NOT_FOUND');
    if (existing.owner_id !== member.id && !isAdmin(member)) {
      throw new HttpError(403, 'You can only delete your own projects.', 'FORBIDDEN');
    }
    const deps =
      (get<{ c: number }>('SELECT COUNT(*) AS c FROM transactions WHERE project_id = ?', existing.id)?.c ?? 0) +
      (get<{ c: number }>('SELECT COUNT(*) AS c FROM tasks WHERE project_id = ?', existing.id)?.c ?? 0) +
      (get<{ c: number }>('SELECT COUNT(*) AS c FROM activities WHERE project_id = ?', existing.id)?.c ?? 0) +
      (get<{ c: number }>('SELECT COUNT(*) AS c FROM goals WHERE project_id = ?', existing.id)?.c ?? 0);
    if (deps > 0) {
      throw new HttpError(
        409,
        'This project has linked transactions, tasks, activities or goals. Archive it instead so the audit trail stays intact.',
        'PROJECT_HAS_DEPENDENCIES'
      );
    }
    run('DELETE FROM projects WHERE id = ?', existing.id);
    logAudit(member.id, 'project.delete', 'project', existing.id, { name: existing.name }, ipOf(req));
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

const TASK_SELECT = `SELECT t.*, pr.name AS project_name FROM tasks t LEFT JOIN projects pr ON pr.id = t.project_id`;

tasksRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const admin = isAdmin(member);
    const where: string[] = [];
    const params: (string | number)[] = [];
    const memberId = typeof req.query.memberId === 'string' && req.query.memberId ? req.query.memberId : null;
    const scope = String(req.query.scope || 'mine');
    if (admin && (scope === 'all' || memberId)) {
      if (memberId) {
        where.push('t.member_id = ?');
        params.push(memberId);
      }
    } else {
      where.push('t.member_id = ?');
      params.push(member.id);
    }
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    if (status === 'open') where.push("t.status IN ('To Do','In Progress','Blocked')");
    else if (status) {
      where.push('t.status = ?');
      params.push(status);
    }
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : null;
    if (projectId) {
      where.push('t.project_id = ?');
      params.push(projectId);
    }
    const rows = all<Parameters<typeof taskFromRow>[0]>(
      `${TASK_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY (t.status = 'Completed' OR t.status = 'Cancelled'), t.due_date IS NULL, t.due_date ASC,
       CASE t.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END, t.created_at DESC LIMIT 500`,
      ...params
    );
    res.json({ tasks: rows.map(taskFromRow) });
  })
);

function getTask(id: string) {
  return get<Parameters<typeof taskFromRow>[0]>(`${TASK_SELECT} WHERE t.id = ?`, id);
}

tasksRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(taskSchema, req.body ?? {});
    assertProjectAccess(member.id, body.projectId);
    const id = crypto.randomUUID();
    const now = nowIso();
    const completedAt = body.status === 'Completed' ? now : null;
    run(
      `INSERT INTO tasks (id, member_id, project_id, title, description, due_date, priority, status, estimated_minutes, actual_minutes, private_notes, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      member.id,
      body.projectId || null,
      body.title,
      body.description || null,
      body.dueDate || null,
      body.priority,
      body.status,
      body.estimatedMinutes,
      body.actualMinutes,
      body.privateNotes || null,
      completedAt,
      now,
      now
    );
    logAudit(member.id, 'task.create', 'task', id, { title: body.title }, ipOf(req));
    const newlyEarned = body.status === 'Completed' ? evaluateAchievements(member.id) : [];
    res.status(201).json({ task: taskFromRow(getTask(id)!), newlyEarned });
  })
);

tasksRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; member_id: string; status: string }>('SELECT id, member_id, status FROM tasks WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Task not found.', 'NOT_FOUND');
    if (existing.member_id !== member.id) throw new HttpError(403, 'You can only edit your own tasks.', 'FORBIDDEN');
    const body = parseBody(taskSchema, req.body ?? {});
    assertProjectAccess(member.id, body.projectId, true);
    const now = nowIso();
    const completedAt = body.status === 'Completed' ? (existing.status === 'Completed' ? get<{ completed_at: string | null }>('SELECT completed_at FROM tasks WHERE id = ?', existing.id)?.completed_at || now : now) : null;
    run(
      `UPDATE tasks SET project_id = ?, title = ?, description = ?, due_date = ?, priority = ?, status = ?, estimated_minutes = ?, actual_minutes = ?, private_notes = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
      body.projectId || null,
      body.title,
      body.description || null,
      body.dueDate || null,
      body.priority,
      body.status,
      body.estimatedMinutes,
      body.actualMinutes,
      body.privateNotes || null,
      completedAt,
      now,
      existing.id
    );
    logAudit(member.id, 'task.update', 'task', existing.id, { title: body.title, status: body.status }, ipOf(req));
    const newlyEarned = body.status === 'Completed' ? evaluateAchievements(member.id) : [];
    res.json({ task: taskFromRow(getTask(existing.id)!), newlyEarned });
  })
);

tasksRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; member_id: string; title: string }>('SELECT id, member_id, title FROM tasks WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Task not found.', 'NOT_FOUND');
    if (existing.member_id !== member.id) throw new HttpError(403, 'You can only delete your own tasks.', 'FORBIDDEN');
    run('DELETE FROM tasks WHERE id = ?', existing.id);
    logAudit(member.id, 'task.delete', 'task', existing.id, { title: existing.title }, ipOf(req));
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Activities
// ---------------------------------------------------------------------------

export const activitiesRouter = Router();
activitiesRouter.use(requireAuth);

const ACTIVITY_SELECT = `SELECT a.*, pr.name AS project_name FROM activities a LEFT JOIN projects pr ON pr.id = a.project_id`;

activitiesRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const admin = isAdmin(member);
    const where: string[] = [];
    const params: (string | number)[] = [];
    const memberId = typeof req.query.memberId === 'string' && req.query.memberId ? req.query.memberId : null;
    if (admin && (String(req.query.scope || '') === 'all' || memberId)) {
      if (memberId) {
        where.push('a.member_id = ?');
        params.push(memberId);
      }
    } else {
      where.push('a.member_id = ?');
      params.push(member.id);
    }
    const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : null;
    const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : null;
    if (from) {
      where.push('a.activity_date >= ?');
      params.push(from);
    }
    if (to) {
      where.push('a.activity_date <= ?');
      params.push(to);
    }
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : null;
    if (projectId) {
      where.push('a.project_id = ?');
      params.push(projectId);
    }
    const rows = all<Parameters<typeof activityFromRow>[0]>(
      `${ACTIVITY_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.activity_date DESC, COALESCE(a.activity_time, '') DESC, a.created_at DESC LIMIT 1000`,
      ...params
    );
    res.json({ activities: rows.map(activityFromRow) });
  })
);

function getActivity(id: string) {
  return get<Parameters<typeof activityFromRow>[0]>(`${ACTIVITY_SELECT} WHERE a.id = ?`, id);
}

activitiesRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(activitySchema, req.body ?? {});
    if (body.activityDate > todayKey()) {
      throw new HttpError(422, 'Activity date cannot be in the future.', 'VALIDATION_ERROR', { activityDate: 'Choose today or a past date.' });
    }
    assertProjectAccess(member.id, body.projectId);
    const id = crypto.randomUUID();
    run(
      `INSERT INTO activities (id, member_id, activity_date, activity_time, category, description, project_id, duration_minutes, status, private_notes, leads, contacts, sales, products_launched, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      member.id,
      body.activityDate,
      body.activityTime || null,
      body.category,
      body.description,
      body.projectId || null,
      body.durationMinutes,
      body.status,
      body.privateNotes || null,
      body.leads,
      body.contacts,
      body.sales,
      body.productsLaunched,
      nowIso()
    );
    const streak = recomputeMemberStreak(member.id);
    const newlyEarned = evaluateAchievements(member.id);
    logAudit(member.id, 'activity.create', 'activity', id, { category: body.category, hours: body.durationMinutes / 60 }, ipOf(req));
    res.status(201).json({ activity: activityFromRow(getActivity(id)!), streak, newlyEarned });
  })
);

activitiesRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; member_id: string }>('SELECT id, member_id FROM activities WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Activity not found.', 'NOT_FOUND');
    if (existing.member_id !== member.id) throw new HttpError(403, 'You can only edit your own activities.', 'FORBIDDEN');
    const body = parseBody(activitySchema, req.body ?? {});
    if (body.activityDate > todayKey()) {
      throw new HttpError(422, 'Activity date cannot be in the future.', 'VALIDATION_ERROR', { activityDate: 'Choose today or a past date.' });
    }
    assertProjectAccess(member.id, body.projectId, true);
    run(
      `UPDATE activities SET activity_date = ?, activity_time = ?, category = ?, description = ?, project_id = ?, duration_minutes = ?, status = ?, private_notes = ?, leads = ?, contacts = ?, sales = ?, products_launched = ? WHERE id = ?`,
      body.activityDate,
      body.activityTime || null,
      body.category,
      body.description,
      body.projectId || null,
      body.durationMinutes,
      body.status,
      body.privateNotes || null,
      body.leads,
      body.contacts,
      body.sales,
      body.productsLaunched,
      existing.id
    );
    const streak = recomputeMemberStreak(member.id);
    const newlyEarned = evaluateAchievements(member.id);
    logAudit(member.id, 'activity.update', 'activity', existing.id, { category: body.category }, ipOf(req));
    res.json({ activity: activityFromRow(getActivity(existing.id)!), streak, newlyEarned });
  })
);

activitiesRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; member_id: string }>('SELECT id, member_id FROM activities WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Activity not found.', 'NOT_FOUND');
    if (existing.member_id !== member.id) throw new HttpError(403, 'You can only delete your own activities.', 'FORBIDDEN');
    run('DELETE FROM activities WHERE id = ?', existing.id);
    recomputeMemberStreak(member.id);
    logAudit(member.id, 'activity.delete', 'activity', existing.id, null, ipOf(req));
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Goals and community challenges
// ---------------------------------------------------------------------------

export const goalsRouter = Router();
goalsRouter.use(requireAuth);

const GOAL_SELECT = `SELECT g.*, p.display_name AS member_name, pr.name AS project_name FROM goals g JOIN profiles p ON p.id = g.member_id LEFT JOIN projects pr ON pr.id = g.project_id`;

function getGoal(id: string) {
  return get<Parameters<typeof goalFromRow>[0]>(`${GOAL_SELECT} WHERE g.id = ?`, id);
}

goalsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const admin = isAdmin(member);
    const scope = String(req.query.scope || 'mine');
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (scope === 'challenges') {
      where.push("g.is_challenge = 1 AND g.visibility IN ('community','public') AND p.status = 'active'");
    } else if (scope === 'all' && admin) {
      const memberId = typeof req.query.memberId === 'string' && req.query.memberId ? req.query.memberId : null;
      if (memberId) {
        where.push('g.member_id = ?');
        params.push(memberId);
      }
    } else {
      where.push('g.member_id = ?');
      params.push(member.id);
    }
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : null;
    if (status === 'open') where.push("g.status = 'Active'");
    else if (status) {
      where.push('g.status = ?');
      params.push(status);
    }
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId ? req.query.projectId : null;
    if (projectId) {
      where.push('g.project_id = ?');
      params.push(projectId);
    }
    const rows = all<Parameters<typeof goalFromRow>[0]>(
      `${GOAL_SELECT} WHERE ${where.join(' AND ')} ORDER BY (g.status <> 'Active'), g.deadline IS NULL, g.deadline ASC, g.created_at DESC LIMIT 500`,
      ...params
    );
    res.json({ goals: rows.map(goalFromRow) });
  })
);

function goalEvent(goal: ReturnType<typeof goalFromRow>, memberId: string, memberName: string): void {
  const profile = get<{ public_profile: number; username: string }>('SELECT public_profile, username FROM profiles WHERE id = ?', memberId);
  if (!profile) return;
  if (goal.isChallenge) {
    run(
      'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      crypto.randomUUID(),
      memberId,
      'challenge_completed',
      `${memberName} completed the challenge “${goal.title}”`,
      `Target reached: ${goal.targetValue} ${goal.unit}.`,
      `/m/${profile.username}`,
      goal.visibility === 'public' && profile.public_profile ? 1 : 0,
      nowIso()
    );
  } else {
    run(
      'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      crypto.randomUUID(),
      memberId,
      'goal_completed',
      `${memberName} completed a goal: ${goal.title}`,
      `Reached ${goal.targetValue} ${goal.unit}.`,
      `/m/${profile.username}`,
      profile.public_profile && goal.visibility !== 'private' ? 1 : 0,
      nowIso()
    );
  }
}

goalsRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(goalSchema, req.body ?? {});
    assertProjectAccess(member.id, body.projectId);
    const visibility = body.isChallenge && body.visibility === 'private' ? 'community' : body.visibility;
    const completed = body.currentValue >= body.targetValue;
    const id = crypto.randomUUID();
    const now = nowIso();
    run(
      `INSERT INTO goals (id, member_id, project_id, title, description, goal_type, target_value, current_value, unit, deadline, status, visibility, is_challenge, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      member.id,
      body.projectId || null,
      body.title,
      body.description || null,
      body.goalType,
      body.targetValue,
      body.currentValue,
      body.unit,
      body.deadline || null,
      completed ? 'Completed' : 'Active',
      visibility,
      body.isChallenge ? 1 : 0,
      completed ? now : null,
      now,
      now
    );
    logAudit(member.id, 'goal.create', 'goal', id, { title: body.title, isChallenge: body.isChallenge }, ipOf(req));
    const goal = goalFromRow(getGoal(id)!);
    if (completed) goalEvent(goal, member.id, member.displayName);
    const newlyEarned = completed ? evaluateAchievements(member.id) : evaluateAchievements(member.id);
    res.status(201).json({ goal, newlyEarned });
  })
);

goalsRouter.patch(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; member_id: string; status: string }>('SELECT id, member_id, status FROM goals WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Goal not found.', 'NOT_FOUND');
    if (existing.member_id !== member.id) throw new HttpError(403, 'You can only edit your own goals.', 'FORBIDDEN');
    const body = parseBody(goalSchema, req.body ?? {});
    assertProjectAccess(member.id, body.projectId, true);
    const visibility = body.isChallenge && body.visibility === 'private' ? 'community' : body.visibility;
    const wasCompleted = existing.status === 'Completed';
    let status = body.status || existing.status;
    if (!body.status && body.currentValue >= body.targetValue) status = 'Completed';
    if (body.status === 'Active' && body.currentValue >= body.targetValue && existing.status !== 'Completed') status = 'Completed';
    const completedAt = status === 'Completed' ? (wasCompleted ? get<{ completed_at: string | null }>('SELECT completed_at FROM goals WHERE id = ?', existing.id)?.completed_at || nowIso() : nowIso()) : null;
    run(
      `UPDATE goals SET project_id = ?, title = ?, description = ?, goal_type = ?, target_value = ?, current_value = ?, unit = ?, deadline = ?, status = ?, visibility = ?, is_challenge = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
      body.projectId || null,
      body.title,
      body.description || null,
      body.goalType,
      body.targetValue,
      body.currentValue,
      body.unit,
      body.deadline || null,
      status,
      visibility,
      body.isChallenge ? 1 : 0,
      completedAt,
      nowIso(),
      existing.id
    );
    logAudit(member.id, 'goal.update', 'goal', existing.id, { title: body.title, status, currentValue: body.currentValue }, ipOf(req));
    const goal = goalFromRow(getGoal(existing.id)!);
    let newlyEarned: unknown[] = [];
    if (status === 'Completed' && !wasCompleted) {
      goalEvent(goal, member.id, member.displayName);
      newlyEarned = evaluateAchievements(member.id);
    }
    res.json({ goal, newlyEarned });
  })
);

goalsRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const existing = get<{ id: string; member_id: string; title: string }>('SELECT id, member_id, title FROM goals WHERE id = ?', req.params.id);
    if (!existing) throw new HttpError(404, 'Goal not found.', 'NOT_FOUND');
    if (existing.member_id !== member.id) throw new HttpError(403, 'You can only delete your own goals.', 'FORBIDDEN');
    run('DELETE FROM goals WHERE id = ?', existing.id);
    logAudit(member.id, 'goal.delete', 'goal', existing.id, { title: existing.title }, ipOf(req));
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

export const achievementsRouter = Router();
achievementsRouter.use(requireAuth);

achievementsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const newlyEarned = evaluateAchievements(member.id);
    const profile = get<{ xp: number; streak_current: number; streak_best: number }>('SELECT xp, streak_current, streak_best FROM profiles WHERE id = ?', member.id);
    res.json({
      achievements: listAchievementsForMember(member.id),
      newlyEarned,
      level: levelFromXp(profile?.xp || 0),
      streak: { current: profile?.streak_current || 0, best: profile?.streak_best || 0 },
    });
  })
);

// ---------------------------------------------------------------------------
// Community feed
// ---------------------------------------------------------------------------

export const communityRouter = Router();
communityRouter.use(requireAuth);

communityRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const limit = Math.min(80, Math.max(1, Number(req.query.limit) || 40));
    const admin = isAdmin(member);
    const rows = all<Parameters<typeof serializeEvent>[0]>(
      `SELECT e.*, p.display_name, p.username, p.avatar_color FROM community_events e LEFT JOIN profiles p ON p.id = e.member_id
       WHERE ${admin ? '1 = 1' : '(e.is_public = 1 OR e.member_id = ?)'}
       ORDER BY e.created_at DESC LIMIT ?`,
      ...(admin ? [limit] : [member.id, limit])
    );
    const events = rows.map((row) => {
      const likes = get<{ c: number; mine: number; kind: string | null }>(
        'SELECT COUNT(*) AS c, COALESCE(SUM(CASE WHEN member_id = ? THEN 1 ELSE 0 END), 0) AS mine, MAX(CASE WHEN member_id = ? THEN kind ELSE NULL END) AS kind FROM community_likes WHERE event_id = ?',
        member.id,
        member.id,
        row.id
      );
      const comments = all<{ id: string; member_id: string; display_name: string | null; username: string | null; avatar_color: string | null; body: string; created_at: string }>(
        `SELECT c.id, c.member_id, p.display_name, p.username, p.avatar_color, c.body, c.created_at FROM community_comments c JOIN profiles p ON p.id = c.member_id
         WHERE c.event_id = ? ORDER BY c.created_at ASC LIMIT 50`,
        row.id
      );
      return {
        ...serializeEvent(row),
        likesCount: likes?.c || 0,
        likedByMe: !!likes?.mine,
        likedKind: (likes?.kind as 'like' | 'celebrate' | null) || null,
        commentsCount: comments.length,
        comments: comments.map((c) => ({
          id: c.id,
          memberId: c.member_id,
          memberName: c.display_name || 'Member',
          memberUsername: c.username,
          avatarColor: c.avatar_color,
          body: c.body,
          createdAt: c.created_at,
        })),
      };
    });
    res.json({ events });
  })
);

function readableEvent(eventId: string, member: { id: string; role: string }): { id: string; member_id: string | null; is_public: number; title: string } {
  const event = get<{ id: string; member_id: string | null; is_public: number; title: string }>(
    'SELECT id, member_id, is_public, title FROM community_events WHERE id = ?',
    eventId
  );
  if (!event) throw new HttpError(404, 'Activity not found.', 'NOT_FOUND');
  if (!event.is_public && event.member_id !== member.id && member.role !== 'owner' && member.role !== 'admin') {
    throw new HttpError(403, 'You cannot interact with this activity.', 'FORBIDDEN');
  }
  return event;
}

communityRouter.post(
  '/:eventId/like',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const event = readableEvent(req.params.eventId, member);
    const body = parseBody(communityLikeSchema, req.body ?? {});
    const existing = get<{ event_id: string; member_id: string; kind: 'like' | 'celebrate' }>(
      'SELECT event_id, member_id, kind FROM community_likes WHERE event_id = ? AND member_id = ?',
      event.id,
      member.id
    );
    let liked = true;
    let kind: 'like' | 'celebrate' | null = body.kind;
    if (existing && existing.kind === body.kind) {
      run('DELETE FROM community_likes WHERE event_id = ? AND member_id = ?', event.id, member.id);
      liked = false;
      kind = null;
    } else if (existing) {
      run('UPDATE community_likes SET kind = ?, created_at = ? WHERE event_id = ? AND member_id = ?', body.kind, nowIso(), event.id, member.id);
    } else {
      run('INSERT INTO community_likes (event_id, member_id, kind, created_at) VALUES (?, ?, ?, ?)', event.id, member.id, body.kind, nowIso());
    }
    if (liked && event.member_id && event.member_id !== member.id) {
      const prefs = getPrefs(event.member_id);
      if (prefs?.community) {
        createNotification(
          event.member_id,
          'community',
          `${member.displayName} sent ${body.kind === 'celebrate' ? 'a celebration' : 'a like'}`,
          `On your activity: “${event.title}”.`,
          '/app/community'
        );
      }
    }
    const count = get<{ c: number }>('SELECT COUNT(*) AS c FROM community_likes WHERE event_id = ?', event.id)?.c || 0;
    res.json({ liked, kind, likesCount: count });
  })
);

communityRouter.post(
  '/:eventId/comments',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const event = readableEvent(req.params.eventId, member);
    const body = parseBody(communityCommentSchema, req.body ?? {});
    const id = crypto.randomUUID();
    const now = nowIso();
    run('INSERT INTO community_comments (id, event_id, member_id, body, created_at) VALUES (?, ?, ?, ?, ?)', id, event.id, member.id, body.body, now);
    if (event.member_id && event.member_id !== member.id) {
      const prefs = getPrefs(event.member_id);
      if (prefs?.community) {
        createNotification(event.member_id, 'community', `${member.displayName} commented on your activity`, `“${event.title}”: ${body.body.slice(0, 120)}`, '/app/community');
      }
    }
    logAudit(member.id, 'community.comment', 'community_event', event.id, { commentId: id }, ipOf(req));
    res.status(201).json({
      comment: {
        id,
        memberId: member.id,
        memberName: member.displayName,
        memberUsername: member.username,
        avatarColor: member.avatarColor,
        body: body.body,
        createdAt: now,
      },
    });
  })
);

communityRouter.delete(
  '/comments/:commentId',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const comment = get<{ id: string; member_id: string; event_id: string }>('SELECT id, member_id, event_id FROM community_comments WHERE id = ?', req.params.commentId);
    if (!comment) throw new HttpError(404, 'Comment not found.', 'NOT_FOUND');
    if (comment.member_id !== member.id && !isAdmin(member)) {
      throw new HttpError(403, 'You can only delete your own comments.', 'FORBIDDEN');
    }
    run('DELETE FROM community_comments WHERE id = ?', comment.id);
    logAudit(member.id, 'community.comment_delete', 'community_event', comment.event_id, { commentId: comment.id }, ipOf(req));
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export function checkDeadlineNotifications(memberId: string): void {
  const prefs = getPrefs(memberId);
  if (!prefs.deadlines) return;
  const today = todayKey();
  const startOfToday = zonedDateTimeToUtc(today, 0, 0).toISOString();
  const soon = addDaysKey(today, 3);
  const tasks = all<{ id: string; title: string; due_date: string }>(
    "SELECT id, title, due_date FROM tasks WHERE member_id = ? AND status NOT IN ('Completed','Cancelled') AND due_date IS NOT NULL AND due_date <= ?",
    memberId,
    today
  );
  for (const t of tasks) {
    const link = `/app/goals?tab=tasks&task=${t.id}`;
    const exists = get<{ id: string }>("SELECT id FROM notifications WHERE member_id = ? AND type = 'deadline' AND link = ? AND created_at >= ?", memberId, link, startOfToday);
    if (!exists) {
      createNotification(
        memberId,
        'deadline',
        t.due_date < today ? `Task overdue: ${t.title}` : `Task due today: ${t.title}`,
        t.due_date < today ? `This task was due on ${t.due_date}. Complete it or change the due date.` : 'This task is due today. Mark it complete or update the due date.',
        link
      );
    }
  }
  const goals = all<{ id: string; title: string; deadline: string; current_value: number; target_value: number; unit: string }>(
    "SELECT id, title, deadline, current_value, target_value, unit FROM goals WHERE member_id = ? AND status = 'Active' AND deadline IS NOT NULL AND deadline <= ?",
    memberId,
    soon
  );
  for (const g of goals) {
    const link = `/app/goals?tab=goals&goal=${g.id}`;
    const exists = get<{ id: string }>("SELECT id FROM notifications WHERE member_id = ? AND type = 'deadline' AND link = ? AND created_at >= ?", memberId, link, startOfToday);
    if (!exists) {
      createNotification(
        memberId,
        'deadline',
        g.deadline < today ? `Goal deadline passed: ${g.title}` : `Goal deadline approaching: ${g.title}`,
        `Progress: ${g.current_value} / ${g.target_value} ${g.unit}. Deadline: ${g.deadline}.`,
        link
      );
    }
  }
}

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    checkDeadlineNotifications(member.id);
    const rows = all<Parameters<typeof serializeNotification>[0]>(
      'SELECT * FROM notifications WHERE member_id = ? ORDER BY created_at DESC LIMIT 80',
      member.id
    );
    const unread = get<{ c: number }>('SELECT COUNT(*) AS c FROM notifications WHERE member_id = ? AND is_read = 0', member.id)?.c ?? 0;
    res.json({ notifications: rows.map(serializeNotification), unreadCount: unread });
  })
);

notificationsRouter.post(
  '/read-all',
  asyncRoute(async (req, res) => {
    run('UPDATE notifications SET is_read = 1 WHERE member_id = ? AND is_read = 0', req.member!.id);
    res.json({ ok: true });
  })
);

notificationsRouter.patch(
  '/:id/read',
  asyncRoute(async (req, res) => {
    const result = run('UPDATE notifications SET is_read = 1 WHERE id = ? AND member_id = ?', req.params.id, req.member!.id);
    if (result.changes === 0) throw new HttpError(404, 'Notification not found.', 'NOT_FOUND');
    res.json({ ok: true });
  })
);

notificationsRouter.delete(
  '/:id',
  asyncRoute(async (req, res) => {
    const result = run('DELETE FROM notifications WHERE id = ? AND member_id = ?', req.params.id, req.member!.id);
    if (result.changes === 0) throw new HttpError(404, 'Notification not found.', 'NOT_FOUND');
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Authorized global search
// ---------------------------------------------------------------------------

export const searchRouter = Router();
searchRouter.use(requireAuth);

function likeTerm(q: string): string {
  return `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

searchRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (q.length < 2) {
      res.json({ query: q, transactions: [], projects: [], tasks: [], goals: [], activities: [], members: [] });
      return;
    }
    const like = likeTerm(q);
    const admin = isAdmin(member);
    const txRows = admin
      ? all<TxRow>(
          `${TX_SELECT} WHERE (t.status <> 'Draft' OR t.member_id = ?) AND (t.ref LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.customer_name LIKE ? ESCAPE '\\' OR t.source LIKE ? ESCAPE '\\' OR t.category LIKE ? ESCAPE '\\' OR p.display_name LIKE ? ESCAPE '\\') ORDER BY t.created_at DESC LIMIT 6`,
          member.id,
          like,
          like,
          like,
          like,
          like,
          like
        )
      : all<TxRow>(
          `${TX_SELECT} WHERE t.member_id = ? AND (t.ref LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.customer_name LIKE ? ESCAPE '\\' OR t.source LIKE ? ESCAPE '\\' OR t.category LIKE ? ESCAPE '\\') ORDER BY t.created_at DESC LIMIT 6`,
          member.id,
          like,
          like,
          like,
          like,
          like
        );
    const projectRows = admin
      ? all<{ id: string; name: string; status: string; kind: string; owner_name?: string }>(
          `SELECT pr.id, pr.name, pr.status, pr.kind, p.display_name AS owner_name FROM projects pr JOIN profiles p ON p.id = pr.owner_id WHERE pr.archived_at IS NULL AND (pr.name LIKE ? ESCAPE '\\' OR pr.description LIKE ? ESCAPE '\\') ORDER BY pr.updated_at DESC LIMIT 6`,
          like,
          like
        )
      : all<{ id: string; name: string; status: string; kind: string }>(
          `SELECT id, name, status, kind FROM projects WHERE owner_id = ? AND archived_at IS NULL AND (name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\') ORDER BY updated_at DESC LIMIT 6`,
          member.id,
          like,
          like
        );
    const taskRows = admin
      ? all<{ id: string; title: string; status: string; project_id: string | null; member_name?: string }>(
          `SELECT t.id, t.title, t.status, t.project_id, p.display_name AS member_name FROM tasks t JOIN profiles p ON p.id = t.member_id WHERE t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' ORDER BY t.created_at DESC LIMIT 6`,
          like,
          like
        )
      : all<{ id: string; title: string; status: string; project_id: string | null }>(
          `SELECT id, title, status, project_id FROM tasks WHERE member_id = ? AND (title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\') ORDER BY created_at DESC LIMIT 6`,
          member.id,
          like,
          like
        );
    const goalRows = admin
      ? all<{ id: string; title: string; status: string; is_challenge: number; member_name?: string }>(
          `SELECT g.id, g.title, g.status, g.is_challenge, p.display_name AS member_name FROM goals g JOIN profiles p ON p.id = g.member_id WHERE g.title LIKE ? ESCAPE '\\' OR g.description LIKE ? ESCAPE '\\' ORDER BY g.created_at DESC LIMIT 6`,
          like,
          like
        )
      : all<{ id: string; title: string; status: string; is_challenge: number }>(
          `SELECT id, title, status, is_challenge FROM goals WHERE (member_id = ? OR (is_challenge = 1 AND visibility IN ('community','public'))) AND (title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\') ORDER BY created_at DESC LIMIT 6`,
          member.id,
          like,
          like
        );
    const activityRows = admin
      ? all<{ id: string; description: string; activity_date: string; category: string; member_name?: string }>(
          `SELECT a.id, a.description, a.activity_date, a.category, p.display_name AS member_name FROM activities a JOIN profiles p ON p.id = a.member_id WHERE a.description LIKE ? ESCAPE '\\' OR a.category LIKE ? ESCAPE '\\' ORDER BY a.activity_date DESC LIMIT 6`,
          like,
          like
        )
      : all<{ id: string; description: string; activity_date: string; category: string }>(
          `SELECT id, description, activity_date, category FROM activities WHERE member_id = ? AND (description LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\') ORDER BY activity_date DESC LIMIT 6`,
          member.id,
          like,
          like
        );
    const memberRows = all<{ id: string; display_name: string; username: string; role: string; public_profile: number; status: string }>(
      `SELECT id, display_name, username, role, public_profile, status FROM profiles WHERE status = 'active' AND (display_name LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\') ORDER BY display_name LIMIT 6`,
      like,
      like
    );
    res.json({
      query: q,
      transactions: txRows.map((r) => ({
        id: r.id,
        ref: r.ref,
        description: r.description,
        amount: r.amount,
        currency: r.currency,
        status: r.status,
        originalDate: r.original_date,
        memberName: r.member_name,
      })),
      projects: projectRows.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        kind: p.kind,
        ...('owner_name' in p ? { ownerName: (p as { owner_name?: string }).owner_name } : {}),
      })),
      tasks: taskRows.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        projectId: t.project_id,
        ...('member_name' in t ? { memberName: (t as { member_name?: string }).member_name } : {}),
      })),
      goals: goalRows.map((g) => ({
        id: g.id,
        title: g.title,
        status: g.status,
        isChallenge: !!g.is_challenge,
        ...('member_name' in g ? { memberName: (g as { member_name?: string }).member_name } : {}),
      })),
      activities: activityRows.map((a) => ({
        id: a.id,
        description: a.description,
        activityDate: a.activity_date,
        category: a.category,
        ...('member_name' in a ? { memberName: (a as { member_name?: string }).member_name } : {}),
      })),
      members: memberRows
        .filter((m) => admin || m.id === member.id || m.public_profile)
        .map((m) => ({
          id: m.id,
          displayName: m.display_name,
          username: m.username,
          role: m.role,
          publicProfile: !!m.public_profile,
        })),
    });
  })
);

void getBaseCurrency;
void getPeriod;
void daysBetween;
void activityProjectIds;
