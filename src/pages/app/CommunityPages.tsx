import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BadgeCheck,
  Bell,
  BellRing,
  Briefcase,
  Building2,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Heart,
  Info,
  KeyRound,
  MessageCircle,
  Laptop,
  Lock,
  Mail,
  Medal,
  Monitor,
  Moon,
  Palette,
  PartyPopper,
  Pencil,
  RefreshCw,
  Rocket,
  Save,
  Send,
  Settings as SettingsIcon,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
  User as UserIcon,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { ApiError, api, errorFields, errorMessage } from '../../lib/api';
import {
  cn,
  formatDateKey,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPreferredMoney,
  initials,
  roleLabel,
  timeAgo,
} from '../../lib/format';
import { achievementIcon } from '../../lib/achievementIcons';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  CopyButton,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Progress,
  SectionTitle,
  Select,
  Skeleton,
  Tabs,
  Textarea,
  Toggle,
} from '../../components/ui';
import { profileSchema, changePasswordSchema, usernameSchema } from '../../shared/validation';
import type { AuthResponse, CommunityEvent, Member, NotificationItem, NotificationPrefs, Project } from '../../shared/types';

// ---------------------------------------------------------------------------
// Community feed
// ---------------------------------------------------------------------------

interface CommunityResponse {
  events: CommunityEvent[];
}

const EVENT_META: Record<string, { icon: LucideIcon; color: string; label: string }> = {
  verified_earning: { icon: TrendingUp, color: 'text-zinc-300', label: 'Verified earning' },
  verified_expense: { icon: Wallet, color: 'text-zinc-300', label: 'Verified expense' },
  weekly_winner: { icon: Trophy, color: 'text-zinc-300', label: 'Weekly winner' },
  goal_completed: { icon: Target, color: 'text-[var(--violet)]', label: 'Goal completed' },
  challenge_completed: { icon: Medal, color: 'text-[var(--violet)]', label: 'Challenge completed' },
  business_launched: { icon: Building2, color: 'text-zinc-300', label: 'Business launched' },
  project_launched: { icon: Rocket, color: 'text-zinc-300', label: 'Project launched' },
  milestone: { icon: Sparkles, color: 'text-zinc-300', label: 'Milestone' },
  level_up: { icon: Sparkles, color: 'text-[var(--violet)]', label: 'New level' },
};

const EVENT_FILTERS: { key: string; label: string; types: string[] | null }[] = [
  { key: 'all', label: 'All activity', types: null },
  { key: 'earnings', label: 'Earnings & expenses', types: ['verified_earning', 'verified_expense'] },
  { key: 'goals', label: 'Goals & challenges', types: ['goal_completed', 'challenge_completed'] },
  { key: 'leaderboard', label: 'Leaderboard', types: ['weekly_winner'] },
  { key: 'launches', label: 'Launches & milestones', types: ['business_launched', 'project_launched', 'milestone', 'level_up'] },
];

export function CommunityPage() {
  const { user } = useAuth();
  const toast = useToast();
  const { data, loading, error, reload, setData } = useFetch<CommunityResponse>('/api/community?limit=80');
  const [filter, setFilter] = useState('all');
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [reactBusy, setReactBusy] = useState<string | null>(null);
  const [commentBusy, setCommentBusy] = useState<string | null>(null);
  const events = data?.events || [];
  const canModerate = user?.role === 'owner' || user?.role === 'admin';

  const react = async (event: CommunityEvent, kind: 'like' | 'celebrate') => {
    setReactBusy(event.id + kind);
    try {
      const res = await api<{ liked: boolean; kind: 'like' | 'celebrate' | null; likesCount: number }>(`/api/community/${event.id}/like`, { method: 'POST', body: { kind } });
      setData((prev) =>
        prev
          ? {
              events: prev.events.map((e) =>
                e.id === event.id ? { ...e, likesCount: res.likesCount, likedByMe: res.liked && res.kind === kind, likedKind: res.kind } : e
              ),
            }
          : prev
      );
    } catch (err) {
      toast.error('Could not save reaction', errorMessage(err));
    } finally {
      setReactBusy(null);
    }
  };

  const postComment = async (event: CommunityEvent) => {
    const body = (commentDrafts[event.id] || '').trim();
    if (!body) return;
    setCommentBusy(event.id);
    try {
      const res = await api<{ comment: NonNullable<CommunityEvent['comments']>[number] }>(`/api/community/${event.id}/comments`, { method: 'POST', body: { body } });
      setData((prev) =>
        prev
          ? {
              events: prev.events.map((e) =>
                e.id === event.id ? { ...e, comments: [...(e.comments || []), res.comment], commentsCount: (e.commentsCount || 0) + 1 } : e
              ),
            }
          : prev
      );
      setCommentDrafts((prev) => ({ ...prev, [event.id]: '' }));
      setOpenComments((prev) => ({ ...prev, [event.id]: true }));
    } catch (err) {
      toast.error('Could not post comment', errorMessage(err));
    } finally {
      setCommentBusy(null);
    }
  };

  const deleteComment = async (eventId: string, commentId: string) => {
    try {
      await api(`/api/community/comments/${commentId}`, { method: 'DELETE' });
      setData((prev) =>
        prev
          ? {
              events: prev.events.map((e) =>
                e.id === eventId ? { ...e, comments: (e.comments || []).filter((c) => c.id !== commentId), commentsCount: Math.max(0, (e.commentsCount || 1) - 1) } : e
              ),
            }
          : prev
      );
      toast.success('Comment deleted');
    } catch (err) {
      toast.error('Could not delete comment', errorMessage(err));
    }
  };
  const activeFilter = EVENT_FILTERS.find((f) => f.key === filter) || EVENT_FILTERS[0];
  const filtered = useMemo(() => {
    if (!activeFilter.types) return events;
    return events.filter((e) => activeFilter.types!.includes(e.eventType));
  }, [events, activeFilter]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: events.length };
    for (const f of EVENT_FILTERS) {
      if (!f.types) continue;
      map[f.key] = events.filter((e) => f.types!.includes(e.eventType)).length;
    }
    return map;
  }, [events]);

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Community"
        icon={Users}
        title="Community feed"
        description="Approved events from members building alongside you: verified results, completed goals, launches and weekly winners. Proof files, private notes, bank details and transaction references are never published here."
        actions={<Link to="/app/settings?tab=privacy"><Button variant="secondary" icon={ShieldCheck}>Feed & privacy settings</Button></Link>}
      />

      <Alert tone="purple" icon={Info} className="mb-4">
        Events are generated by the server only after an approved action. Your public profile setting controls whether your events are visible to visitors; signed-in members see community events here. Verified weekly winner announcements stay public.
      </Alert>

      <div className="grid gap-4 lg:grid-cols-[1.35fr_0.65fr]">
        <div className="min-w-0">
          <div className="no-scrollbar mb-4 flex items-center gap-1.5 overflow-x-auto pb-1">
            {EVENT_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-1.5 text-[12px] font-medium transition',
                  filter === f.key ? 'border-[var(--purple)]/60 bg-[var(--purple-soft)] text-[var(--text)]' : 'border-[var(--border)] bg-[var(--card)]/50 text-[var(--text-2)] hover:border-[var(--purple)]/35 hover:text-[var(--text)]'
                )}
              >
                {f.label}
                <span className={cn('rounded-full px-1.5 py-px text-[10px] font-semibold tabular', filter === f.key ? 'bg-white text-black' : 'bg-[var(--card-2)] text-[var(--muted)]')}>{counts[f.key] ?? 0}</span>
              </button>
            ))}
          </div>

          {error && !data ? (
            <ErrorState message={error} onRetry={reload} />
          ) : loading && !data ? (
            <div className="space-y-3">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
          ) : filtered.length === 0 ? (
            <Card>
              <EmptyState
                icon={Users}
                title={events.length === 0 ? 'The feed is quiet for now.' : 'No events in this category yet.'}
                description={events.length === 0 ? 'Verified earnings, completed goals, launched projects and weekly winners will appear here automatically.' : 'Try another filter to see the rest of the community activity.'}
                action={events.length > 0 ? <Button variant="secondary" size="sm" onClick={() => setFilter('all')}>Show all activity</Button> : <Link to="/app/finances"><Button size="sm">Submit an earning</Button></Link>}
              />
            </Card>
          ) : (
            <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-[27px] before:top-4 before:w-px before:bg-[var(--border)] sm:before:left-[31px]">
              {filtered.map((event) => {
                const meta = EVENT_META[event.eventType] || { icon: Bell, color: 'text-[var(--violet)]', label: 'Community event' };
                const Icon = meta.icon;
                const safeLink = event.link && event.link.startsWith('/') ? event.link : null;
                return (
                  <li key={event.id} className="relative pl-14 sm:pl-16">
                    <span className={cn('absolute left-0 top-4 z-10 flex h-[54px] w-[54px] items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--card)] shadow-sm sm:h-[62px] sm:w-[62px]', meta.color)}>
                      {event.memberName ? <Avatar name={event.memberName} color={event.avatarColor} size="md" /> : <Icon size={21} />}
                    </span>
                    <Card hover className="p-4 sm:p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={event.eventType === 'weekly_winner' ? 'amber' : event.eventType === 'verified_earning' ? 'green' : 'purple'}>
                          <Icon size={11} /> {meta.label}
                        </Badge>
                        {event.isPublic ? <Badge tone="blue"><Globe size={10} /> Public</Badge> : <Badge tone="neutral"><Lock size={10} /> Members only</Badge>}
                        <span className="ml-auto text-[10.5px] text-[var(--muted)]" title={formatDateTime(event.createdAt)}>{timeAgo(event.createdAt)}</span>
                      </div>
                      <h3 className="mt-2.5 font-display text-[14.5px] font-semibold leading-snug text-[var(--text)]">{event.title}</h3>
                      <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-2)]">{event.body}</p>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10.5px] text-[var(--muted)]">
                          {event.memberName ? <>By {event.memberUsername ? <Link to={`/m/${event.memberUsername}`} className="font-medium text-[var(--text-2)] hover:text-[var(--violet)]">{event.memberName}</Link> : event.memberName}</> : 'Community milestone'}
                          {' · '}{formatDateTime(event.createdAt)}
                        </span>
                        {safeLink && (
                          <Link to={safeLink} className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--violet)] hover:underline">
                            View details <ExternalLink size={11} />
                          </Link>
                        )}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-3">
                        <button
                          type="button"
                          disabled={reactBusy === event.id + 'like'}
                          onClick={() => void react(event, 'like')}
                          aria-pressed={event.likedByMe && event.likedKind === 'like'}
                          className={cn('inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11.5px] font-medium transition disabled:opacity-50', event.likedByMe && event.likedKind === 'like' ? 'bg-[var(--purple-soft)] text-[var(--violet)]' : 'text-[var(--text-2)] hover:bg-[var(--card-2)] hover:text-[var(--text)]')}
                        >
                          <Heart size={13} fill={event.likedByMe && event.likedKind === 'like' ? 'currentColor' : 'none'} /> Like{event.likesCount ? ` · ${event.likesCount}` : ''}
                        </button>
                        <button
                          type="button"
                          disabled={reactBusy === event.id + 'celebrate'}
                          onClick={() => void react(event, 'celebrate')}
                          aria-pressed={event.likedByMe && event.likedKind === 'celebrate'}
                          className={cn('inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11.5px] font-medium transition disabled:opacity-50', event.likedByMe && event.likedKind === 'celebrate' ? 'bg-zinc-300/10 text-zinc-300' : 'text-[var(--text-2)] hover:bg-[var(--card-2)] hover:text-[var(--text)]')}
                        >
                          <PartyPopper size={13} /> Celebrate
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenComments((prev) => ({ ...prev, [event.id]: !prev[event.id] }))}
                          aria-expanded={!!openComments[event.id]}
                          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-2)] transition hover:bg-[var(--card-2)] hover:text-[var(--text)]"
                        >
                          <MessageCircle size={13} /> Comments{event.commentsCount ? ` · ${event.commentsCount}` : ''}
                        </button>
                      </div>
                      {openComments[event.id] && (
                        <div className="mt-3 space-y-3 rounded-xl border border-[var(--border)] bg-[var(--bg-2)]/55 p-3">
                          {(event.comments || []).length === 0 ? (
                            <p className="text-[11.5px] text-[var(--muted)]">No comments yet. Say something useful or celebrate a win.</p>
                          ) : (
                            <ul className="space-y-2.5">
                              {(event.comments || []).map((c) => (
                                <li key={c.id} className="flex items-start gap-2.5">
                                  <Avatar name={c.memberName} color={c.avatarColor} size="sm" />
                                  <div className="min-w-0 flex-1">
                                    <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--muted)]">
                                      <span className="font-semibold text-[var(--text)]">{c.memberUsername ? <Link to={`/m/${c.memberUsername}`} className="hover:text-[var(--violet)]">{c.memberName}</Link> : c.memberName}</span>
                                      <span title={formatDateTime(c.createdAt)}>{timeAgo(c.createdAt)}</span>
                                      {(c.memberId === user?.id || canModerate) && (
                                        <button type="button" onClick={() => void deleteComment(event.id, c.id)} className="ml-auto text-[10.5px] text-[var(--muted)] hover:text-zinc-400" aria-label="Delete comment">Delete</button>
                                      )}
                                    </p>
                                    <p className="mt-0.5 break-words text-[12px] leading-relaxed text-[var(--text-2)]">{c.body}</p>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="flex items-center gap-2">
                            <Input
                              value={commentDrafts[event.id] || ''}
                              onChange={(e) => setCommentDrafts((prev) => ({ ...prev, [event.id]: e.target.value }))}
                              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void postComment(event); } }}
                              placeholder="Write a comment..."
                              maxLength={500}
                              className="h-9 text-[12px]"
                              aria-label={`Comment on ${event.title}`}
                            />
                            <Button variant="secondary" size="sm" icon={Send} loading={commentBusy === event.id} disabled={!(commentDrafts[event.id] || '').trim()} onClick={() => void postComment(event)}>Post</Button>
                          </div>
                        </div>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <Card className="min-w-0 p-5">
            <SectionTitle title="Your feed visibility" subtitle="Members control what appears publicly." icon={ShieldCheck} />
            <div className="mt-4 space-y-2.5 text-[12px] leading-relaxed text-[var(--text-2)]">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-3">
                <span><span className="block font-medium text-[var(--text)]">Public profile</span><span className="mt-0.5 block text-[11px] text-[var(--muted)]">{user?.publicProfile ? 'Events may appear publicly and on your profile.' : 'Your events stay members-only.'}</span></span>
                <Badge tone={user?.publicProfile ? 'green' : 'neutral'} dot>{user?.publicProfile ? 'Visible' : 'Private'}</Badge>
              </div>
              <Link to="/app/settings?tab=privacy" className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">Change privacy settings <ExternalLink size={12} /></Link>
            </div>
          </Card>
          <Card className="min-w-0 p-5">
            <SectionTitle title="What is never published" icon={Lock} />
            <ul className="mt-3 space-y-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
              {['Proof screenshots, PDFs and OCR text', 'Exact amounts of individual transactions', 'Customer names, payment references and invoice numbers', 'Private notes on tasks, goals, activities and transactions', 'Bank details, emails and account information', 'Disputes, corrections and internal reviewer notes'].map((item) => (
                <li key={item} className="flex items-start gap-2"><Check size={13} className="mt-0.5 shrink-0 text-zinc-300" /><span>{item}</span></li>
              ))}
            </ul>
          </Card>
          <Card className="min-w-0 p-5">
            <SectionTitle title="Feed shortcuts" icon={Users} />
            <div className="mt-3 grid gap-2">
              <Link to="/leaderboard" className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">Public leaderboard <Trophy size={13} /></Link>
              <Link to="/app/leaderboard" className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">Member leaderboard <TrendingUp size={13} /></Link>
              <Link to="/app/goals?tab=challenges" className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3.5 py-2.5 text-[12px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">Community challenges <Target size={13} /></Link>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

interface NotificationsResponse {
  notifications: NotificationItem[];
  unreadCount: number;
}

const NOTIF_META: Record<string, { icon: LucideIcon; color: string }> = {
  proof: { icon: ShieldCheck, color: 'text-[var(--violet)]' },
  achievement: { icon: Medal, color: 'text-zinc-300' },
  leaderboard: { icon: Trophy, color: 'text-zinc-300' },
  deadline: { icon: Clock, color: 'text-zinc-300' },
  community: { icon: Users, color: 'text-zinc-300' },
  security: { icon: Lock, color: 'text-zinc-400' },
  invitation: { icon: Mail, color: 'text-zinc-300' },
};

export function NotificationsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { data, loading, error, reload, setData } = useFetch<NotificationsResponse>('/api/notifications');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const items = data?.notifications || [];
  const filtered = filter === 'unread' ? items.filter((n) => !n.isRead) : items;
  const unread = data?.unreadCount || 0;

  const markRead = async (item: NotificationItem, follow = false) => {
    if (item.isRead) {
      if (follow && item.link) navigate(item.link);
      return;
    }
    setBusyId(item.id);
    try {
      await api(`/api/notifications/${item.id}/read`, { method: 'PATCH' });
      setData((prev) => prev ? { notifications: prev.notifications.map((n) => n.id === item.id ? { ...n, isRead: true } : n), unreadCount: Math.max(0, prev.unreadCount - 1) } : prev);
      if (follow && item.link) navigate(item.link);
    } catch (err) {
      toast.error('Could not mark as read', errorMessage(err));
      reload();
    } finally {
      setBusyId(null);
    }
  };

  const markAll = async () => {
    setMarkingAll(true);
    try {
      await api('/api/notifications/read-all', { method: 'POST' });
      setData((prev) => prev ? { notifications: prev.notifications.map((n) => ({ ...n, isRead: true })), unreadCount: 0 } : prev);
      toast.success('All notifications marked as read');
    } catch (err) {
      toast.error('Could not mark all as read', errorMessage(err));
    } finally {
      setMarkingAll(false);
    }
  };

  const remove = async (item: NotificationItem) => {
    setBusyId(item.id);
    try {
      await api(`/api/notifications/${item.id}`, { method: 'DELETE' });
      setData((prev) => prev ? { notifications: prev.notifications.filter((n) => n.id !== item.id), unreadCount: Math.max(0, prev.unreadCount - (item.isRead ? 0 : 1)) } : prev);
      toast.success('Notification deleted');
    } catch (err) {
      toast.error('Could not delete notification', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Inbox"
        icon={Bell}
        title="Notifications"
        description="Proof decisions, information requests, deadline reminders, weekly results, achievements, disputes and account security notices."
        actions={
          <>
            <Link to="/app/settings?tab=notifications"><Button variant="secondary" icon={SettingsIcon}>Preferences</Button></Link>
            <Button variant="primary" icon={CheckCheck} loading={markingAll} disabled={unread === 0} onClick={() => void markAll()}>Mark all read</Button>
          </>
        }
      />

      <Card className="mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex rounded-full border border-[var(--border)] bg-[var(--card-2)]/40 p-1">
          {([['all', 'All', items.length], ['unread', 'Unread', unread]] as const).map(([key, label, count]) => (
            <button key={key} type="button" onClick={() => setFilter(key)} className={cn('inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition', filter === key ? 'bg-gradient-to-r from-white to-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]')}>
              {label}
              <span className={cn('rounded-full px-1.5 py-px text-[10px] font-semibold tabular', filter === key ? 'bg-black/10 text-black' : 'bg-[var(--card-2)] text-[var(--muted)]')}>{count}</span>
            </button>
          ))}
        </div>
        <p className="text-[11.5px] text-[var(--muted)]">Reminders for upcoming deadlines are created when you open notifications or the dashboard.</p>
      </Card>

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <div className="space-y-2.5">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={filter === 'unread' ? CheckCheck : BellRing}
            title={filter === 'unread' ? 'You are all caught up.' : 'No notifications yet.'}
            description={filter === 'unread' ? 'No unread notifications right now. Switch to All to see your history.' : 'Submit income with proof, set a deadline, or wait for the next weekly result — updates will arrive here.'}
            action={filter === 'unread' ? <Button variant="secondary" size="sm" onClick={() => setFilter('all')}>Show all notifications</Button> : <Link to="/app/finances"><Button size="sm">Add income</Button></Link>}
          />
        </Card>
      ) : (
        <ul className="space-y-2.5">
          {filtered.map((item) => {
            const meta = NOTIF_META[item.type] || { icon: Bell, color: 'text-[var(--violet)]' };
            const Icon = meta.icon;
            const busy = busyId === item.id;
            return (
              <li key={item.id} className={cn('card relative flex items-start gap-3.5 p-4 transition sm:p-5', !item.isRead ? 'border-[var(--purple)]/35 bg-[var(--purple-soft)]/[0.18]' : 'opacity-90')}>
                {!item.isRead && <span className="absolute right-4 top-4 h-2 w-2 rounded-full bg-[var(--purple)]" aria-label="Unread" />}
                <span className={cn('mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/50', meta.color)}>
                  <Icon size={17} />
                </span>
                <div className="min-w-0 flex-1 pr-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className={cn('font-display text-[13.5px] leading-snug', item.isRead ? 'font-medium text-[var(--text-2)]' : 'font-semibold text-[var(--text)]')}>{item.title}</h3>
                    {!item.isRead && <Badge tone="purple" className="!py-0 !text-[9.5px]">New</Badge>}
                  </div>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-2)]">{item.body}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="text-[10.5px] text-[var(--muted)]" title={formatDateTime(item.createdAt)}>{timeAgo(item.createdAt)} · {formatDateTime(item.createdAt)}</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.link && (
                        <Button variant="secondary" size="sm" onClick={() => void markRead(item, true)} loading={busy} disabled={busy && !item.isRead}>Open</Button>
                      )}
                      {!item.isRead && (
                        <Button variant="ghost" size="sm" icon={Check} onClick={() => void markRead(item, false)} loading={busy}>Mark read</Button>
                      )}
                      <button type="button" onClick={() => void remove(item)} disabled={busy} className="rounded-lg p-2 text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400 disabled:opacity-50" title="Delete notification" aria-label={`Delete notification: ${item.title}`}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

interface PublicHistoryRow {
  label: string;
  periodType: string;
  periodKey: string;
  startsAt: string;
  rank: number;
  profit: number;
  finalizedAt: string;
}

interface PublicProfileResponse {
  communityName: string;
  baseCurrency: string;
  profile: {
    id: string;
    displayName: string;
    username: string;
    bio: string | null;
    avatarColor: string | null;
    role: string;
    joinedAt: string;
    publicProfile: boolean;
    isSelf: boolean;
    status: string;
  };
  stats: {
    verifiedRevenue: number;
    verifiedExpenses: number;
    verifiedProfit: number;
    rank: number | null;
    level: number;
    xp: number;
    xpProgress: number;
    tasksCompleted: number;
    streakCurrent: number;
    streakBest: number;
  };
  projects: Project[];
  achievements: { code: string; title: string; description: string; icon: string; xp: number; tier: string; earnedAt: string | null }[];
  history: PublicHistoryRow[];
}

const AVATAR_COLORS = ['#a1a1aa', '#d4d4d8', '#e4e4e7', '#a1a1aa', '#d4d4d8', '#71717a', '#a1a1aa', '#52525b'];

function EditProfileModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (data: AuthResponse) => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    setDisplayName(user.displayName);
    setUsername(user.username);
    setBio(user.bio || '');
    setAvatarColor(user.avatarColor || AVATAR_COLORS[0]);
    setErrors({});
    setFormError(null);
  }, [open, user]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setFormError(null);
    const raw = {
      displayName: displayName.trim(),
      username: username.trim().toLowerCase(),
      bio: bio.trim() || undefined,
      avatarColor,
      publicProfile: user.publicProfile,
      displayCurrency: user.displayCurrency,
      timezone: user.timezone,
      theme: user.theme,
    };
    const parsed = profileSchema.safeParse(raw);
    const nextErrors: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSaving(true);
    try {
      const data = await api<AuthResponse>('/api/auth/profile', { method: 'PATCH', body: raw });
      toast.success('Profile updated', 'Your display name, username, bio and avatar were saved.');
      onSaved(data);
      onClose();
    } catch (err) {
      setFormError(errorMessage(err));
      if (err instanceof ApiError) setErrors(errorFields(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title="Edit profile"
      subtitle="This information appears on your profile. Your email is never shown publicly."
      size="md"
      hideClose={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="profile-form" loading={saving} icon={Save}>Save profile</Button>
        </>
      }
    >
      <form id="profile-form" onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
        {formError && <Alert tone="danger">{formError}</Alert>}
        <div className="flex items-center gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3.5">
          <Avatar name={displayName || user?.displayName || '?'} color={avatarColor} size="xl" />
          <div className="min-w-0">
            <p className="text-[12.5px] font-medium text-[var(--text)]">Avatar color</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">Initials come from your display name. Pick a color for your avatar ring.</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {AVATAR_COLORS.map((color) => (
                <button key={color} type="button" onClick={() => setAvatarColor(color)} aria-label={`Choose avatar color ${color}`} aria-pressed={avatarColor === color} className={cn('h-6 w-6 rounded-full ring-2 ring-offset-2 ring-offset-[var(--card)] transition', avatarColor === color ? 'ring-white/80' : 'ring-transparent hover:scale-110')} style={{ background: color }}>
                  {avatarColor === color && <Check size={12} className="mx-auto text-white" />}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Display name" error={errors.displayName} required>
            <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={60} className="h-11" disabled={saving} required />
          </Field>
          <Field label="Username" error={errors.username} required hint="3–24 lowercase letters, numbers or underscores. Used in your public profile URL.">
            <Input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} maxLength={24} className="h-11 font-mono text-[12.5px]" disabled={saving} required />
          </Field>
        </div>
        <Field label="Short biography" error={errors.bio} hint="Up to 400 characters. Do not include private financial details.">
          <Textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} maxLength={400} placeholder="What are you building?" disabled={saving} />
        </Field>
        <p className="text-[11px] text-[var(--muted)]">Public URL preview: <span className="font-mono text-[var(--text-2)]">/m/{username.trim().toLowerCase() || 'username'}</span>. {user?.publicProfile ? 'Your profile is currently visible to visitors.' : 'Your profile is currently private; only you and administrators can open it.'}</p>
      </form>
    </Modal>
  );
}

export function ProfilePage() {
  const { user, fx, setSession } = useAuth();
  const [editOpen, setEditOpen] = useState(false);
  const { data, loading, error, reload } = useFetch<PublicProfileResponse>(user ? `/api/public/members/${encodeURIComponent(user.username)}` : null);

  if (!user) return null;
  const base = data?.baseCurrency || fx?.baseCurrency || 'INR';
  const money = (value: number) => formatPreferredMoney(value, user, fx, { compact: true }).text;
  const joined = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(user.joinedAt));
  const achievements = data?.achievements || [];
  const projects = data?.projects || [];
  const history = data?.history || [];

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Profile"
        icon={UserIcon}
        title="Your profile"
        description="Your identity and approved public statistics. Use Settings for visibility, currency, theme, timezone, notifications, password and sessions."
        actions={
          <>
            <Button variant="secondary" icon={Pencil} onClick={() => setEditOpen(true)}>Edit profile</Button>
            {user.publicProfile && <Link to={`/m/${user.username}`}><Button variant="secondary" icon={ExternalLink}>View public page</Button></Link>}
            <Link to="/app/settings"><Button variant="primary" icon={SettingsIcon}>Settings</Button></Link>
          </>
        }
      />

      <Card className="relative overflow-hidden p-5 sm:p-6">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-[var(--purple-soft)] via-[var(--purple-soft)]/30 to-transparent" aria-hidden="true" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <Avatar name={user.displayName} color={user.avatarColor} size="xl" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-[24px] font-bold leading-tight sm:text-[28px]">{user.displayName}</h1>
                {user.isDemo && <Badge tone="amber">Demo account</Badge>}
              </div>
              <p className="mt-1 text-[12.5px] text-[var(--text-2)]">@{user.username} · {roleLabel(user.role)}</p>
              <p className="mt-3 max-w-2xl text-[13px] leading-relaxed text-[var(--text-2)]">{user.bio || 'No biography yet. Add a short line about what you are building.'}</p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-[var(--muted)]">
                <span>Joined {joined}</span>
                <span>· Member status: <span className="capitalize text-[var(--text-2)]">{user.status}</span></span>
                <span>· Email: <span className="text-[var(--text-2)]">{user.email}</span> <span className="text-[10px]">(never public)</span></span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
            <Badge tone={user.publicProfile ? 'green' : 'neutral'} dot>{user.publicProfile ? 'Public profile on' : 'Private profile'}</Badge>
            {user.publicProfile ? (
              <CopyButton text={`${window.location.origin}/m/${user.username}`} label="Copy public link" variant="secondary" size="sm" />
            ) : (
              <span className="text-[10.5px] text-[var(--muted)]">Turn on in Settings → Privacy</span>
            )}
          </div>
        </div>
      </Card>

      {!user.publicProfile && (
        <Alert tone="info" icon={Lock} className="mt-4" title="Your profile is private">
          Visitors cannot open your public page right now. The sections below show your own approved information as a preview; only approved verified totals, public projects, earned badges and finalized leaderboard history are ever shown publicly. Turn on the public profile in Settings → Privacy to share it.
        </Alert>
      )}

      {error && !data ? (
        <div className="mt-4"><ErrorState message={error} onRetry={reload} /></div>
      ) : loading && !data ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
          <Skeleton className="mt-4 h-72 rounded-2xl" />
        </>
      ) : data ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="card p-4"><p className="text-[11.5px] font-medium text-[var(--text-2)]">Verified revenue</p><p className="tabular mt-2.5 font-display text-[24px] font-bold leading-none">{money(data.stats.verifiedRevenue)}</p><p className="mt-2 text-[10.5px] text-[var(--muted)]">All time · approved only</p></div>
            <div className="card p-4"><p className="text-[11.5px] font-medium text-[var(--text-2)]">Verified expenses</p><p className="tabular mt-2.5 font-display text-[24px] font-bold leading-none">{money(data.stats.verifiedExpenses)}</p><p className="mt-2 text-[10.5px] text-[var(--muted)]">All time · approved only</p></div>
            <div className="card border-zinc-300/20 p-4"><p className="text-[11.5px] font-medium text-[var(--text-2)]">Verified profit</p><p className={cn('tabular mt-2.5 font-display text-[24px] font-bold leading-none', data.stats.verifiedProfit >= 0 ? 'text-zinc-300' : 'text-zinc-400')}>{money(data.stats.verifiedProfit)}</p><p className="mt-2 text-[10.5px] text-[var(--muted)]">Equals revenue − expenses</p></div>
            <div className="card p-4"><p className="text-[11.5px] font-medium text-[var(--text-2)]">Leaderboard rank</p><p className="tabular mt-2.5 font-display text-[24px] font-bold leading-none">{data.stats.rank ? `#${data.stats.rank}` : '—'}</p><p className="mt-2 text-[10.5px] text-[var(--muted)]">All-time verified profit</p></div>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="min-w-0 space-y-4">
              <Card className="min-w-0 p-5">
                <SectionTitle title="Approved public projects" subtitle="Only active projects marked public appear here, with verified figures only." icon={Briefcase} action={<Link to="/app/projects" className="text-[12px] font-medium text-[var(--violet)] hover:underline">Manage projects</Link>} />
                {projects.length === 0 ? (
                  <EmptyState icon={Briefcase} title="No public projects yet." description="Mark a project as public and active to show it on your profile. Private projects and their figures stay hidden." action={<Link to="/app/projects"><Button variant="secondary" size="sm">Open projects</Button></Link>} />
                ) : (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {projects.map((p) => (
                      <Link key={p.id} to={`/app/projects/${p.id}`} className="rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-4 transition hover:border-[var(--purple)]/40">
                        <div className="flex items-start justify-between gap-2">
                          <p className="truncate font-display text-[13.5px] font-semibold text-[var(--text)]">{p.name}</p>
                          <Badge tone={p.status === 'Active' ? 'green' : 'neutral'} className="!py-0 !text-[9.5px]">{p.status}</Badge>
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--muted)]">{p.kind || 'Business'}{p.category ? ` · ${p.category}` : ''}</p>
                        {p.description && <p className="mt-2 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">{p.description}</p>}
                        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-2.5 text-[11px]">
                          <div><span className="block text-[9.5px] uppercase tracking-wider text-[var(--muted)]">Verified revenue</span><span className="tabular mt-0.5 block font-semibold">{formatMoney(p.revenue || 0, base, { compact: true })}</span></div>
                          <div><span className="block text-[9.5px] uppercase tracking-wider text-[var(--muted)]">Verified profit</span><span className="tabular mt-0.5 block font-semibold text-zinc-300">{formatMoney(p.profit || 0, base, { compact: true })}</span></div>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="min-w-0 p-5">
                <SectionTitle title="Leaderboard history" subtitle="Finalized weekly and monthly snapshots are permanent." icon={Trophy} action={<Link to="/app/leaderboard" className="text-[12px] font-medium text-[var(--violet)] hover:underline">Open leaderboard</Link>} />
                {history.length === 0 ? (
                  <EmptyState icon={Trophy} title="No finalized snapshots yet." description="Each week is finalized and archived after Sunday 23:59 IST. Your archived rankings will appear here." />
                ) : (
                  <ul className="mt-3 divide-y divide-[var(--border)]">
                    {history.map((h) => (
                      <li key={`${h.periodType}-${h.periodKey}`} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--text)]"><Badge tone="neutral" className="capitalize">{h.periodType}</Badge><span className="truncate">{h.label}</span></p>
                          <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">Finalized {formatDateTime(h.finalizedAt)}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="tabular font-display text-[15px] font-bold text-zinc-300">#{h.rank}</p>
                          <p className="tabular text-[10.5px] text-[var(--muted)]">{formatMoney(h.profit, base, { compact: true })} verified profit</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            <div className="min-w-0 space-y-4">
              <Card className="min-w-0 p-5">
                <SectionTitle title="Productivity & badges" subtitle="XP is a productivity signal and is never money." icon={Medal} action={<Link to="/app/achievements" className="text-[12px] font-medium text-[var(--violet)] hover:underline">All badges</Link>} />
                <div className="mt-4 flex items-center gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-4">
                  <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border border-[var(--purple)]/30 bg-[var(--purple-soft)]">
                    <span className="text-[8.5px] font-semibold uppercase tracking-[0.14em] text-[var(--violet)]">Level</span>
                    <span className="font-display text-[25px] font-extrabold leading-none">{data.stats.level}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]"><span className="font-medium text-[var(--text)]">{formatNumber(data.stats.xp)} XP</span><span className="text-[var(--muted)]">{data.stats.xpProgress}% to next level</span></div>
                    <Progress value={data.stats.xpProgress} className="mt-2" height={7} />
                    <p className="mt-2 text-[10.5px] text-[var(--muted)]">Streak {data.stats.streakCurrent} day{data.stats.streakCurrent === 1 ? '' : 's'} · best {data.stats.streakBest} · {data.stats.tasksCompleted} verified-work tasks completed</p>
                  </div>
                </div>
                <div className="mt-4">
                  <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Earned badges · {achievements.length}</p>
                  {achievements.length === 0 ? (
                    <p className="text-[12px] leading-relaxed text-[var(--text-2)]">No badges yet. Verify your first earning, finish goals and log consistent work days to earn them.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {achievements.map((a) => {
                        const Icon = achievementIcon(a.icon);
                        return (
                          <span key={a.code} title={`${a.description} (+${a.xp} XP)`} className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300/25 bg-zinc-300/[0.07] px-2.5 py-1 text-[11px] font-medium text-zinc-300">
                            <Icon size={12} /> {a.title}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </Card>

              <Card className="min-w-0 p-5">
                <SectionTitle title="Never shown on public profiles" icon={Lock} />
                <ul className="mt-3 space-y-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                  {['Income and expense transactions', 'Proof files, receipts and OCR data', 'Customer names, references and invoice numbers', 'Bank or payment account details', 'Private notes, tasks, goals and activity entries', 'Pending, rejected or disputed claims'].map((t) => (
                    <li key={t} className="flex items-start gap-2"><Lock size={12} className="mt-0.5 shrink-0 text-[var(--muted)]" /><span>{t}</span></li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
        </>
      ) : null}

      <EditProfileModal open={editOpen} onClose={() => setEditOpen(false)} onSaved={(next) => { setSession(next); reload(); }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

type SettingsTab = 'display' | 'notifications' | 'privacy' | 'security' | 'data';

interface SessionItem {
  id: string;
  current: boolean;
  createdAt: string;
  expiresAt: string;
  ip: string | null;
  userAgent: string | null;
}

const TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
  'UTC',
];

function SettingsPageInner() {
  const { user, prefs, setSession, setPrefs, logout } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const initialTab: SettingsTab = tabParam === 'notifications' || tabParam === 'privacy' || tabParam === 'security' || tabParam === 'display' ? tabParam : 'display';
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  // Display settings
  const [displayCurrency, setDisplayCurrency] = useState(user?.displayCurrency || 'original');
  const [timezone, setTimezone] = useState(user?.timezone || 'Asia/Kolkata');
  const [savingDisplay, setSavingDisplay] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  // Notification prefs
  const [localPrefs, setLocalPrefs] = useState<NotificationPrefs>(prefs || { proofUpdates: true, deadlines: true, leaderboard: true, achievements: true, community: true, emailEnabled: false });
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Privacy
  const [savingPrivacy, setSavingPrivacy] = useState(false);

  // Security
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwFormError, setPwFormError] = useState<string | null>(null);
  const [changingPw, setChangingPw] = useState(false);
  const sessionsFetch = useFetch<{ sessions: SessionItem[] }>('/api/auth/sessions');
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    if (prefs) setLocalPrefs(prefs);
  }, [prefs]);
  useEffect(() => {
    if (user) {
      setDisplayCurrency(user.displayCurrency);
      setTimezone(user.timezone);
    }
  }, [user]);

  if (!user) return null;

  const profilePayload = (patch: Partial<Record<string, unknown>> = {}) => ({
    displayName: user.displayName,
    username: user.username,
    bio: user.bio || undefined,
    avatarColor: user.avatarColor || undefined,
    publicProfile: user.publicProfile,
    displayCurrency: user.displayCurrency,
    timezone: user.timezone,
    theme: user.theme,
    ...patch,
  });

  const tabs: { key: SettingsTab; label: string; icon: LucideIcon }[] = [
    { key: 'display', label: 'Display', icon: Palette },
    { key: 'notifications', label: 'Notifications', icon: Bell },
    { key: 'privacy', label: 'Privacy', icon: ShieldCheck },
    { key: 'security', label: 'Security', icon: KeyRound },
    { key: 'data', label: 'Data & account', icon: Download },
  ];

  const saveDisplay = async () => {
    setSavingDisplay(true);
    try {
      const payload = profilePayload({ displayCurrency, timezone });
      const data = await api<AuthResponse>('/api/auth/profile', { method: 'PATCH', body: payload });
      setSession(data);
      toast.success('Display settings saved', 'Currency preference and timezone were updated.');
    } catch (err) {
      toast.error('Could not save display settings', errorMessage(err));
    } finally {
      setSavingDisplay(false);
    }
  };

  const savePrefs = async () => {
    setSavingPrefs(true);
    try {
      const data = await api<{ prefs: NotificationPrefs }>('/api/auth/notification-preferences', { method: 'PATCH', body: localPrefs });
      setPrefs(data.prefs);
      toast.success('Notification preferences saved');
    } catch (err) {
      toast.error('Could not save preferences', errorMessage(err));
    } finally {
      setSavingPrefs(false);
    }
  };

  const togglePublicProfile = async (next: boolean) => {
    setSavingPrivacy(true);
    try {
      const data = await api<AuthResponse>('/api/auth/profile', { method: 'PATCH', body: profilePayload({ publicProfile: next }) });
      setSession(data);
      toast.success(next ? 'Public profile enabled' : 'Profile set to private', next ? 'Your approved profile can now be seen at your public link.' : 'Your profile and events are hidden from visitors.');
    } catch (err) {
      toast.error('Could not change visibility', errorMessage(err));
    } finally {
      setSavingPrivacy(false);
    }
  };

  const downloadBackup = async () => {
    setBackupBusy(true);
    try {
      const res = await fetch('/api/account/backup', { credentials: 'include' });
      if (!res.ok) throw new Error('Backup request failed (' + res.status + ')');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'thrive-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Backup downloaded', 'The JSON file contains your profile, transactions (with currency metadata), projects, goals, tasks, habits, budgets and community activity.');
    } catch (err) {
      toast.error('Could not download backup', errorMessage(err));
    } finally {
      setBackupBusy(false);
    }
  };

  const deleteAccount = async () => {
    setDeleteError(null);
    if (deleteConfirm.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Type DELETE in capitals to confirm.');
      return;
    }
    if (!deletePassword) {
      setDeleteError('Enter your current password.');
      return;
    }
    setDeleting(true);
    try {
      await api('/api/auth/delete-account', { method: 'POST', body: { password: deletePassword, confirmation: 'DELETE' } });
      toast.success('Account deleted', 'Your personal data was removed and your sessions were revoked.');
      try { await logout(); } catch { /* sessions already revoked */ }
      window.location.assign('/login');
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPwErrors({});
    setPwFormError(null);
    const nextErrors: Record<string, string> = {};
    if (!currentPassword) nextErrors.currentPassword = 'Enter your current password.';
    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    if (newPassword !== confirmPassword) nextErrors.confirmPassword = 'The new passwords do not match.';
    if (newPassword && newPassword === currentPassword) nextErrors.newPassword = 'Choose a password different from your current one.';
    setPwErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setChangingPw(true);
    try {
      await api('/api/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
      toast.success('Password changed', 'Other sessions were signed out. Your current session stays active.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      sessionsFetch.reload();
    } catch (err) {
      setPwFormError(errorMessage(err));
      if (err instanceof ApiError) setPwErrors(errorFields(err));
    } finally {
      setChangingPw(false);
    }
  };

  const revokeOthers = async () => {
    setRevoking(true);
    try {
      await api('/api/auth/sessions/revoke-others', { method: 'POST' });
      toast.success('Other sessions signed out', 'Only this session remains active.');
      setRevokeOpen(false);
      sessionsFetch.reload();
    } catch (err) {
      toast.error('Could not revoke sessions', errorMessage(err));
    } finally {
      setRevoking(false);
    }
  };

  const sessions = sessionsFetch.data?.sessions || [];
  const otherSessions = sessions.filter((s) => !s.current).length;
  const isPublicLocked = false;

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Account"
        icon={SettingsIcon}
        title="Settings"
        description="Control how THRIVE looks and reports numbers for you, which notifications you receive, what is public, and how your account stays secure."
      />

      <Card className="mb-4 flex flex-col gap-2 p-4 text-[12px] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Avatar name={user.displayName} color={user.avatarColor} size="md" />
          <div>
            <p className="font-medium text-[var(--text)]">{user.displayName} <span className="font-normal text-[var(--muted)]">@{user.username}</span></p>
            <p className="mt-0.5 text-[11px] text-[var(--muted)]">{user.email} · {roleLabel(user.role)} · joined {formatDateKey(user.joinedAt.slice(0, 10))}</p>
          </div>
        </div>
        <Link to="/app/profile"><Button variant="secondary" size="sm" icon={UserIcon}>Edit profile details</Button></Link>
      </Card>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      {/* DISPLAY */}
      {tab === 'display' && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card className="min-w-0 p-5">
            <SectionTitle title="Theme" subtitle="THRIVE uses a dark-only interface: near-black surfaces, white editorial typography and restrained violet accents." icon={Moon} />
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-[var(--purple)]/30 bg-[var(--purple-soft)]/35 p-4">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--purple-soft)] text-[var(--violet)]"><Moon size={18} /></span>
              <div>
                <p className="text-[13px] font-semibold text-[var(--text)]">Obsidian dark — active</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">A single, consistent dark theme keeps financial figures high-contrast and legible. Reduced-motion OS settings are respected across all animations.</p>
              </div>
            </div>
          </Card>

          <Card className="min-w-0 p-5">
            <SectionTitle title="Currency display and timezone" subtitle="Reporting totals always use the community base currency; this preference only changes how amounts are shown to you." icon={Globe} />
            <div className="mt-4 space-y-4">
              <Field label="Display currency" hint="Original keeps each transaction in the currency it was submitted in (INR or USD), with the reporting-currency estimate shown beside it. INR or USD converts base totals for display as an estimate.">
                <Select value={displayCurrency} onChange={(e) => setDisplayCurrency(e.target.value as Member['displayCurrency'])} className="h-11">
                  <option value="original">Original transaction currency</option>
                  <option value="INR">Indian Rupee (INR ₹)</option>
                  <option value="USD">US Dollar (USD $)</option>
                </Select>
              </Field>
              <Field label="Timezone" hint="Weekly competition boundaries are fixed to Asia/Kolkata (Monday 00:00 to Sunday 23:59 IST) regardless of this setting. Timezone is stored for display and future scheduling.">
                <Select value={timezone} onChange={(e) => setTimezone(e.target.value)} className="h-11">
                  {Array.from(new Set([...TIMEZONES, user.timezone])).map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                </Select>
              </Field>
              <Alert tone="info" icon={Info}>INR and USD are never added directly. Each record stores its original amount, currency, conversion rate, rate date and base-currency estimate. Historical conversions are not recalculated when rates move.</Alert>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-[var(--muted)]">{savingDisplay ? 'Saving...' : 'Changes apply after you save.'}</span>
                <Button variant="primary" icon={Save} loading={savingDisplay} onClick={() => void saveDisplay()} disabled={displayCurrency === user.displayCurrency && timezone === user.timezone}>Save display settings</Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* NOTIFICATIONS */}
      {tab === 'notifications' && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <Card className="min-w-0 p-5">
            <SectionTitle title="Notification preferences" subtitle="Choose what appears in your in-app notification center." icon={Bell} />
            <div className="mt-2 divide-y divide-[var(--border)]">
              <Toggle checked={localPrefs.proofUpdates} onChange={(v) => setLocalPrefs((p) => ({ ...p, proofUpdates: v }))} label="Proof and submission updates" description="Earning verified, proof rejected, more information requested, disputes and corrections." />
              <Toggle checked={localPrefs.deadlines} onChange={(v) => setLocalPrefs((p) => ({ ...p, deadlines: v }))} label="Deadline reminders" description="Tasks due today or overdue, and goals approaching or past their deadline." />
              <Toggle checked={localPrefs.leaderboard} onChange={(v) => setLocalPrefs((p) => ({ ...p, leaderboard: v }))} label="Leaderboard results" description="Weekly competition finalization and winner announcements." />
              <Toggle checked={localPrefs.achievements} onChange={(v) => setLocalPrefs((p) => ({ ...p, achievements: v }))} label="Achievements and levels" description="New badges, XP milestones and streak achievements." />
              <Toggle checked={localPrefs.community} onChange={(v) => setLocalPrefs((p) => ({ ...p, community: v }))} label="Community activity" description="Approved milestones and community challenge events." />
              <Toggle checked={localPrefs.emailEnabled} onChange={(v) => setLocalPrefs((p) => ({ ...p, emailEnabled: v }))} label="Email notifications (preference only)" description="Saved for future use. This deployment has no email provider configured, so notifications are delivered in-app only." />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
              <p className="text-[11px] leading-relaxed text-[var(--muted)]">Security notices about your account (password changes, session revocations, access changes) are always delivered regardless of these preferences.</p>
              <Button variant="primary" icon={Save} loading={savingPrefs} onClick={() => void savePrefs()}>Save preferences</Button>
            </div>
          </Card>
          <Card className="min-w-0 p-5">
            <SectionTitle title="What each category covers" icon={Info} />
            <div className="mt-3 space-y-3 text-[12px] leading-relaxed text-[var(--text-2)]">
              <p><strong className="text-[var(--text)]">Proof updates</strong> — an admin approves, rejects or asks for details on your income or expense. Dispute and correction outcomes arrive here too.</p>
              <p><strong className="text-[var(--text)]">Deadlines</strong> — generated once per day when you open the app: tasks due today or overdue, and goals due within three days or past due.</p>
              <p><strong className="text-[var(--text)]">Leaderboard</strong> — weekly winners and archive notices when a period is finalized.</p>
              <p><strong className="text-[var(--text)]">Achievements</strong> — productivity XP and badges. XP is never money.</p>
              <p><strong className="text-[var(--text)]">Community</strong> — approved events from the feed, such as verified milestones and challenge completions.</p>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-2.5 text-[11.5px]">
                <strong className="text-[var(--text)]">Email delivery:</strong> not configured in this environment. Invitations and password-reset links are generated as one-time manual links for an administrator to share privately.
              </div>
              <Link to="/app/notifications" className="inline-flex items-center gap-1 font-medium text-[var(--violet)] hover:underline">Open notification center <ExternalLink size={12} /></Link>
            </div>
          </Card>
        </div>
      )}

      {/* PRIVACY */}
      {tab === 'privacy' && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <Card className="min-w-0 p-5">
            <SectionTitle title="Public profile & visibility" subtitle="You control whether visitors can see your approved profile." icon={ShieldCheck} />
            <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-3">
              <Toggle
                checked={user.publicProfile}
                disabled={savingPrivacy || isPublicLocked}
                onChange={(next) => void togglePublicProfile(next)}
                label="Public profile"
                description={user.publicProfile ? 'Visitors can open your public page with approved statistics, public projects, earned badges and finalized leaderboard history.' : 'Your profile is private. Only you and administrators can open it.'}
              />
            </div>
            {user.publicProfile && (
              <div className="mt-4 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Your public link</p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <code className="flex-1 truncate rounded-xl border border-[var(--border)] bg-[var(--card-2)]/40 px-3 py-2 font-mono text-[11.5px] text-[var(--text-2)]">{typeof window !== 'undefined' ? `${window.location.origin}/m/${user.username}` : `/m/${user.username}`}</code>
                  <div className="flex gap-2">
                    <CopyButton text={typeof window !== 'undefined' ? `${window.location.origin}/m/${user.username}` : `/m/${user.username}`} label="Copy link" />
                    <Link to={`/m/${user.username}`}><Button variant="secondary" size="sm" icon={ExternalLink}>Open</Button></Link>
                  </div>
                </div>
              </div>
            )}
            <div className="mt-4 space-y-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
              <p className="flex items-start gap-2"><Check size={13} className="mt-0.5 shrink-0 text-zinc-300" /> Your display name, username, bio, avatar color, join date, approved totals (verified revenue, expenses, profit), rank, level, streak, public projects, earned badges and finalized leaderboard history.</p>
              <p className="flex items-start gap-2"><Lock size={13} className="mt-0.5 shrink-0 text-[var(--muted)]" /> Never public: email, transactions, proof files, receipts, OCR text, customer names, payment references, private notes, tasks, goals, activities, disputes and corrections.</p>
              <p className="text-[11px] text-[var(--muted)]">If the community owner turns public profiles off, every profile becomes private. Changing your username changes your public link.</p>
            </div>
          </Card>
          <Card className="min-w-0 p-5">
            <SectionTitle title="Feed and events" subtitle="How your profile setting affects the community feed." icon={Users} />
            <ul className="mt-3 space-y-2.5 text-[12px] leading-relaxed text-[var(--text-2)]">
              <li>• Verified earnings, verified expenses, completed goals, launches and challenge completions are visible to signed-in members in the community feed.</li>
              <li>• Those events appear publicly only when your public profile is on. When it is off, they are marked members-only.</li>
              <li>• Weekly winner announcements and community milestones stay public so the competition record remains transparent.</li>
              <li>• Community feed events never include amounts, proof, customer names, references or private notes.</li>
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link to="/app/community"><Button variant="secondary" size="sm" icon={Users}>Open community feed</Button></Link>
              <Link to="/app/profile"><Button variant="secondary" size="sm" icon={Pencil}>Edit profile</Button></Link>
            </div>
          </Card>
        </div>
      )}

      {/* SECURITY */}
      {tab === 'security' && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card className="min-w-0 p-5">
            <SectionTitle title="Change password" subtitle="Changing your password signs out every other session." icon={KeyRound} />
            <form onSubmit={(event) => void changePassword(event)} className="mt-4 space-y-4" noValidate>
              {pwFormError && <Alert tone="danger">{pwFormError}</Alert>}
              <Field label="Current password" error={pwErrors.currentPassword} required>
                <Input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" className="h-11" placeholder="Your current password" disabled={changingPw} required />
              </Field>
              <Field label="New password" error={pwErrors.newPassword} required hint="At least 10 characters, with at least one letter and one number.">
                <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" className="h-11" placeholder="New password" disabled={changingPw} required />
              </Field>
              <Field label="Confirm new password" error={pwErrors.confirmPassword} required>
                <Input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" className="h-11" placeholder="Repeat the new password" disabled={changingPw} required />
              </Field>
              <Button variant="primary" type="submit" icon={KeyRound} loading={changingPw}>Update password</Button>
            </form>
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-2.5 text-[11px] leading-relaxed text-[var(--muted)]">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-zinc-300" />
              <span>Never share your password, OTP, card PIN or bank credentials with anyone — including reviewers. Proof reviewers never need them.</span>
            </div>
          </Card>

          <div className="min-w-0 space-y-4">
            <Card className="min-w-0 p-5">
              <SectionTitle
                title="Active sessions"
                subtitle="Every signed-in browser has its own secure session cookie."
                icon={Laptop}
                action={<Button variant="secondary" size="sm" icon={RefreshCw} onClick={sessionsFetch.reload} loading={sessionsFetch.loading}>Refresh</Button>}
              />
              {sessionsFetch.error && !sessionsFetch.data ? (
                <div className="mt-3"><ErrorState message={sessionsFetch.error} onRetry={sessionsFetch.reload} /></div>
              ) : sessionsFetch.loading && !sessionsFetch.data ? (
                <div className="mt-3 space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
              ) : sessions.length === 0 ? (
                <p className="mt-3 text-[12px] text-[var(--muted)]">No active sessions found.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {sessions.map((s) => (
                    <li key={s.id} className={cn('rounded-2xl border px-3.5 py-3', s.current ? 'border-zinc-300/25 bg-zinc-300/[0.04]' : 'border-[var(--border)] bg-[var(--card-2)]/35')}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--text)]">
                          {/iphone|android|mobile/i.test(s.userAgent || '') ? <Smartphone size={14} /> : <Monitor size={14} />}
                          {s.current ? 'This session' : 'Other session'}
                          {s.current && <Badge tone="green" dot>Current</Badge>}
                        </span>
                        <span className="text-[10.5px] text-[var(--muted)]">Expires {formatDateTime(s.expiresAt)}</span>
                      </div>
                      <p className="mt-1.5 break-words text-[11px] leading-relaxed text-[var(--muted)]">Started {formatDateTime(s.createdAt)} · IP {s.ip || 'unknown'}<br />{s.userAgent || 'Unknown browser'}</p>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
                <p className="text-[11px] text-[var(--muted)]">{otherSessions > 0 ? `${otherSessions} other active session${otherSessions === 1 ? '' : 's'}.` : 'No other active sessions.'}</p>
                <Button variant="danger" size="sm" icon={KeyRound} disabled={otherSessions === 0} onClick={() => setRevokeOpen(true)}>Sign out other sessions</Button>
              </div>
            </Card>

            <Card className="min-w-0 p-5">
              <SectionTitle title="Account" icon={UserIcon} />
              <dl className="mt-3 grid gap-x-4 gap-y-3 text-[12px] sm:grid-cols-2">
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Email</dt><dd className="mt-0.5 break-all font-medium">{user.email}</dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Role</dt><dd className="mt-0.5 font-medium">{roleLabel(user.role)}</dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Status</dt><dd className="mt-0.5 font-medium capitalize">{user.status}</dd></div>
                <div><dt className="text-[10.5px] uppercase tracking-wider text-[var(--muted)]">Member since</dt><dd className="mt-0.5 font-medium">{formatDateTime(user.joinedAt)}</dd></div>
              </dl>
              <p className="mt-3 text-[11px] leading-relaxed text-[var(--muted)]">Only administrators can change roles or suspend/restore accounts. Every administrative action is recorded in the audit log. Need a password reset? Ask an administrator to generate a one-time link.</p>
            </Card>
          </div>
        </div>
      )}

      {/* DATA & ACCOUNT */}
      {tab === 'data' && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card className="min-w-0 p-5">
            <SectionTitle title="Download account backup" subtitle="A portable JSON snapshot of your workspace data." icon={Download} />
            <ul className="mt-4 space-y-2 text-[12px] leading-relaxed text-[var(--text-2)]">
              {['Profile, preferences and privacy settings', 'Income and expense records with original and converted amounts, rates and timestamps', 'Projects, tasks, goals, habits, budgets and recurring expense rules', 'Community events and comments you authored'].map((item) => (
                <li key={item} className="flex items-start gap-2"><Check size={13} className="mt-0.5 shrink-0 text-zinc-300" /><span>{item}</span></li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-relaxed text-[var(--muted)]">The backup is generated on the server for your account only and downloaded directly to your device. Proof files are not embedded; evidence stays protected in private storage.</p>
            <Button className="mt-4" variant="primary" icon={Download} loading={backupBusy} onClick={() => void downloadBackup()}>Download JSON backup</Button>
          </Card>
          <Card className="min-w-0 border-zinc-400/25 p-5">
            <SectionTitle title="Delete account" subtitle="Permanent. Requires your password and an explicit confirmation." icon={Trash2} />
            <div className="mt-4 space-y-2.5 text-[12px] leading-relaxed text-[var(--text-2)]">
              <p><strong className="text-[var(--text)]">Deleted:</strong> your display name, username, bio, avatar/cover links, social links, notification preferences, habits and check-ins, budgets, recurring expense rules, sessions, and your workspace records (projects, tasks, goals, activities, comments and likes).</p>
              <p><strong className="text-[var(--text)]">Retained for audit and financial integrity:</strong> income and expense records, proof files and verification audit logs are anonymised and kept under a deleted-member reference so approved financial history, disputes and reversals remain traceable. They are no longer linked to a public profile.</p>
              <p><strong className="text-[var(--text)]">How it works:</strong> confirmation revokes every session immediately and signs you out. This cannot be undone.</p>
            </div>
            <Button className="mt-4" variant="danger" icon={Trash2} onClick={() => { setDeleteOpen(true); setDeletePassword(''); setDeleteConfirm(''); setDeleteError(null); }}>Delete my account</Button>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={revokeOpen}
        title="Sign out other sessions?"
        message="Every other browser signed in to your account will be signed out immediately. This session stays active. Use this if you signed in on a shared or lost device."
        confirmLabel="Sign out others"
        danger
        loading={revoking}
        onConfirm={() => void revokeOthers()}
        onCancel={() => { if (!revoking) setRevokeOpen(false); }}
      />
      <Modal
        open={deleteOpen}
        onClose={() => { if (!deleting) setDeleteOpen(false); }}
        title="Delete your account permanently?"
        subtitle="This revokes all sessions and removes your personal workspace data. Financial records are anonymised and retained for audit."
        size="sm"
      >
        <div className="space-y-3">
          {deleteError && <Alert tone="danger">{deleteError}</Alert>}
          <Field label="Current password" required>
            <Input type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} autoComplete="current-password" placeholder="Confirm your password" disabled={deleting} />
          </Field>
          <Field label="Type DELETE to confirm" required hint="This action cannot be undone.">
            <Input value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} placeholder="DELETE" disabled={deleting} autoComplete="off" />
          </Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" disabled={deleting} onClick={() => setDeleteOpen(false)}>Cancel</Button>
            <Button variant="danger" icon={Trash2} loading={deleting} disabled={deleteConfirm.trim().toUpperCase() !== 'DELETE' || !deletePassword} onClick={() => void deleteAccount()}>Delete permanently</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function SettingsPage() {
  return <SettingsPageInner />;
}

void Award;
void BadgeCheck;
void FileText;
void usernameSchema;
void changePasswordSchema;
void initials;
void BellRing;
