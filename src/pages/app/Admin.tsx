import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  History,
  Info,
  KeyRound,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings as SettingsIcon,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebounced, useFetch } from '../../lib/hooks';
import { ApiError, api, errorFields, errorMessage } from '../../lib/api';
import { cn, formatDateKey, formatDateTime, formatMoney, formatPercent, formatPreferredMoney, roleLabel, timeAgo } from '../../lib/format';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  CopyButton,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SectionTitle,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
  Textarea,
  Toggle,
} from '../../components/ui';
import { ProofViewerButton } from '../../components/ProofViewer';
import { ReviewModal, type TransactionDetail } from '../../components/ReviewModal';
import { CURRENCIES, appSettingsSchema, inviteSchema } from '../../shared/validation';
import type { AppSettings } from '../../shared/types';
import type { Invitation as InvitationType } from '../../shared/apiTypes';

type AdminTab = 'overview' | 'members' | 'invitations' | 'review' | 'disputes' | 'leaderboards' | 'projects' | 'settings' | 'audit';
type Role = 'owner' | 'admin' | 'member';
type AccountStatus = 'active' | 'suspended' | 'removed';
type AdminMember = import('../../shared/types').Member & { txCount?: number; projectCount?: number };

interface AdminStats {
  members: number;
  pendingRegistrations?: number;
  activeMembers: number;
  suspendedMembers: number;
  removedMembers: number;
  pendingReviews: number;
  pendingIncome: number;
  pendingExpenses: number;
  openDisputes: number;
  openCorrections: number;
  verifiedRevenue: number;
  verifiedExpenses: number;
  verifiedProfit: number;
  baseCurrency: string;
}

interface AdminPeriod {
  type: string;
  key: string;
  label: string;
  startKey: string;
  startsAt: string;
  endsAt: string;
  ended: boolean;
  finalizedAt: string | null;
}

interface AdminOverview {
  stats: AdminStats;
  periods: { weekly: AdminPeriod[]; monthly: AdminPeriod[] };
  recentAudit: AuditEntry[];
  finalizedNow: string | null;
}

interface AuditEntry {
  id: string;
  actorId?: string | null;
  actorName: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: unknown;
  ip: string | null;
  createdAt: string;
}

interface AuditResponse {
  logs: AuditEntry[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

interface SecurityEntry {
  id: string;
  memberName?: string | null;
  memberEmail?: string | null;
  eventType: string;
  detail: string | null;
  ip: string | null;
  createdAt: string;
}

interface TxListResponse {
  rows: import('../../shared/types').Transaction[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

interface DisputeItem {
  id: string;
  transactionId: string;
  memberId: string;
  memberName?: string;
  memberEmail?: string;
  reason: string;
  status: string;
  resolution: string | null;
  resolverName?: string | null;
  createdAt: string;
  resolvedAt: string | null;
  transaction: { id: string; ref: string; type: string; amount: number; currency: string; originalDate: string; description: string; status: string; projectName?: string | null };
}

interface CorrectionItem {
  id: string;
  transactionId: string;
  memberId: string;
  memberName?: string;
  requestedChanges: unknown;
  reason: string;
  status: string;
  reviewerName?: string | null;
  reviewNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  transaction: { id: string; ref: string; type: string; amount: number; currency: string; status: string; description: string; source: string | null; category: string | null; customerName: string | null; originalDate: string };
}

const TABS: { key: AdminTab; label: string; icon: LucideIcon }[] = [
  { key: 'overview', label: 'Overview', icon: BarChart3 },
  { key: 'members', label: 'Members', icon: Users },
  { key: 'invitations', label: 'Invitations', icon: Mail },
  { key: 'review', label: 'Verification queue', icon: ShieldCheck },
  { key: 'disputes', label: 'Disputes & corrections', icon: ShieldAlert },
  { key: 'leaderboards', label: 'Leaderboards', icon: Trophy },
  { key: 'projects', label: 'Projects', icon: Archive },
  { key: 'settings', label: 'Community settings', icon: SettingsIcon },
  { key: 'audit', label: 'Audit & security', icon: History },
];

const VALID_TABS = TABS.map((t) => t.key);

function requestedChanges(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}: ${String(v)}`);
}

export function AdminPage() {
  const { user, fx } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') || '';
  const txParam = searchParams.get('tx');
  const initialTab: AdminTab = tabParam === 'corrections' ? 'disputes' : (VALID_TABS as string[]).includes(tabParam) ? (tabParam as AdminTab) : txParam ? 'review' : 'overview';
  const [tab, setTab] = useState<AdminTab>(initialTab);
  const [disputeTab, setDisputeTab] = useState<'disputes' | 'corrections'>(tabParam === 'corrections' ? 'corrections' : 'disputes');
  const [auditTab, setAuditTab] = useState<'audit' | 'security'>('audit');

  const overviewFetch = useFetch<AdminOverview>('/api/admin/overview');

  // Members
  const [memberQuery, setMemberQuery] = useState('');
  const debouncedMemberQuery = useDebounced(memberQuery, 300);
  const membersFetch = useFetch<{ members: AdminMember[] }>(`/api/admin/members${debouncedMemberQuery.trim() ? `?q=${encodeURIComponent(debouncedMemberQuery.trim())}` : ''}`);
  const registrationsFetch = useFetch<{ registrations: { id: string; displayName: string; username: string; email: string; bio: string | null; joinedAt: string }[] }>('/api/admin/registrations');
  const [approvalBusy, setApprovalBusy] = useState<string | null>(null);

  // Invitations
  const invitationsFetch = useFetch<{ invitations: InvitationType[] }>('/api/admin/invitations');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'member' | 'admin'>('member');
  const [inviteExpire, setInviteExpire] = useState('7');
  const [inviteErrors, setInviteErrors] = useState<Record<string, string>>({});
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<{ url: string; email: string; note: string } | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<InvitationType | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);

  // Review queue
  const [reviewType, setReviewType] = useState<'all' | 'income' | 'expense'>('all');
  const reviewFetch = useFetch<TxListResponse>(`/api/transactions?status=review&limit=50${reviewType !== 'all' ? `&type=${reviewType}` : ''}`);
  const [reviewId, setReviewId] = useState<string | null>(() => txParam);

  // Disputes & corrections
  const disputesFetch = useFetch<{ disputes: DisputeItem[] }>('/api/admin/disputes');
  const correctionsFetch = useFetch<{ corrections: CorrectionItem[] }>('/api/admin/corrections');
  const [resolveTarget, setResolveTarget] = useState<{ kind: 'dispute' | 'correction'; id: string; action: string; title: string; memberName?: string } | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [resolutionError, setResolutionError] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);

  // Leaderboards
  const leaderboardsFetch = useFetch<{ weekly: AdminPeriod[]; monthly: AdminPeriod[]; metrics: { key: string; label: string }[] }>('/api/admin/leaderboards');
  const [finalizeTarget, setFinalizeTarget] = useState<{ periodType: 'weekly' | 'monthly'; period: AdminPeriod } | null>(null);
  const [finalizing, setFinalizing] = useState(false);

  // Projects moderation
  const projectsFetch = useFetch<{ projects: import('../../shared/types').Project[] }>('/api/projects?scope=all&includeArchived=1');
  const [archiveTarget, setArchiveTarget] = useState<import('../../shared/types').Project | null>(null);
  const [archiving, setArchiving] = useState(false);

  // Settings
  const settingsFetch = useFetch<{ settings: AppSettings; system: { baseCurrency: string; ocrEnabled: boolean; emailDelivery: boolean; rateSource: string; storage: string } }>('/api/admin/settings');
  const [settingsForm, setSettingsForm] = useState<AppSettings | null>(null);
  const [settingsErrors, setSettingsErrors] = useState<Record<string, string>>({});
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Audit & security
  const [auditSubTab, setAuditSubTab] = useState<'audit' | 'security'>('audit');
  const [auditQuery, setAuditQuery] = useState('');
  const debouncedAuditQuery = useDebounced(auditQuery, 300);
  const [auditPage, setAuditPage] = useState(1);
  const auditFetch = useFetch<AuditResponse>(`/api/admin/audit?page=${auditPage}&limit=20${debouncedAuditQuery.trim() ? `&q=${encodeURIComponent(debouncedAuditQuery.trim())}` : ''}`);
  const securityFetch = useFetch<{ events: SecurityEntry[] }>('/api/admin/security');

  // Member action / reset link
  const [memberConfirm, setMemberConfirm] = useState<{ member: AdminMember; nextRole?: Role; nextStatus?: AccountStatus; label: string; danger?: boolean } | null>(null);
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState<string | null>(null);
  const [resetLink, setResetLink] = useState<{ url: string; expiresAt: string; memberName: string; note?: string } | null>(null);

  useEffect(() => {
    setAuditPage(1);
  }, [debouncedAuditQuery]);

  useEffect(() => {
    if (settingsFetch.data?.settings) setSettingsForm(settingsFetch.data.settings);
  }, [settingsFetch.data]);

  const stats = overviewFetch.data?.stats;
  const isOwner = user?.role === 'owner';
  const base = fx?.baseCurrency || stats?.baseCurrency || 'INR';
  const money = (value: number) => formatPreferredMoney(value, user, fx, { compact: true }).text;

  const setQuery = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === '') params.delete(key);
      else params.set(key, value);
    }
    setSearchParams(params, { replace: true });
  };

  const changeTab = (next: AdminTab) => {
    setTab(next);
    const params = new URLSearchParams();
    if (next !== 'overview') params.set('tab', next);
    setSearchParams(params, { replace: true });
    if (next !== 'review') setReviewId(null);
    if (next === 'disputes' && disputeTab === 'corrections' && tabParam !== 'corrections') {
      // keep the last sub-tab preference
    }
    if (next === 'audit') setAuditSubTab(auditTab);
  };

  const refreshAll = () => {
    overviewFetch.reload();
    membersFetch.reload();
    registrationsFetch.reload();
    invitationsFetch.reload();
    reviewFetch.reload();
    disputesFetch.reload();
    correctionsFetch.reload();
    leaderboardsFetch.reload();
    projectsFetch.reload();
    settingsFetch.reload();
    auditFetch.reload();
    securityFetch.reload();
  };

  const openReview = (id: string) => {
    setReviewId(id);
    setQuery({ tx: id });
  };
  const closeReview = () => {
    setReviewId(null);
    if (searchParams.has('tx')) setQuery({ tx: null });
  };

  // ----- Members -----
  const confirmMemberAction = async () => {
    if (!memberConfirm) return;
    setMemberBusy(true);
    setMemberError(null);
    try {
      const body: Record<string, unknown> = {};
      if (memberConfirm.nextRole) body.role = memberConfirm.nextRole;
      if (memberConfirm.nextStatus) body.status = memberConfirm.nextStatus;
      await api(`/api/admin/members/${memberConfirm.member.id}`, { method: 'PATCH', body });
      toast.success('Member updated', `${memberConfirm.member.displayName}: ${memberConfirm.label.toLowerCase()} was applied and audit-logged.`);
      setMemberConfirm(null);
      membersFetch.reload();
      overviewFetch.reload();
      auditFetch.reload();
      securityFetch.reload();
    } catch (err) {
      setMemberError(errorMessage(err));
    } finally {
      setMemberBusy(false);
    }
  };

  const requestResetLink = async (member: AdminMember) => {
    setResetBusy(member.id);
    try {
      const data = await api<{ url: string; expiresAt: string; note?: string }>(`/api/admin/members/${member.id}/reset-link`, { method: 'POST' });
      setResetLink({ url: data.url, expiresAt: data.expiresAt, memberName: member.displayName, note: data.note });
      auditFetch.reload();
    } catch (err) {
      toast.error('Could not create reset link', errorMessage(err));
    } finally {
      setResetBusy(null);
    }
  };

  // ----- Invitations -----
  const createInvite = async (event: FormEvent) => {
    event.preventDefault();
    setInviteError(null);
    const raw = { email: inviteEmail.trim(), role: isOwner ? inviteRole : 'member', expiresInDays: inviteExpire === '' ? 7 : inviteExpire };
    const parsed = inviteSchema.safeParse(raw);
    const nextErrors: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    setInviteErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setInviteBusy(true);
    try {
      const data = await api<{ invitation: InvitationType; inviteUrl: string; note: string }>('/api/admin/invitations', { method: 'POST', body: raw });
      setCreatedInvite({ url: data.inviteUrl, email: data.invitation.email, note: data.note });
      setInviteEmail('');
      invitationsFetch.reload();
      overviewFetch.reload();
      auditFetch.reload();
    } catch (err) {
      setInviteError(errorMessage(err));
      if (err instanceof ApiError) setInviteErrors(errorFields(err));
    } finally {
      setInviteBusy(false);
    }
  };

  const revokeInvite = async () => {
    if (!revokeTarget) return;
    setRevokeBusy(true);
    try {
      await api(`/api/admin/invitations/${revokeTarget.id}`, { method: 'DELETE' });
      toast.success('Invitation revoked', `The link for ${revokeTarget.email} can no longer be used.`);
      setRevokeTarget(null);
      invitationsFetch.reload();
      auditFetch.reload();
    } catch (err) {
      toast.error('Could not revoke invitation', errorMessage(err));
    } finally {
      setRevokeBusy(false);
    }
  };

  // ----- Disputes & corrections -----
  const openResolve = (kind: 'dispute' | 'correction', id: string, action: string) => {
    const titleMap: Record<string, string> = {
      uphold: 'Uphold the rejection',
      reopen: 'Reopen for more review',
      overturn: 'Overturn rejection and verify',
      approve: 'Approve correction',
      reject: 'Reject correction request',
    };
    setResolutionNote('');
    setResolutionError(null);
    setResolveTarget({ kind, id, action, title: titleMap[action] || action });
  };

  const submitResolution = async () => {
    if (!resolveTarget) return;
    setResolutionError(null);
    const trimmed = resolutionNote.trim();
    const min = resolveTarget.kind === 'dispute' ? 5 : 3;
    if (trimmed.length < min) {
      setResolutionError(`Add a note of at least ${min} characters. It is shown to the member and stored in the audit log.`);
      return;
    }
    setResolving(true);
    try {
      if (resolveTarget.kind === 'dispute') {
        const data = await api<{ transactionStatus: string; disputeStatus: string }>(`/api/admin/disputes/${resolveTarget.id}/resolve`, { method: 'POST', body: { action: resolveTarget.action, resolution: trimmed } });
        toast.success('Dispute resolved', `Dispute marked ${data.disputeStatus}; record is now ${data.transactionStatus}.`);
        disputesFetch.reload();
      } else {
        await api(`/api/admin/corrections/${resolveTarget.id}/resolve`, { method: 'POST', body: { action: resolveTarget.action, note: trimmed } });
        toast.success(resolveTarget.action === 'approve' ? 'Correction approved' : 'Correction rejected', 'The decision is audit-logged and the member was notified.');
        correctionsFetch.reload();
      }
      setResolveTarget(null);
      overviewFetch.reload();
      reviewFetch.reload();
      auditFetch.reload();
      membersFetch.reload();
    } catch (err) {
      setResolutionError(errorMessage(err));
    } finally {
      setResolving(false);
    }
  };

  // ----- Leaderboards -----
  const finalizePeriod = async () => {
    if (!finalizeTarget) return;
    setFinalizing(true);
    try {
      const data = await api<{ period: { label: string; finalizedAt?: string | null } }>('/api/admin/leaderboards/finalize', {
        method: 'POST',
        body: { periodType: finalizeTarget.periodType, anchor: finalizeTarget.period.startKey },
      });
      toast.success('Period finalized and archived', `${data.period?.label || finalizeTarget.period.label} was finalized. The weekly winner was notified and the snapshot is now permanent.`);
      setFinalizeTarget(null);
      leaderboardsFetch.reload();
      overviewFetch.reload();
      auditFetch.reload();
      auditSubTab === 'audit' && setAuditSubTab('audit');
    } catch (err) {
      toast.error('Could not finalize period', errorMessage(err));
      setFinalizeTarget(null);
    } finally {
      setFinalizing(false);
    }
  };

  // ----- Projects -----
  const archiveProject = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    try {
      await api(`/api/projects/${archiveTarget.id}/archive`, { method: 'POST' });
      toast.success('Project archived', `“${archiveTarget.name}” was archived. History and audit trail remain intact.`);
      setArchiveTarget(null);
      projectsFetch.reload();
      auditFetch.reload();
    } catch (err) {
      toast.error('Could not archive project', errorMessage(err));
      setArchiveTarget(null);
    } finally {
      setArchiving(false);
    }
  };

  // ----- Settings -----
  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!settingsForm) return;
    setSettingsError(null);
    const parsed = appSettingsSchema.safeParse(settingsForm);
    const nextErrors: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    setSettingsErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSavingSettings(true);
    try {
      const data = await api<{ settings: AppSettings }>('/api/admin/settings', { method: 'PUT', body: settingsForm });
      setSettingsForm(data.settings);
      toast.success('Community settings saved', 'Changes are active and recorded in the audit log.');
      settingsFetch.reload();
      overviewFetch.reload();
      auditFetch.reload();
    } catch (err) {
      setSettingsError(errorMessage(err));
      if (err instanceof ApiError) setSettingsErrors(errorFields(err));
    } finally {
      setSavingSettings(false);
    }
  };

  const overview = overviewFetch.data;
  const allMembers = membersFetch.data?.members || [];
  const members = allMembers.filter((m) => m.approvalStatus !== 'pending');
  const registrations = registrationsFetch.data?.registrations || [];
  const invitations = invitationsFetch.data?.invitations || [];

  const decideRegistration = async (id: string, decision: 'approve' | 'reject', name: string) => {
    setApprovalBusy(id);
    try {
      await api(`/api/admin/members/${id}/approval`, { method: 'POST', body: { decision } });
      toast.success(decision === 'approve' ? 'Registration approved' : 'Registration rejected', `${name} ${decision === 'approve' ? 'can now sign in and open the workspace.' : 'cannot sign in.'} The decision is audit-logged.`);
      registrationsFetch.reload();
      membersFetch.reload();
      overviewFetch.reload();
      auditFetch.reload();
    } catch (err) {
      toast.error('Could not review registration', errorMessage(err));
    } finally {
      setApprovalBusy(null);
    }
  };
  const reviewRows = reviewFetch.data?.rows || [];
  const disputes = disputesFetch.data?.disputes || [];
  const corrections = correctionsFetch.data?.corrections || [];
  const projects = projectsFetch.data?.projects || [];
  const settings = settingsFetch.data?.settings;
  const system = settingsFetch.data?.system;
  const auditData = auditFetch.data;
  const securityEvents = securityFetch.data?.events || [];

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Administration"
        icon={ShieldCheck}
        title="Admin panel"
        description="Review proof, manage members and invitations, resolve disputes and corrections, finalize leaderboards and audit every sensitive action. Backend permissions are enforced on each request."
        actions={
          <>
            <Badge tone="purple" dot>{roleLabel(user?.role || 'member')} access</Badge>
            <Button variant="secondary" icon={RefreshCw} onClick={refreshAll}>Refresh data</Button>
          </>
        }
      />

      <Tabs
        tabs={TABS.map((t) => ({
          ...t,
          label: t.key === 'members' ? `Members${registrations.length ? ` · ${registrations.length} pending` : ''}` : t.key === 'review' ? `Review queue${stats ? ` (${stats.pendingReviews})` : ''}` : t.key === 'disputes' ? `Disputes & corrections${stats && stats.openDisputes + stats.openCorrections > 0 ? ` (${stats.openDisputes + stats.openCorrections})` : ''}` : t.label,
        }))}
        active={tab}
        onChange={changeTab}
        className="mb-4"
      />

      {/* OVERVIEW */}
      {tab === 'overview' && (
        overviewFetch.error && !overview ? (
          <ErrorState message={overviewFetch.error} onRetry={overviewFetch.reload} />
        ) : overviewFetch.loading && !overview ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
        ) : overview && stats ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card className="p-4"><p className="text-[11.5px] text-[var(--text-2)]">Verified revenue · platform</p><p className="tabular mt-2 font-display text-[24px] font-bold leading-none">{formatPreferredMoney(stats.verifiedRevenue, user, fx, { compact: true }).text}</p><p className="mt-2 text-[10.5px] text-[var(--muted)]">Base: {stats.baseCurrency} · verified records only</p></Card>
              <Card className="p-4"><p className="text-[11.5px] text-[var(--text-2)]">Verified expenses · platform</p><p className="tabular mt-2 font-display text-[24px] font-bold leading-none text-zinc-300">{formatPreferredMoney(stats.verifiedExpenses, user, fx, { compact: true }).text}</p><p className="mt-2 text-[10.5px] text-[var(--muted)]">Approved expenses only</p></Card>
              <Card className="p-4 border-zinc-300/20"><p className="text-[11.5px] text-[var(--text-2)]">Verified profit · platform</p><p className="tabular mt-2 font-display text-[24px] font-bold leading-none text-zinc-300">{formatPreferredMoney(stats.verifiedProfit, user, fx, { compact: true }).text}</p><p className="mt-2 text-[10.5px] text-[var(--muted)]">Revenue − expenses · reversals applied</p></Card>
              <Card className="p-4"><p className="text-[11.5px] text-[var(--text-2)]">Active members</p><p className="tabular mt-2 font-display text-[24px] font-bold leading-none">{stats.activeMembers}<span className="text-[13px] font-medium text-[var(--muted)]"> / {stats.members}</span></p><p className="mt-2 text-[10.5px] text-[var(--muted)]">{stats.suspendedMembers} suspended · {stats.removedMembers} removed</p></Card>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <button type="button" onClick={() => changeTab('review')} className="card card-hover flex items-center justify-between gap-3 p-4 text-left">
                <div><p className="text-[12px] font-medium text-[var(--text-2)]">Submissions waiting for review</p><p className="mt-1.5 font-display text-[22px] font-bold leading-none">{stats.pendingReviews}</p><p className="mt-1.5 text-[10.5px] text-[var(--muted)]">{stats.pendingIncome} income · {stats.pendingExpenses} expenses</p></div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-300/10 text-zinc-300"><Clock size={18} /></span>
              </button>
              <button type="button" onClick={() => { changeTab('disputes'); setDisputeTab('disputes'); }} className="card card-hover flex items-center justify-between gap-3 p-4 text-left">
                <div><p className="text-[12px] font-medium text-[var(--text-2)]">Open disputes</p><p className="mt-1.5 font-display text-[22px] font-bold leading-none">{stats.openDisputes}</p><p className="mt-1.5 text-[10.5px] text-[var(--muted)]">Rejected records disputed by members</p></div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-400/10 text-zinc-400"><ShieldAlert size={18} /></span>
              </button>
              <button type="button" onClick={() => { changeTab('disputes'); setDisputeTab('corrections'); }} className="card card-hover flex items-center justify-between gap-3 p-4 text-left">
                <div><p className="text-[12px] font-medium text-[var(--text-2)]">Open correction requests</p><p className="mt-1.5 font-display text-[22px] font-bold leading-none">{stats.openCorrections}</p><p className="mt-1.5 text-[10.5px] text-[var(--muted)]">Changes to existing records needing a decision</p></div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--purple-soft)] text-[var(--violet)]"><FileText size={18} /></span>
              </button>
              <button type="button" onClick={() => changeTab('audit')} className="card card-hover flex items-center justify-between gap-3 p-4 text-left">
                <div><p className="text-[12px] font-medium text-[var(--text-2)]">Audit & security</p><p className="mt-1.5 font-display text-[22px] font-bold leading-none">{auditData?.total ?? '—'}</p><p className="mt-1.5 text-[10.5px] text-[var(--muted)]">Recorded actions · {securityEvents.length} security events</p></div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-300/10 text-zinc-300"><History size={18} /></span>
              </button>
            </div>

            <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
              <Card className="p-5">
                <SectionTitle title="Recent audit activity" subtitle="The latest administrative and financial actions across the workspace." icon={History} action={<button type="button" onClick={() => changeTab('audit')} className="text-[12px] font-medium text-[var(--violet)] hover:underline">Open audit log</button>} />
                {overview.recentAudit.length === 0 ? (
                  <p className="mt-3 text-[12px] text-[var(--muted)]">No audit entries yet.</p>
                ) : (
                  <ul className="mt-3 divide-y divide-[var(--border)]">
                    {overview.recentAudit.map((entry) => (
                      <li key={entry.id} className="flex items-start justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-medium text-[var(--text)]">{entry.action.replace(/[._]/g, ' ')}</p>
                          <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">{entry.actorName} · {entry.entityType}{entry.entityId ? ` · ${entry.entityId.slice(0, 8)}` : ''} · {entry.ip || 'no ip'}</p>
                        </div>
                        <span className="shrink-0 text-[10.5px] text-[var(--muted)]" title={formatDateTime(entry.createdAt)}>{timeAgo(entry.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <div className="space-y-4">
                <Card className="p-5">
                  <SectionTitle title="Recent funding periods" subtitle="Weekly archives and the current competition." icon={Trophy} action={<button type="button" onClick={() => changeTab('leaderboards')} className="text-[12px] font-medium text-[var(--violet)] hover:underline">Manage</button>} />
                  <ul className="mt-3 space-y-2">
                    {overview.periods.weekly.slice(0, 4).map((p) => (
                      <li key={p.key} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2">
                        <div className="min-w-0"><p className="truncate text-[12px] font-medium">{p.label}</p><p className="text-[10px] text-[var(--muted)]">{p.key}</p></div>
                        {p.finalizedAt ? <Badge tone="green" dot>Finalized</Badge> : p.ended ? <Badge tone="amber" dot>Needs finalizing</Badge> : <Badge tone="purple" dot>Live</Badge>}
                      </li>
                    ))}
                  </ul>
                </Card>
                <Card className="p-5">
                  <SectionTitle title="Admin responsibilities" icon={ShieldCheck} />
                  <ul className="mt-2 space-y-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                    <li>• You cannot approve, reject or resolve your own records. Another administrator must do it.</li>
                    <li>• OCR, duplicate and risk checks are signals only. Never approve without looking at the proof yourself.</li>
                    <li>• Every review, reversal, correction, invitation, member change and settings update is audit-logged.</li>
                  </ul>
                </Card>
              </div>
            </div>
          </div>
        ) : null
      )}

      {/* MEMBERS */}
      {tab === 'members' && (
        <Card className="overflow-hidden">
          <div className="border-b border-[var(--border)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-[15px] font-semibold">Membership applications</h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-2)]">Open registrations wait here until an administrator approves or rejects them. Pending accounts cannot sign in.</p>
              </div>
              <Badge tone={registrations.length ? 'amber' : 'neutral'} dot>{registrations.length} pending</Badge>
            </div>
            {registrationsFetch.error && !registrationsFetch.data ? (
              <div className="mt-3"><ErrorState message={registrationsFetch.error} onRetry={registrationsFetch.reload} /></div>
            ) : registrations.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-[var(--border)] px-4 py-4 text-[12px] text-[var(--muted)]">No pending applications right now. New registrations from the public sign-up page appear here.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {registrations.map((r) => (
                  <li key={r.id} className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <Avatar name={r.displayName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-semibold">{r.displayName} <span className="font-normal text-[var(--muted)]">@{r.username}</span></p>
                        <p className="truncate text-[11px] text-[var(--muted)]">{r.email} · applied {timeAgo(r.joinedAt)}</p>
                        {r.bio && <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-2)]">{r.bio}</p>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button variant="success" size="sm" icon={UserCheck} loading={approvalBusy === r.id} onClick={() => void decideRegistration(r.id, 'approve', r.displayName)}>Approve</Button>
                      <Button variant="outline" size="sm" icon={UserX} disabled={approvalBusy === r.id} onClick={() => void decideRegistration(r.id, 'reject', r.displayName)}>Reject</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h2 className="font-display text-[15px] font-semibold">Member management</h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-2)]">{members.length} member{members.length === 1 ? '' : 's'}. {isOwner ? 'As owner you can change roles and access status. You cannot change your own account.' : 'Only the owner can change roles. Administrators can suspend or restore non-owner accounts.'}</p>
            </div>
            <div className="relative w-full sm:w-[260px]">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <Input value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)} placeholder="Search name, username, email" className="h-10 pl-9 pr-8" aria-label="Search members" />
              {memberQuery && <button type="button" onClick={() => setMemberQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"><X size={14} /></button>}
            </div>
          </div>
          {membersFetch.error && !membersFetch.data ? (
            <div className="p-5"><ErrorState message={membersFetch.error} onRetry={membersFetch.reload} /></div>
          ) : membersFetch.loading && !membersFetch.data ? (
            <div className="space-y-2 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
          ) : members.length === 0 ? (
            <EmptyState icon={Users} title="No members match this search." description="Try another name, username or email." action={<Button variant="secondary" size="sm" onClick={() => setMemberQuery('')}>Clear search</Button>} />
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {members.map((m) => {
                const self = m.id === user?.id;
                const roleEditable = isOwner && !self;
                const statusEditable = !self && !(m.role === 'owner' && !isOwner);
                return (
                  <li key={m.id} className="flex flex-col gap-4 px-4 py-4 sm:px-5 xl:flex-row xl:items-center xl:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <Avatar name={m.displayName} color={m.avatarColor} size="md" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-[13px] font-semibold text-[var(--text)]">{m.displayName}</p>
                          <span className="text-[11.5px] text-[var(--muted)]">@{m.username}</span>
                          {self && <Badge tone="purple" className="!py-0 !text-[9.5px]">You</Badge>}
                          {m.isDemo && <Badge tone="amber" className="!py-0 !text-[9.5px]">Demo</Badge>}
                          <StatusBadge status={m.status === 'active' ? 'Active' : m.status === 'suspended' ? 'Suspended' : 'Removed'} />
                          <Badge tone={m.role === 'owner' ? 'amber' : m.role === 'admin' ? 'purple' : 'neutral'}>{roleLabel(m.role)}</Badge>
                        </div>
                        <p className="mt-1 break-all text-[11px] text-[var(--muted)]">{m.email} · joined {formatDateKey(m.joinedAt.slice(0, 10))} · {m.txCount ?? 0} tx · {m.projectCount ?? 0} project{m.projectCount === 1 ? '' : 's'}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                      {roleEditable ? (
                        <Select
                          value={m.role}
                          disabled={memberBusy}
                          aria-label={`Role for ${m.displayName}`}
                          className="h-9 w-[128px] py-1.5 text-[12px]"
                          onChange={(e) => {
                            const nextRole = e.target.value as Role;
                            if (nextRole !== m.role) {
                              setMemberError(null);
                              setMemberConfirm({ member: m, nextRole, label: `Change role to ${roleLabel(nextRole)}`, danger: nextRole !== 'member' });
                            }
                          }}
                        >
                          <option value="member">Member</option>
                          <option value="admin">Administrator</option>
                          <option value="owner">Owner</option>
                        </Select>
                      ) : (
                        <span className="text-[11px] text-[var(--muted)]">{m.role === 'owner' && !self ? 'Owner role (owner only can edit)' : self ? 'Your account' : 'Role: owner only'}</span>
                      )}
                      {statusEditable && m.status === 'active' && (
                        <>
                          <Button variant="outline" size="sm" icon={UserX} onClick={() => { setMemberError(null); setMemberConfirm({ member: m, nextStatus: 'suspended', label: 'Suspend access', danger: true }); }}>Suspend</Button>
                          <Button variant="ghost" size="sm" icon={Trash2} className="!text-zinc-400 hover:!bg-zinc-400/10" onClick={() => { setMemberError(null); setMemberConfirm({ member: m, nextStatus: 'removed', label: 'Remove member', danger: true }); }}>Remove</Button>
                        </>
                      )}
                      {statusEditable && m.status !== 'active' && (
                        <Button variant="success" size="sm" icon={UserCheck} onClick={() => { setMemberError(null); setMemberConfirm({ member: m, nextStatus: 'active', label: 'Restore access' }); }}>Restore</Button>
                      )}
                      <Button variant="secondary" size="sm" icon={KeyRound} loading={resetBusy === m.id} disabled={m.status !== 'active'} onClick={() => void requestResetLink(m)}>Reset link</Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {/* INVITATIONS */}
      {tab === 'invitations' && (
        <div className="grid gap-4 lg:grid-cols-[0.85fr_1.15fr]">
          <Card className="p-5">
            <SectionTitle title="Invite a member" subtitle="Membership is invitation-only. There is no public signup." icon={UserPlus} />
            <form onSubmit={(event) => void createInvite(event)} className="mt-4 space-y-4" noValidate>
              {inviteError && <Alert tone="danger" icon={AlertTriangle}>{inviteError}</Alert>}
              <Field label="Email address" error={inviteErrors.email || inviteErrors.form} required hint="The invitation is tied to this email. Share the link privately.">
                <Input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="friend@example.com" className="h-11" disabled={inviteBusy} required />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Role" error={inviteErrors.role} hint={isOwner ? 'Administrators can review proof and manage members. Choose Member unless they need admin access.' : 'Only the owner can invite administrators.'}>
                  <Select value={isOwner ? inviteRole : 'member'} onChange={(e) => setInviteRole(e.target.value as 'member' | 'admin')} className="h-11" disabled={inviteBusy || !isOwner}>
                    <option value="member">Member</option>
                    {isOwner && <option value="admin">Administrator</option>}
                  </Select>
                </Field>
                <Field label="Expires in (days)" error={inviteErrors.expiresInDays} hint="1 to 30 days. One-time use only.">
                  <Input type="number" min={1} max={30} step={1} value={inviteExpire} onChange={(e) => setInviteExpire(e.target.value)} className="h-11" disabled={inviteBusy} />
                </Field>
              </div>
              <Alert tone="info" icon={Info}>Email delivery is not configured in this environment. After generating, copy the one-time link and send it to the member through a private channel.</Alert>
              <Button variant="primary" type="submit" icon={Plus} loading={inviteBusy}>Generate invitation link</Button>
            </form>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-[var(--border)] p-4 sm:p-5">
              <h2 className="font-display text-[15px] font-semibold">Invitations</h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-2)]">{invitations.length} total. Pending invitations can be revoked; accepted ones cannot. Links work once and expire automatically.</p>
            </div>
            {invitationsFetch.loading && !invitationsFetch.data ? (
              <div className="space-y-2 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
            ) : invitations.length === 0 ? (
              <EmptyState icon={Mail} title="No invitations yet." description="Generate a one-time invitation link to add a new member." />
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {invitations.map((inv) => (
                  <li key={inv.id} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[12.5px] font-medium text-[var(--text)]">{inv.email}</p>
                        <Badge tone={inv.role === 'admin' ? 'purple' : 'neutral'} className="capitalize">{inv.role}</Badge>
                        <Badge tone={inv.status === 'Pending' ? 'amber' : inv.status === 'Accepted' ? 'green' : inv.status === 'Revoked' ? 'red' : 'neutral'} dot>{inv.status}</Badge>
                      </div>
                      <p className="mt-1 text-[10.5px] text-[var(--muted)]">Invited by {inv.invitedByName || 'admin'} · created {formatDateTime(inv.createdAt)} · expires {formatDateTime(inv.expiresAt)}{inv.acceptedAt ? ` · accepted ${formatDateTime(inv.acceptedAt)}` : ''}</p>
                    </div>
                    {inv.status === 'Pending' && (
                      <Button variant="outline" size="sm" icon={XCircle} onClick={() => setRevokeTarget(inv)}>Revoke</Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* REVIEW QUEUE */}
      {tab === 'review' && (
        <div className="space-y-4">
          <Alert tone="purple" icon={ShieldCheck} title="Human review is required">
            Evidence scores, OCR matches, duplicate detection and risk flags help you prioritize — they never approve a record automatically. You cannot review your own submission. Open the proof, compare the amount, currency and date, then decide.
          </Alert>
          <Card className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div>
                <h2 className="font-display text-[15px] font-semibold">Submissions waiting for a decision</h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-2)]">Pending and Under Review income or expense records. Drafts stay private to their owners.</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['all', 'All', stats?.pendingReviews],
                  ['income', 'Income', stats?.pendingIncome],
                  ['expense', 'Expenses', stats?.pendingExpenses],
                ] as const).map(([key, label, count]) => (
                  <button key={key} type="button" onClick={() => setReviewType(key)} className={cn('inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-medium transition', reviewType === key ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)] text-[var(--text)]' : 'border-[var(--border)] bg-[var(--card-2)]/40 text-[var(--text-2)] hover:text-[var(--text)]')}>
                    {label}{count !== undefined && <span className="rounded-full bg-[var(--card-2)] px-1.5 py-px text-[10px] tabular text-[var(--muted)]">{count}</span>}
                  </button>
                ))}
              </div>
            </div>
            {reviewFetch.error && !reviewFetch.data ? (
              <div className="p-5"><ErrorState message={reviewFetch.error} onRetry={reviewFetch.reload} /></div>
            ) : reviewFetch.loading && !reviewFetch.data ? (
              <div className="space-y-2 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-2xl" />)}</div>
            ) : reviewRows.length === 0 ? (
              <EmptyState icon={CheckCircle2} title="The queue is clear." description="No submissions are waiting for review in this filter. New income and expense submissions appear here automatically." />
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {reviewRows.map((tx) => {
                  const proof = tx.proofs?.find((p) => p.kind === 'proof');
                  const flags = (tx.flags || []).filter((f) => !f.resolved);
                  const own = tx.memberId === user?.id;
                  return (
                    <li key={tx.id} className="flex flex-col gap-3 px-4 py-4 transition hover:bg-[var(--purple-soft)]/15 sm:px-5 xl:flex-row xl:items-center xl:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link to={`/app/transactions/${tx.id}`} className="truncate text-[13px] font-semibold text-[var(--text)] hover:text-[var(--violet)]">{tx.description}</Link>
                          <StatusBadge status={tx.status} />
                          <Badge tone="neutral" className="capitalize">{tx.type}</Badge>
                          {tx.isDemo && <Badge tone="amber" className="!py-0 !text-[9.5px]">Demo</Badge>}
                          {own && <Badge tone="purple">Your submission</Badge>}
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--muted)]">
                          <span className="font-mono">{tx.ref}</span>
                          <span>· {tx.memberName} · {formatDateKey(tx.originalDate)} · {tx.source || tx.category}{tx.projectName ? ` · ${tx.projectName}` : ''}</span>
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {tx.verificationConfidence != null && <Badge tone={tx.verificationConfidence >= 70 ? 'green' : tx.verificationConfidence >= 40 ? 'amber' : 'red'}>Evidence score {formatPercent(tx.verificationConfidence, 0)}</Badge>}
                          {flags.length > 0 && <Badge tone="amber" dot>{flags.length} open flag{flags.length === 1 ? '' : 's'}</Badge>}
                          {proof ? <Badge tone="neutral">{proof.fileName.length > 28 ? `${proof.fileName.slice(0, 25)}…` : proof.fileName}</Badge> : <Badge tone="red">No proof attached</Badge>}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2 xl:justify-end">
                        <div className="text-left xl:mr-2 xl:text-right">
                          <p className={cn('tabular text-[15px] font-bold', tx.type === 'income' ? 'text-zinc-300' : 'text-zinc-300')}>{formatMoney(tx.amount, tx.currency)}</p>
                          {tx.currency !== base && <p className="tabular text-[10px] text-[var(--muted)]">≈ {formatMoney(tx.convertedAmount ?? tx.amount, base, { compact: true })} {base}</p>}
                        </div>
                        {proof && <ProofViewerButton proof={proof} label="Open proof" variant="secondary" size="sm" />}
                        <Button variant="primary" size="sm" icon={ShieldCheck} onClick={() => openReview(tx.id)}>{own ? 'View submission' : 'Review'}</Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* DISPUTES & CORRECTIONS */}
      {tab === 'disputes' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setDisputeTab('disputes')} className={cn('inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[12.5px] font-medium transition', disputeTab === 'disputes' ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)] text-[var(--text)]' : 'border-[var(--border)] bg-[var(--card)]/50 text-[var(--text-2)] hover:text-[var(--text)]')}>
              <ShieldAlert size={14} /> Disputes <span className="rounded-full bg-[var(--card-2)] px-1.5 py-px text-[10px] tabular text-[var(--muted)]">{disputes.length}</span>
            </button>
            <button type="button" onClick={() => setDisputeTab('corrections')} className={cn('inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[12.5px] font-medium transition', disputeTab === 'corrections' ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)] text-[var(--text)]' : 'border-[var(--border)] bg-[var(--card)]/50 text-[var(--text-2)] hover:text-[var(--text)]')}>
              <FileText size={14} /> Correction requests <span className="rounded-full bg-[var(--card-2)] px-1.5 py-px text-[10px] tabular text-[var(--muted)]">{corrections.length}</span>
            </button>
          </div>

          {disputeTab === 'disputes' && (
            disputesFetch.error && !disputesFetch.data ? <ErrorState message={disputesFetch.error} onRetry={disputesFetch.reload} /> : disputesFetch.loading && !disputesFetch.data ? (
              <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-44 rounded-2xl" />)}</div>
            ) : disputes.length === 0 ? (
              <Card><EmptyState icon={ShieldAlert} title="No disputes." description="When a member disagrees with a rejection, their dispute appears here for a decision by an administrator other than the record owner." /></Card>
            ) : (
              <ul className="space-y-3">
                {disputes.map((d) => {
                  const own = d.memberId === user?.id;
                  const open = d.status === 'Open';
                  return (
                    <Card key={d.id} as="li" className={cn('p-5', open && 'border-zinc-300/25')}>
                      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={open ? 'amber' : 'green'} dot>{d.status}</Badge>
                            <span className="text-[12px] text-[var(--text-2)]"><strong className="text-[var(--text)]">{d.memberName}</strong> {d.memberEmail ? `· ${d.memberEmail}` : ''}</span>
                            <span className="text-[10.5px] text-[var(--muted)]">· opened {formatDateTime(d.createdAt)}</span>
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 text-[12px]">
                            <Link to={`/app/transactions/${d.transactionId}`} className="font-mono text-[11px] font-medium text-[var(--violet)] hover:underline">{d.transaction.ref}</Link>
                            <span className="capitalize text-[var(--text-2)]">{d.transaction.type}</span>
                            <span className="tabular font-semibold">{formatMoney(d.transaction.amount, d.transaction.currency)}</span>
                            <span className="text-[var(--muted)]">· {formatDateKey(d.transaction.originalDate)} · {d.transaction.description}</span>
                            <StatusBadge status={d.transaction.status} className="!py-0 !text-[9.5px]" />
                          </div>
                          <div className="mt-3">
                            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Member's dispute reason</p>
                            <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text)]">{d.reason}</p>
                          </div>
                          {d.resolution && (
                            <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3">
                              <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Resolution {d.resolverName ? `· ${d.resolverName}` : ''}{d.resolvedAt ? ` · ${formatDateTime(d.resolvedAt)}` : ''}</p>
                              <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text)]">{d.resolution}</p>
                            </div>
                          )}
                        </div>
                        {open && (
                          <div className="flex shrink-0 flex-col gap-2 xl:w-[190px]">
                            {own ? (
                              <p className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 text-[11.5px] leading-relaxed text-[var(--muted)]">You cannot resolve a dispute about your own record. Ask another administrator.</p>
                            ) : (
                              <>
                                <Button variant="secondary" size="sm" onClick={() => openResolve('dispute', d.id, 'overturn')} icon={CheckCircle2}>Overturn &amp; verify</Button>
                                <Button variant="secondary" size="sm" onClick={() => openResolve('dispute', d.id, 'reopen')} icon={RotateCcw}>Reopen for review</Button>
                                <Button variant="outline" size="sm" onClick={() => openResolve('dispute', d.id, 'uphold')} icon={XCircle}>Uphold rejection</Button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </ul>
            )
          )}

          {disputeTab === 'corrections' && (
            correctionsFetch.error && !correctionsFetch.data ? <ErrorState message={correctionsFetch.error} onRetry={correctionsFetch.reload} /> : correctionsFetch.loading && !correctionsFetch.data ? (
              <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-44 rounded-2xl" />)}</div>
            ) : corrections.length === 0 ? (
              <Card><EmptyState icon={FileText} title="No correction requests." description="Members can request a correction to a Verified, Pending or Under Review record. Approving one is audited and preserves the original submitted values." /></Card>
            ) : (
              <ul className="space-y-3">
                {corrections.map((c) => {
                  const own = c.memberId === user?.id;
                  const open = c.status === 'Open';
                  const changes = requestedChanges(c.requestedChanges);
                  return (
                    <Card key={c.id} as="li" className={cn('p-5', open && 'border-zinc-300/25')}>
                      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={open ? 'amber' : c.status === 'Approved' ? 'green' : 'red'} dot>{c.status}</Badge>
                            <span className="text-[12px] text-[var(--text-2)]"><strong className="text-[var(--text)]">{c.memberName}</strong> requested a correction</span>
                            <span className="text-[10.5px] text-[var(--muted)]">· {formatDateTime(c.createdAt)}</span>
                          </div>
                          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 text-[12px]">
                            <Link to={`/app/transactions/${c.transactionId}`} className="font-mono text-[11px] font-medium text-[var(--violet)] hover:underline">{c.transaction.ref}</Link>
                            <span className="capitalize text-[var(--text-2)]">{c.transaction.type}</span>
                            <span className="tabular font-semibold">{formatMoney(c.transaction.amount, c.transaction.currency)}</span>
                            <span className="text-[var(--muted)]">· {c.transaction.description}</span>
                            <StatusBadge status={c.transaction.status} className="!py-0 !text-[9.5px]" />
                          </div>
                          <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3">
                            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Current → requested changes</p>
                            <ul className="mt-1.5 space-y-1 text-[12px] text-[var(--text)]">
                              {changes.length === 0 && <li className="text-[var(--muted)]">No change details were stored.</li>}
                              {changes.map((change) => <li key={change} className="break-words font-mono text-[11.5px]">{change}</li>)}
                            </ul>
                            <p className="mt-2 text-[10.5px] text-[var(--muted)]">Current amount {formatMoney(c.transaction.amount, c.transaction.currency)} · date {formatDateKey(c.transaction.originalDate)} · {c.transaction.source || c.transaction.category || '—'}{c.transaction.customerName ? ` · customer ${c.transaction.customerName}` : ''}</p>
                          </div>
                          <div className="mt-3">
                            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Reason</p>
                            <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text)]">{c.reason}</p>
                          </div>
                          {c.reviewNote && (
                            <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-2)]"><span className="font-medium text-[var(--muted)]">Reviewer {c.reviewerName || ''}{c.resolvedAt ? ` · ${formatDateTime(c.resolvedAt)}` : ''}:</span> {c.reviewNote}</p>
                          )}
                        </div>
                        {open && (
                          <div className="flex shrink-0 flex-col gap-2 xl:w-[190px]">
                            {own ? (
                              <p className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3 py-2.5 text-[11.5px] leading-relaxed text-[var(--muted)]">You cannot approve your own correction request. Ask another administrator.</p>
                            ) : (
                              <>
                                <Button variant="secondary" size="sm" icon={CheckCircle2} onClick={() => openResolve('correction', c.id, 'approve')}>Approve correction</Button>
                                <Button variant="outline" size="sm" icon={XCircle} onClick={() => openResolve('correction', c.id, 'reject')}>Reject request</Button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </ul>
            )
          )}
        </div>
      )}

      {/* LEADERBOARDS */}
      {tab === 'leaderboards' && (
        <div className="space-y-4">
          <Alert tone="info" icon={Info}>
            Weekly competitions run Monday 00:00 to Sunday 23:59 Asia/Kolkata. Finalizing archives the ranking snapshot, announces the winner and awards badges. Past results are never rewritten without an audited correction. Current live periods cannot be finalized before they end.
          </Alert>
          {leaderboardsFetch.error && !leaderboardsFetch.data ? (
            <ErrorState message={leaderboardsFetch.error} onRetry={leaderboardsFetch.reload} />
          ) : leaderboardsFetch.loading && !leaderboardsFetch.data ? (
            <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-96 rounded-2xl" />)}</div>
          ) : leaderboardsFetch.data ? (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                {([['weekly', 'Weekly periods', leaderboardsFetch.data.weekly], ['monthly', 'Monthly periods', leaderboardsFetch.data.monthly]] as const).map(([periodType, heading, list]) => (
                  <Card key={periodType} className="overflow-hidden">
                    <div className="border-b border-[var(--border)] p-4 sm:p-5">
                      <h2 className="font-display text-[15px] font-semibold">{heading}</h2>
                      <p className="mt-0.5 text-[12px] text-[var(--text-2)]">{periodType === 'weekly' ? 'Latest 10 weeks. Finalized periods are permanent archives.' : 'Latest 10 months. Finalized periods are permanent archives.'}</p>
                    </div>
                    {list.length === 0 ? (
                      <EmptyState icon={Trophy} title="No periods yet." description="Periods are created as soon as the first competition window exists." />
                    ) : (
                      <ul className="divide-y divide-[var(--border)]">
                        {list.map((p) => (
                          <li key={`${p.type}-${p.key}`} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                            <div className="min-w-0">
                              <p className="text-[12.5px] font-medium text-[var(--text)]">{p.label}</p>
                              <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">Key {p.key} · {formatDateTime(p.startsAt)} → {formatDateTime(p.endsAt)}{p.finalizedAt ? ` · finalized ${formatDateTime(p.finalizedAt)}` : ''}</p>
                            </div>
                            {p.finalizedAt ? (
                              <Badge tone="green" dot>Finalized archive</Badge>
                            ) : p.ended ? (
                              <Button variant="primary" size="sm" icon={Archive} onClick={() => setFinalizeTarget({ periodType, period: p })}>Finalize &amp; archive</Button>
                            ) : (
                              <Badge tone="purple" dot>In progress</Badge>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                ))}
              </div>
              <Card className="p-5">
                <SectionTitle title="Ranking metrics available" subtitle="Members switch between these metrics on the Leaderboard page. The primary financial ranking is verified profit." icon={Trophy} />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {leaderboardsFetch.data.metrics.map((m) => <Badge key={m.key} tone={m.key === 'profit' ? 'green' : 'neutral'}>{m.label}{m.key === 'profit' ? ' · primary' : ''}</Badge>)}
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-[var(--muted)]">Only Verified records count. Pending, rejected, draft and reversed claims are excluded. Weekly winner achievements and notifications are awarded when a weekly period is finalized.</p>
              </Card>
            </>
          ) : null}
        </div>
      )}

      {/* PROJECTS MODERATION */}
      {tab === 'projects' && (
        <Card className="overflow-hidden">
          <div className="border-b border-[var(--border)] p-4 sm:p-5">
            <h2 className="font-display text-[15px] font-semibold">Project moderation</h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-2)]">{projects.length} project{projects.length === 1 ? '' : 's'} across the community, including archived ones. Open a project to edit details or delete it. Archiving keeps all history intact.</p>
          </div>
          {projectsFetch.error && !projectsFetch.data ? (
            <div className="p-5"><ErrorState message={projectsFetch.error} onRetry={projectsFetch.reload} /></div>
          ) : projectsFetch.loading && !projectsFetch.data ? (
            <div className="space-y-2 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
          ) : projects.length === 0 ? (
            <EmptyState icon={Archive} title="No projects in the community yet." description="When members create businesses or projects, they appear here for moderation." />
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {projects.map((p) => (
                <li key={p.id} className="flex flex-col gap-3 px-4 py-4 sm:px-5 xl:flex-row xl:items-center xl:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link to={`/app/projects/${p.id}`} className="truncate text-[13px] font-semibold text-[var(--text)] hover:text-[var(--violet)]">{p.name}</Link>
                      <Badge tone="purple">{p.kind || 'Business'}</Badge>
                      <StatusBadge status={p.status} />
                      {p.archivedAt && <Badge tone="neutral" dot>Archived</Badge>}
                      <Badge tone={p.isPublic ? 'green' : 'neutral'}>{p.isPublic ? 'Public' : 'Private'}</Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">Owner {p.ownerName || '—'} · started {formatDateKey(p.startDate)} · {p.txCount ?? 0} tx · {p.taskCount ?? 0} tasks{p.archivedAt ? ` · archived ${formatDateTime(p.archivedAt)}` : ''}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-right text-[11.5px]">
                      <p className="tabular font-semibold text-zinc-300">{formatMoney(p.profit || 0, base, { compact: true })} verified profit</p>
                      <p className="tabular text-[10.5px] text-[var(--muted)]">Revenue {formatMoney(p.revenue || 0, base, { compact: true })} · Expenses {formatMoney(p.expenses || 0, base, { compact: true })}</p>
                    </div>
                    <Link to={`/app/projects/${p.id}`}><Button variant="secondary" size="sm" icon={ExternalLink}>Open</Button></Link>
                    {!p.archivedAt && <Button variant="outline" size="sm" icon={Archive} onClick={() => setArchiveTarget(p)}>Archive</Button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {/* SETTINGS */}
      {tab === 'settings' && (
        <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <Card className="p-5">
            <SectionTitle title="Community settings" subtitle="These rules apply to every member and are enforced by the backend." icon={SettingsIcon} />
            {settingsFetch.error && !settingsFetch.data ? (
              <div className="mt-4"><ErrorState message={settingsFetch.error} onRetry={settingsFetch.reload} /></div>
            ) : !settingsForm || !settings ? (
              <div className="mt-4 space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>
            ) : (
              <form onSubmit={(event) => void saveSettings(event)} className="mt-4 space-y-4" noValidate>
                {settingsError && <Alert tone="danger" icon={AlertTriangle}>{settingsError}</Alert>}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Community name" error={settingsErrors.communityName} required>
                    <Input value={settingsForm.communityName} onChange={(e) => setSettingsForm({ ...settingsForm, communityName: e.target.value })} maxLength={60} className="h-11" />
                  </Field>
                  <Field label="Reporting (base) currency" error={settingsErrors.baseCurrency} hint="INR and USD amounts are converted to this currency for verified totals and leaderboards. It locks once any transaction exists so history stays consistent.">
                    <Select value={settingsForm.baseCurrency} onChange={(e) => setSettingsForm({ ...settingsForm, baseCurrency: e.target.value as 'INR' | 'USD' })} className="h-11">
                      {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </Select>
                  </Field>
                </div>
                <Field label="Registration note" error={settingsErrors.registrationNote} hint="Shown on the public login page near the invitation-only notice.">
                  <Input value={settingsForm.registrationNote || ''} onChange={(e) => setSettingsForm({ ...settingsForm, registrationNote: e.target.value })} maxLength={300} className="h-11" />
                </Field>
                <div className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/25 px-4">
                  <Toggle checked={settingsForm.expenseRequireProof} onChange={(v) => setSettingsForm({ ...settingsForm, expenseRequireProof: v })} label="Require receipts for expenses" description="When on, an expense cannot be submitted for verification without a receipt attachment and cannot be verified without one." />
                  <Toggle checked={settingsForm.publicStatsEnabled} onChange={(v) => setSettingsForm({ ...settingsForm, publicStatsEnabled: v })} label="Show public community statistics" description="Approved aggregate verified revenue, expenses, profit, active members and businesses on the public homepage." />
                  <Toggle checked={settingsForm.publicLeaderboardEnabled} onChange={(v) => setSettingsForm({ ...settingsForm, publicLeaderboardEnabled: v })} label="Show public leaderboard" description="Visitors can view the leaderboard using only public-profile members and verified results." />
                  <Toggle checked={settingsForm.allowPublicProfiles} onChange={(v) => setSettingsForm({ ...settingsForm, allowPublicProfiles: v })} label="Allow public member profiles" description="When turned off, every profile becomes private immediately and members cannot turn theirs on." />
                  <Toggle checked={!!settingsForm.allowRegistration} onChange={(v) => setSettingsForm({ ...settingsForm, allowRegistration: v })} label="Allow open registration" description="When on, visitors can create an account at /register. Every new account stays Pending until an administrator approves it here." />
                </div>
                <div className="grid gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/25 p-4 sm:grid-cols-2">
                  <Field label="Auto-review risk threshold" error={settingsErrors.riskReviewThreshold} hint="Records with an evidence score below this value move to Under Review automatically. 0–100. Never auto-approves.">
                    <Input type="number" min={0} max={100} value={settingsForm.riskReviewThreshold ?? 45} onChange={(e) => setSettingsForm({ ...settingsForm, riskReviewThreshold: e.target.value === '' ? 0 : Number(e.target.value) })} className="h-11" />
                  </Field>
                  <Field label="Manual review value threshold (base currency)" error={settingsErrors.riskManualValue} hint="Records at or above this converted value always move to Under Review for a human decision.">
                    <Input type="number" min={0} value={settingsForm.riskManualValue ?? 50000} onChange={(e) => setSettingsForm({ ...settingsForm, riskManualValue: e.target.value === '' ? 0 : Number(e.target.value) })} className="h-11" />
                  </Field>
                </div>
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/25 p-4">
                  <p className="text-[12px] font-semibold">Performance score weights</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-2)]">Used by the combined leaderboard metric. Weights must add up to 1.00 (100%). Missing data counts as zero.</p>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {([['earnings', 'Verified earnings'], ['growth', 'Financial growth'], ['consistency', 'Consistency'], ['goals', 'Goal completion']] as const).map(([key, label]) => (
                      <Field key={key} label={label} error={settingsErrors['scoreWeights.' + key]}>
                        <Input type="number" min={0} max={1} step={0.05} value={settingsForm.scoreWeights?.[key] ?? 0} onChange={(e) => setSettingsForm({ ...settingsForm, scoreWeights: { earnings: 0.4, growth: 0.2, consistency: 0.2, goals: 0.2, ...(settingsForm.scoreWeights || {}), [key]: e.target.value === '' ? 0 : Number(e.target.value) } })} className="h-10" />
                      </Field>
                    ))}
                  </div>
                  <p className="mt-2 text-[10.5px] text-[var(--muted)]">Current sum: {((settingsForm.scoreWeights?.earnings || 0) + (settingsForm.scoreWeights?.growth || 0) + (settingsForm.scoreWeights?.consistency || 0) + (settingsForm.scoreWeights?.goals || 0)).toFixed(2)}. Changing weights affects live rankings; archived snapshots never change.</p>
                </div>
                <Button variant="primary" type="submit" icon={SettingsIcon} loading={savingSettings}>Save community settings</Button>
              </form>
            )}
          </Card>
          <div className="space-y-4">
            <Card className="p-5">
              <SectionTitle title="System status & fallbacks" subtitle="What is active in this deployment." icon={Info} />
              {system ? (
                <dl className="mt-3 space-y-3 text-[12px]">
                  <div className="flex items-start justify-between gap-3"><dt className="text-[var(--muted)]">Database</dt><dd className="text-right font-medium">SQLite (server-side, file-based)</dd></div>
                  <div className="flex items-start justify-between gap-3"><dt className="text-[var(--muted)]">Auth & sessions</dt><dd className="text-right font-medium">Local secure cookie sessions, scrypt password hashing</dd></div>
                  <div className="flex items-start justify-between gap-3"><dt className="text-[var(--muted)]">Proof storage</dt><dd className="text-right font-medium">{system.storage}</dd></div>
                  <div className="flex items-start justify-between gap-3"><dt className="text-[var(--muted)]">OCR & risk checks</dt><dd className="text-right font-medium">{system.ocrEnabled ? 'Enabled (tesseract.js + pdf-parse) — signals only' : 'Disabled'}</dd></div>
                  <div className="flex items-start justify-between gap-3"><dt className="text-[var(--muted)]">Email delivery</dt><dd className="text-right font-medium text-zinc-300">{system.emailDelivery ? 'Enabled' : 'Not configured — manual one-time links'}</dd></div>
                  <div className="flex items-start justify-between gap-3"><dt className="text-[var(--muted)]">Exchange rates</dt><dd className="text-right font-medium">{system.rateSource}</dd></div>
                  <div className="flex items-start justify-between gap-3"><dt className="text-[var(--muted)]">Reporting currency</dt><dd className="text-right font-medium">{system.baseCurrency}</dd></div>
                </dl>
              ) : <Skeleton className="mt-3 h-40" />}
              <Alert tone="warning" icon={Info} className="mt-4">
                Email sending, OCR and exchange-rate lookup are best-effort or manual in this environment. Invitations and password resets are copied and shared privately. OCR never approves records automatically.
              </Alert>
            </Card>
            <Card className="p-5">
              <SectionTitle title="Data safety" icon={ShieldCheck} />
              <ul className="mt-2 space-y-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                <li>• Proof files are stored outside the public web root and served only through 5-minute signed URLs after a permission check; every view is logged.</li>
                <li>• Original amounts, original currencies and submitted values are preserved. Verified totals always come from eligible database records, never from browser-supplied totals.</li>
                <li>• Changes to verified records go through correction requests or reversals, each with an audit entry and member notification.</li>
                <li>• Back up the SQLite database file and the private proof folder together for a consistent restore.</li>
              </ul>
            </Card>
          </div>
        </div>
      )}

      {/* AUDIT & SECURITY */}
      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setAuditSubTab('audit')} className={cn('inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[12.5px] font-medium transition', auditSubTab === 'audit' ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)] text-[var(--text)]' : 'border-[var(--border)] bg-[var(--card)]/50 text-[var(--text-2)] hover:text-[var(--text)]')}>
              <History size={14} /> Audit log <span className="rounded-full bg-[var(--card-2)] px-1.5 py-px text-[10px] tabular text-[var(--muted)]">{auditData?.total ?? 0}</span>
            </button>
            <button type="button" onClick={() => setAuditSubTab('security')} className={cn('inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[12.5px] font-medium transition', auditSubTab === 'security' ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)] text-[var(--text)]' : 'border-[var(--border)] bg-[var(--card)]/50 text-[var(--text-2)] hover:text-[var(--text)]')}>
              <ShieldAlert size={14} /> Security events <span className="rounded-full bg-[var(--card-2)] px-1.5 py-px text-[10px] tabular text-[var(--muted)]">{securityEvents.length}</span>
            </button>
          </div>

          {auditSubTab === 'audit' ? (
            <Card className="overflow-hidden">
              <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div>
                  <h2 className="font-display text-[15px] font-semibold">Audit log</h2>
                  <p className="mt-0.5 text-[12px] text-[var(--text-2)]">Who performed every sensitive action and when. Entries are append-only and include administrative decisions, proof views, exports and account changes.</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative w-full sm:w-[240px]">
                    <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                    <Input value={auditQuery} onChange={(e) => setAuditQuery(e.target.value)} placeholder="Search action, actor, details" className="h-10 pl-9 pr-8" aria-label="Search audit log" />
                    {auditQuery && <button type="button" onClick={() => setAuditQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"><X size={14} /></button>}
                  </div>
                  <Button variant="secondary" size="sm" icon={RefreshCw} loading={auditFetch.loading} onClick={auditFetch.reload}>Refresh</Button>
                </div>
              </div>
              {auditFetch.error && !auditData ? (
                <div className="p-5"><ErrorState message={auditFetch.error} onRetry={auditFetch.reload} /></div>
              ) : auditFetch.loading && !auditData ? (
                <div className="space-y-2 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
              ) : !auditData || auditData.logs.length === 0 ? (
                <EmptyState icon={History} title="No audit entries found." description={auditQuery ? 'No entries match this search. Try a different word or clear the search.' : 'Actions appear here as soon as members and administrators start working.'} action={auditQuery ? <Button variant="secondary" size="sm" onClick={() => setAuditQuery('')}>Clear search</Button> : undefined} />
              ) : (
                <>
                  <ul className="divide-y divide-[var(--border)]">
                    {auditData.logs.map((entry) => (
                      <li key={entry.id} className="px-4 py-3.5 sm:px-5">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-mono text-[12px] font-semibold text-[var(--text)]">{entry.action}</p>
                              <Badge tone="neutral" className="capitalize">{entry.entityType}</Badge>
                              {entry.actorRole && <Badge tone={entry.actorRole === 'owner' ? 'amber' : entry.actorRole === 'admin' ? 'purple' : 'neutral'} className="capitalize">{entry.actorRole}</Badge>}
                            </div>
                            <p className="mt-1 text-[11px] text-[var(--muted)]">Actor: <span className="font-medium text-[var(--text-2)]">{entry.actorName}</span>{entry.entityId ? ` · entity ${entry.entityId}` : ''} · IP {entry.ip || '—'}</p>
                            {entry.details != null && (
                              <pre className="scrollbar-thin mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--border)] bg-[var(--card-2)]/35 p-2 font-mono text-[10.5px] leading-relaxed text-[var(--text-2)]">{typeof entry.details === 'string' ? entry.details : JSON.stringify(entry.details, null, 1)}</pre>
                            )}
                          </div>
                          <span className="shrink-0 whitespace-nowrap text-[10.5px] text-[var(--muted)]" title={formatDateTime(entry.createdAt)}>{formatDateTime(entry.createdAt)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <div className="border-t border-[var(--border)] px-4 py-3 sm:px-5">
                    <Pagination page={auditData.page} pages={auditData.pages} total={auditData.total} onPage={(next) => setAuditPage(next)} />
                  </div>
                </>
              )}
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] p-4 sm:p-5">
                <div>
                  <h2 className="font-display text-[15px] font-semibold">Security events</h2>
                  <p className="mt-0.5 text-[12px] text-[var(--text-2)]">Login successes and failures, rate limits, blocked or restricted accounts, password changes and session revocations. Latest 150 events.</p>
                </div>
                <Button variant="secondary" size="sm" icon={RefreshCw} loading={securityFetch.loading} onClick={securityFetch.reload}>Refresh</Button>
              </div>
              {securityFetch.error && !securityFetch.data ? (
                <div className="p-5"><ErrorState message={securityFetch.error} onRetry={securityFetch.reload} /></div>
              ) : securityFetch.loading && !securityFetch.data ? (
                <div className="space-y-2 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
              ) : securityEvents.length === 0 ? (
                <EmptyState icon={ShieldAlert} title="No security events recorded." description="Failed logins, rate limits, account restrictions and password changes will appear here." />
              ) : (
                <ul className="divide-y divide-[var(--border)]">
                  {securityEvents.map((event) => {
                    const isBad = /fail|blocked|limited|restricted|revoked/.test(event.eventType);
                    return (
                      <li key={event.id} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-5">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', isBad ? 'bg-zinc-400/10 text-zinc-400' : 'bg-zinc-300/10 text-zinc-300')}>
                            {isBad ? <AlertTriangle size={15} /> : <ShieldCheck size={15} />}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-mono text-[12px] font-semibold text-[var(--text)]">{event.eventType}</p>
                              {isBad ? <Badge tone="red">Attention</Badge> : <Badge tone="blue">Info</Badge>}
                            </div>
                            <p className="mt-1 text-[12px] text-[var(--text-2)]">{event.detail || 'No detail recorded.'}</p>
                            <p className="mt-1 text-[10.5px] text-[var(--muted)]">{event.memberName ? `${event.memberName}${event.memberEmail ? ` · ${event.memberEmail}` : ''}` : 'Unknown or unauthenticated account'} · IP {event.ip || '—'}</p>
                          </div>
                        </div>
                        <span className="shrink-0 whitespace-nowrap text-[10.5px] text-[var(--muted)]" title={formatDateTime(event.createdAt)}>{formatDateTime(event.createdAt)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          )}
        </div>
      )}

      {/* ------------------------------ MODALS ------------------------------ */}

      <ReviewModal
        txId={reviewId}
        onClose={closeReview}
        onDone={(_detail: TransactionDetail) => {
          reviewFetch.reload();
          overviewFetch.reload();
          auditFetch.reload();
          membersFetch.reload();
        }}
      />

      {/* Invite created */}
      <Modal
        open={createdInvite !== null}
        onClose={() => setCreatedInvite(null)}
        title="Invitation link created"
        subtitle="One-time link. Share it privately with the invited person."
        size="md"
        footer={<Button variant="primary" onClick={() => setCreatedInvite(null)}>Done</Button>}
      >
        {createdInvite && (
          <div className="space-y-4">
            <Alert tone="success" icon={CheckCircle2} title="Copy this link now">
              For security, the raw link is shown only once. It is tied to <strong>{createdInvite.email}</strong>, works for one account setup and expires automatically.
            </Alert>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 p-3">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Invitation link</p>
              <code className="mt-1.5 block break-all font-mono text-[11.5px] leading-relaxed text-[var(--text)]">{createdInvite.url}</code>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton text={createdInvite.url} label="Copy invite link" />
              <a href={createdInvite.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 text-[12.5px] font-medium text-[var(--text)] transition hover:border-[var(--purple)]"><ExternalLink size={13} /> Open link</a>
            </div>
            <p className="text-[11.5px] leading-relaxed text-[var(--text-2)]">{createdInvite.note || 'Email delivery is not configured. Copy the link and send it through a private channel.'}</p>
          </div>
        )}
      </Modal>

      {/* Reset link */}
      <Modal
        open={resetLink !== null}
        onClose={() => setResetLink(null)}
        title="One-time password reset link"
        subtitle={resetLink ? `For ${resetLink.memberName} · expires ${formatDateTime(resetLink.expiresAt)}` : ''}
        size="md"
        footer={<Button variant="primary" onClick={() => setResetLink(null)}>Done</Button>}
      >
        {resetLink && (
          <div className="space-y-4">
            <Alert tone="success" icon={KeyRound} title="Share privately">
              This link is shown only once. Sending it does not change the member&apos;s password; they choose a new one when they open it. Using it signs out all their old sessions.
            </Alert>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 p-3">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Reset link</p>
              <code className="mt-1.5 block break-all font-mono text-[11.5px] leading-relaxed text-[var(--text)]">{resetLink.url}</code>
            </div>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={resetLink.url} label="Copy reset link" />
              <a href={resetLink.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 text-[12.5px] font-medium text-[var(--text)] transition hover:border-[var(--purple)]"><ExternalLink size={13} /> Open link</a>
            </div>
            <p className="text-[11.5px] leading-relaxed text-[var(--text-2)]">{resetLink.note || 'Email delivery is not configured. Copy this one-time link and send it to the member through a private channel.'}</p>
          </div>
        )}
      </Modal>

      {/* Revoke invitation confirm */}
      <ConfirmDialog
        open={revokeTarget !== null}
        title="Revoke this invitation?"
        message={<>The invitation link for <strong className="text-[var(--text)]">{revokeTarget?.email}</strong> will stop working immediately. You can generate a new link later for the same email.</>}
        confirmLabel="Revoke invitation"
        danger
        loading={revokeBusy}
        onConfirm={() => void revokeInvite()}
        onCancel={() => { if (!revokeBusy) setRevokeTarget(null); }}
      />

      {/* Member action confirm */}
      <ConfirmDialog
        open={memberConfirm !== null}
        title={memberConfirm ? `${memberConfirm.label}?` : 'Confirm member change'}
        message={memberConfirm ? (
          <>
            <p>Member: <strong className="text-[var(--text)]">{memberConfirm.member.displayName}</strong> ({memberConfirm.member.email})</p>
            {memberConfirm.nextStatus === 'suspended' && <p className="mt-2">The account will be suspended and all active sessions will be signed out immediately. The member cannot sign in or perform any action until restored. Their records stay intact and keep their verified history.</p>}
            {memberConfirm.nextStatus === 'removed' && <p className="mt-2">The account will be marked removed and all sessions signed out. The member cannot sign in. Their existing records remain for audit and verified totals are not silently rewritten.</p>}
            {memberConfirm.nextStatus === 'active' && <p className="mt-2">Access will be restored. The member can sign in again and all existing records become available.</p>}
            {memberConfirm.nextRole && <p className="mt-2">Role will change from <strong className="text-[var(--text)]">{roleLabel(memberConfirm.member.role)}</strong> to <strong className="text-[var(--text)]">{roleLabel(memberConfirm.nextRole)}</strong>. {memberConfirm.nextRole === 'admin' ? 'Administrators can review proof, manage members (except roles) and finalize leaderboards.' : memberConfirm.nextRole === 'owner' ? 'Owners have full control including roles, settings and inviting administrators.' : 'Members can only manage their own records.'}</p>}
          </>
        ) : ''}
        confirmLabel={memberConfirm?.label || 'Confirm'}
        danger={memberConfirm?.danger}
        loading={memberBusy}
        onConfirm={() => void confirmMemberAction()}
        onCancel={() => { if (!memberBusy) { setMemberConfirm(null); setMemberError(null); } }}
      >
        {memberError && <Alert tone="danger" icon={AlertTriangle} className="mt-3">{memberError}</Alert>}
      </ConfirmDialog>

      {/* Resolve dispute/correction modal */}
      <Modal
        open={resolveTarget !== null}
        onClose={resolving ? () => undefined : () => setResolveTarget(null)}
        title={resolveTarget?.title || 'Resolve'}
        subtitle={resolveTarget?.kind === 'dispute' ? 'Dispute resolution is audit-logged and the member is notified.' : 'Correction decisions are audit-logged and the member is notified.'}
        size="md"
        hideClose={resolving}
        footer={
          <>
            <Button variant="secondary" onClick={() => setResolveTarget(null)} disabled={resolving}>Cancel</Button>
            <Button
              variant={resolveTarget?.action === 'uphold' || resolveTarget?.action === 'reject' ? 'danger' : 'primary'}
              loading={resolving}
              onClick={() => void submitResolution()}
            >
              Confirm: {resolveTarget?.title}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {resolutionError && <Alert tone="danger" icon={AlertTriangle}>{resolutionError}</Alert>}
          {resolveTarget?.kind === 'dispute' && (
            <Alert tone={resolveTarget.action === 'overturn' ? 'success' : 'warning'} icon={Info} title="What this decision does">
              {resolveTarget.action === 'uphold' && 'The rejection stands. The transaction stays Rejected, the dispute is closed and the member is notified with your note.'}
              {resolveTarget.action === 'reopen' && 'The transaction returns to Under Review for a fresh proof check. The dispute closes as resolved and the member is notified.'}
              {resolveTarget.action === 'overturn' && 'The rejection is replaced by Verified. The proof requirement is checked again on the server, the member gets verified totals if eligible, achievements are re-evaluated and the audit log records everything. This is only allowed if you are not the record owner.'}
            </Alert>
          )}
          {resolveTarget?.kind === 'correction' && (
            <Alert tone={resolveTarget.action === 'approve' ? 'warning' : 'info'} icon={Info} title="What this decision does">
              {resolveTarget.action === 'approve'
                ? 'The requested changes are applied to the working values of the record, the conversion is recalculated with the current stored rate for the new amount if needed, the original submitted values stay preserved, and the change is recorded in the review history and audit log. Only Verified, Pending or Under Review records can be corrected.'
                : 'The correction request is declined. The record stays unchanged, the member receives your note and the decision is audit-logged.'}
            </Alert>
          )}
          <Field label="Decision note" required hint={resolveTarget?.kind === 'dispute' ? 'At least 5 characters. Shown to the member and stored in the audit trail.' : 'At least 3 characters. Shown to the member and stored in the audit trail.'}>
            <Textarea
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
              rows={4}
              maxLength={1500}
              placeholder={resolveTarget?.kind === 'dispute' ? 'Explain the decision clearly for the member...' : 'Explain what was reviewed and why the request is approved or rejected...'}
              disabled={resolving}
            />
          </Field>
        </div>
      </Modal>

      {/* Finalize confirm */}
      <ConfirmDialog
        open={finalizeTarget !== null}
        title="Finalize and archive this period?"
        message={finalizeTarget ? (
          <>
            <p><strong className="text-[var(--text)]">{finalizeTarget.period.label}</strong> ({finalizeTarget.periodType}) will be finalized using only Verified records, archived permanently, and the winner will be announced and awarded the Weekly Champion badge if applicable.</p>
            <p className="mt-2">Archived rankings are not rewritten when later transactions are approved. This action is recorded in the audit log.</p>
          </>
        ) : ''}
        confirmLabel="Finalize & archive"
        loading={finalizing}
        onConfirm={() => void finalizePeriod()}
        onCancel={() => { if (!finalizing) setFinalizeTarget(null); }}
      />

      {/* Archive project confirm */}
      <ConfirmDialog
        open={archiveTarget !== null}
        title="Archive this project?"
        message={archiveTarget ? <>“<strong className="text-[var(--text)]">{archiveTarget.name}</strong>” owned by {archiveTarget.ownerName || 'a member'} will become read-only for new linked transactions, tasks, activities and goals. Existing records, verified totals and history stay intact.</> : ''}
        confirmLabel="Archive project"
        loading={archiving}
        onConfirm={() => void archiveProject()}
        onCancel={() => { if (!archiving) setArchiveTarget(null); }}
      />
    </div>
  );
}
