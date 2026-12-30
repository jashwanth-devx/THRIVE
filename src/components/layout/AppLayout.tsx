import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Briefcase,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Compass,
  FlaskConical,
  IndianRupee,
  LayoutDashboard,
  Lock,
  LogOut,
  Medal,
  Menu,
  Plus,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  Target,
  Trash2,
  Trophy,
  User,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { Logo } from '../Logo';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { cn, formatDateKey, formatMoney, roleLabel, timeAgo } from '../../lib/format';
import { useDebounced, useFetch } from '../../lib/hooks';
import { Avatar, Badge, Button, Drawer, Kbd, Modal, Skeleton } from '../ui';
import type { NotificationItem } from '../../shared/types';
import { OnboardingModal } from '../OnboardingModal';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

const PRIMARY_NAV: NavItem[] = [
  { to: '/app/overview', label: 'Overview', icon: Compass },
  { to: '/app/earnings', label: 'Earnings', icon: IndianRupee },
  { to: '/app/expenses', label: 'Expenses', icon: Receipt },
  { to: '/app/projects', label: 'Projects', icon: Briefcase },
  { to: '/app/goals', label: 'Goals', icon: Target },
  { to: '/app/leaderboard', label: 'Leaderboard', icon: Trophy },
  { to: '/app/activity', label: 'Activity', icon: Activity },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

const MORE_NAV: NavItem[] = [
  { to: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/app/community', label: 'Community', icon: Users },
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/achievements', label: 'Achievements', icon: Medal },
  { to: '/app/transactions', label: 'All transactions', icon: ArrowLeftRight },
  { to: '/app/finances', label: 'Money overview', icon: Wallet },
  { to: '/app/profile', label: 'Profile', icon: User },
];

const PAGE_TITLES: Record<string, string> = {
  overview: 'Overview',
  dashboard: 'Dashboard',
  earnings: 'Earnings',
  expenses: 'Expenses',
  leaderboard: 'Leaderboard',
  activity: 'Activity',
  finances: 'Income & Expenses',
  transactions: 'Transactions',
  projects: 'Businesses & Projects',
  goals: 'Goals & Challenges',
  achievements: 'Achievements',
  analytics: 'Analytics',
  community: 'Community',
  notifications: 'Notifications',
  profile: 'Profile',
  settings: 'Settings',
  admin: 'Admin Panel',
};

interface NotificationsResponse {
  notifications: NotificationItem[];
  unreadCount: number;
}

interface SearchResults {
  query: string;
  transactions: { id: string; ref: string; description: string; amount: number; currency: string; status: string; originalDate: string; memberName?: string }[];
  projects: { id: string; name: string; status: string; kind: string; ownerName?: string }[];
  tasks: { id: string; title: string; status: string; projectId: string | null; memberName?: string }[];
  goals: { id: string; title: string; status: string; isChallenge: boolean; memberName?: string }[];
  activities: { id: string; description: string; activityDate: string; category: string; memberName?: string }[];
  members: { id: string; displayName: string; username: string; role: string; publicProfile: boolean }[];
}

function SidebarNav({
  collapsed,
  unread,
  onNavigate,
}: {
  collapsed: boolean;
  unread: number;
  onNavigate?: () => void;
}) {
  const { user } = useAuth();
  const location = useLocation();
  const admin = user?.role === 'owner' || user?.role === 'admin';
  const isActive = (to: string) => location.pathname === to || (to !== '/app/overview' && location.pathname.startsWith(to + '/'));

  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = isActive(item.to);
    return (
      <NavLink
        key={item.to}
        to={item.to}
        onClick={onNavigate}
        title={collapsed ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
        className={cn('nav-item', active && 'nav-item-active', collapsed && 'justify-center px-0')}
      >
        {active && (
          <motion.span
            layoutId={onNavigate ? 'mobile-active-pill' : 'sidebar-active-pill'}
            className="nav-pill"
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          />
        )}
        <span className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center">
          <Icon size={17} strokeWidth={active ? 2.1 : 1.8} />
          {item.to === '/app/community' && unread > 0 && collapsed && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-[var(--purple)] ring-2 ring-[var(--bg-2)]" />}
        </span>
        <span className={cn('relative z-10 min-w-0 flex-1 truncate transition-opacity duration-200', collapsed ? 'pointer-events-none w-0 opacity-0' : 'opacity-100')}>
          {item.label}
        </span>
      </NavLink>
    );
  };

  return (
    <nav className="scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-2" aria-label="Workspace navigation">
      <div className="space-y-1">{PRIMARY_NAV.map(renderItem)}</div>
      <div className="my-3 h-px bg-[var(--border)]" aria-hidden="true" />
      {!collapsed && <p className="mb-1.5 px-2.5 text-[9.5px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">More</p>}
      <div className="space-y-0.5">{MORE_NAV.map(renderItem)}</div>
      {admin && (
        <>
          <div className="my-3 h-px bg-[var(--border)]" aria-hidden="true" />
          {renderItem({ to: '/app/admin', label: 'Admin', icon: ShieldCheck })}
        </>
      )}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Notifications drawer
// ---------------------------------------------------------------------------

const NOTIF_ICONS: Record<string, { icon: LucideIcon; color: string }> = {
  proof: { icon: ShieldCheck, color: 'var(--violet)' },
  achievement: { icon: Medal, color: 'var(--amber)' },
  leaderboard: { icon: Trophy, color: 'var(--amber)' },
  deadline: { icon: Activity, color: 'var(--blue)' },
  community: { icon: Users, color: 'var(--green)' },
  security: { icon: Lock, color: 'var(--red)' },
};

function NotificationsDrawer({
  open,
  onClose,
  data,
  loading,
  setData,
  reload,
}: {
  open: boolean;
  onClose: () => void;
  data: NotificationsResponse | null;
  loading: boolean;
  setData: React.Dispatch<React.SetStateAction<NotificationsResponse | null>>;
  reload: () => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const items = data?.notifications || [];

  const markRead = async (item: NotificationItem, follow: boolean) => {
    if (!item.isRead) {
      setData((prev) =>
        prev
          ? {
              notifications: prev.notifications.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)),
              unreadCount: Math.max(0, prev.unreadCount - 1),
            }
          : prev
      );
      try {
        await api(`/api/notifications/${item.id}/read`, { method: 'PATCH' });
      } catch (error) {
        toast.error('Could not mark as read', errorMessage(error));
        reload();
      }
    }
    if (follow && item.link) {
      onClose();
      navigate(item.link);
    }
  };

  const markAll = async () => {
    setMarkingAll(true);
    try {
      await api('/api/notifications/read-all', { method: 'POST' });
      setData((prev) => (prev ? { notifications: prev.notifications.map((n) => ({ ...n, isRead: true })), unreadCount: 0 } : prev));
      toast.success('All notifications marked as read');
    } catch (error) {
      toast.error('Could not mark all as read', errorMessage(error));
    } finally {
      setMarkingAll(false);
    }
  };

  const remove = async (item: NotificationItem) => {
    setBusyId(item.id);
    try {
      await api(`/api/notifications/${item.id}`, { method: 'DELETE' });
      setData((prev) =>
        prev
          ? {
              notifications: prev.notifications.filter((n) => n.id !== item.id),
              unreadCount: Math.max(0, prev.unreadCount - (item.isRead ? 0 : 1)),
            }
          : prev
      );
    } catch (error) {
      toast.error('Could not delete notification', errorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Notifications"
      subtitle={data ? `${data.unreadCount} unread · ${items.length} recent` : 'Loading your notification center'}
      width="max-w-[400px]"
      footer={
        <div className="flex items-center justify-between gap-2">
          <Link to="/app/notifications" onClick={onClose} className="text-xs font-medium text-[var(--violet)] hover:underline">
            Open notification center
          </Link>
          <Link to="/app/settings?tab=notifications" onClick={onClose} className="text-xs text-[var(--text-2)] hover:text-[var(--text)]">
            Preferences
          </Link>
        </div>
      }
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <p className="text-xs text-[var(--text-2)]">Proof decisions, deadlines, results and account alerts.</p>
        <Button variant="ghost" size="sm" icon={CheckCheck} loading={markingAll} disabled={!data || data.unreadCount === 0} onClick={() => void markAll()}>
          Mark all read
        </Button>
      </div>
      {loading && !data ? (
        <div className="space-y-3 p-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="h-9 w-9 rounded-xl" />
              <div className="flex-1">
                <Skeleton className="h-3.5 w-2/3" />
                <Skeleton className="mt-2 h-2.5 w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--purple-soft)] text-[var(--violet)]">
            <Bell size={20} />
          </span>
          <p className="font-display text-sm font-semibold">You are all caught up</p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-2)]">New activity on your submissions and goals will appear here.</p>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {items.map((item) => {
            const style = NOTIF_ICONS[item.type] || { icon: Bell, color: 'var(--violet)' };
            const Icon = style.icon;
            return (
              <li key={item.id} className={cn('group relative flex gap-3 px-4 py-3.5 transition', !item.isRead && 'bg-[var(--purple-soft)]/40')}>
                <button type="button" onClick={() => void markRead(item, true)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border)]" style={{ color: style.color, background: `color-mix(in srgb, ${style.color} 10%, transparent)` }}>
                    <Icon size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start gap-2">
                      <span className={cn('text-[13px] leading-snug', item.isRead ? 'font-medium text-[var(--text-2)]' : 'font-semibold text-[var(--text)]')}>{item.title}</span>
                      {!item.isRead && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--purple)]" />}
                    </span>
                    <span className="mt-1 block text-[12px] leading-relaxed text-[var(--text-2)]">{item.body}</span>
                    <span className="mt-1 block text-[10.5px] text-[var(--muted)]">{timeAgo(item.createdAt)}</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void remove(item)}
                  disabled={busyId === item.id}
                  className="mt-1 h-7 w-7 shrink-0 rounded-lg text-[var(--muted)] opacity-0 transition hover:bg-zinc-400/10 hover:text-zinc-400 focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-40"
                  aria-label={`Delete notification: ${item.title}`}
                >
                  {busyId === item.id ? <span className="mx-auto block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Trash2 size={14} className="mx-auto" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Drawer>
  );
}

// ---------------------------------------------------------------------------
// Global search
// ---------------------------------------------------------------------------

const QUICK_PAGES: { label: string; path: string; keywords: string; adminOnly?: boolean }[] = [
  { label: 'Overview dashboard', path: '/app/overview', keywords: 'home dashboard summary' },
  { label: 'Earnings', path: '/app/earnings', keywords: 'income revenue money payments' },
  { label: 'Expenses', path: '/app/expenses', keywords: 'spending costs bills budgets recurring' },
  { label: 'Add earning', path: '/app/transactions/new?type=income', keywords: 'new create income submit proof' },
  { label: 'Add expense', path: '/app/transactions/new?type=expense', keywords: 'new create cost receipt' },
  { label: 'All transactions', path: '/app/transactions', keywords: 'ledger records history' },
  { label: 'Businesses & projects', path: '/app/projects', keywords: 'business project clients' },
  { label: 'Goals, tasks & habits', path: '/app/goals', keywords: 'goals tasks kanban calendar habits' },
  { label: 'Leaderboard', path: '/app/leaderboard', keywords: 'ranking competition score period' },
  { label: 'Community feed', path: '/app/community', keywords: 'activity comments likes celebrate' },
  { label: 'My activity', path: '/app/activity', keywords: 'work log hours time' },
  { label: 'Financial analytics', path: '/app/analytics', keywords: 'charts reports growth cash flow' },
  { label: 'Achievements & levels', path: '/app/achievements', keywords: 'badges xp streak' },
  { label: 'Notifications', path: '/app/notifications', keywords: 'alerts inbox' },
  { label: 'Settings', path: '/app/settings', keywords: 'preferences currency timezone privacy security data backup delete account' },
  { label: 'Admin command center', path: '/app/admin', keywords: 'review queue applications members invitations audit scoring weights thresholds', adminOnly: true },
];

function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('thrive_recent_searches') || '[]').slice(0, 6); } catch { return []; }
  });
  const debounced = useDebounced(query, 280);
  const term = debounced.trim();
  const { data, loading } = useFetch<SearchResults>(open && term.length >= 2 ? `/api/search?q=${encodeURIComponent(term)}` : null);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const isAdmin = user?.role === 'owner' || user?.role === 'admin';
  const remember = (value: string) => {
    const clean = value.trim();
    if (!clean) return;
    const next = [clean, ...recent.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    setRecent(next);
    try { localStorage.setItem('thrive_recent_searches', JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const go = (path: string, keep?: string) => {
    if (keep) remember(keep);
    onClose();
    navigate(path);
  };
  const pageMatches = term
    ? QUICK_PAGES.filter((p) => (!p.adminOnly || isAdmin) && `${p.label} ${p.keywords}`.toLowerCase().includes(term.toLowerCase())).slice(0, 5)
    : QUICK_PAGES.filter((p) => !p.adminOnly || isAdmin).slice(0, 6);
  const hasResults =
    pageMatches.length > 0 ||
    (!!data &&
      data.transactions.length + data.projects.length + data.tasks.length + data.goals.length + data.activities.length + data.members.length > 0);
  const openFirstRecord = () => {
    if (!data) return;
    if (data.transactions[0]) return go(`/app/transactions/${data.transactions[0].id}`, term);
    if (data.projects[0]) return go(`/app/projects/${data.projects[0].id}`, term);
    if (data.tasks[0]) return go(`/app/goals?tab=tasks&task=${data.tasks[0].id}`, term);
    if (data.goals[0]) return go(`/app/goals?tab=${data.goals[0].isChallenge ? 'challenges' : 'goals'}&goal=${data.goals[0].id}`, term);
    if (data.members[0]) return go(`/m/${data.members[0].username}`, term);
  };

  return (
    <Modal open={open} onClose={onClose} title="Search THRIVE" subtitle="You only see records you are allowed to open." size="lg">
      <div className="relative">
        <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (term && pageMatches[0]) go(pageMatches[0].path, term);
              else openFirstRecord();
            }
          }}
          placeholder="Search pages, actions, transactions, projects, tasks, goals, people..."
          className="field-input h-12 !rounded-full pl-10 pr-4 text-[14px]"
          aria-label="Search pages, records and actions"
        />
      </div>
      {recent.length > 0 && !term && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Recent</span>
          {recent.map((item) => (
            <button key={item} type="button" onClick={() => setQuery(item)} className="rounded-full border border-[var(--border)] bg-[var(--card-2)]/50 px-2.5 py-1 text-[11px] text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">{item}</button>
          ))}
        </div>
      )}
      <div className="mt-4 min-h-[160px]">
        {term.length < 2 ? (
          <div className="space-y-4">
            <SearchGroup label="Pages & actions" icon={Compass}>
              {pageMatches.map((p) => (
                <SearchRow key={p.path} onClick={() => go(p.path)} title={p.label} meta={p.path.replace('/app/', '/app/ · ')} />
              ))}
            </SearchGroup>
            <p className="px-1 text-center text-[11px] leading-relaxed text-[var(--muted)]">
              Type two or more characters to search your transactions, projects, tasks, goals and work logs{isAdmin ? ', plus community members' : ''}. Press Enter to open the first match.
            </p>
          </div>
        ) : loading && !data ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-11 w-full rounded-xl" />
            ))}
          </div>
        ) : !hasResults ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] px-5 py-8 text-center">
            <p className="text-sm font-medium text-[var(--text-2)]">No matches for “{term}”.</p>
            <p className="mt-1 text-xs text-[var(--muted)]">Try a page name, action, transaction reference, client name, project or task title.</p>
          </div>
        ) : (
          <div className="scrollbar-thin max-h-[52vh] space-y-4 overflow-y-auto pr-1">
            {pageMatches.length > 0 && (
              <SearchGroup label="Pages & actions" icon={Compass}>
                {pageMatches.map((p) => (
                  <SearchRow key={p.path} onClick={() => go(p.path, term)} title={p.label} meta={p.path.replace('/app/', '/app/ · ')} />
                ))}
              </SearchGroup>
            )}
            {!data && (
              <div className="space-y-2.5 px-1">
                {[0, 1].map((i) => <Skeleton key={i} className="h-10 w-full rounded-xl" />)}
              </div>
            )}
            {data && (
              <>
            {data.transactions.length > 0 && (
              <SearchGroup label="Transactions" icon={ArrowLeftRight}>
                {data.transactions.map((tx) => (
                  <SearchRow key={tx.id} onClick={() => go(`/app/transactions/${tx.id}`)} title={tx.description} meta={`${tx.ref}${tx.memberName ? ` · ${tx.memberName}` : ''}`} right={`${formatMoney(tx.amount, tx.currency)} · ${tx.status}`} />
                ))}
              </SearchGroup>
            )}
            {data.projects.length > 0 && (
              <SearchGroup label="Businesses & projects" icon={Briefcase}>
                {data.projects.map((p) => (
                  <SearchRow key={p.id} onClick={() => go(`/app/projects/${p.id}`)} title={p.name} meta={`${p.kind} · ${p.status}${p.ownerName ? ` · ${p.ownerName}` : ''}`} />
                ))}
              </SearchGroup>
            )}
            {data.tasks.length > 0 && (
              <SearchGroup label="Tasks" icon={Check}>
                {data.tasks.map((t) => (
                  <SearchRow key={t.id} onClick={() => go(`/app/goals?tab=tasks&task=${t.id}`)} title={t.title} meta={t.status} />
                ))}
              </SearchGroup>
            )}
            {data.goals.length > 0 && (
              <SearchGroup label="Goals & challenges" icon={Target}>
                {data.goals.map((g) => (
                  <SearchRow key={g.id} onClick={() => go(`/app/goals?tab=${g.isChallenge ? 'challenges' : 'goals'}&goal=${g.id}`)} title={g.title} meta={`${g.isChallenge ? 'Challenge' : 'Goal'} · ${g.status}`} />
                ))}
              </SearchGroup>
            )}
            {data.activities.length > 0 && (
              <SearchGroup label="Work logs" icon={Activity}>
                {data.activities.map((a) => (
                  <SearchRow key={a.id} onClick={() => go(`/app/activity?date=${a.activityDate}`)} title={a.description} meta={`${a.category} · ${formatDateKey(a.activityDate)}`} />
                ))}
              </SearchGroup>
            )}
            {data.members.length > 0 && (
              <SearchGroup label="Members" icon={Users}>
                {data.members.map((m) => (
                  <SearchRow
                    key={m.id}
                    onClick={() => go(`/m/${m.username}`)}
                    title={m.displayName}
                    meta={`@${m.username} · ${roleLabel(m.role)}${!m.publicProfile && m.id !== user?.id && !isAdmin ? ' · Private profile' : ''}`}
                  />
                ))}
              </SearchGroup>
            )}
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function SearchGroup({ label, icon: Icon, children }: { label: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 flex items-center gap-2 px-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
        <Icon size={12} /> {label}
      </h3>
      <div className="space-y-0.5">{children}</div>
    </section>
  );
}

function SearchRow({ onClick, title, meta, right }: { onClick: () => void; title: string; meta: string; right?: string }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center justify-between gap-3 rounded-[18px] px-3 py-2.5 text-left transition hover:bg-[var(--purple-soft)]">
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium text-[var(--text)]">{title}</span>
        <span className="mt-0.5 block truncate text-[11px] text-[var(--muted)]">{meta}</span>
      </span>
      {right && <span className="shrink-0 text-[11px] font-medium text-[var(--text-2)]">{right}</span>}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export function AppLayout() {
  const { user, demoMode, logout, fx, setDisplayCurrency } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('thrive_sidebar') === 'collapsed';
    } catch {
      return false;
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);

  const notif = useFetch<NotificationsResponse>('/api/notifications');
  const unread = notif.data?.unreadCount || 0;

  useEffect(() => {
    try {
      localStorage.setItem('thrive_sidebar', collapsed ? 'collapsed' : 'expanded');
    } catch {
      // ignore
    }
  }, [collapsed]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setProfileOpen(false);
    setMobileNavOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const handler = (event: MouseEvent | TouchEvent) => {
      if (profileRef.current && event.target instanceof Node && !profileRef.current.contains(event.target)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, []);

  const segments = location.pathname.split('/').filter(Boolean);
  const pageKey = segments[1] || 'overview';
  const pageTitle = PAGE_TITLES[pageKey] || 'Workspace';
  const isDetail = segments.length > 2;
  const detailLabel = pageKey === 'transactions' ? 'Transaction details' : pageKey === 'projects' ? 'Project details' : 'Details';

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      toast.success('Signed out', 'Your session has ended.');
      navigate('/');
    } finally {
      setLoggingOut(false);
    }
  };

  const activeCurrency: 'INR' | 'USD' =
    user?.displayCurrency === 'INR' || user?.displayCurrency === 'USD' ? user.displayCurrency : ((fx?.baseCurrency as 'INR' | 'USD') || 'INR');

  const changeCurrency = async (currency: 'INR' | 'USD') => {
    if (!user || (user.displayCurrency === currency)) return;
    try {
      await setDisplayCurrency(currency);
      toast.success(`Display currency set to ${currency}`, 'All summary amounts now show in this currency using recorded exchange rates.');
    } catch (error) {
      toast.error('Could not change display currency', errorMessage(error));
    }
  };

  if (!user) return null;
  const isAdmin = user.role === 'owner' || user.role === 'admin';

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'no-print sidebar-shell fixed bottom-4 left-4 top-4 z-40 hidden flex-col overflow-hidden rounded-[36px] border border-[var(--border-strong)] backdrop-blur-2xl transition-[width] duration-300 ease-out lg:flex',
          collapsed ? 'w-[84px]' : 'w-[252px]'
        )}
        aria-label="Sidebar"
      >
        <div className={cn('flex h-[72px] shrink-0 items-center border-b border-[var(--border)]', collapsed ? 'justify-center px-2' : 'justify-between px-4')}>
          <Logo to="/app/overview" collapsed={collapsed} />
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--muted)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]"
              aria-label="Collapse sidebar"
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="3" />
                <path d="M9 4v16M15 10l-2 2 2 2" />
              </svg>
            </button>
          )}
        </div>
        {collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="mx-auto mt-3 flex h-9 w-9 items-center justify-center rounded-full text-[var(--muted)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]"
            aria-label="Expand sidebar"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="M9 4v16M13 10l2 2-2 2" />
            </svg>
          </button>
        )}
        <SidebarNav collapsed={collapsed} unread={unread} />

        <div className={cn('shrink-0 border-t border-[var(--border)] p-3', collapsed && 'px-2')}>
          {!collapsed && (
            <Link to="/app/profile" className="mb-2 flex items-center gap-2.5 rounded-[22px] border border-transparent p-2.5 transition hover:border-[var(--border)] hover:bg-[var(--purple-soft)]">
              <Avatar name={user.displayName} color={user.avatarColor} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold text-[var(--text)]">{user.displayName}</span>
                <span className="mt-0.5 block truncate text-[10.5px] text-[var(--muted)]">{roleLabel(user.role)}</span>
              </span>
              {user.isDemo && <Badge tone="amber" className="!px-1.5 !text-[9px]">Demo</Badge>}
            </Link>
          )}
          <div className={cn('flex items-center gap-1', collapsed ? 'flex-col' : 'justify-between')}>
            {collapsed && <Avatar name={user.displayName} color={user.avatarColor} size="sm" className="mb-1" />}
            {!collapsed && <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Account</span>}
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400 disabled:opacity-50"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main column */}
      <div className={cn('flex min-h-screen flex-col transition-[padding] duration-300 ease-out', collapsed ? 'lg:pl-[100px]' : 'lg:pl-[268px]')}>
        <header className="no-print glass sticky top-3 z-30 mx-3 rounded-full border border-[var(--border-strong)] shadow-[0_20px_50px_-28px_rgba(0,0,0,0.9)] sm:mx-5 lg:mx-7">
          <div className="flex h-16 items-center justify-between gap-3 pl-5 pr-2.5 sm:pr-3">
            <div className="flex min-w-0 items-center gap-3">
              <Logo to="/app/overview" collapsed className="lg:hidden" />
              <nav className="hidden min-w-0 items-center gap-1.5 text-[12.5px] sm:flex" aria-label="Breadcrumb">
                <span className="text-[var(--muted)]">Workspace</span>
                <ChevronRight size={13} className="text-[var(--muted)]" />
                <span className={cn('truncate font-medium', isDetail ? 'text-[var(--text-2)]' : 'text-[var(--text)]')}>{pageTitle}</span>
                {isDetail && (
                  <>
                    <ChevronRight size={13} className="text-[var(--muted)]" />
                    <span className="truncate font-medium text-[var(--text)]">{detailLabel}</span>
                  </>
                )}
              </nav>
              <span className="truncate font-display text-[15px] font-semibold text-[var(--text)] sm:hidden">{pageTitle}</span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="hidden h-10 w-[220px] items-center justify-between gap-2 rounded-full border border-[var(--border)] bg-[var(--card)]/55 pl-4 pr-2 text-left text-[12.5px] text-[var(--muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-2)] md:flex xl:w-[270px]"
                aria-label="Open global search"
              >
                <span className="flex items-center gap-2">
                  <Search size={14} /> Search records...
                </span>
                <Kbd>⌘K</Kbd>
              </button>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)] md:hidden"
                aria-label="Open global search"
              >
                <Search size={18} />
              </button>
              <div className="hidden items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--card)]/55 p-1 sm:flex" role="group" aria-label="Display currency">
                {(['INR', 'USD'] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => void changeCurrency(cur)}
                    aria-pressed={activeCurrency === cur}
                    title={`Show summary amounts in ${cur}`}
                    className={cn('h-8 rounded-full px-3 text-[11px] font-semibold transition', activeCurrency === cur ? 'bg-white text-black shadow-[0_6px_16px_-8px_rgba(255,255,255,0.9)]' : 'text-[var(--text-2)] hover:text-[var(--text)]')}
                  >
                    {cur === 'INR' ? '₹ INR' : '$ USD'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(true);
                  notif.reload();
                }}
                className="relative flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]"
                aria-label={`Notifications${unread > 0 ? `, ${unread} unread` : ''}`}
              >
                <Bell size={18} />
                {unread > 0 && (
                  <span className="absolute right-1 top-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-white px-1 text-[9px] font-bold leading-none text-black ring-2 ring-[var(--bg)] tabular">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>

              <div className="relative" ref={profileRef}>
                <button
                  type="button"
                  onClick={() => setProfileOpen((open) => !open)}
                  className="flex items-center gap-2 rounded-full p-1 pr-1.5 transition hover:bg-[var(--purple-soft)] sm:pr-2.5"
                  aria-label="Open profile menu"
                  aria-expanded={profileOpen}
                >
                  <Avatar name={user.displayName} color={user.avatarColor} size="sm" />
                  <span className="hidden max-w-[110px] truncate text-[12.5px] font-medium text-[var(--text)] xl:block">{user.displayName}</span>
                  <ChevronDown size={14} className={cn('hidden text-[var(--muted)] transition-transform sm:block', profileOpen && 'rotate-180')} />
                </button>
                <AnimatePresence>
                  {profileOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.98 }}
                      transition={{ duration: 0.16 }}
                      className="glass absolute right-0 top-[calc(100%+14px)] w-64 overflow-hidden rounded-[28px] border border-[var(--border-strong)] p-2 shadow-2xl"
                    >
                      <div className="flex items-center gap-2.5 rounded-xl px-2.5 py-2.5">
                        <Avatar name={user.displayName} color={user.avatarColor} size="md" />
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-[var(--text)]">{user.displayName}</p>
                          <p className="truncate text-[11px] text-[var(--muted)]">{user.email}</p>
                        </div>
                      </div>
                      <div className="my-1.5 h-px bg-[var(--border)]" />
                      <Link to="/app/profile" className="flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[12.5px] text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]">
                        <User size={15} /> Profile
                      </Link>
                      <Link to="/app/dashboard" className="flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[12.5px] text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]">
                        <LayoutDashboard size={15} /> Dashboard
                      </Link>
                      <Link to="/app/community" className="flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[12.5px] text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]">
                        <Users size={15} /> Community
                      </Link>
                      <Link to="/app/analytics" className="flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[12.5px] text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]">
                        <BarChart3 size={15} /> Analytics
                      </Link>
                      <Link to="/app/transactions" className="flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[12.5px] text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]">
                        <ArrowLeftRight size={15} /> Transactions
                      </Link>
                      <Link to="/app/achievements" className="flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[12.5px] text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]">
                        <Medal size={15} /> Achievements
                      </Link>
                      <Link to="/app/settings" className="flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[12.5px] text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]">
                        <Settings size={15} /> Settings
                      </Link>
                      {isAdmin && (
                        <Link to="/app/admin" className="flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[12.5px] text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]">
                          <ShieldCheck size={15} /> Admin Panel
                        </Link>
                      )}
                      <div className="my-1.5 h-px bg-[var(--border)]" />
                      <button
                        type="button"
                        onClick={() => void handleLogout()}
                        disabled={loggingOut}
                        className="flex w-full items-center gap-2.5 rounded-full px-4 py-2.5 text-left text-[12.5px] text-[var(--text-2)] transition hover:bg-zinc-400/10 hover:text-zinc-400 disabled:opacity-50"
                      >
                        <LogOut size={15} /> {loggingOut ? 'Signing out...' : 'Sign out'}
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </header>

        {demoMode && (
          <div className="no-print mx-3 mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-zinc-300/25 bg-zinc-300/[0.07] px-5 py-2 text-[11.5px] text-zinc-300 sm:mx-5 lg:mx-7">
            <FlaskConical size={13} className="shrink-0" />
            <span className="font-semibold">Demo workspace</span>
            <span className="text-[var(--text-2)]">Sample accounts and records are loaded. They are not real financial data.</span>
          </div>
        )}

        <main className="flex-1">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>

      {/* Mobile floating navigation */}
      <nav className="no-print glass fixed bottom-3 left-1/2 z-40 grid w-[calc(100%-24px)] max-w-[440px] -translate-x-1/2 grid-cols-5 gap-1 rounded-[30px] border border-[var(--border-strong)] p-1.5 shadow-2xl lg:hidden" aria-label="Mobile navigation">
        {[
          { to: '/app/overview', label: 'Overview', icon: Compass },
          { to: '/app/earnings', label: 'Earnings', icon: IndianRupee },
          { to: '/app/leaderboard', label: 'Ranks', icon: Trophy },
          { to: '/app/community', label: 'Community', icon: Users },
        ].map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) => cn('flex flex-col items-center gap-1 rounded-full py-2 text-[9.5px] font-medium transition active:scale-95', isActive ? 'bg-[var(--purple-soft)] text-[var(--violet)]' : 'text-[var(--muted)] hover:text-[var(--text)]')}
          >
            <item.icon size={17} />
            {item.label}
          </NavLink>
        ))}
        <button type="button" onClick={() => setMobileNavOpen(true)} className="flex flex-col items-center gap-1 rounded-full py-2 text-[9.5px] font-medium text-[var(--muted)] transition active:scale-95" aria-label="Open navigation menu">
          <Menu size={17} />
          Menu
        </button>
      </nav>

      {/* Mobile navigation drawer */}
      <Drawer open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} title="Navigate" subtitle={`${user.displayName} · ${roleLabel(user.role)}`} width="max-w-[310px]">
        <div className="flex min-h-full flex-col">
          <SidebarNav collapsed={false} unread={unread} onNavigate={() => setMobileNavOpen(false)} />
          <div className="shrink-0 border-t border-[var(--border)] p-4">
            <div className="mb-3 flex items-center gap-2.5">
              <Avatar name={user.displayName} color={user.avatarColor} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-semibold">{user.displayName}</p>
                <p className="truncate text-[10.5px] text-[var(--muted)]">{user.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => { setMobileNavOpen(false); navigate('/app/transactions/new?type=income'); }} icon={Plus} className="flex-1">
                New earning
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void handleLogout()} loading={loggingOut} icon={LogOut}>
                Sign out
              </Button>
            </div>
          </div>
        </div>
      </Drawer>

      <NotificationsDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        data={notif.data}
        loading={notif.loading}
        setData={notif.setData}
        reload={notif.reload}
      />

      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
      <OnboardingModal />
    </div>
  );
}
