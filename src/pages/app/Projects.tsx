import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  Briefcase,
  Building2,
  Edit3,
  FolderKanban,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../lib/hooks';
import { api, errorMessage } from '../../lib/api';
import { cn, formatDateKey, formatMoney, formatPreferredMoney } from '../../lib/format';
import { celebrate } from '../../components/CelebrationHost';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  StatCard,
} from '../../components/ui';
import { ProjectFormModal } from '../../components/ProjectFormModal';
import { PROJECT_STATUSES } from '../../shared/validation';
import type { Achievement, Project } from '../../shared/types';

interface ProjectsResponse {
  projects: Project[];
}

type PendingAction = { project: Project; action: 'archive' | 'delete' };

function ProjectMark({ project, size = 'md' }: { project: Project; size?: 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'h-14 w-14 rounded-2xl text-[18px]' : 'h-11 w-11 rounded-xl text-[14px]';
  if (project.logo && /^https?:\/\//i.test(project.logo)) {
    return <img src={project.logo} alt="" className={cn(cls, 'shrink-0 border border-[var(--border)] object-cover')} />;
  }
  return (
    <span className={cn(cls, 'flex shrink-0 items-center justify-center border border-[var(--purple)]/25 bg-[var(--purple-soft)] font-display font-bold text-[var(--violet)]')}>
      {project.name.trim().slice(0, 2).toUpperCase()}
    </span>
  );
}

export { ProjectMark };

export function ProjectsPage() {
  const { user, fx } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'owner' || user?.role === 'admin';
  const { data, loading, error, reload } = useFetch<ProjectsResponse>(isAdmin ? '/api/projects?scope=all&includeArchived=1' : '/api/projects?scope=mine&includeArchived=1');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const projects = data?.projects || [];
  const active = useMemo(() => projects.filter((p) => !p.archivedAt), [projects]);
  const archived = useMemo(() => projects.filter((p) => !!p.archivedAt), [projects]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return active.filter((p) => {
      if (kind && (p.kind || 'Business') !== kind) return false;
      if (status && p.status !== status) return false;
      if (term && !`${p.name} ${p.description || ''} ${p.category || ''} ${p.ownerName || ''}`.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [active, kind, status, q]);

  const totals = useMemo(() => {
    return active.reduce(
      (acc, p) => ({ revenue: acc.revenue + (p.revenue || 0), expenses: acc.expenses + (p.expenses || 0), profit: acc.profit + (p.profit || 0) }),
      { revenue: 0, expenses: 0, profit: 0 }
    );
  }, [active]);

  const base = 'INR';
  const money = (value: number) => formatPreferredMoney(value, user, fx, { compact: true }).text;

  const openCreate = () => { setEditing(null); setModalOpen(true); };
  const openEdit = (project: Project) => { setEditing(project); setModalOpen(true); };

  const ask = (project: Project, action: 'archive' | 'delete') => {
    setDialogError(null);
    setPending({ project, action });
  };

  const runAction = async () => {
    if (!pending) return;
    setDialogBusy(true);
    setDialogError(null);
    try {
      if (pending.action === 'archive') {
        await api(`/api/projects/${pending.project.id}/archive`, { method: 'POST' });
        toast.success('Project archived', `“${pending.project.name}” is archived. Its records and audit trail stay intact.`);
      } else {
        await api(`/api/projects/${pending.project.id}`, { method: 'DELETE' });
        toast.success('Project deleted', `“${pending.project.name}” had no linked records and was removed.`);
      }
      setPending(null);
      reload();
    } catch (err) {
      setDialogError(errorMessage(err));
    } finally {
      setDialogBusy(false);
    }
  };

  const onSaved = (_project: Project, newlyEarned?: Achievement[]) => {
    if (newlyEarned && newlyEarned.length > 0) {
      celebrate();
      toast.success('Achievement unlocked', newlyEarned.map((a) => a.title).join(', '));
    }
    reload();
  };

  const renderCard = (project: Project) => {
    const elevated = project.kind !== 'Project';
    const canManage = project.ownerId === user?.id || isAdmin;
    return (
      <Card key={project.id} hover className="flex flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <ProjectMark project={project} />
            <div className="min-w-0">
              <Link to={`/app/projects/${project.id}`} className="block truncate font-display text-[16px] font-semibold text-[var(--text)] hover:text-[var(--violet)]">{project.name}</Link>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">{elevated ? <Building2 size={11} /> : <FolderKanban size={11} />}{project.kind || 'Business'}</span>
                {project.category && <span>· {project.category}</span>}
                {isAdmin && project.ownerName && <span>· {project.ownerName}</span>}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <StatusBadge status={project.status} />
            {project.archivedAt && <Badge tone="neutral" dot>Archived</Badge>}
          </div>
        </div>

        <p className="mt-3 line-clamp-2 min-h-[2.5rem] text-[12.5px] leading-relaxed text-[var(--text-2)]">
          {project.description || 'No description added yet.'}
        </p>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-[var(--border)] bg-[var(--card-2)]/35 p-3">
          <div>
            <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Revenue</p>
            <p className="tabular mt-1 truncate text-[12.5px] font-semibold text-[var(--text)]">{formatMoney(project.revenue || 0, base, { compact: true })}</p>
          </div>
          <div>
            <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Expenses</p>
            <p className="tabular mt-1 truncate text-[12.5px] font-semibold text-zinc-300">{formatMoney(project.expenses || 0, base, { compact: true })}</p>
          </div>
          <div>
            <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Profit</p>
            <p className={cn('tabular mt-1 truncate text-[12.5px] font-semibold', (project.profit || 0) >= 0 ? 'text-zinc-300' : 'text-zinc-400')}>{formatMoney(project.profit || 0, base, { compact: true })}</p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--muted)]">
          <span>Started {formatDateKey(project.startDate)}</span>
          <span>· {project.taskCount || 0} task{project.taskCount === 1 ? '' : 's'} ({project.openTaskCount || 0} open)</span>
          <span>· {project.txCount || 0} tx</span>
          <span>· {project.isPublic ? 'Public profile' : 'Private'}</span>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3.5">
          <Link to={`/app/projects/${project.id}`}>
            <Button variant="secondary" size="sm" icon={TrendingUp}>Open project</Button>
          </Link>
          {canManage && (
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => openEdit(project)} className="rounded-lg p-2 text-[var(--muted)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--violet)]" title="Edit project" aria-label={`Edit ${project.name}`}><Edit3 size={15} /></button>
              {!project.archivedAt && (
                <button type="button" onClick={() => ask(project, 'archive')} className="rounded-lg p-2 text-[var(--muted)] transition hover:bg-zinc-300/10 hover:text-zinc-300" title="Archive project" aria-label={`Archive ${project.name}`}><Archive size={15} /></button>
              )}
              <button type="button" onClick={() => ask(project, 'delete')} className="rounded-lg p-2 text-[var(--muted)] transition hover:bg-zinc-400/10 hover:text-zinc-400" title="Delete project" aria-label={`Delete ${project.name}`}><Trash2 size={15} /></button>
            </div>
          )}
        </div>
      </Card>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <PageHeader
        eyebrow="Ventures"
        icon={Briefcase}
        title="Businesses & Projects"
        description="Manage every venture in one place. Revenue, expenses and profit here include only Verified records linked to each project; startup cost is informational and never counted as an expense automatically."
        actions={<Button variant="primary" icon={Plus} onClick={openCreate}>Create business or project</Button>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active businesses" value={active.filter((p) => (p.kind || 'Business') === 'Business').length} icon={Building2} tone="blue" sub="Live ventures in your workspace" />
        <StatCard label="Active projects" value={active.filter((p) => p.kind === 'Project').length} icon={FolderKanban} tone="purple" sub="Focused initiatives" />
        <StatCard label="Verified revenue" value={money(totals.revenue)} icon={TrendingUp} tone="green" sub="Across active projects" />
        <StatCard label="Verified profit" value={money(totals.profit)} icon={Wallet} tone="green" sub={`Expenses ${money(totals.expenses)} excluded`} />
      </div>

      <Card className="mt-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects, categories, descriptions..." className="h-10 pl-10 pr-9" aria-label="Search projects" />
          {q && <button type="button" onClick={() => setQ('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]" aria-label="Clear search"><X size={14} /></button>}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Select value={kind} onChange={(e) => setKind(e.target.value)} className="h-10 sm:w-[140px]" aria-label="Filter by type">
            <option value="">All types</option>
            <option value="Business">Businesses</option>
            <option value="Project">Projects</option>
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 sm:w-[140px]" aria-label="Filter by status">
            <option value="">All statuses</option>
            {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </div>
      </Card>

      {error && !data ? (
        <div className="mt-4"><ErrorState message={error} onRetry={reload} /></div>
      ) : loading && !data ? (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-72 rounded-2xl" />)}</div>
      ) : filtered.length === 0 ? (
        <Card className="mt-4">
          <EmptyState
            icon={Briefcase}
            title={active.length === 0 ? 'No businesses or projects yet.' : 'No projects match these filters.'}
            description={active.length === 0 ? 'Create your first business or project, then link income, expenses, tasks and goals to it.' : 'Try another search or clear the filters.'}
            action={active.length === 0 ? <Button icon={Plus} size="sm" onClick={openCreate}>Create business or project</Button> : <Button variant="secondary" size="sm" onClick={() => { setQ(''); setKind(''); setStatus(''); }}>Clear filters</Button>}
          />
        </Card>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filtered.map(renderCard)}</div>
      )}

      {archived.length > 0 && (
        <div className="mt-6">
          <button type="button" onClick={() => setShowArchived((v) => !v)} className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)]/50 px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-2)] transition hover:border-[var(--purple)]/40 hover:text-[var(--text)]">
            <Archive size={14} /> {showArchived ? 'Hide' : 'Show'} archived projects ({archived.length})
          </button>
          {showArchived && (
            <div className="mt-4">
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-2)]/35 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                <ArchiveRestore size={14} className="mt-0.5 shrink-0 text-[var(--muted)]" />
                Archived projects are read-only for new transactions, tasks, activities and goals. Their verified history, audit trail and reports stay available. Archiving is the safe option when a project has linked records.
              </div>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{archived.map(renderCard)}</div>
            </div>
          )}
        </div>
      )}

      <ProjectFormModal open={modalOpen} initial={editing} onClose={() => { setModalOpen(false); setEditing(null); }} onSaved={onSaved} />

      <ConfirmDialog
        open={pending !== null}
        title={pending?.action === 'archive' ? 'Archive this project?' : 'Delete this project?'}
        message={
          pending?.action === 'archive' ? (
            <>“<strong className="text-[var(--text)]">{pending.project.name}</strong>” will be archived. You will not be able to link new transactions, tasks, activities or goals to it. Existing records stay available and keep counting wherever they already count. Archived projects cannot be restored from the interface.</>
          ) : (
            <>Delete “<strong className="text-[var(--text)]">{pending?.project.name}</strong>”? This cannot be undone. If the project has any linked transaction, task, activity or goal, the server refuses deletion and asks you to archive it instead.</>
          )
        }
        confirmLabel={pending?.action === 'archive' ? 'Archive project' : 'Delete permanently'}
        danger={pending?.action === 'delete'}
        loading={dialogBusy}
        onConfirm={() => void runAction()}
        onCancel={() => { if (!dialogBusy) { setPending(null); setDialogError(null); } }}
      >
        {dialogError && <Alert tone="danger" className="mt-3">{dialogError}</Alert>}
      </ConfirmDialog>
    </div>
  );
}
