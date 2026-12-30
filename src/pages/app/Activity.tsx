import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity as ActivityIcon,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Flame,
  Plus,
  Target,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { ApiError, api, errorFields, errorMessage } from '../../lib/api';
import { addDays, cn, formatDateKey, formatHours, formatMinutes, todayKey } from '../../lib/format';
import { celebrate } from '../../components/CelebrationHost';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  SectionTitle,
  Select,
  Skeleton,
  StatusBadge,
  StatCard,
  Textarea,
} from '../../components/ui';
import { ACTIVITY_CATEGORIES, activitySchema } from '../../shared/validation';
import type { Achievement, ActivityItem, Project } from '../../shared/types';

interface ActivitiesResponse {
  activities: ActivityItem[];
}

interface ActivityResponse {
  activity: ActivityItem;
  streak: { current: number; best: number; lastDate?: string | null };
  newlyEarned?: Achievement[];
}

const STATUSES = ['Completed', 'In Progress', 'Planned'] as const;

function weekdayMondayIndex(dateKey: string): number {
  const day = new Date(`${dateKey}T12:00:00Z`).getUTCDay();
  return (day + 6) % 7;
}

function heatColor(minutes: number): { bg: string; border?: string } {
  if (minutes <= 0) return { bg: 'var(--card-2)' };
  if (minutes < 30) return { bg: 'rgba(255,255,255,0.28)' };
  if (minutes < 60) return { bg: 'rgba(255,255,255,0.48)' };
  if (minutes < 120) return { bg: 'rgba(255,255,255,0.7)' };
  return { bg: '#a1a1aa' };
}

function ActivityFormModal({
  open,
  onClose,
  activity,
  projects,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  activity: ActivityItem | null;
  projects: Project[];
  onSaved: (response: ActivityResponse) => void;
}) {
  const toast = useToast();
  const [activityDate, setActivityDate] = useState(todayKey());
  const [activityTime, setActivityTime] = useState('');
  const [category, setCategory] = useState<string>(ACTIVITY_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [status, setStatus] = useState<string>('Completed');
  const [leads, setLeads] = useState('0');
  const [contacts, setContacts] = useState('0');
  const [sales, setSales] = useState('0');
  const [productsLaunched, setProductsLaunched] = useState('0');
  const [privateNotes, setPrivateNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const today = todayKey();

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (activity) {
      setActivityDate(activity.activityDate);
      setActivityTime(activity.activityTime || '');
      setCategory(activity.category);
      setDescription(activity.description);
      setProjectId(activity.projectId || '');
      setDurationMinutes(String(activity.durationMinutes));
      setStatus(activity.status);
      setLeads(String(activity.leads || 0));
      setContacts(String(activity.contacts || 0));
      setSales(String(activity.sales || 0));
      setProductsLaunched(String(activity.productsLaunched || 0));
      setPrivateNotes(activity.privateNotes || '');
    } else {
      setActivityDate(todayKey());
      setActivityTime('');
      setCategory(ACTIVITY_CATEGORIES[0]);
      setDescription('');
      setProjectId('');
      setDurationMinutes('60');
      setStatus('Completed');
      setLeads('0');
      setContacts('0');
      setSales('0');
      setProductsLaunched('0');
      setPrivateNotes('');
    }
  }, [open, activity]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const toInt = (v: string) => (v === '' ? 0 : v);
    const raw = {
      activityDate,
      activityTime: activityTime || undefined,
      category,
      description: description.trim(),
      projectId: projectId || undefined,
      durationMinutes: durationMinutes === '' ? 0 : durationMinutes,
      status,
      leads: toInt(leads),
      contacts: toInt(contacts),
      sales: toInt(sales),
      productsLaunched: toInt(productsLaunched),
      privateNotes: privateNotes.trim() || undefined,
    };
    const parsed = activitySchema.safeParse(raw);
    const nextErrors: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    if (activityDate > today) nextErrors.activityDate = 'Activity date cannot be in the future.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSaving(true);
    try {
      const response = activity
        ? await api<ActivityResponse>(`/api/activities/${activity.id}`, { method: 'PATCH', body: raw })
        : await api<ActivityResponse>('/api/activities', { method: 'POST', body: raw });
      toast.success(activity ? 'Activity updated' : 'Work logged', `${formatMinutes(response.activity.durationMinutes)} of ${response.activity.category.toLowerCase()} recorded.`);
      onSaved(response);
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
      title={activity ? 'Edit work entry' : 'Log work activity'}
      subtitle="Record what you worked on, for how long, and which project it moved forward."
      size="lg"
      hideClose={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="activity-form" loading={saving} icon={ActivityIcon}>{activity ? 'Save entry' : 'Log activity'}</Button>
        </>
      }
    >
      <form id="activity-form" onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
        {formError && <Alert tone="danger">{formError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date" error={errors.activityDate} required>
            <Input type="date" value={activityDate} max={today} onChange={(e) => setActivityDate(e.target.value)} className="h-11" disabled={saving} required />
          </Field>
          <Field label="Start time (optional)" error={errors.activityTime}>
            <Input type="time" value={activityTime} onChange={(e) => setActivityTime(e.target.value)} className="h-11" disabled={saving} />
          </Field>
          <Field label="Category" error={errors.category} required>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-11" disabled={saving}>
              {ACTIVITY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Duration (minutes)" error={errors.durationMinutes} required hint="1–1440 minutes per entry. 90 minutes = 1.5 hours.">
            <Input type="number" min={1} max={1440} step={5} value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} className="h-11" disabled={saving} required />
          </Field>
          <Field label="Project or business" error={errors.projectId} hint="Link the work so project hours and analytics stay accurate.">
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-11" disabled={saving}>
              <option value="">No project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.archivedAt ? ' (archived)' : ''}</option>)}
            </Select>
          </Field>
          <Field label="Status" error={errors.status} required>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-11" disabled={saving}>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="What did you work on?" error={errors.description} required>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Built the onboarding flow and wired email notifications." rows={3} maxLength={500} disabled={saving} required />
        </Field>
        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Outputs (optional)</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Leads generated" error={errors.leads}>
              <Input type="number" min={0} step={1} value={leads} onChange={(e) => setLeads(e.target.value)} className="h-10" disabled={saving} />
            </Field>
            <Field label="Customers contacted" error={errors.contacts}>
              <Input type="number" min={0} step={1} value={contacts} onChange={(e) => setContacts(e.target.value)} className="h-10" disabled={saving} />
            </Field>
            <Field label="Sales made" error={errors.sales}>
              <Input type="number" min={0} step={1} value={sales} onChange={(e) => setSales(e.target.value)} className="h-10" disabled={saving} />
            </Field>
            <Field label="Products launched" error={errors.productsLaunched}>
              <Input type="number" min={0} step={1} value={productsLaunched} onChange={(e) => setProductsLaunched(e.target.value)} className="h-10" disabled={saving} />
            </Field>
          </div>
        </div>
        <Field label="Private notes" error={errors.privateNotes} hint="Only you (and administrators for audit) can read this. Never shown in feeds or public profiles.">
          <Textarea value={privateNotes} onChange={(e) => setPrivateNotes(e.target.value)} placeholder="Blockers, links, thoughts for later..." rows={2} maxLength={1500} disabled={saving} />
        </Field>
      </form>
    </Modal>
  );
}

export function ActivityPage() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<ActivitiesResponse>('/api/activities');
  const projectsFetch = useFetch<{ projects: Project[] }>('/api/projects?scope=mine&includeArchived=1');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ActivityItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ActivityItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const today = todayKey();
  const [monthKey, setMonthKey] = useState(today.slice(0, 7));
  const [streak, setStreak] = useState(user?.streakCurrent || 0);

  const activities = useMemo(() => data?.activities || [], [data]);
  const projects = projectsFetch.data?.projects || [];

  const byDate = useMemo(() => {
    const map = new Map<string, { minutes: number; entries: number }>();
    for (const a of activities) {
      const cur = map.get(a.activityDate) || { minutes: 0, entries: 0 };
      cur.minutes += a.durationMinutes;
      cur.entries += 1;
      map.set(a.activityDate, cur);
    }
    return map;
  }, [activities]);

  const totals = useMemo(() => {
    const activeDays = byDate.size;
    const totalMinutes = activities.reduce((sum, a) => sum + a.durationMinutes, 0);
    const outputs = activities.reduce(
      (acc, a) => ({ leads: acc.leads + a.leads, contacts: acc.contacts + a.contacts, sales: acc.sales + a.sales, launches: acc.launches + a.productsLaunched }),
      { leads: 0, contacts: 0, sales: 0, launches: 0 }
    );
    return { activeDays, totalMinutes, outputs };
  }, [activities, byDate]);

  // Last 20 weeks ending with the current week (Monday-first columns).
  const weeks = useMemo(() => {
    const currentWeekStart = addDays(today, -weekdayMondayIndex(today));
    const list: { start: string; days: { date: string; minutes: number; entries: number; future: boolean }[] }[] = [];
    for (let w = 19; w >= 0; w--) {
      const start = addDays(currentWeekStart, -7 * w);
      const days = Array.from({ length: 7 }).map((_, i) => {
        const date = addDays(start, i);
        const cell = byDate.get(date);
        return { date, minutes: cell?.minutes || 0, entries: cell?.entries || 0, future: date > today };
      });
      list.push({ start, days });
    }
    return list;
  }, [byDate, today]);

  const calendar = useMemo(() => {
    const [yearStr, monthStr] = monthKey.split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    const firstWeekday = weekdayMondayIndex(`${monthKey}-01`);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const cells: { date: string | null; day: number | null; minutes: number; entries: number; future: boolean }[] = [];
    for (let i = 0; i < firstWeekday; i++) cells.push({ date: null, day: null, minutes: 0, entries: 0, future: false });
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${monthKey}-${String(d).padStart(2, '0')}`;
      const cell = byDate.get(date);
      cells.push({ date, day: d, minutes: cell?.minutes || 0, entries: cell?.entries || 0, future: date > today });
    }
    const monthTotal = Array.from(byDate.entries()).filter(([date]) => date.startsWith(monthKey)).reduce((sum, [, v]) => sum + v.minutes, 0);
    return { year, month, cells, monthTotal };
  }, [monthKey, byDate, today]);

  const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(calendar.year, calendar.month - 1, 1)));
  const currentMonthKey = today.slice(0, 7);

  const changeMonth = (delta: number) => {
    const d = new Date(Date.UTC(calendar.year, calendar.month - 1 + delta, 1));
    const nextKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    if (nextKey > currentMonthKey) return;
    setMonthKey(nextKey);
    setSelectedDate(null);
  };

  const filtered = selectedDate ? activities.filter((a) => a.activityDate === selectedDate) : activities;

  const openNew = () => { setEditing(null); setModalOpen(true); };
  const openEdit = (a: ActivityItem) => { setEditing(a); setModalOpen(true); };

  const onSaved = (response: ActivityResponse) => {
    setStreak(response.streak.current);
    if (response.newlyEarned && response.newlyEarned.length > 0) {
      celebrate();
      toast.success('Achievement unlocked', response.newlyEarned.map((a) => a.title).join(', '));
    }
    reload();
    void refresh();
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/activities/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Activity deleted', 'Related hours and consistency are recalculated.');
      setDeleteTarget(null);
      reload();
      void refresh();
    } catch (err) {
      toast.error('Could not delete activity', errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Work tracker"
        icon={ActivityIcon}
        title="My Activity"
        description="Log the work behind your results. Hours, consistency and outputs feed productivity metrics and the consistency leaderboard — they never add money on their own."
        actions={<Button variant="primary" icon={Plus} onClick={openNew}>Log activity</Button>}
      />

      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
          <Skeleton className="mt-4 h-64 rounded-2xl" />
          <div className="mt-4 grid gap-4 lg:grid-cols-3"><Skeleton className="h-80 rounded-2xl" /><Skeleton className="h-80 rounded-2xl lg:col-span-2" /></div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Hours logged" value={formatHours(totals.totalMinutes / 60)} icon={Clock} tone="blue" sub={`${activities.length} work entr${activities.length === 1 ? 'y' : 'ies'} recorded`} />
            <StatCard label="Active days" value={totals.activeDays} icon={CalendarDays} tone="purple" sub="Days with at least one logged entry" />
            <StatCard label="Current streak" value={`${streak} day${streak === 1 ? '' : 's'}`} icon={Flame} tone="amber" sub={`Best streak: ${Math.max(streak, user?.streakBest || 0)} days`} />
            <StatCard label="Hours this month" value={formatHours(calendar.monthTotal / 60)} icon={TrendingUp} tone="green" sub={monthLabel} />
          </div>

          {(totals.outputs.leads > 0 || totals.outputs.contacts > 0 || totals.outputs.sales > 0 || totals.outputs.launches > 0) && (
            <Card className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 p-4 text-[12px]">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Outputs tracked</span>
              <span><span className="tabular font-semibold text-[var(--text)]">{totals.outputs.leads}</span> leads</span>
              <span><span className="tabular font-semibold text-[var(--text)]">{totals.outputs.contacts}</span> customers contacted</span>
              <span><span className="tabular font-semibold text-[var(--text)]">{totals.outputs.sales}</span> sales</span>
              <span><span className="tabular font-semibold text-[var(--text)]">{totals.outputs.launches}</span> products launched</span>
              <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-[var(--muted)]"><Target size={12} /> Hours and outputs from activity entries</span>
            </Card>
          )}

          {/* Heatmap */}
          <Card className="mt-4 p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <SectionTitle title="Activity heatmap" subtitle="Last 20 weeks of logged work. Darker purple means more time logged that day." icon={Flame} />
              <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--muted)]">
                <span>Less</span>
                {[0, 20, 45, 90, 180].map((m) => <span key={m} className="h-3 w-3 rounded-[3px] border border-[var(--border)]" style={heatColor(m)} />)}
                <span>More</span>
              </div>
            </div>
            <div className="mt-4 overflow-x-auto pb-1">
              <div className="flex min-w-max gap-2">
                <div className="flex flex-col gap-1 pr-1 pt-0.5 text-[9.5px] leading-4 text-[var(--muted)]">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => (
                    <span key={d} className="h-4">{i % 2 === 0 ? d : ''}</span>
                  ))}
                </div>
                <div className="flex gap-1">
                  {weeks.map((week) => (
                    <div key={week.start} className="flex flex-col gap-1">
                      {week.days.map((day) => (
                        <button
                          key={day.date}
                          type="button"
                          onClick={() => { if (!day.future) { setSelectedDate(day.date); const mk = day.date.slice(0, 7); if (mk !== monthKey) setMonthKey(mk); } }}
                          disabled={day.future}
                          title={day.future ? '' : `${formatDateKey(day.date)} · ${day.minutes > 0 ? `${formatHours(day.minutes / 60)} across ${day.entries} entr${day.entries === 1 ? 'y' : 'ies'}` : 'No activity'}`}
                          aria-label={day.future ? 'Future date' : `${formatDateKey(day.date)}: ${day.minutes} minutes logged`}
                          className={cn('h-4 w-4 rounded-[4px] border transition hover:scale-110 hover:border-[var(--purple)] disabled:cursor-default disabled:opacity-30 disabled:hover:scale-100', selectedDate === day.date ? 'ring-2 ring-[var(--violet)] ring-offset-1 ring-offset-[var(--card)]' : 'border-[var(--border)]')}
                          style={heatColor(day.minutes)}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-[var(--muted)]">
              <span>{formatDateKey(weeks[0].start)} – {formatDateKey(today)}</span>
              <span>Click any day to filter entries and jump the calendar to that month.</span>
            </div>
          </Card>

          <div className="mt-4 grid gap-4 lg:grid-cols-[0.85fr_1.15fr]">
            {/* Calendar */}
            <Card className="p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-[15px] font-semibold">Calendar</h2>
                  <p className="mt-0.5 text-[11.5px] text-[var(--text-2)]">{monthLabel} · {formatHours(calendar.monthTotal / 60)} logged</p>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => changeMonth(-1)} className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]" aria-label="Previous month"><ChevronLeft size={15} /></button>
                  <button type="button" onClick={() => changeMonth(1)} disabled={monthKey >= currentMonthKey} className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-40" aria-label="Next month"><ChevronRight size={15} /></button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-[9.5px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="py-1">{d}</span>)}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-1">
                {calendar.cells.map((cell, i) => {
                  if (!cell.date || cell.day === null) return <span key={`blank-${i}`} className="min-h-[58px] rounded-xl" aria-hidden="true" />;
                  const selected = selectedDate === cell.date;
                  const isToday = cell.date === today;
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      disabled={cell.future}
                      onClick={() => setSelectedDate(selected ? null : cell.date!)}
                      title={`${formatDateKey(cell.date)}${cell.minutes ? ` · ${formatHours(cell.minutes / 60)}` : ''}`}
                      aria-label={`${formatDateKey(cell.date)}: ${cell.minutes} minutes`}
                      aria-pressed={selected}
                      className={cn(
                        'flex min-h-[58px] flex-col items-center justify-center gap-0.5 rounded-xl border p-1 text-center transition',
                        cell.future ? 'cursor-not-allowed border-transparent opacity-35' : 'hover:border-[var(--purple)]/50 hover:bg-[var(--purple-soft)]/40',
                        selected ? 'border-[var(--purple)] bg-[var(--purple-soft)] ring-1 ring-[var(--purple)]/40' : cell.minutes > 0 ? 'border-[var(--border-strong)] bg-[var(--card-2)]/50' : 'border-[var(--border)] bg-transparent',
                        isToday && !selected && 'border-[var(--violet)]/50'
                      )}
                    >
                      <span className={cn('text-[11.5px] font-semibold', isToday ? 'text-[var(--violet)]' : 'text-[var(--text)]')}>{cell.day}</span>
                      {cell.minutes > 0 ? (
                        <span className="rounded-full bg-[var(--purple-soft)] px-1.5 py-px text-[9px] font-semibold leading-4 text-[var(--violet)]">{cell.minutes >= 60 ? `${(cell.minutes / 60).toFixed(1)}h` : `${cell.minutes}m`}</span>
                      ) : (
                        <span className="text-[9px] leading-4 text-[var(--muted)]">—</span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-[10.5px] leading-relaxed text-[var(--muted)]">Only days up to today in Asia/Kolkata are selectable. Future dates cannot be logged.</p>
            </Card>

            {/* Entries */}
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-4 sm:p-5">
                <div>
                  <h2 className="font-display text-[15px] font-semibold">{selectedDate ? `Entries on ${formatDateKey(selectedDate)}` : 'All work entries'}</h2>
                  <p className="mt-0.5 text-[11.5px] text-[var(--text-2)]">{filtered.length} entr{filtered.length === 1 ? 'y' : 'ies'}{selectedDate ? ` · ${formatHours(filtered.reduce((s, a) => s + a.durationMinutes, 0) / 60)}` : ' · newest first'}</p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedDate && (
                    <button type="button" onClick={() => setSelectedDate(null)} className="inline-flex items-center gap-1 rounded-full border border-[var(--purple)]/30 bg-[var(--purple-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--violet)]"><X size={11} /> Clear day</button>
                  )}
                  <Button variant="secondary" size="sm" icon={Plus} onClick={openNew}>Log activity</Button>
                </div>
              </div>
              {filtered.length === 0 ? (
                <EmptyState
                  icon={ActivityIcon}
                  title={selectedDate ? 'No work logged on this day.' : 'No activity logged yet.'}
                  description={selectedDate ? 'Pick another day, or log what you worked on.' : 'Start with one honest work block. Even 25 focused minutes counts as a day of consistency.'}
                  action={<Button size="sm" icon={Plus} onClick={openNew}>Log activity</Button>}
                />
              ) : (
                <ul className="scrollbar-thin max-h-[620px] divide-y divide-[var(--border)] overflow-y-auto">
                  {filtered.map((a) => (
                    <li key={a.id} className="px-4 py-3.5 transition hover:bg-[var(--purple-soft)]/20 sm:px-5">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone="purple">{a.category}</Badge>
                            <StatusBadge status={a.status} className="!py-0 !text-[9.5px]" />
                            <span className="text-[10.5px] text-[var(--muted)]">{formatDateKey(a.activityDate)}{a.activityTime ? ` · ${a.activityTime}` : ''}</span>
                          </div>
                          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text)]">{a.description}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[var(--muted)]">
                            {a.projectId && a.projectName && <Link to={`/app/projects/${a.projectId}`} className="font-medium text-[var(--violet)] hover:underline">{a.projectName}</Link>}
                            {a.leads > 0 && <span>{a.leads} lead{a.leads === 1 ? '' : 's'}</span>}
                            {a.contacts > 0 && <span>{a.contacts} contact{a.contacts === 1 ? '' : 's'}</span>}
                            {a.sales > 0 && <span>{a.sales} sale{a.sales === 1 ? '' : 's'}</span>}
                            {a.productsLaunched > 0 && <span>{a.productsLaunched} launch{a.productsLaunched === 1 ? '' : 'es'}</span>}
                          </div>
                          {a.privateNotes && <p className="mt-1.5 rounded-lg border border-[var(--border)] bg-[var(--card-2)]/35 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--text-2)]"><span className="font-medium text-[var(--muted)]">Private note:</span> {a.privateNotes}</p>}
                        </div>
                        <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                          <span className="tabular rounded-lg border border-[var(--border)] bg-[var(--card-2)]/40 px-2.5 py-1 text-[11.5px] font-semibold text-[var(--text)]">{formatMinutes(a.durationMinutes)}</span>
                          <div className="flex items-center gap-1">
                            <button type="button" onClick={() => openEdit(a)} className="rounded-lg p-1.5 text-[var(--muted)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--violet)]" title="Edit entry" aria-label={`Edit activity: ${a.description}`}><Edit3 size={14} /></button>
                            <button type="button" onClick={() => setDeleteTarget(a)} className="rounded-lg p-1.5 text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400" title="Delete entry" aria-label={`Delete activity: ${a.description}`}><Trash2 size={14} /></button>
                          </div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}

      <ActivityFormModal open={modalOpen} activity={editing} projects={projects} onClose={() => { setModalOpen(false); setEditing(null); }} onSaved={onSaved} />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete this work entry?"
        message={<>“<strong className="text-[var(--text)]">{deleteTarget?.description}</strong>” ({deleteTarget ? formatMinutes(deleteTarget.durationMinutes) : ''}) will be removed. Hours, active days and streak are recalculated automatically. This cannot be undone.</>}
        confirmLabel="Delete entry"
        danger
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
      />
    </div>
  );
}
