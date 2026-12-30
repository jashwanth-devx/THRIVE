import { useMemo, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Edit3,
  List,
  ListTodo,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { cn, formatDateKey, formatMinutes, todayKey } from '../lib/format';
import { addDays, daysUntil } from '../lib/format';
import { Badge, Button, Card, EmptyState, Input, Select, StatusBadge } from './ui';
import type { Project, TaskItem } from '../shared/types';

type ViewKey = 'kanban' | 'list' | 'calendar';
const BOARD_COLUMNS = ['To Do', 'In Progress', 'Review', 'Completed'] as const;
const EXTRA_COLUMNS = ['Blocked', 'Cancelled'] as const;

function priorityTone(priority: string): 'red' | 'amber' | 'neutral' | 'purple' {
  if (priority === 'Urgent') return 'red';
  if (priority === 'High') return 'amber';
  if (priority === 'Low') return 'purple';
  return 'neutral';
}

function monthLabel(key: string): string {
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key.slice(0, 7)}-01T12:00:00Z`));
}

export function TaskViews({
  tasks,
  projects,
  completingId,
  onAdd,
  onEdit,
  onDelete,
  onStatusChange,
}: {
  tasks: TaskItem[];
  projects: Project[];
  completingId?: string | null;
  onAdd: () => void;
  onEdit: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
  onStatusChange: (task: TaskItem, status: string) => void | Promise<void>;
}) {
  const today = todayKey();
  const [view, setView] = useState<ViewKey>('kanban');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<'all' | 'open' | 'completed'>('all');
  const [projectId, setProjectId] = useState('');
  const [sort, setSort] = useState<'due' | 'priority' | 'created' | 'title'>('due');
  const [monthCursor, setMonthCursor] = useState(`${today.slice(0, 7)}-01`);
  const [selectedDay, setSelectedDay] = useState(today);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const priorityRank: Record<string, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
    return tasks
      .filter((t) => {
        const closed = ['Completed', 'Cancelled'].includes(t.status);
        if (group === 'open' && closed) return false;
        if (group === 'completed' && !closed) return false;
        if (projectId && t.projectId !== projectId) return false;
        if (term && !`${t.title} ${t.description || ''} ${t.projectName || ''}`.toLowerCase().includes(term)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sort === 'priority') return (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
        if (sort === 'created') return b.createdAt.localeCompare(a.createdAt);
        if (sort === 'title') return a.title.localeCompare(b.title);
        return (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31') || (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9);
      });
  }, [tasks, q, group, projectId, sort]);

  const calendar = useMemo(() => {
    const [y, m] = monthCursor.split('-').map(Number);
    const first = `${y}-${String(m).padStart(2, '0')}-01`;
    const mondayIndex = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
    const start = addDays(first, -mondayIndex);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = Array.from({ length: 42 }, (_, i) => {
      const key = addDays(start, i);
      return { key, inMonth: key >= first && Number(key.slice(8, 10)) <= daysInMonth };
    });
    return { cells, first };
  }, [monthCursor]);

  const tasksByDay = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const t of filtered) {
      if (!t.dueDate) continue;
      const list = map.get(t.dueDate) || [];
      list.push(t);
      map.set(t.dueDate, list);
    }
    return map;
  }, [filtered]);

  const selectedTasks = tasksByDay.get(selectedDay) || [];
  const noDue = filtered.filter((t) => !t.dueDate);

  const shiftMonth = (delta: number) => {
    const [y, m] = monthCursor.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1, 12));
    setMonthCursor(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`);
  };

  const goToday = () => {
    setMonthCursor(`${today.slice(0, 7)}-01`);
    setSelectedDay(today);
  };

  const handleDrop = (event: DragEvent, status: string) => {
    event.preventDefault();
    const id = draggingId || event.dataTransfer.getData('text/plain');
    setDropTarget(null);
    setDraggingId(null);
    const task = tasks.find((t) => t.id === id);
    if (task && task.status !== status) void onStatusChange(task, status);
  };

  const renderTaskCard = (task: TaskItem, compact = false) => {
    const overdue = task.dueDate && task.dueDate < today && !['Completed', 'Cancelled'].includes(task.status);
    const due = daysUntil(task.dueDate);
    return (
      <div
        key={task.id}
        draggable={view === 'kanban'}
        onDragStart={(e) => { setDraggingId(task.id); e.dataTransfer.setData('text/plain', task.id); e.dataTransfer.effectAllowed = 'move'; }}
        onDragEnd={() => { setDraggingId(null); setDropTarget(null); }}
        className={cn(
          'group rounded-xl border border-[var(--border)] bg-[var(--card-2)]/45 p-3.5 transition hover:border-[var(--purple)]/40',
          view === 'kanban' && 'cursor-grab active:cursor-grabbing',
          compact && 'p-3'
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <p className={cn('min-w-0 text-[12.5px] font-semibold leading-snug', task.status === 'Completed' && 'text-[var(--text-2)] line-through')}>{task.title}</p>
          <div className="flex shrink-0 items-center gap-0.5 opacity-100 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
            <button type="button" onClick={() => onEdit(task)} className="rounded-lg p-1.5 text-[var(--muted)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]" aria-label={`Edit task ${task.title}`}><Edit3 size={13} /></button>
            <button type="button" onClick={() => onDelete(task)} className="rounded-lg p-1.5 text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400" aria-label={`Delete task ${task.title}`}><Trash2 size={13} /></button>
          </div>
        </div>
        {task.description && !compact && <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--text-2)]">{task.description}</p>}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <Badge tone={priorityTone(task.priority)} className="!py-0 !text-[9.5px]">{task.priority}</Badge>
          {view !== 'kanban' && <StatusBadge status={task.status} className="!py-0 !text-[9.5px]" />}
          {task.projectName && task.projectId && <Link to={`/app/projects/${task.projectId}`} className="truncate text-[10px] text-[var(--violet)] hover:underline">{task.projectName}</Link>}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[var(--muted)]">
          <span className={cn('inline-flex items-center gap-1', overdue && 'font-medium text-zinc-400')}><Clock size={10} />{task.dueDate ? `${overdue ? 'Overdue · ' : ''}${formatDateKey(task.dueDate)}` : 'No due date'}</span>
          {overdue && due !== null && <span>· {Math.abs(due)}d late</span>}
          {!compact && task.estimatedMinutes > 0 && <span>· Est. {formatMinutes(task.estimatedMinutes)}</span>}
        </div>
        {view === 'kanban' && (
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
            {task.status === 'Completed' ? (
              <button type="button" disabled={completingId === task.id} onClick={() => void onStatusChange(task, 'To Do')} className="text-[10.5px] font-medium text-[var(--violet)] hover:underline disabled:opacity-50">Reopen</button>
            ) : (
              <button type="button" disabled={completingId === task.id} onClick={() => void onStatusChange(task, 'Completed')} className="text-[10.5px] font-medium text-zinc-300 hover:underline disabled:opacity-50">Mark complete</button>
            )}
            <Select
              value={task.status}
              onChange={(e) => void onStatusChange(task, e.target.value)}
              className="h-7 w-[112px] !rounded-lg py-0 pl-2 pr-6 text-[10.5px]"
              aria-label={`Move ${task.title} to another status`}
            >
              {[...BOARD_COLUMNS, ...EXTRA_COLUMNS].map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </div>
        )}
      </div>
    );
  };

  return (
    <Card className="mt-4 overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h2 className="font-display text-[15px] font-semibold">Tasks</h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-2)]">{filtered.length} shown · {tasks.filter((t) => t.status === 'Completed').length} completed. Drag cards in Kanban or use the status menu.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-full border border-[var(--border)] bg-[var(--card-2)]/40 p-1" role="tablist" aria-label="Task view">
            {([['kanban', 'Kanban', Columns3], ['list', 'List', List], ['calendar', 'Calendar', CalendarDays]] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => setView(key)}
                className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition', view === key ? 'bg-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]')}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
          <Button variant="primary" size="sm" icon={Plus} onClick={onAdd}>Add task</Button>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-b border-[var(--border)] p-4 sm:flex-row sm:flex-wrap sm:items-center sm:p-5">
        <div className="relative min-w-0 flex-1 sm:min-w-[190px]">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks" className="h-9 pl-9" aria-label="Search tasks" />
        </div>
        <div className="flex rounded-full border border-[var(--border)] bg-[var(--card-2)]/40 p-1">
          {([['all', 'All'], ['open', 'Open'], ['completed', 'Done']] as const).map(([key, label]) => (
            <button key={key} type="button" onClick={() => setGroup(key)} className={cn('rounded-full px-3 py-1.5 text-[11.5px] font-medium transition', group === key ? 'bg-white text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]')}>{label}</button>
          ))}
        </div>
        <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-9 w-full text-[12px] sm:w-[150px]" aria-label="Filter tasks by project">
          <option value="">All projects</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-9 w-full text-[12px] sm:w-[150px]" aria-label="Sort tasks">
          <option value="due">Sort: due date</option>
          <option value="priority">Sort: priority</option>
          <option value="created">Sort: newest</option>
          <option value="title">Sort: title</option>
        </Select>
      </div>

      {tasks.length === 0 ? (
        <EmptyState icon={ListTodo} title="No tasks yet." description="Add your next concrete action with a due date and priority. Completing tasks builds your streak and XP." action={<Button size="sm" icon={Plus} onClick={onAdd}>Add your first task</Button>} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Search} title="No tasks match these filters." description="Try another search, group, project or sort." action={<Button variant="secondary" size="sm" onClick={() => { setQ(''); setGroup('all'); setProjectId(''); }}>Clear task filters</Button>} />
      ) : view === 'kanban' ? (
        <div className="overflow-x-auto p-4 sm:p-5">
          <div className="grid min-w-[820px] grid-cols-4 gap-3 xl:min-w-0">
            {BOARD_COLUMNS.map((status) => {
              const items = filtered.filter((t) => t.status === status);
              return (
                <section
                  key={status}
                  onDragOver={(e) => { e.preventDefault(); setDropTarget(status); }}
                  onDragLeave={() => setDropTarget((cur) => (cur === status ? null : cur))}
                  onDrop={(e) => handleDrop(e, status)}
                  className={cn('flex min-h-[220px] min-w-0 flex-col rounded-2xl border border-[var(--border)] bg-[var(--bg-2)]/55 p-2.5 transition', dropTarget === status && 'border-[var(--purple)]/70 bg-[var(--purple-soft)]/25')}
                  aria-label={`${status} column`}
                >
                  <header className="mb-2 flex items-center justify-between gap-2 px-1.5 py-1">
                    <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-2)]">{status}</h3>
                    <span className="rounded-full bg-[var(--card-2)] px-2 py-0.5 text-[10px] font-semibold tabular text-[var(--muted)]">{items.length}</span>
                  </header>
                  <div className="flex flex-1 flex-col gap-2">
                    {items.map((t) => renderTaskCard(t))}
                    {items.length === 0 && <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-6 text-center text-[11px] text-[var(--muted)]">Drop a task here</p>}
                  </div>
                </section>
              );
            })}
          </div>
          {filtered.some((t) => [...EXTRA_COLUMNS].includes(t.status as (typeof EXTRA_COLUMNS)[number])) && (
            <div className="mt-4">
              <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Blocked & cancelled</p>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {filtered.filter((t) => t.status === 'Blocked' || t.status === 'Cancelled').map((t) => renderTaskCard(t, true))}
              </div>
            </div>
          )}
        </div>
      ) : view === 'list' ? (
        <ul className="divide-y divide-[var(--border)]">
          {filtered.map((task) => {
            const overdue = task.dueDate && task.dueDate < today && !['Completed', 'Cancelled'].includes(task.status);
            return (
              <li key={task.id} className="flex flex-col gap-2.5 px-4 py-3.5 transition hover:bg-[var(--purple-soft)]/15 sm:flex-row sm:items-start sm:px-5">
                <button
                  type="button"
                  onClick={() => void onStatusChange(task, task.status === 'Completed' ? 'To Do' : 'Completed')}
                  disabled={completingId === task.id}
                  className={cn('mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 transition', task.status === 'Completed' ? 'border-zinc-300 bg-zinc-300 text-white' : 'border-[var(--border-strong)] hover:border-zinc-300')}
                  aria-label={task.status === 'Completed' ? `Reopen ${task.title}` : `Complete ${task.title}`}
                >
                  {task.status === 'Completed' && <span className="mx-auto block h-2 w-2 rounded-full bg-white" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className={cn('text-[13px] font-medium', task.status === 'Completed' && 'text-[var(--text-2)] line-through')}>{task.title}</p>
                    <StatusBadge status={task.status} className="!py-0 !text-[9.5px]" />
                    <Badge tone={priorityTone(task.priority)} className="!py-0 !text-[9.5px]">{task.priority}</Badge>
                  </div>
                  {task.description && <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">{task.description}</p>}
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[var(--muted)]">
                    <span className={cn('inline-flex items-center gap-1', overdue && 'font-medium text-zinc-400')}><Clock size={11} />{task.dueDate ? `${overdue ? 'Overdue · ' : ''}${formatDateKey(task.dueDate)}` : 'No due date'}</span>
                    <span>· Est. {formatMinutes(task.estimatedMinutes)} · Actual {formatMinutes(task.actualMinutes)}</span>
                    {task.projectId && task.projectName && <span>· <Link to={`/app/projects/${task.projectId}`} className="text-[var(--violet)] hover:underline">{task.projectName}</Link></span>}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="secondary" size="sm" icon={Edit3} onClick={() => onEdit(task)}>Edit</Button>
                  <button type="button" onClick={() => onDelete(task)} className="rounded-lg p-2 text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400" aria-label={`Delete ${task.title}`}><Trash2 size={14} /></button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="min-w-0">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-display text-[14px] font-semibold">{monthLabel(monthCursor)}</h3>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => shiftMonth(-1)} aria-label="Previous month"><ChevronLeft size={15} /></Button>
                <Button variant="secondary" size="sm" onClick={goToday}>Today</Button>
                <Button variant="ghost" size="sm" onClick={() => shiftMonth(1)} aria-label="Next month"><ChevronRight size={15} /></Button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-1">{d}</div>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {calendar.cells.map((cell) => {
                const dayTasks = tasksByDay.get(cell.key) || [];
                const isToday = cell.key === today;
                const isSelected = cell.key === selectedDay;
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setSelectedDay(cell.key)}
                    aria-label={`${formatDateKey(cell.key)}${dayTasks.length ? `, ${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'}` : ''}`}
                    aria-pressed={isSelected}
                    className={cn(
                      'flex min-h-[70px] flex-col items-stretch rounded-xl border p-1.5 text-left transition',
                      cell.inMonth ? 'border-[var(--border)] bg-[var(--card-2)]/30' : 'border-transparent opacity-35',
                      isSelected && 'border-[var(--purple)] bg-[var(--purple-soft)]/30',
                      !isSelected && 'hover:border-[var(--border-strong)]'
                    )}
                  >
                    <span className={cn('flex items-center justify-between text-[10.5px] font-medium', isToday ? 'text-[var(--violet)]' : 'text-[var(--text-2)]')}>
                      {Number(cell.key.slice(8, 10))}
                      {isToday && <span className="h-1.5 w-1.5 rounded-full bg-[var(--violet)]" />}
                    </span>
                    <span className="mt-1 space-y-0.5 overflow-hidden">
                      {dayTasks.slice(0, 2).map((t) => (
                        <span key={t.id} className={cn('block truncate rounded px-1 py-0.5 text-[9.5px]', t.status === 'Completed' ? 'bg-zinc-300/10 text-zinc-300 line-through' : t.priority === 'Urgent' || t.priority === 'High' ? 'bg-zinc-300/10 text-zinc-300' : 'bg-[var(--purple-soft)] text-[var(--text-2)]')}>{t.title}</span>
                      ))}
                      {dayTasks.length > 2 && <span className="block px-1 text-[9px] text-[var(--muted)]">+{dayTasks.length - 2} more</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10.5px] text-[var(--muted)]">Click a date to see its tasks. Days are shown in your browser calendar for 2026.</p>
          </div>
          <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--bg-2)]/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-[13px] font-semibold">{formatDateKey(selectedDay, { month: 'long' })}</h3>
              <Badge tone="neutral">{selectedTasks.length} due</Badge>
            </div>
            <div className="mt-3 space-y-2">
              {selectedTasks.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-6 text-center text-[11.5px] text-[var(--muted)]">No tasks due on this date. Select another day.</p>
              ) : selectedTasks.map((t) => renderTaskCard(t, true))}
            </div>
            {noDue.length > 0 && (
              <>
                <p className="mb-2 mt-4 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">No due date · {noDue.length}</p>
                <div className="space-y-2">{noDue.slice(0, 4).map((t) => renderTaskCard(t, true))}</div>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
