import { useState, type FormEvent } from 'react';
import { Check, Flame, Plus, Trash2, X } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { useFetch } from '../lib/hooks';
import { api, errorMessage } from '../lib/api';
import { cn, formatDateKey } from '../lib/format';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Progress, SectionTitle, Select, Skeleton } from './ui';
import { HABIT_COLORS } from '../shared/validation';

interface Habit {
  id: string;
  name: string;
  description: string | null;
  color: string;
  targetPerWeek: number;
  createdAt: string;
  checkins: string[];
  stats: {
    currentStreak: number;
    bestStreak: number;
    weeklyDone: number;
    weeklyTarget: number;
    weeklyMet: boolean;
    todayChecked: boolean;
    totalCheckins: number;
    completionRate30: number;
  };
}

interface HabitsResponse {
  today: string;
  timezone: string;
  habits: Habit[];
}

export function HabitsPanel() {
  const toast = useToast();
  const { data, loading, error, reload, setData } = useFetch<HabitsResponse>('/api/habits');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<string>(HABIT_COLORS[0]);
  const [target, setTarget] = useState('7');
  const [busy, setBusy] = useState(false);
  const [selectedHabit, setSelectedHabit] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setColor(HABIT_COLORS[0]);
    setTarget('7');
  };

  const openEdit = (habit: Habit) => {
    setEditingId(habit.id);
    setName(habit.name);
    setDescription(habit.description || '');
    setColor(habit.color);
    setTarget(String(habit.targetPerWeek));
    setShowForm(true);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const res = await api<HabitsResponse>(editingId ? `/api/habits/${editingId}` : '/api/habits', {
        method: editingId ? 'PATCH' : 'POST',
        body: { name, description: description || undefined, color, targetPerWeek: target },
      });
      setData(res);
      toast.success(editingId ? 'Habit updated' : 'Habit created', `“${name.trim()}” is ready for daily check-ins.`);
      setShowForm(false);
      resetForm();
    } catch (err) {
      toast.error('Could not save habit', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (habit: Habit) => {
    setBusy(true);
    try {
      const res = await api<HabitsResponse>(`/api/habits/${habit.id}`, { method: 'DELETE' });
      setData(res);
      toast.success('Habit deleted', `“${habit.name}” and its check-ins were removed.`);
      if (selectedHabit === habit.id) setSelectedHabit(null);
    } catch (err) {
      toast.error('Could not delete habit', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleToday = async (habit: Habit) => {
    if (!data) return;
    setBusy(true);
    try {
      const res = habit.stats.todayChecked
        ? await api<HabitsResponse>(`/api/habits/${habit.id}/checkins/${data.today}`, { method: 'DELETE' })
        : await api<HabitsResponse>(`/api/habits/${habit.id}/checkins`, { method: 'POST', body: { date: data.today } });
      setData(res);
      if (!habit.stats.todayChecked) toast.success('Check-in recorded', `${habit.name} · streak updated.`);
    } catch (err) {
      toast.error('Could not update check-in', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleDate = async (habit: Habit, date: string) => {
    if (!data) return;
    if (date > data.today) {
      toast.error('Future check-in', 'You can only check in today or earlier dates in your timezone.');
      return;
    }
    setBusy(true);
    try {
      const has = habit.checkins.includes(date);
      const res = has
        ? await api<HabitsResponse>(`/api/habits/${habit.id}/checkins/${date}`, { method: 'DELETE' })
        : await api<HabitsResponse>(`/api/habits/${habit.id}/checkins`, { method: 'POST', body: { date } });
      setData(res);
    } catch (err) {
      toast.error('Could not update check-in', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const habits = data?.habits || [];
  const active = habits.find((h) => h.id === selectedHabit) || habits[0] || null;

  const last35Days = data
    ? Array.from({ length: 35 }, (_, i) => {
        const d = new Date(`${data.today}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() - (34 - i));
        return d.toISOString().slice(0, 10);
      })
    : [];

  return (
    <div className="mt-4">
      <Card className="p-4 sm:p-5">
        <SectionTitle
          title="Habits"
          subtitle={`Daily check-ins, streaks and weekly targets. “Today” is calculated in your saved timezone${data ? ` (${data.timezone})` : ''}.`}
          icon={Flame}
          action={<Button variant="primary" size="sm" icon={Plus} onClick={() => { resetForm(); setShowForm((v) => !v); }}>{showForm ? 'Close' : 'New habit'}</Button>}
        />
        {error && !data ? (
          <div className="mt-4"><ErrorState message={error} onRetry={reload} /></div>
        ) : loading && !data ? (
          <div className="mt-4 grid gap-3 md:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}</div>
        ) : (
          <>
            {showForm && (
              <form onSubmit={(e) => void save(e)} className="mt-4 grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/40 p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.2fr_1fr_1fr_auto]">
                <Field label="Habit name" required><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Deep work before noon" className="h-10" maxLength={80} required /></Field>
                <Field label="Description (optional)"><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Why this habit matters" className="h-10" maxLength={400} /></Field>
                <Field label="Weekly target"><Select value={target} onChange={(e) => setTarget(e.target.value)} className="h-10">{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n} day{n === 1 ? '' : 's'} / week</option>)}</Select></Field>
                <Field label="Colour">
                  <div className="flex h-10 items-center gap-1.5">
                    {HABIT_COLORS.map((c) => (
                      <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Use colour ${c}`} aria-pressed={color === c} className={cn('h-6 w-6 rounded-full border-2 transition', color === c ? 'scale-110 border-white' : 'border-transparent opacity-70 hover:opacity-100')} style={{ background: c }} />
                    ))}
                  </div>
                </Field>
                <div className="flex items-end gap-2">
                  <Button type="submit" loading={busy} className="h-10">{editingId ? 'Save' : 'Add habit'}</Button>
                  {editingId && <Button type="button" variant="ghost" className="h-10" onClick={() => { resetForm(); setShowForm(false); }}>Cancel</Button>}
                </div>
              </form>
            )}

            {habits.length === 0 ? (
              <EmptyState icon={Flame} title="No habits tracked yet." description="Add one small daily habit. Check in each day, build a streak, and see your weekly progress. Streaks use your profile timezone." action={<Button size="sm" icon={Plus} onClick={() => setShowForm(true)}>Create your first habit</Button>} />
            ) : (
              <div className="mt-4 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
                <div className="grid min-w-0 gap-3 md:grid-cols-2">
                  {habits.map((h) => (
                    <div
                      key={h.id}
                      className={cn('rounded-2xl border p-4 transition', active?.id === h.id ? 'border-[var(--purple)]/55 bg-[var(--purple-soft)]/15' : 'border-[var(--border)] bg-[var(--card-2)]/35 hover:border-[var(--border-strong)]')}
                      onClick={() => setSelectedHabit(h.id)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: h.color }} />
                            <p className="truncate text-[13px] font-semibold">{h.name}</p>
                          </div>
                          {h.description && <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-2)]">{h.description}</p>}
                        </div>
                        <div className="flex shrink-0 gap-0.5">
                          <button type="button" onClick={(e) => { e.stopPropagation(); openEdit(h); }} className="rounded-lg p-1.5 text-[10.5px] text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]">Edit</button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); void remove(h); }} disabled={busy} className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-zinc-400/10 hover:text-zinc-400" aria-label={`Delete ${h.name}`}><Trash2 size={13} /></button>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <Badge tone={h.stats.todayChecked ? 'green' : 'neutral'}>{h.stats.todayChecked ? 'Checked today' : 'Not checked today'}</Badge>
                        <Badge tone="amber"><Flame size={10} /> {h.stats.currentStreak} day streak</Badge>
                        <Badge tone="purple">{h.stats.weeklyDone}/{h.stats.weeklyTarget} this week</Badge>
                      </div>
                      <div className="mt-3"><Progress value={Math.min(100, (h.stats.weeklyDone / h.stats.weeklyTarget) * 100)} color={h.stats.weeklyMet ? '#e4e4e7' : 'var(--purple)'} /></div>
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1" aria-label="Last 7 days">
                          {Array.from({ length: 7 }, (_, i) => {
                            if (!data) return null;
                            const d = new Date(`${data.today}T12:00:00Z`);
                            d.setUTCDate(d.getUTCDate() - (6 - i));
                            const key = d.toISOString().slice(0, 10);
                            const done = h.checkins.includes(key);
                            return <span key={key} title={formatDateKey(key)} className={cn('h-4 w-4 rounded-md border', done ? 'border-transparent' : 'border-[var(--border-strong)] bg-[var(--card)]')} style={done ? { background: h.color } : undefined} />;
                          })}
                        </div>
                        <Button
                          size="sm"
                          variant={h.stats.todayChecked ? 'secondary' : 'primary'}
                          icon={h.stats.todayChecked ? X : Check}
                          disabled={busy}
                          onClick={(e) => { e.stopPropagation(); void toggleToday(h); }}
                        >
                          {h.stats.todayChecked ? 'Undo today' : 'Check in'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {active && data && (
                  <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--bg-2)]/55 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-[13.5px] font-semibold">{active.name}</h3>
                        <p className="mt-0.5 text-[10.5px] text-[var(--muted)]">Last 5 weeks · click any past day to add or remove a check-in</p>
                      </div>
                      <Badge tone="purple">{active.stats.completionRate30}% last 30 days</Badge>
                    </div>
                    <div className="mt-4 grid grid-cols-7 gap-1.5">
                      {last35Days.map((date) => {
                        const done = active.checkins.includes(date);
                        const future = date > data.today;
                        const isToday = date === data.today;
                        return (
                          <button
                            key={date}
                            type="button"
                            disabled={future || busy}
                            onClick={() => void toggleDate(active, date)}
                            title={`${formatDateKey(date)}${done ? ' · checked in' : ''}`}
                            aria-label={`${formatDateKey(date)}${done ? ', checked in' : ', not checked in'}`}
                            aria-pressed={done}
                            className={cn('flex aspect-square items-center justify-center rounded-lg border text-[9.5px] font-medium transition disabled:cursor-not-allowed', done ? 'border-transparent text-white' : 'border-[var(--border)] bg-[var(--card)]/60 text-[var(--muted)] hover:border-[var(--border-strong)]', future && 'opacity-25', isToday && 'ring-2 ring-[var(--violet)] ring-offset-1 ring-offset-[var(--bg-2)]')}
                            style={done ? { background: active.color } : undefined}
                          >
                            {Number(date.slice(8, 10))}
                          </button>
                        );
                      })}
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-2 text-[11.5px]">
                      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)]/50 p-3"><dt className="text-[10.5px] text-[var(--muted)]">Current streak</dt><dd className="mt-1 font-display text-[18px] font-bold">{active.stats.currentStreak} <span className="text-[11px] font-medium text-[var(--muted)]">days</span></dd></div>
                      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)]/50 p-3"><dt className="text-[10.5px] text-[var(--muted)]">Best streak</dt><dd className="mt-1 font-display text-[18px] font-bold">{active.stats.bestStreak} <span className="text-[11px] font-medium text-[var(--muted)]">days</span></dd></div>
                      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)]/50 p-3"><dt className="text-[10.5px] text-[var(--muted)]">Total check-ins</dt><dd className="mt-1 font-display text-[18px] font-bold">{active.stats.totalCheckins}</dd></div>
                      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)]/50 p-3"><dt className="text-[10.5px] text-[var(--muted)]">This week</dt><dd className="mt-1 font-display text-[18px] font-bold">{active.stats.weeklyDone}/{active.stats.weeklyTarget}</dd></div>
                    </dl>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
