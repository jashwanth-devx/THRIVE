import crypto from 'node:crypto';
import { ensureLifeProfile } from '../lib/lifeIdentity';
import { APP_URL, SUPABASE_URL_ENV, SUPABASE_PUBLISHABLE_KEY, IS_PROD } from '../config';
import { Router } from 'express';
import { all, get, getSettings, run, tx } from '../db';
import { RESET_MINUTES, SEED } from '../config';
import { asyncRoute, HttpError, parseBody } from '../lib/http';
import {
  clearSessionCookie,
  createNotification,
  createSession,
  destroySession,
  ensurePrefs,
  findProfileByEmail,
  findProfileById,
  getPrefs,
  hashToken,
  ipOf,
  logAudit,
  logSecurity,
  publicBaseUrl,
  requireAuth,
  toMember,
  type ProfileRow,
} from '../lib/auth';
import {
  createSupabaseUser,
  deleteSupabaseUser,
  updateSupabasePassword,
  verifySupabasePassword,
  type SupabaseAuthUser,
} from '../lib/supabase';
import { rateLimit } from '../lib/rateLimit';
import { getBaseCurrency, getExchangeRate } from '../lib/finance';
import { nowIso, todayKey } from '../lib/time';
import {
  acceptInviteSchema,
  accountDeleteSchema,
  changePasswordSchema,
  loginSchema,
  notificationPrefsSchema,
  passwordSchema,
  profileSchema,
  registerSchema,
  resetPasswordSchema,
  usernameSchema,
} from '../../src/shared/validation';
import { z } from 'zod';

const AVATAR_COLORS = ['#e4e4e7', '#d4d4d8', '#a1a1aa', '#71717a', '#52525b', '#3f3f46', '#ffffff'];

async function buildFx(): Promise<{ baseCurrency: string; rates: Record<string, number> }> {
  const baseCurrency = getBaseCurrency();
  const rates: Record<string, number> = { [baseCurrency]: 1 };
  for (const cur of ['INR', 'USD']) {
    if (cur === baseCurrency) continue;
    const row = await getExchangeRate(cur, baseCurrency);
    rates[cur] = row.rate;
  }
  return { baseCurrency, rates };
}

export function maskedEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!domain) return '***';
  const visible = user.slice(0, Math.min(2, user.length));
  return `${visible}${'*'.repeat(Math.max(2, user.length - visible.length))}@${domain}`;
}

export function invitationStatus(row: { accepted_at: string | null; revoked_at: string | null; expires_at: string }): 'Pending' | 'Accepted' | 'Expired' | 'Revoked' {
  if (row.accepted_at) return 'Accepted';
  if (row.revoked_at) return 'Revoked';
  if (new Date(row.expires_at).getTime() <= Date.now()) return 'Expired';
  return 'Pending';
}

export const authRouter = Router();

authRouter.post(
  '/login',
  asyncRoute(async (req, res) => {
    const body = parseBody(loginSchema, req.body ?? {});
    const ip = ipOf(req);
    const limit = rateLimit(`login:${ip}:${body.email.toLowerCase()}`, 8, 15 * 60 * 1000);
    if (!limit.allowed) {
      logSecurity(findProfileByEmail(body.email)?.id, 'login_rate_limited', `Too many login attempts from ${ip}`, ip);
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      throw new HttpError(429, 'Too many login attempts. Wait a few minutes and try again.', 'RATE_LIMITED');
    }
    let profile = findProfileByEmail(body.email);
    let authUser: SupabaseAuthUser | null = null;
    try {
      authUser = await verifySupabasePassword(body.email, body.password);
    } catch (error) {
      console.error('[auth] Supabase sign-in failed', error);
      throw new HttpError(503, 'Sign-in is temporarily unavailable. Please try again.', 'AUTH_UNAVAILABLE');
    }
    if (!profile && authUser) profile = ensureLifeProfile(authUser);
    if (!profile || !authUser) {
      logSecurity(profile?.id, 'login_failed', `Invalid password for ${body.email}`, ip);
      throw new HttpError(401, 'Email or password is incorrect.', 'BAD_CREDENTIALS');
    }
    if (!profile.auth_user_id) {
      // Heal a missing link only after Supabase Auth verified this email's password.
      run('UPDATE profiles SET auth_user_id = ?, updated_at = ? WHERE id = ? AND auth_user_id IS NULL', authUser.id, nowIso(), profile.id);
      profile.auth_user_id = authUser.id;
    } else if (profile.auth_user_id !== authUser.id) {
      logSecurity(profile.id, 'login_failed', 'Auth account mapping mismatch', ip);
      throw new HttpError(401, 'Email or password is incorrect.', 'BAD_CREDENTIALS');
    }
    if (profile.status !== 'active') {
      logSecurity(profile.id, 'login_blocked', `Account status is ${profile.status}`, ip);
      throw new HttpError(403, 'This account is suspended. Contact the community owner.', 'ACCOUNT_SUSPENDED');
    }
    createSession(req, res, profile.id);
    ensurePrefs(profile.id);
    logAudit(profile.id, 'auth.login', 'profile', profile.id, { ip }, ip);
    res.json({ user: toMember(profile), prefs: getPrefs(profile.id), demoMode: getSettings().demoDataLoaded, fx: await buildFx() });
  })
);

authRouter.post(
  '/logout',
  asyncRoute(async (req, res) => {
    const member = req.member;
    destroySession(req, res);
    if (member) logAudit(member.id, 'auth.logout', 'profile', member.id, null, ipOf(req));
    res.json({ ok: true });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    const profile = findProfileById(req.member!.id);
    if (!profile) throw new HttpError(401, 'Session is no longer valid.', 'UNAUTHENTICATED');
    ensurePrefs(profile.id);
    res.json({ user: toMember(profile), prefs: getPrefs(profile.id), demoMode: getSettings().demoDataLoaded, fx: await buildFx() });
  })
);

authRouter.post(
  '/register',
  asyncRoute(async (req, res) => {
    const ip = ipOf(req);
    if (!rateLimit(`register:${ip}`, 6, 30 * 60 * 1000).allowed) {
      throw new HttpError(429, 'Too many registration attempts. Try again later.', 'RATE_LIMITED');
    }
    if (!getSettings().allowRegistration) {
      throw new HttpError(403, 'Open registration is turned off. Ask the owner for an invitation.', 'REGISTRATION_CLOSED');
    }
    const body = parseBody(registerSchema, req.body ?? {});
    if (findProfileByEmail(body.email)) {
      throw new HttpError(409, 'An account already exists for this email. Sign in instead.', 'EMAIL_EXISTS', { email: 'This email is already registered.' });
    }
    if (get<{ id: string }>('SELECT id FROM profiles WHERE lower(username) = lower(?)', body.username)) {
      throw new HttpError(422, 'That username is already taken.', 'VALIDATION_ERROR', { username: 'That username is already taken.' });
    }
    const id = crypto.randomUUID();
    const now = nowIso();
    const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    let authUserId: string;
    try {
      const authUser = await createSupabaseUser(body.email, body.password, {
        display_name: body.displayName,
        thrive_profile_id: id,
        role: 'member',
      });
      authUserId = authUser.id;
    } catch (error) {
      const authError = error as Error & { code?: string; status?: number };
      if (authError.status === 422 || /already|exists/i.test(authError.message)) {
        throw new HttpError(409, 'An account already exists for this email. Sign in instead.', 'EMAIL_EXISTS');
      }
      console.error('[auth] Supabase user creation failed', error);
      throw new HttpError(503, 'Registration is temporarily unavailable. Please try again.', 'AUTH_UNAVAILABLE');
    }
    try {
      tx(() => {
        run(
          `INSERT INTO profiles (id, auth_user_id, email, password_hash, display_name, username, bio, avatar_color, role, status, approval_status, public_profile, onboarding_completed, joined_at, updated_at)
           VALUES (?, ?, ?, 'supabase-auth', ?, ?, ?, ?, 'member', 'active', 'pending', 0, 0, ?, ?)`,
          id,
          authUserId,
          body.email.toLowerCase(),
          body.displayName,
          body.username,
          body.bio || null,
          color,
          now,
          now
        );
        ensurePrefs(id);
        createNotification(
          id,
          'security',
          'Registration received',
          'An administrator must approve your account before you can open the workspace.',
          '/login',
          { ignorePrefs: true }
        );
      });
    } catch (error) {
      try {
        await deleteSupabaseUser(authUserId);
      } catch {
        // keep the original registration failure
      }
      throw error;
    }
    logAudit(id, 'auth.register', 'profile', id, { email: body.email, approval: 'pending' }, ip);
    logSecurity(id, 'registration_submitted', 'Registration submitted and waiting for approval', ip);
    res.status(201).json({
      ok: true,
      pending: true,
      message: 'Your account was created. An administrator must approve it before you can sign in.',
    });
  })
);

authRouter.post(
  '/delete-account',
  requireAuth,
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(accountDeleteSchema, req.body ?? {});
    const profile = findProfileById(member.id)!;
    if (profile.role === 'owner') {
      throw new HttpError(409, 'The owner account cannot be deleted. Transfer ownership first.', 'OWNER_PROTECTED');
    }
    let validPassword: SupabaseAuthUser | null = null;
    try {
      validPassword = await verifySupabasePassword(profile.email, body.password);
    } catch (error) {
      console.error('[auth] password check failed', error);
      throw new HttpError(503, 'Account verification is temporarily unavailable. Please try again.', 'AUTH_UNAVAILABLE');
    }
    if (!validPassword) {
      throw new HttpError(422, 'Your password is incorrect.', 'VALIDATION_ERROR', { password: 'Password is incorrect.' });
    }
    const ip = ipOf(req);
    const now = nowIso();
    const authUserId = profile.auth_user_id;
    tx(() => {
      // Remove personal workspace data. Financial records and proofs stay for audit and legal retention, attached to an anonymized profile.
      run('DELETE FROM habits WHERE member_id = ?', member.id);
      run('DELETE FROM budgets WHERE member_id = ?', member.id);
      run('DELETE FROM recurring_expenses WHERE member_id = ?', member.id);
      run('DELETE FROM notifications WHERE member_id = ?', member.id);
      run('DELETE FROM notification_preferences WHERE member_id = ?', member.id);
      run('DELETE FROM password_resets WHERE member_id = ?', member.id);
      run('DELETE FROM sessions WHERE member_id = ?', member.id);
      run('DELETE FROM tasks WHERE member_id = ?', member.id);
      run('DELETE FROM goals WHERE member_id = ?', member.id);
      run('DELETE FROM activities WHERE member_id = ?', member.id);
      run('DELETE FROM community_comments WHERE member_id = ?', member.id);
      run('DELETE FROM community_likes WHERE member_id = ?', member.id);
      run('DELETE FROM project_members WHERE member_id = ?', member.id);
      run('DELETE FROM projects WHERE owner_id = ?', member.id);
      run('UPDATE transactions SET project_id = NULL WHERE member_id = ?', member.id);
      run('UPDATE community_events SET member_id = NULL WHERE member_id = ?', member.id);
      run(
        `UPDATE profiles SET email = ?, username = ?, display_name = 'Deleted member', password_hash = 'supabase-auth', auth_user_id = NULL, bio = NULL, avatar_color = NULL,
           avatar_url = NULL, cover_url = NULL, social_links = NULL, public_profile = 0, display_currency = 'INR', xp = 0,
           streak_current = 0, streak_best = 0, status = 'removed', approval_status = 'approved', onboarding_completed = 1, updated_at = ? WHERE id = ?`,
        `deleted+${member.id}@deleted.invalid`,
        `deleted_${member.id.replace(/[^a-z0-9]/gi, '').slice(0, 12).toLowerCase()}`,
        now,
        member.id
      );
    });
    if (authUserId) {
      try {
        await deleteSupabaseUser(authUserId);
      } catch (error) {
        console.error('[auth] Supabase user delete failed after account anonymisation', error);
      }
    }
    clearSessionCookie(req, res);
    logAudit(member.id, 'account.delete', 'profile', member.id, { retained: 'transactions and proofs for financial audit; anonymized profile' }, ip);
    logSecurity(member.id, 'account_deleted', 'Member deleted their account', ip);
    res.json({ ok: true });
  })
);

authRouter.get(
  '/invite/:token',
  asyncRoute(async (req, res) => {
    const raw = String(req.params.token || '');
    if (raw.length < 20) throw new HttpError(404, 'This invitation link is not valid.', 'INVITE_INVALID');
    const inv = get<{
      id: string;
      email: string;
      role: 'member' | 'admin';
      expires_at: string;
      accepted_at: string | null;
      revoked_at: string | null;
      inviter_name?: string | null;
    }>(
      `SELECT i.*, p.display_name AS inviter_name FROM invitations i JOIN profiles p ON p.id = i.invited_by WHERE i.token_hash = ?`,
      hashToken(raw)
    );
    if (!inv) throw new HttpError(404, 'This invitation link is not valid.', 'INVITE_INVALID');
    const status = invitationStatus(inv);
    res.json({
      valid: status === 'Pending',
      status,
      email: maskedEmail(inv.email),
      role: inv.role,
      invitedByName: inv.inviter_name || 'The community owner',
      expiresAt: inv.expires_at,
    });
  })
);

authRouter.post(
  '/accept-invite',
  asyncRoute(async (req, res) => {
    const ip = ipOf(req);
    const limit = rateLimit(`invite:${ip}`, 15, 15 * 60 * 1000);
    if (!limit.allowed) throw new HttpError(429, 'Too many attempts. Try again later.', 'RATE_LIMITED');
    const body = parseBody(acceptInviteSchema, req.body ?? {});
    const inv = get<{
      id: string;
      email: string;
      role: 'member' | 'admin';
      expires_at: string;
      accepted_at: string | null;
      revoked_at: string | null;
      invited_by: string;
    }>('SELECT * FROM invitations WHERE token_hash = ?', hashToken(body.token));
    if (!inv) throw new HttpError(400, 'This invitation is invalid.', 'INVITE_INVALID');
    const status = invitationStatus(inv);
    if (status !== 'Pending') {
      const messages: Record<string, string> = {
        Accepted: 'This invitation was already used.',
        Expired: 'This invitation has expired. Ask the owner for a new link.',
        Revoked: 'This invitation was revoked.',
      };
      throw new HttpError(400, messages[status] || 'This invitation is not valid.', `INVITE_${status.toUpperCase()}`);
    }
    if (findProfileByEmail(inv.email)) {
      throw new HttpError(409, 'A member with this email already exists. Sign in instead.', 'EMAIL_EXISTS');
    }
    const usernameTaken = get<{ id: string }>('SELECT id FROM profiles WHERE lower(username) = lower(?)', body.username);
    if (usernameTaken) {
      throw new HttpError(422, 'That username is already taken.', 'VALIDATION_ERROR', { username: 'That username is already taken.' });
    }
    const id = crypto.randomUUID();
    const now = nowIso();
    const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    let authUserId: string;
    try {
      const authUser = await createSupabaseUser(inv.email, body.password, {
        display_name: body.displayName,
        thrive_profile_id: id,
        role: inv.role,
      });
      authUserId = authUser.id;
    } catch (error) {
      const authError = error as Error & { code?: string; status?: number };
      if (authError.status === 422 || /already|exists/i.test(authError.message)) {
        throw new HttpError(409, 'A member with this email already exists. Sign in instead.', 'EMAIL_EXISTS');
      }
      console.error('[auth] Supabase invite user creation failed', error);
      throw new HttpError(503, 'Invitations are temporarily unavailable. Please try again.', 'AUTH_UNAVAILABLE');
    }
    try {
      tx(() => {
        run(
          `INSERT INTO profiles (id, auth_user_id, email, password_hash, display_name, username, bio, avatar_color, role, status, public_profile, joined_at, updated_at)
           VALUES (?, ?, ?, 'supabase-auth', ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
          id,
          authUserId,
          inv.email.toLowerCase(),
          body.displayName,
          body.username,
          body.bio || null,
          color,
          inv.role,
          now,
          now
        );
        ensurePrefs(id);
        run('UPDATE invitations SET accepted_at = ? WHERE id = ?', now, inv.id);
      });
    } catch (error) {
      try {
        await deleteSupabaseUser(authUserId);
      } catch {
        // keep the original failure
      }
      throw error;
    }
    createSession(req, res, id);
    logAudit(id, 'invitation.accept', 'invitation', inv.id, { email: inv.email, role: inv.role }, ip);
    const profile = findProfileById(id)!;
    res.status(201).json({ user: toMember(profile), prefs: getPrefs(id), demoMode: getSettings().demoDataLoaded, fx: await buildFx() });
  })
);

authRouter.post(
  '/forgot-password',
  asyncRoute(async (req, res) => {
    const ip = ipOf(req);
    if (!rateLimit(`forgot:${ip}`, 10, 15 * 60 * 1000).allowed) {
      throw new HttpError(429, 'Too many attempts. Try again later.', 'RATE_LIMITED');
    }
    const parsed = z.object({ email: z.string().trim().email().max(200) }).safeParse(req.body ?? {});
    // Always give the same answer. Email delivery is not configured in this local build.
    res.json({
      ok: true,
      message:
        'If this email belongs to a member, the community owner can generate a one-time password reset link from Admin → Members. Email delivery is not configured in this build.',
      emailDeliveryAvailable: false,
      contact: parsed.success ? undefined : undefined,
    });
  })
);

authRouter.post(
  '/reset-password',
  asyncRoute(async (req, res) => {
    const ip = ipOf(req);
    if (!rateLimit(`reset:${ip}`, 10, 15 * 60 * 1000).allowed) {
      throw new HttpError(429, 'Too many attempts. Try again later.', 'RATE_LIMITED');
    }
    const body = parseBody(resetPasswordSchema, req.body ?? {});
    const reset = get<{ id: string; member_id: string; expires_at: string; used_at: string | null }>(
      'SELECT id, member_id, expires_at, used_at FROM password_resets WHERE token_hash = ?',
      hashToken(body.token)
    );
    if (!reset || reset.used_at || new Date(reset.expires_at).getTime() <= Date.now()) {
      throw new HttpError(400, 'This password reset link is invalid or has expired. Ask the owner for a new link.', 'RESET_INVALID');
    }
    const profile = findProfileById(reset.member_id);
    if (!profile || profile.status !== 'active') {
      throw new HttpError(403, 'This account cannot reset a password. Contact the owner.', 'ACCOUNT_INACTIVE');
    }
    if (!profile.auth_user_id) {
      throw new HttpError(409, 'This account is not linked to Supabase Auth. Contact the community owner.', 'AUTH_UNLINKED');
    }
    try {
      await updateSupabasePassword(profile.auth_user_id, body.password);
    } catch (error) {
      console.error('[auth] Supabase password reset failed', error);
      throw new HttpError(503, 'Password reset is temporarily unavailable. Please try again.', 'AUTH_UNAVAILABLE');
    }
    const now = nowIso();
    tx(() => {
      run("UPDATE profiles SET password_hash = 'supabase-auth', updated_at = ? WHERE id = ?", now, profile.id);
      run('UPDATE password_resets SET used_at = ? WHERE id = ?', now, reset.id);
      run('DELETE FROM sessions WHERE member_id = ?', profile.id);
    });
    logAudit(profile.id, 'auth.password_reset', 'profile', profile.id, null, ip);
    logSecurity(profile.id, 'password_reset', 'Password reset with a one-time link', ip);
    createNotification(profile.id, 'security', 'Password changed', 'Your password was reset. All old sessions were signed out.', '/app/settings', { ignorePrefs: true });
    res.json({ ok: true });
  })
);

authRouter.post(
  '/change-password',
  requireAuth,
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(changePasswordSchema, req.body ?? {});
    const profile = findProfileById(member.id)!;
    if (!profile.auth_user_id) {
      throw new HttpError(409, 'This account is not linked to Supabase Auth. Contact the community owner.', 'AUTH_UNLINKED');
    }
    let validPassword: SupabaseAuthUser | null = null;
    try {
      validPassword = await verifySupabasePassword(profile.email, body.currentPassword);
    } catch (error) {
      console.error('[auth] current password check failed', error);
      throw new HttpError(503, 'Password verification is temporarily unavailable. Please try again.', 'AUTH_UNAVAILABLE');
    }
    if (!validPassword) {
      throw new HttpError(422, 'Your current password is incorrect.', 'VALIDATION_ERROR', { currentPassword: 'Current password is incorrect.' });
    }
    try {
      await updateSupabasePassword(profile.auth_user_id, body.newPassword);
    } catch (error) {
      console.error('[auth] Supabase password change failed', error);
      throw new HttpError(503, 'Password change is temporarily unavailable. Please try again.', 'AUTH_UNAVAILABLE');
    }
    const now = nowIso();
    run("UPDATE profiles SET password_hash = 'supabase-auth', updated_at = ? WHERE id = ?", now, member.id);
    if (req.sessionId) run('DELETE FROM sessions WHERE member_id = ? AND id <> ?', member.id, req.sessionId);
    logAudit(member.id, 'auth.password_change', 'profile', member.id, null, ipOf(req));
    logSecurity(member.id, 'password_changed', 'Password changed from account settings', ipOf(req));
    createNotification(member.id, 'security', 'Password changed', 'Your password was changed and other sessions were signed out.', '/app/settings', { ignorePrefs: true });
    res.json({ ok: true });
  })
);

authRouter.patch(
  '/profile',
  requireAuth,
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(profileSchema, req.body ?? {});
    const duplicate = get<{ id: string }>('SELECT id FROM profiles WHERE lower(username) = lower(?) AND id <> ?', body.username, member.id);
    if (duplicate) {
      throw new HttpError(422, 'That username is already taken.', 'VALIDATION_ERROR', { username: 'That username is already taken.' });
    }
    const settings = getSettings();
    const publicProfile = settings.allowPublicProfiles && (body.publicProfile ?? member.publicProfile);
    const avatarUrl = body.avatarUrl === '' ? null : body.avatarUrl ?? undefined;
    const coverUrl = body.coverUrl === '' ? null : body.coverUrl ?? undefined;
    const socialLinks = body.socialLinks ? JSON.stringify(body.socialLinks) : undefined;
    run(
      `UPDATE profiles SET display_name = ?, username = ?, bio = ?, avatar_color = COALESCE(?, avatar_color), avatar_url = COALESCE(?, avatar_url),
         cover_url = COALESCE(?, cover_url), social_links = COALESCE(?, social_links), public_profile = ?,
         display_currency = COALESCE(?, display_currency), timezone = COALESCE(?, timezone), theme = COALESCE(?, theme),
         onboarding_completed = COALESCE(?, onboarding_completed), updated_at = ? WHERE id = ?`,
      body.displayName,
      body.username,
      body.bio || null,
      body.avatarColor || null,
      avatarUrl,
      coverUrl,
      socialLinks,
      publicProfile ? 1 : 0,
      body.displayCurrency || null,
      body.timezone || null,
      body.theme || null,
      body.onboardingCompleted === undefined ? null : body.onboardingCompleted ? 1 : 0,
      nowIso(),
      member.id
    );
    // Members control what appears publicly. Verified weekly winner announcements stay public.
    run(
      "UPDATE community_events SET is_public = ? WHERE member_id = ? AND event_type NOT IN ('weekly_winner','milestone')",
      publicProfile ? 1 : 0,
      member.id
    );
    logAudit(member.id, 'profile.update', 'profile', member.id, { publicProfile, displayCurrency: body.displayCurrency, theme: body.theme }, ipOf(req));
    const profile = findProfileById(member.id)!;
    res.json({ user: toMember(profile), prefs: getPrefs(member.id), fx: await buildFx() });
  })
);

authRouter.get(
  '/notification-preferences',
  requireAuth,
  asyncRoute(async (req, res) => {
    res.json({ prefs: getPrefs(req.member!.id) });
  })
);

authRouter.patch(
  '/notification-preferences',
  requireAuth,
  asyncRoute(async (req, res) => {
    const member = req.member!;
    const body = parseBody(notificationPrefsSchema, req.body ?? {});
    ensurePrefs(member.id);
    run(
      `UPDATE notification_preferences SET proof_updates = ?, deadlines = ?, leaderboard = ?, achievements = ?, community = ?, email_enabled = ?, updated_at = ? WHERE member_id = ?`,
      body.proofUpdates,
      body.deadlines,
      body.leaderboard,
      body.achievements,
      body.community,
      body.emailEnabled,
      nowIso(),
      member.id
    );
    logAudit(member.id, 'preferences.update', 'profile', member.id, body, ipOf(req));
    res.json({ prefs: getPrefs(member.id) });
  })
);

authRouter.get(
  '/sessions',
  requireAuth,
  asyncRoute(async (req, res) => {
    const rows = all<{ id: string; created_at: string; expires_at: string; ip: string | null; user_agent: string | null }>(
      'SELECT id, created_at, expires_at, ip, user_agent FROM sessions WHERE member_id = ? AND expires_at > ? ORDER BY created_at DESC',
      req.member!.id,
      nowIso()
    );
    res.json({
      sessions: rows.map((r) => ({
        id: r.id === req.sessionId ? 'current' : r.id.slice(0, 8),
        current: r.id === req.sessionId,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        ip: r.ip,
        userAgent: r.user_agent,
      })),
    });
  })
);

authRouter.post(
  '/sessions/revoke-others',
  requireAuth,
  asyncRoute(async (req, res) => {
    if (req.sessionId) run('DELETE FROM sessions WHERE member_id = ? AND id <> ?', req.member!.id, req.sessionId);
    logAudit(req.member!.id, 'auth.sessions_revoked', 'profile', req.member!.id, null, ipOf(req));
    res.json({ ok: true });
  })
);

void SEED;
void passwordSchema;
void todayKey;
void clearSessionCookie;
void usernameSchema;
void publicBaseUrl;

// Open-access accounts are provisioned only after Supabase authenticates the identity.
authRouter.post('/join', asyncRoute(async (req,res) => {
  if (!rateLimit('join:'+ipOf(req),6,30*60*1000).allowed) throw new HttpError(429,'Please try again later.');
  const body=parseBody(loginSchema.extend({password:passwordSchema}),req.body);
  if (!SUPABASE_URL_ENV || !SUPABASE_PUBLISHABLE_KEY) throw new HttpError(503,'Authentication is not configured.');
  const signup=new URL(SUPABASE_URL_ENV+'/auth/v1/signup');
  signup.searchParams.set('redirect_to',new URL('/app/today',APP_URL).toString());
  const response=await fetch(signup,{
    method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({email:body.email,password:body.password})
  });
  if (!response.ok) throw new HttpError(400,'Could not create the account. Check your email and password requirements.');
  const result=await response.json() as {user?:SupabaseAuthUser;access_token?:string};
  if(result.access_token&&result.user?.id&&result.user.email){
    const profile=ensureLifeProfile(result.user);
    if(profile.status!=='active')throw new HttpError(403,'This account is unavailable.');
    createSession(req,res,profile.id);ensurePrefs(profile.id);
    void fetch(SUPABASE_URL_ENV+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+result.access_token}}).catch(()=>{});
    res.json({ok:true,authenticated:true});return;
  }
  res.json({ok:true,authenticated:false,message:'Account created. Check your email for a confirmation link, then sign in here to continue.'});
}));

authRouter.get('/google', asyncRoute(async (req,res) => {
  if (!SUPABASE_URL_ENV || !SUPABASE_PUBLISHABLE_KEY) throw new HttpError(503,'Google sign-in is not configured.');
  const verifier=crypto.randomBytes(48).toString('base64url'), state=crypto.randomBytes(24).toString('base64url');
  const rawReturn=String(req.query.returnTo || '/app/today').trim();
  const returnTo=/^\/(?!\/|\\)/.test(rawReturn) && rawReturn.length<=300 ? rawReturn : '/app/today';
  const cookie={httpOnly:true,sameSite:'lax' as const,secure:IS_PROD && APP_URL.startsWith('https:'),maxAge:600000,path:'/api/auth/google'};
  res.cookie('thrive_google_pkce',verifier+'.'+state+'.'+Buffer.from(returnTo).toString('base64url'),cookie);
  let baseUrl = APP_URL;
  if (!IS_PROD) {
    const qOrigin = String(req.query.origin || '').trim();
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(qOrigin)) {
      baseUrl = qOrigin;
    } else {
      const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawHost)) {
        const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
        baseUrl = `${proto}://${rawHost}`;
      }
    }
  }
  const callback=new URL('/api/auth/google/callback',baseUrl);
  callback.searchParams.set('state',state);
  const url=new URL(SUPABASE_URL_ENV+'/auth/v1/authorize');
  url.searchParams.set('provider','google');
  url.searchParams.set('redirect_to',callback.toString());
  url.searchParams.set('code_challenge',crypto.createHash('sha256').update(verifier).digest('base64url'));
  url.searchParams.set('code_challenge_method','s256');
  res.redirect(url.toString());
}));
authRouter.get('/google/callback', asyncRoute(async (req,res) => {
  const stored=String(req.cookies?.thrive_google_pkce || '').split('.');
  res.clearCookie('thrive_google_pkce',{path:'/api/auth/google'});
  const state=String(req.query.state || ''), code=String(req.query.code || '');
  const failed=()=>res.redirect('/auth-complete?error=1');
  if (!stored[0] || !stored[1] || !/^[A-Za-z0-9_-]+$/.test(state) || state.length!==stored[1].length ||
      !crypto.timingSafeEqual(Buffer.from(state),Buffer.from(stored[1])) || !code) { failed(); return; }
  try {
    const response=await fetch(SUPABASE_URL_ENV+'/auth/v1/token?grant_type=pkce',{
      method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({auth_code:code,code_verifier:stored[0]})
    });
    if (!response.ok) { failed(); return; }
    const data=await response.json() as {user?:SupabaseAuthUser;access_token?:string};
    if (!data.user?.id || !data.user.email) { failed(); return; }
    const profile=ensureLifeProfile(data.user);
    if (profile.status!=='active') { failed(); return; }
    createSession(req,res,profile.id);ensurePrefs(profile.id);
    if (data.access_token) void fetch(SUPABASE_URL_ENV+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+data.access_token}}).catch(()=>{});
    let dest='/app/today';
    try{const decoded=stored[2]?Buffer.from(stored[2],'base64url').toString('utf8'):'';if(/^\/(?!\/|\\)/.test(decoded))dest=decoded;}catch{}
    res.redirect(dest);
  } catch { failed(); }
}));
