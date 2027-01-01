import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { get, run, getSetting, setSetting, all } from '../db';
import { APP_URL, IS_PROD, SESSION_DAYS } from '../config';
import { HttpError } from './http';
import { nowIso } from './time';
import type { Member, NotificationPrefs, Role } from '../../src/shared/types';

export const SESSION_COOKIE = 'thrive_session';

export interface ProfileRow {
  id: string;
  auth_user_id: string | null;
  email: string;
  password_hash: string;
  display_name: string;
  username: string;
  bio: string | null;
  avatar_color: string | null;
  role: Role;
  status: 'active' | 'suspended' | 'removed';
  approval_status: 'approved' | 'pending' | 'rejected';
  onboarding_completed: number;
  avatar_url: string | null;
  cover_url: string | null;
  social_links: string | null;
  theme: 'dark' | 'light';
  display_currency: 'INR' | 'USD' | 'original';
  timezone: string;
  public_profile: number;
  xp: number;
  streak_current: number;
  streak_best: number;
  last_activity_date: string | null;
  is_demo: number;
  joined_at: string;
  updated_at: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      member?: Member;
      sessionId?: string;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, salt, hash] = stored.split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export function token(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashToken(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function getSessionSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  let secret = getSetting('sessionSecret');
  if (!secret) {
    secret = crypto.randomBytes(48).toString('hex');
    setSetting('sessionSecret', secret);
  }
  return secret;
}

export function signValue(value: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(value).digest('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function parseSocialLinks(raw: string | null): { x?: string; linkedin?: string; website?: string } | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const clean: { x?: string; linkedin?: string; website?: string } = {};
    for (const key of ['x', 'linkedin', 'website'] as const) {
      if (typeof value[key] === 'string' && value[key]) clean[key] = String(value[key]).slice(0, 200);
    }
    return Object.keys(clean).length ? clean : null;
  } catch {
    return null;
  }
}

export function toMember(row: ProfileRow): Member {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    username: row.username,
    bio: row.bio,
    avatarColor: row.avatar_color,
    avatarUrl: row.avatar_url || null,
    coverUrl: row.cover_url || null,
    socialLinks: parseSocialLinks(row.social_links),
    role: row.role,
    status: row.status,
    approvalStatus: row.approval_status || 'approved',
    onboardingCompleted: !!row.onboarding_completed,
    joinedAt: row.joined_at,
    publicProfile: !!row.public_profile,
    displayCurrency: row.display_currency,
    timezone: row.timezone,
    theme: row.theme,
    xp: row.xp,
    streakCurrent: row.streak_current,
    streakBest: row.streak_best,
    isDemo: !!row.is_demo,
    lastActivityDate: row.last_activity_date,
  };
}

export function findProfileById(id: string): ProfileRow | undefined {
  return get<ProfileRow>('SELECT * FROM profiles WHERE id = ?', id);
}

export function findProfileByEmail(email: string): ProfileRow | undefined {
  return get<ProfileRow>('SELECT * FROM profiles WHERE lower(email) = lower(?)', email.trim());
}

export function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  res.cookie(SESSION_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure || (IS_PROD && APP_URL.startsWith('https:')),
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: req.secure || (IS_PROD && APP_URL.startsWith('https:')), path: '/' });
}

export function createSession(req: Request, res: Response, memberId: string): string {
  const raw = token(32);
  const id = hashToken(raw);
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  run(
    'INSERT INTO sessions (id, member_id, expires_at, created_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    memberId,
    expires.toISOString(),
    created.toISOString(),
    req.ip || null,
    String(req.headers['user-agent'] || '').slice(0, 300)
  );
  setSessionCookie(req, res, raw);
  return id;
}

export function destroySession(req: Request, res: Response): void {
  if (req.sessionId) run('DELETE FROM sessions WHERE id = ?', req.sessionId);
  clearSessionCookie(req, res);
}

export function attachMember(req: Request, _res: Response, next: NextFunction): void {
  const raw = req.cookies?.[SESSION_COOKIE];
  if (!raw || typeof raw !== 'string') {
    next();
    return;
  }
  const id = hashToken(raw);
  const session = get<{ id: string; member_id: string; expires_at: string }>(
    'SELECT id, member_id, expires_at FROM sessions WHERE id = ?',
    id
  );
  if (!session) {
    next();
    return;
  }
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    run('DELETE FROM sessions WHERE id = ?', id);
    next();
    return;
  }
  const profile = findProfileById(session.member_id);
  if (!profile || profile.status !== 'active') {
    next();
    return;
  }
  req.member = toMember(profile);
  req.sessionId = session.id;
  next();
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.member) {
    next(new HttpError(401, 'Please sign in to continue.', 'UNAUTHENTICATED'));
    return;
  }
  next();
};

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.member) {
      next(new HttpError(401, 'Please sign in to continue.', 'UNAUTHENTICATED'));
      return;
    }
    if (!roles.includes(req.member.role)) {
      next(new HttpError(403, 'You do not have permission to do that.', 'FORBIDDEN'));
      return;
    }
    next();
  };
}

export function isAdmin(member: Member | undefined): boolean {
  return member?.role === 'owner' || member?.role === 'admin';
}

export function ipOf(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function logAudit(
  actorId: string | null | undefined,
  action: string,
  entityType: string,
  entityId: string | null | undefined,
  details: Record<string, unknown> | string | null,
  ip?: string | null
): void {
  run(
    'INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, details, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    crypto.randomUUID(),
    actorId || null,
    action,
    entityType,
    entityId || null,
    typeof details === 'string' ? details : JSON.stringify(details || {}),
    ip || null,
    nowIso()
  );
}

export function logSecurity(
  memberId: string | null | undefined,
  eventType: string,
  detail: string,
  ip?: string | null
): void {
  run(
    'INSERT INTO security_events (id, member_id, event_type, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    crypto.randomUUID(),
    memberId || null,
    eventType,
    detail,
    ip || null,
    nowIso()
  );
}

const PREF_MAP: Record<string, keyof NotificationPrefs> = {
  proof: 'proofUpdates',
  deadline: 'deadlines',
  leaderboard: 'leaderboard',
  achievement: 'achievements',
  community: 'community',
};

export function ensurePrefs(memberId: string): void {
  run(
    'INSERT OR IGNORE INTO notification_preferences (member_id, updated_at) VALUES (?, ?)',
    memberId,
    nowIso()
  );
}

export function getPrefs(memberId: string): NotificationPrefs {
  ensurePrefs(memberId);
  const row = get<{
    proof_updates: number;
    deadlines: number;
    leaderboard: number;
    achievements: number;
    community: number;
    email_enabled: number;
  }>('SELECT * FROM notification_preferences WHERE member_id = ?', memberId);
  return {
    proofUpdates: !!row?.proof_updates,
    deadlines: !!row?.deadlines,
    leaderboard: !!row?.leaderboard,
    achievements: !!row?.achievements,
    community: !!row?.community,
    emailEnabled: !!row?.email_enabled,
  };
}

export function createNotification(
  memberId: string,
  type: string,
  title: string,
  body: string,
  link?: string | null,
  options?: { ignorePrefs?: boolean }
): void {
  const prefKey = PREF_MAP[type];
  if (prefKey && !options?.ignorePrefs) {
    const prefs = getPrefs(memberId);
    if (!prefs[prefKey]) return;
  }
  run(
    'INSERT INTO notifications (id, member_id, type, title, body, link, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    crypto.randomUUID(),
    memberId,
    type,
    title,
    body,
    link || null,
    nowIso()
  );
  // Email delivery needs an external provider. It is intentionally a manual fallback:
  // notifications are always stored in-app; email preferences are saved for a future provider.
  if (getPrefs(memberId).emailEnabled && !IS_PROD) {
    // No email provider configured. Keep in-app delivery only.
  }
}

export function listAdminIds(): string[] {
  return all<{ id: string }>("SELECT id FROM profiles WHERE role IN ('owner','admin') AND status = 'active'").map(
    (r) => r.id
  );
}

export function publicBaseUrl(req?: Request): string {
  if (APP_URL && !APP_URL.includes('localhost')) return APP_URL.replace(/\/$/, '');
  if (req) return `${req.protocol}://${req.get('host')}`;
  return APP_URL.replace(/\/$/, '');
}
