import crypto from 'node:crypto';
import { Router } from 'express';
import { all, get, getSettings, run, setSetting, tx } from '../db';
import { APP_URL, OCR_ENABLED, RESET_MINUTES } from '../config';
import { asyncRoute, HttpError, parseBody } from '../lib/http';
import {
  createNotification,
  findProfileById,
  getPrefs,
  hashToken,
  ipOf,
  logAudit,
  logSecurity,
  publicBaseUrl,
  requireAuth,
  requireRole,
  token,
  toMember,
} from '../lib/auth';
import {
  TX_SELECT,
  attachTransactionDetails,
  serializeTransaction,
  type TxRow,
} from '../lib/serializers';
import {
  convertToBase,
  finalizePeriod,
  formatMoneyServer,
  getBaseCurrency,
  getCommunityVerifiedTotals,
  getLeaderboard,
  listLeaderboardPeriods,
  metricLabel,
} from '../lib/finance';
import { evaluateAchievements } from '../lib/achievements';
import { addDaysKey, isIsoPast, nowIso, todayKey } from '../lib/time';
import {
  adminApprovalSchema,
  adminMemberSchema,
  appSettingsSchema,
  correctionResolveSchema,
  disputeResolveSchema,
  inviteSchema,
} from '../../src/shared/validation';
import { invitationStatus, maskedEmail } from './auth';
import type { Invitation } from '../../src/shared/apiTypes';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole('owner', 'admin'));

function parseJson(value: string | null | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function adminAudit(actorId: string, action: string, entityType: string, entityId: string | null, details: unknown, ip?: string) {
  logAudit(actorId, action, entityType, entityId, details as Record<string, unknown>, ip);
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

adminRouter.get(
  '/overview',
  asyncRoute(async (_req, res) => {
    const totals = getCommunityVerifiedTotals();
    const count = (sql: string, ...params: (string | number)[]) => get<{ c: number }>(sql, ...params)?.c ?? 0;
    const stats = {
      members: count('SELECT COUNT(*) AS c FROM profiles'),
      pendingRegistrations: count("SELECT COUNT(*) AS c FROM profiles WHERE approval_status = 'pending'"),
      activeMembers: count("SELECT COUNT(*) AS c FROM profiles WHERE status = 'active' AND approval_status = 'approved'"),
      suspendedMembers: count("SELECT COUNT(*) AS c FROM profiles WHERE status = 'suspended'"),
      removedMembers: count("SELECT COUNT(*) AS c FROM profiles WHERE status = 'removed'"),
      pendingReviews: count("SELECT COUNT(*) AS c FROM transactions WHERE status IN ('Pending','Under Review')"),
      pendingIncome: count("SELECT COUNT(*) AS c FROM transactions WHERE status IN ('Pending','Under Review') AND type = 'income'"),
      pendingExpenses: count("SELECT COUNT(*) AS c FROM transactions WHERE status IN ('Pending','Under Review') AND type = 'expense'"),
      openDisputes: count("SELECT COUNT(*) AS c FROM disputes WHERE status = 'Open'"),
      openCorrections: count("SELECT COUNT(*) AS c FROM correction_requests WHERE status = 'Open'"),
      verifiedRevenue: totals.revenue,
      verifiedExpenses: totals.expenses,
      verifiedProfit: totals.profit,
      baseCurrency: totals.baseCurrency,
    };
    const recentAudit = all<{
      id: string;
      actor_name?: string | null;
      action: string;
      entity_type: string;
      entity_id: string | null;
      details: string | null;
      ip: string | null;
      created_at: string;
    }>(
      `SELECT a.*, p.display_name AS actor_name FROM audit_logs a LEFT JOIN profiles p ON p.id = a.actor_id ORDER BY a.created_at DESC LIMIT 8`
    ).map((a) => ({
      id: a.id,
      actorName: a.actor_name || 'System',
      action: a.action,
      entityType: a.entity_type,
      entityId: a.entity_id,
      details: parseJson(a.details),
      ip: a.ip,
      createdAt: a.created_at,
    }));
    res.json({
      stats,
      periods: {
        weekly: listLeaderboardPeriods('weekly', 4),
        monthly: listLeaderboardPeriods('monthly', 4),
      },
      recentAudit,
      finalizedNow: listLeaderboardPeriods('weekly', 1)[0]?.finalizedAt || null,
    });
  })
);

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

adminRouter.get(
  '/members',
  asyncRoute(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    const rows = q
      ? all<Record<string, unknown>>(
          `SELECT * FROM profiles WHERE display_name LIKE ? OR username LIKE ? OR email LIKE ? ORDER BY (status = 'active') DESC, display_name ASC`,
          `%${q}%`,
          `%${q}%`,
          `%${q}%`
        )
      : all<Record<string, unknown>>('SELECT * FROM profiles ORDER BY (status = \'active\') DESC, display_name ASC');
    const members = rows.map((r) => {
      const p = r as unknown as Parameters<typeof toMember>[0];
      const m = toMember(p);
      const counts = get<{ tx: number; projects: number }>(
        'SELECT (SELECT COUNT(*) FROM transactions WHERE member_id = ?) AS tx, (SELECT COUNT(*) FROM projects WHERE owner_id = ?) AS projects',
        m.id,
        m.id
      );
      return { ...m, txCount: counts?.tx ?? 0, projectCount: counts?.projects ?? 0 };
    });
    res.json({ members });
  })
);

adminRouter.patch(
  '/members/:id',
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const body = parseBody(adminMemberSchema, req.body ?? {});
    const target = findProfileById(req.params.id);
    if (!target) throw new HttpError(404, 'Member not found.', 'NOT_FOUND');
    if (target.id === actor.id) {
      throw new HttpError(409, 'You cannot change your own role or access status.', 'SELF_CHANGE');
    }
    if (body.role !== undefined && body.role !== target.role) {
      if (actor.role !== 'owner') {
        throw new HttpError(403, 'Only the owner can change member roles.', 'OWNER_ONLY');
      }
      if (target.role === 'owner' && body.role !== 'owner') {
        const owners = get<{ c: number }>("SELECT COUNT(*) AS c FROM profiles WHERE role = 'owner' AND status = 'active'")?.c ?? 0;
        if (owners <= 1) throw new HttpError(409, 'The community must keep at least one active owner.', 'LAST_OWNER');
      }
    }
    if (body.role === 'owner' && body.status && body.status !== 'active') {
      throw new HttpError(409, 'An owner must stay active. Change the role first.', 'OWNER_ACTIVE');
    }
    const nextStatus = body.status ?? target.status;
    const nextRole = body.role ?? target.role;
    if (target.role === 'owner' && (nextRole !== 'owner' || nextStatus !== 'active')) {
      const owners = get<{ c: number }>("SELECT COUNT(*) AS c FROM profiles WHERE role = 'owner' AND status = 'active'")?.c ?? 0;
      if (owners <= 1) throw new HttpError(409, 'The community must keep at least one active owner.', 'LAST_OWNER');
    }
    tx(() => {
      run('UPDATE profiles SET role = ?, status = ?, updated_at = ? WHERE id = ?', nextRole, nextStatus, nowIso(), target.id);
      if (nextStatus !== 'active') run('DELETE FROM sessions WHERE member_id = ?', target.id);
    });
    adminAudit(
      actor.id,
      'admin.member_update',
      'profile',
      target.id,
      { email: target.email, before: { role: target.role, status: target.status }, after: { role: nextRole, status: nextStatus } },
      ipOf(req)
    );
    if (nextStatus !== 'active') {
      logSecurity(target.id, 'account_restricted', `Access set to ${nextStatus} by ${actor.email}`, ipOf(req));
    }
    createNotification(
      target.id,
      'security',
      'Account access updated',
      `An administrator changed your account. Status: ${nextStatus}. Role: ${nextRole}. Contact the owner if you have questions.`,
      '/app/settings',
      { ignorePrefs: true }
    );
    const updated = toMember(findProfileById(target.id)!);
    res.json({ member: updated });
  })
);

adminRouter.get(
  '/registrations',
  asyncRoute(async (_req, res) => {
    const rows = all<{
      id: string;
      display_name: string;
      username: string;
      email: string;
      bio: string | null;
      joined_at: string;
    }>("SELECT id, display_name, username, email, bio, joined_at FROM profiles WHERE approval_status = 'pending' ORDER BY joined_at ASC");
    res.json({
      registrations: rows.map((r) => ({
        id: r.id,
        displayName: r.display_name,
        username: r.username,
        email: r.email,
        bio: r.bio,
        joinedAt: r.joined_at,
      })),
    });
  })
);

adminRouter.post(
  '/members/:id/approval',
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const body = parseBody(adminApprovalSchema, req.body ?? {});
    const target = findProfileById(req.params.id);
    if (!target) throw new HttpError(404, 'Registration not found.', 'NOT_FOUND');
    if (target.approval_status !== 'pending') {
      throw new HttpError(409, 'This registration has already been reviewed.', 'ALREADY_REVIEWED');
    }
    const approved = body.decision === 'approve';
    tx(() => {
      run(
        'UPDATE profiles SET approval_status = ?, status = ?, public_profile = ?, updated_at = ? WHERE id = ?',
        approved ? 'approved' : 'rejected',
        approved ? 'active' : 'suspended',
        approved ? 1 : 0,
        nowIso(),
        target.id
      );
      if (!approved) run('DELETE FROM sessions WHERE member_id = ?', target.id);
      createNotification(
        target.id,
        'security',
        approved ? 'Membership approved' : 'Registration not approved',
        approved
          ? 'Your account is approved. Sign in to open the THRIVE workspace and start with a verified record.'
          : `Your registration was not approved.${body.note ? ` Note: ${body.note}` : ' Contact the community owner for details.'}`,
        '/login',
        { ignorePrefs: true }
      );
    });
    adminAudit(actor.id, approved ? 'admin.registration_approve' : 'admin.registration_reject', 'profile', target.id, { email: target.email, note: body.note || null }, ipOf(req));
    if (!approved) logSecurity(target.id, 'registration_rejected', `Registration rejected by ${actor.email}`, ipOf(req));
    res.json({ ok: true, member: toMember(findProfileById(target.id)!) });
  })
);

adminRouter.post(
  '/members/:id/reset-link',
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const target = findProfileById(req.params.id);
    if (!target) throw new HttpError(404, 'Member not found.', 'NOT_FOUND');
    if (target.status !== 'active') throw new HttpError(409, 'Activate this account before creating a reset link.', 'ACCOUNT_INACTIVE');
    const raw = token(32);
    const id = crypto.randomUUID();
    const now = new Date();
    const expires = new Date(now.getTime() + RESET_MINUTES * 60 * 1000);
    // Invalidate earlier unused links for this member.
    run('UPDATE password_resets SET used_at = ? WHERE member_id = ? AND used_at IS NULL', now.toISOString(), target.id);
    run(
      'INSERT INTO password_resets (id, member_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
      id,
      target.id,
      hashToken(raw),
      expires.toISOString(),
      now.toISOString()
    );
    adminAudit(actor.id, 'admin.password_reset_link', 'profile', target.id, { email: target.email, expiresAt: expires.toISOString() }, ipOf(req));
    res.status(201).json({
      url: `${publicBaseUrl(req)}/reset-password/${raw}`,
      expiresAt: expires.toISOString(),
      delivery: 'manual',
      note: 'Email delivery is not configured. Copy this one-time link and send it to the member through a private channel.',
    });
    void APP_URL;
    void maskedEmail;
  })
);

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

adminRouter.get(
  '/invitations',
  asyncRoute(async (_req, res) => {
    const rows = all<{
      id: string;
      email: string;
      role: 'member' | 'admin';
      expires_at: string;
      accepted_at: string | null;
      revoked_at: string | null;
      created_at: string;
      inviter_name?: string | null;
    }>(
      `SELECT i.*, p.display_name AS inviter_name FROM invitations i JOIN profiles p ON p.id = i.invited_by ORDER BY i.created_at DESC LIMIT 100`
    );
    const invitations: Invitation[] = rows.map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role,
      invitedByName: r.inviter_name || undefined,
      expiresAt: r.expires_at,
      acceptedAt: r.accepted_at,
      revokedAt: r.revoked_at,
      createdAt: r.created_at,
      status: invitationStatus(r),
    }));
    res.json({ invitations });
  })
);

adminRouter.post(
  '/invitations',
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const body = parseBody(inviteSchema, req.body ?? {});
    const email = body.email.toLowerCase();
    if (body.role === 'admin' && actor.role !== 'owner') {
      throw new HttpError(403, 'Only the owner can invite administrators.', 'OWNER_ONLY');
    }
    const existingProfile = get<{ id: string }>('SELECT id FROM profiles WHERE lower(email) = lower(?)', email);
    if (existingProfile) {
      throw new HttpError(409, 'A member with this email already exists.', 'EMAIL_EXISTS');
    }
    const existing = all<{ id: string; expires_at: string; accepted_at: string | null; revoked_at: string | null }>(
      'SELECT id, expires_at, accepted_at, revoked_at FROM invitations WHERE lower(email) = lower(?)',
      email
    ).filter((i) => invitationStatus(i) === 'Pending');
    if (existing.length > 0) {
      throw new HttpError(409, 'An active invitation already exists for this email. Revoke it before creating another.', 'INVITE_EXISTS');
    }
    const raw = token(32);
    const id = crypto.randomUUID();
    const now = new Date();
    const expires = new Date(now.getTime() + body.expiresInDays * 24 * 60 * 60 * 1000);
    run(
      'INSERT INTO invitations (id, email, role, token_hash, invited_by, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id,
      email,
      body.role,
      hashToken(raw),
      actor.id,
      expires.toISOString(),
      now.toISOString()
    );
    adminAudit(actor.id, 'invitation.create', 'invitation', id, { email, role: body.role, expiresAt: expires.toISOString() }, ipOf(req));
    const inviteUrl = `${publicBaseUrl(req)}/invite/${raw}`;
    const invitation: Invitation = {
      id,
      email,
      role: body.role,
      invitedByName: actor.displayName,
      expiresAt: expires.toISOString(),
      acceptedAt: null,
      revokedAt: null,
      createdAt: now.toISOString(),
      status: 'Pending',
    };
    res.status(201).json({
      invitation,
      inviteUrl,
      delivery: 'manual',
      note: 'Email delivery is not configured. Copy this link and send it privately. The link works once and expires automatically.',
    });
  })
);

adminRouter.delete(
  '/invitations/:id',
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const inv = get<{ id: string; email: string; accepted_at: string | null; revoked_at: string | null; expires_at: string }>(
      'SELECT id, email, accepted_at, revoked_at, expires_at FROM invitations WHERE id = ?',
      req.params.id
    );
    if (!inv) throw new HttpError(404, 'Invitation not found.', 'NOT_FOUND');
    if (inv.accepted_at) throw new HttpError(409, 'Accepted invitations cannot be revoked.', 'INVITE_ACCEPTED');
    if (inv.revoked_at) throw new HttpError(409, 'This invitation is already revoked.', 'INVITE_REVOKED');
    run('UPDATE invitations SET revoked_at = ? WHERE id = ?', nowIso(), inv.id);
    adminAudit(actor.id, 'invitation.revoke', 'invitation', inv.id, { email: inv.email }, ipOf(req));
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------

adminRouter.get(
  '/disputes',
  asyncRoute(async (req, res) => {
    const status = String(req.query.status || 'all');
    const where = status === 'open' ? "WHERE d.status = 'Open'" : '';
    const rows = all<{
      id: string;
      transaction_id: string;
      member_id: string;
      member_name?: string;
      member_email?: string;
      reason: string;
      status: string;
      resolution: string | null;
      resolved_by: string | null;
      resolver_name?: string | null;
      created_at: string;
      resolved_at: string | null;
      ref: string;
      txn_type: string;
      amount: number;
      currency: string;
      original_date: string;
      description: string;
      txn_status: string;
      project_name?: string | null;
    }>(
      `SELECT d.*, p.display_name AS member_name, p.email AS member_email, r.display_name AS resolver_name,
              t.ref, t.type AS txn_type, t.amount, t.currency, t.original_date, t.description, t.status AS txn_status, pr.name AS project_name
       FROM disputes d JOIN profiles p ON p.id = d.member_id JOIN transactions t ON t.id = d.transaction_id
       LEFT JOIN profiles r ON r.id = d.resolved_by LEFT JOIN projects pr ON pr.id = t.project_id
       ${where} ORDER BY (d.status = 'Open') DESC, d.created_at DESC LIMIT 200`
    );
    res.json({
      disputes: rows.map((d) => ({
        id: d.id,
        transactionId: d.transaction_id,
        memberId: d.member_id,
        memberName: d.member_name,
        memberEmail: d.member_email,
        reason: d.reason,
        status: d.status,
        resolution: d.resolution,
        resolvedBy: d.resolved_by,
        resolverName: d.resolver_name,
        createdAt: d.created_at,
        resolvedAt: d.resolved_at,
        transaction: {
          id: d.transaction_id,
          ref: d.ref,
          type: d.txn_type,
          amount: d.amount,
          currency: d.currency,
          originalDate: d.original_date,
          description: d.description,
          status: d.txn_status,
          projectName: d.project_name,
        },
      })),
    });
  })
);

adminRouter.post(
  '/disputes/:id/resolve',
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const body = parseBody(disputeResolveSchema, req.body ?? {});
    const dispute = get<{ id: string; transaction_id: string; member_id: string; status: string; reason: string }>(
      'SELECT id, transaction_id, member_id, status, reason FROM disputes WHERE id = ?',
      req.params.id
    );
    if (!dispute) throw new HttpError(404, 'Dispute not found.', 'NOT_FOUND');
    if (dispute.status !== 'Open') throw new HttpError(409, 'This dispute is already resolved.', 'INVALID_STATE');
    const txn = get<TxRow>(`${TX_SELECT} WHERE t.id = ?`, dispute.transaction_id);
    if (!txn) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');
    if (txn.member_id === actor.id) {
      throw new HttpError(403, 'You cannot resolve a dispute about your own record. Ask another administrator.', 'SELF_REVIEW');
    }
    const now = nowIso();
    let outcomeStatus = 'Rejected';
    let txnStatus = 'Rejected';
    let newlyEarned: unknown[] = [];

    if (body.action === 'uphold') {
      outcomeStatus = 'Resolved';
      txnStatus = 'Rejected';
      run("UPDATE transactions SET status = 'Rejected', updated_at = ? WHERE id = ?", now, txn.id);
    } else if (body.action === 'reopen') {
      outcomeStatus = 'Resolved';
      txnStatus = 'Under Review';
      run("UPDATE transactions SET status = 'Under Review', updated_at = ? WHERE id = ?", now, txn.id);
    } else {
      // Overturn: the rejection is replaced by a verified decision. Proof and receipt rules still apply.
      const proof = get<{ id: string }>("SELECT id FROM transaction_proofs WHERE transaction_id = ? AND kind = 'proof' LIMIT 1", txn.id);
      if (txn.type === 'income' && !proof) {
        throw new HttpError(409, 'This record cannot be verified without an income proof attachment.', 'PROOF_REQUIRED');
      }
      if (txn.type === 'expense' && getSettings().expenseRequireProof && !proof) {
        throw new HttpError(409, 'This expense cannot be verified without a receipt under current settings.', 'PROOF_REQUIRED');
      }
      outcomeStatus = 'Resolved';
      txnStatus = 'Verified';
      tx(() => {
        run(
          "UPDATE transactions SET status = 'Verified', verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?",
          actor.id,
          now,
          now,
          txn.id
        );
        run('UPDATE verification_flags SET resolved = 1, resolved_by = ? WHERE transaction_id = ? AND resolved = 0', actor.id, txn.id);
        run(
          "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'dispute_overturned', ?, ?)",
          crypto.randomUUID(),
          txn.id,
          actor.id,
          body.resolution,
          now
        );
      });
      const owner = findProfileById(txn.member_id);
      if (owner) {
        run(
          'INSERT INTO community_events (id, member_id, event_type, title, body, link, is_public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          crypto.randomUUID(),
          owner.id,
          txn.type === 'income' ? 'verified_earning' : 'verified_expense',
          txn.type === 'income' ? `${owner.display_name} verified a new earning` : `${owner.display_name} recorded a verified expense`,
          `A ${txn.type} record${txn.project_name ? ` linked to ${txn.project_name}` : ''} passed proof review after a dispute. Proof and private details stay hidden.`,
          `/m/${owner.username}`,
          owner.public_profile ? 1 : 0,
          now
        );
      }
      newlyEarned = evaluateAchievements(txn.member_id);
    }

    tx(() => {
      run(
        'UPDATE disputes SET status = ?, resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?',
        outcomeStatus,
        body.resolution,
        actor.id,
        now,
        dispute.id
      );
      if (body.action !== 'overturn') {
        run(
          'INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          crypto.randomUUID(),
          txn.id,
          actor.id,
          `dispute_${body.action}`,
          body.resolution,
          now
        );
      }
    });
    adminAudit(actor.id, 'dispute.resolve', 'transaction', txn.id, {
      disputeId: dispute.id,
      ref: txn.ref,
      memberId: txn.member_id,
      action: body.action,
      resolution: body.resolution,
      previousReason: dispute.reason,
    }, ipOf(req));
    const message =
      body.action === 'uphold'
        ? `Your dispute for ${txn.ref} was reviewed. The rejection was upheld. ${body.resolution}`
        : body.action === 'reopen'
          ? `Your dispute for ${txn.ref} was accepted for more review. ${body.resolution}`
          : `Your dispute for ${txn.ref} was accepted. The record is now Verified. ${body.resolution}`;
    createNotification(dispute.member_id, 'proof', 'Dispute resolved', message, `/app/transactions/${txn.id}`);
    res.json({ ok: true, transactionStatus: txnStatus, disputeStatus: outcomeStatus, newlyEarned });
  })
);

// ---------------------------------------------------------------------------
// Corrections
// ---------------------------------------------------------------------------

adminRouter.get(
  '/corrections',
  asyncRoute(async (req, res) => {
    const status = String(req.query.status || 'all');
    const where = status === 'open' ? "WHERE c.status = 'Open'" : '';
    const rows = all<{
      id: string;
      transaction_id: string;
      member_id: string;
      member_name?: string;
      requested_changes: string;
      reason: string;
      status: string;
      reviewer_id: string | null;
      reviewer_name?: string | null;
      review_note: string | null;
      created_at: string;
      resolved_at: string | null;
      ref: string;
      txn_type: string;
      amount: number;
      currency: string;
      status_txn: string;
      description: string;
      source: string | null;
      category: string | null;
      customer_name: string | null;
      original_date: string;
    }>(
      `SELECT c.*, p.display_name AS member_name, r.display_name AS reviewer_name,
              t.ref, t.type AS txn_type, t.amount, t.currency, t.status AS status_txn, t.description, t.source, t.category, t.customer_name, t.original_date
       FROM correction_requests c JOIN profiles p ON p.id = c.member_id JOIN transactions t ON t.id = c.transaction_id
       LEFT JOIN profiles r ON r.id = c.reviewer_id ${where}
       ORDER BY (c.status = 'Open') DESC, c.created_at DESC LIMIT 200`
    );
    res.json({
      corrections: rows.map((c) => ({
        id: c.id,
        transactionId: c.transaction_id,
        memberId: c.member_id,
        memberName: c.member_name,
        requestedChanges: parseJson(c.requested_changes),
        reason: c.reason,
        status: c.status,
        reviewerName: c.reviewer_name,
        reviewNote: c.review_note,
        createdAt: c.created_at,
        resolvedAt: c.resolved_at,
        transaction: {
          id: c.transaction_id,
          ref: c.ref,
          type: c.txn_type,
          amount: c.amount,
          currency: c.currency,
          status: c.status_txn,
          description: c.description,
          source: c.source,
          category: c.category,
          customerName: c.customer_name,
          originalDate: c.original_date,
        },
      })),
    });
  })
);

adminRouter.post(
  '/corrections/:id/resolve',
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const body = parseBody(correctionResolveSchema, req.body ?? {});
    const correction = get<{
      id: string;
      transaction_id: string;
      member_id: string;
      requested_changes: string;
      reason: string;
      status: string;
    }>('SELECT id, transaction_id, member_id, requested_changes, reason, status FROM correction_requests WHERE id = ?', req.params.id);
    if (!correction) throw new HttpError(404, 'Correction request not found.', 'NOT_FOUND');
    if (correction.status !== 'Open') throw new HttpError(409, 'This correction request is already resolved.', 'INVALID_STATE');
    if (correction.member_id === actor.id) {
      throw new HttpError(403, 'You cannot approve your own correction request. Ask another administrator.', 'SELF_REVIEW');
    }
    const txn = get<TxRow>(`${TX_SELECT} WHERE t.id = ?`, correction.transaction_id);
    if (!txn) throw new HttpError(404, 'Transaction not found.', 'NOT_FOUND');
    if (!['Verified', 'Pending', 'Under Review'].includes(txn.status)) {
      throw new HttpError(409, 'The record changed state after this request was made. Reject the request and ask the member to submit a new one.', 'INVALID_STATE');
    }
    const changes = parseJson(correction.requested_changes) as Record<string, unknown>;
    if (!changes || typeof changes !== 'object') throw new HttpError(422, 'Requested changes are invalid.', 'BAD_CHANGES');
    const now = nowIso();
    let applied: Record<string, unknown> = {};

    if (body.action === 'approve') {
      const nextAmount = changes.amount !== undefined ? Number(changes.amount) : txn.amount;
      if (!Number.isFinite(nextAmount) || nextAmount <= 0) throw new HttpError(422, 'The requested amount is invalid.', 'BAD_CHANGES');
      const nextDate = changes.originalDate !== undefined ? String(changes.originalDate) : txn.original_date;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || nextDate > todayKey()) {
        throw new HttpError(422, 'The requested date is invalid.', 'BAD_CHANGES');
      }
      const money = nextAmount !== txn.amount ? await convertToBase(nextAmount, txn.currency) : { rateToBase: txn.rate_to_base, rateDate: txn.rate_date, convertedAmount: txn.converted_amount };
      const nextSource = txn.type === 'income' && changes.source !== undefined ? String(changes.source) : txn.source;
      const nextCategory = txn.type === 'expense' && changes.category !== undefined ? String(changes.category) : txn.category;
      const nextDescription = changes.description !== undefined ? String(changes.description) : txn.description;
      const nextCustomer = changes.customerName !== undefined ? String(changes.customerName) : txn.customer_name;
      if (txn.type === 'income' && (!nextSource || !nextSource.trim())) throw new HttpError(422, 'Income source cannot be empty.', 'BAD_CHANGES');
      if (txn.type === 'expense' && (!nextCategory || !nextCategory.trim())) throw new HttpError(422, 'Expense category cannot be empty.', 'BAD_CHANGES');
      if (nextDescription.trim().length < 5) throw new HttpError(422, 'Description must have at least 5 characters.', 'BAD_CHANGES');
      applied = {
        amount: nextAmount,
        originalDate: nextDate,
        source: nextSource,
        category: nextCategory,
        description: nextDescription,
        customerName: nextCustomer,
      };
      tx(() => {
        run(
          `UPDATE transactions SET amount = ?, original_date = ?, source = ?, category = ?, description = ?, customer_name = ?,
             rate_to_base = ?, rate_date = ?, converted_amount = ?, updated_at = ? WHERE id = ?`,
          nextAmount,
          nextDate,
          nextSource,
          nextCategory,
          nextDescription,
          nextCustomer,
          money.rateToBase,
          money.rateDate,
          money.convertedAmount,
          now,
          txn.id
        );
        // original_amount and original_currency stay untouched: the submitted originals are permanent.
        run(
          "UPDATE correction_requests SET status = 'Approved', reviewer_id = ?, review_note = ?, resolved_at = ? WHERE id = ?",
          actor.id,
          body.note,
          now,
          correction.id
        );
        run(
          "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'correction_approved', ?, ?)",
          crypto.randomUUID(),
          txn.id,
          actor.id,
          `${body.note} Changes: ${JSON.stringify(applied)}`,
          now
        );
      });
    } else {
      run(
        "UPDATE correction_requests SET status = 'Rejected', reviewer_id = ?, review_note = ?, resolved_at = ? WHERE id = ?",
        actor.id,
        body.note,
        now,
        correction.id
      );
      run(
        "INSERT INTO verification_reviews (id, transaction_id, reviewer_id, action, note, created_at) VALUES (?, ?, ?, 'correction_rejected', ?, ?)",
        crypto.randomUUID(),
        txn.id,
        actor.id,
        body.note,
        now
      );
    }
    adminAudit(actor.id, 'correction.resolve', 'transaction', txn.id, {
      correctionId: correction.id,
      ref: txn.ref,
      memberId: correction.member_id,
      action: body.action,
      note: body.note,
      requestedChanges: changes,
      applied: body.action === 'approve' ? applied : null,
    }, ipOf(req));
    createNotification(
      correction.member_id,
      'proof',
      body.action === 'approve' ? 'Correction approved' : 'Correction request declined',
      body.action === 'approve'
        ? `Your correction to ${txn.ref} was approved and recorded in the audit log. ${body.note}`
        : `Your correction request for ${txn.ref} was declined. ${body.note}`,
      `/app/transactions/${txn.id}`
    );
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Leaderboard management
// ---------------------------------------------------------------------------

adminRouter.get(
  '/leaderboards',
  asyncRoute(async (_req, res) => {
    res.json({
      weekly: listLeaderboardPeriods('weekly', 10),
      monthly: listLeaderboardPeriods('monthly', 10),
      metrics: ['performance', 'profit', 'revenue', 'margin', 'consistency', 'tasks', 'clients', 'goals', 'improvement', 'productivity'].map((m) => ({
        key: m,
        label: metricLabel(m as never),
      })),
    });
  })
);

adminRouter.post(
  '/leaderboards/finalize',
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const periodType = req.body?.periodType === 'monthly' ? 'monthly' : req.body?.periodType === 'weekly' ? 'weekly' : req.body?.periodType === 'quarterly' || req.body?.periodType === 'season' ? 'season' : null;
    if (!periodType) throw new HttpError(422, 'Period type must be weekly, monthly or quarterly.', 'BAD_PERIOD');
    const anchor = typeof req.body?.anchor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.anchor) ? req.body.anchor : todayKey();
    const rows = finalizePeriod(periodType, anchor, actor.id);
    const result = getLeaderboard(periodType, 'profit', anchor);
    res.json({ ok: true, period: result.period, rows: rows.length ? rows : result.rows });
  })
);

// ---------------------------------------------------------------------------
// Audit logs and security events
// ---------------------------------------------------------------------------

adminRouter.get(
  '/audit',
  asyncRoute(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const q = String(req.query.q || '').trim().slice(0, 80);
    let where = '';
    const params: (string | number)[] = [];
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      where = "WHERE a.action LIKE ? ESCAPE '\\' OR a.entity_type LIKE ? ESCAPE '\\' OR COALESCE(a.details,'') LIKE ? ESCAPE '\\' OR p.display_name LIKE ? ESCAPE '\\'";
      params.push(like, like, like, like);
    }
    const total =
      get<{ c: number }>(
        `SELECT COUNT(*) AS c FROM audit_logs a LEFT JOIN profiles p ON p.id = a.actor_id ${where}`,
        ...params
      )?.c ?? 0;
    const rows = all<{
      id: string;
      actor_id: string | null;
      actor_name?: string | null;
      actor_role?: string | null;
      action: string;
      entity_type: string;
      entity_id: string | null;
      details: string | null;
      ip: string | null;
      created_at: string;
    }>(
      `SELECT a.*, p.display_name AS actor_name, p.role AS actor_role FROM audit_logs a LEFT JOIN profiles p ON p.id = a.actor_id
       ${where} ORDER BY a.created_at DESC LIMIT ? OFFSET ?`,
      ...params,
      limit,
      (page - 1) * limit
    );
    res.json({
      logs: rows.map((r) => ({
        id: r.id,
        actorId: r.actor_id,
        actorName: r.actor_name || 'System',
        actorRole: r.actor_role || 'system',
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        details: parseJson(r.details),
        ip: r.ip,
        createdAt: r.created_at,
      })),
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    });
  })
);

adminRouter.get(
  '/security',
  asyncRoute(async (_req, res) => {
    const rows = all<{
      id: string;
      member_id: string | null;
      member_name?: string | null;
      member_email?: string | null;
      event_type: string;
      detail: string | null;
      ip: string | null;
      created_at: string;
    }>(
      `SELECT s.*, p.display_name AS member_name, p.email AS member_email FROM security_events s LEFT JOIN profiles p ON p.id = s.member_id ORDER BY s.created_at DESC LIMIT 150`
    );
    res.json({
      events: rows.map((e) => ({
        id: e.id,
        memberId: e.member_id,
        memberName: e.member_name,
        memberEmail: e.member_email,
        eventType: e.event_type,
        detail: e.detail,
        ip: e.ip,
        createdAt: e.created_at,
      })),
    });
  })
);

// ---------------------------------------------------------------------------
// Community settings
// ---------------------------------------------------------------------------

adminRouter.get(
  '/settings',
  asyncRoute(async (_req, res) => {
    res.json({
      settings: getSettings(),
      system: {
        baseCurrency: getBaseCurrency(),
        ocrEnabled: OCR_ENABLED,
        emailDelivery: false,
        rateSource: 'open.er-api.com with a manual fallback',
        storage: 'Private local storage with short-lived signed URLs',
      },
    });
  })
);

adminRouter.put(
  '/settings',
  asyncRoute(async (req, res) => {
    const actor = req.member!;
    const body = parseBody(appSettingsSchema, req.body ?? {});
    const before = getSettings();
    if (body.baseCurrency !== before.baseCurrency) {
      const txCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM transactions')?.c ?? 0;
      if (txCount > 0) {
        throw new HttpError(
          409,
          'The reporting currency cannot change after transactions exist. Historical conversions must stay unchanged.',
          'BASE_CURRENCY_LOCKED'
        );
      }
    }
    if (body.scoreWeights) {
      const total = body.scoreWeights.earnings + body.scoreWeights.growth + body.scoreWeights.consistency + body.scoreWeights.goals;
      if (Math.abs(total - 1) > 0.001) {
        throw new HttpError(422, 'Performance score weights must add up to 1.00 (100%).', 'VALIDATION_ERROR', { scoreWeights: 'Weights must add up to 1.00.' });
      }
    }
    tx(() => {
      setSetting('communityName', body.communityName, actor.id);
      setSetting('baseCurrency', body.baseCurrency, actor.id);
      setSetting('expenseRequireProof', body.expenseRequireProof, actor.id);
      setSetting('publicStatsEnabled', body.publicStatsEnabled, actor.id);
      setSetting('publicLeaderboardEnabled', body.publicLeaderboardEnabled, actor.id);
      setSetting('allowPublicProfiles', body.allowPublicProfiles, actor.id);
      setSetting('allowRegistration', body.allowRegistration ?? before.allowRegistration, actor.id);
      if (body.registrationNote !== undefined) setSetting('registrationNote', body.registrationNote || '', actor.id);
      if (body.scoreWeights) setSetting('scoreWeights', JSON.stringify(body.scoreWeights), actor.id);
      if (body.riskReviewThreshold !== undefined) setSetting('riskReviewThreshold', body.riskReviewThreshold, actor.id);
      if (body.riskManualValue !== undefined) setSetting('riskManualValue', body.riskManualValue, actor.id);
      if (!body.allowPublicProfiles) run('UPDATE profiles SET public_profile = 0 WHERE public_profile = 1');
    });
    adminAudit(actor.id, 'admin.settings_update', 'app_settings', null, { before, after: body }, ipOf(req));
    res.json({ settings: getSettings() });
  })
);

// Keep helper imports clearly used for settings that may be extended later.
void addDaysKey;
void isIsoPast;
void serializeTransaction;
void attachTransactionDetails;
void getPrefs;
