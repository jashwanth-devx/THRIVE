import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn, initials, statusTone } from '../lib/format';

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-white text-black border border-white shadow-[0_10px_28px_-14px_rgba(255,255,255,0.45)] hover:bg-zinc-200',
  secondary:
    'bg-[#171717] text-[var(--text)] border border-white/15 hover:border-white/30 hover:bg-[#1f1f1f]',
  ghost: 'bg-transparent text-[var(--text-2)] hover:text-[var(--text)] hover:bg-white/[0.06] border border-transparent',
  danger: 'bg-[#171717] text-white border border-white/35 hover:bg-white hover:text-black',
  success: 'bg-white text-black border border-white hover:bg-zinc-200',
  outline: 'bg-transparent text-[var(--text)] border border-white/25 hover:border-white hover:bg-white/[0.05]',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-9 px-4 text-[12.5px] rounded-full gap-1.5',
  md: 'h-11 px-5 text-sm rounded-full gap-2',
  lg: 'h-12 px-6 text-[15px] rounded-full gap-2',
  icon: 'h-10 w-10 rounded-full justify-center',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: LucideIcon;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon: Icon,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex select-none items-center justify-center font-medium transition-all duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className
      )}
      {...rest}
    >
      {loading ? <Loader2 size={size === 'sm' ? 14 : 16} className="animate-spin" aria-hidden="true" /> : Icon ? <Icon size={size === 'sm' ? 14 : 16} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

export function Card({
  children,
  className,
  hover = false,
  as: Tag = 'div',
}: {
  children: ReactNode;
  className?: string;
  hover?: boolean;
  as?: 'div' | 'section' | 'article' | 'li';
}) {
  return <Tag className={cn('card', hover && 'card-hover', className)}>{children}</Tag>;
}

export function SectionTitle({
  title,
  subtitle,
  action,
  icon: Icon,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-3', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {Icon && (
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--purple-soft)] text-[var(--violet)]">
            <Icon size={16} />
          </span>
        )}
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-semibold text-[var(--text)]">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-2)]">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  icon: Icon,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--violet)]">
            {Icon && <Icon size={13} />}
            {eyebrow}
          </div>
        )}
        <h1 className="font-display text-[30px] font-bold leading-[1.05] tracking-[-0.035em] text-[var(--text)] sm:text-[40px]">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-2)]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Badges, avatars, progress
// ---------------------------------------------------------------------------

type Tone = 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'neutral';

const TONES: Record<Tone, string> = {
  green: 'bg-white/15 text-white border-white/25',
  amber: 'bg-white/[0.07] text-zinc-200 border-white/15',
  red: 'bg-transparent text-zinc-400 border-white/15',
  blue: 'bg-white/[0.06] text-zinc-300 border-white/15',
  purple: 'bg-white/10 text-white border-white/20',
  neutral: 'bg-white/[0.03] text-[var(--text-2)] border-[var(--border)]',
};

export function Badge({
  children,
  tone = 'neutral',
  dot = false,
  className,
}: {
  children: ReactNode;
  tone?: Tone;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5',
        TONES[tone],
        className
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge tone={statusTone(status)} dot className={className}>
      {status}
    </Badge>
  );
}

export function Avatar({
  name,
  color,
  size = 'md',
  className,
}: {
  name: string;
  color?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const sizes = {
    xs: 'h-6 w-6 text-[9px]',
    sm: 'h-8 w-8 text-[11px]',
    md: 'h-10 w-10 text-xs',
    lg: 'h-12 w-12 text-sm',
    xl: 'h-20 w-20 text-xl',
  };
  const bg = color || '#a1a1aa';
  return (
    <span
      className={cn('inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white shadow-inner ring-1 ring-white/15', sizes[size], className)}
      style={{ background: `linear-gradient(145deg, ${bg}, ${bg}bb)` }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function Progress({
  value,
  color = 'var(--purple)',
  className,
  height = 7,
}: {
  value: number;
  color?: string;
  className?: string;
  height?: number;
}) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div className={cn('w-full overflow-hidden rounded-full bg-[var(--border)]', className)} style={{ height }} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <motion.div
        className="h-full rounded-full"
        style={{ background: `linear-gradient(90deg, ${color}, ${color}bb)` }}
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  );
}

export function RankDelta({ change }: { change: number | null | undefined }) {
  if (change === null || change === undefined) {
    return <span className="text-[11px] text-[var(--muted)]">New</span>;
  }
  if (change === 0) return <span className="text-[11px] text-[var(--muted)]">—</span>;
  const up = change > 0;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-[11px] font-semibold tabular', up ? 'text-zinc-300' : 'text-zinc-400')} title={up ? `Up ${change} place${change === 1 ? '' : 's'}` : `Down ${Math.abs(change)} place${Math.abs(change) === 1 ? '' : 's'}`}>
      {up ? '▲' : '▼'} {Math.abs(change)}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------

export function Field({
  label,
  error,
  hint,
  required,
  children,
  className,
}: {
  label?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {label && (
        <span className="field-label">
          {label}
          {required && <span className="ml-0.5 text-[var(--red)]">*</span>}
        </span>
      )}
      {children}
      {error ? (
        <p className="mt-1 text-[11.5px] font-medium text-zinc-400" role="alert">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--muted)]">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn('field-input', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn('field-input', className)} {...rest}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn('field-input min-h-[92px] resize-y', className)} {...rest} />;
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  const lastToggleAt = useRef(0);

  const handleToggle = () => {
    if (disabled) return;
    const now = Date.now();
    // Guard against accidental double activation while the motion is settling.
    if (now - lastToggleAt.current < 280) return;
    lastToggleAt.current = now;
    onChange(!checked);
  };

  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-[var(--text)]">{label}</p>
        {description && <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-2)]">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={handleToggle}
        className={cn(
          'relative mt-0.5 h-7 w-[52px] shrink-0 overflow-hidden rounded-full border transition-colors duration-[250ms] ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'border-white bg-white' : 'border-white/15 bg-[#27272a]'
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute left-0 top-1/2 h-[22px] w-[22px] rounded-full transition-[transform,background-color] duration-[260ms] will-change-transform',
            checked
              ? 'translate-x-[27px] -translate-y-1/2 scale-[1.04] bg-black shadow-[0_2px_8px_rgba(0,0,0,0.35)]'
              : 'translate-x-[3px] -translate-y-1/2 scale-100 bg-[#d4d4d8] shadow-[0_2px_6px_rgba(0,0,0,0.5)]'
          )}
          style={{ transitionTimingFunction: 'cubic-bezier(0.34, 1.32, 0.64, 1)' }}
        />
      </button>
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  children,
  className,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2.5 text-[13px] leading-relaxed text-[var(--text-2)]', className)}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] bg-transparent"
      />
      <span>{children}</span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
  className,
  size = 'md',
}: {
  tabs: { key: T; label: string; count?: number; icon?: LucideIcon }[];
  active: T;
  onChange: (key: T) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const groupId = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <div className={cn('no-scrollbar flex gap-1 overflow-x-auto rounded-full border border-[var(--border)] bg-[var(--card)]/60 p-1.5', className)} role="tablist">
      {tabs.map((tab) => {
        const isActive = tab.key === active;
        const Icon = tab.icon;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.key)}
            className={cn(
              'relative inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium transition-colors',
              size === 'sm' ? 'px-3.5 py-1.5 text-[12px]' : 'px-4 py-2 text-[12.5px]',
              isActive ? 'text-black' : 'text-[var(--text-2)] hover:text-[var(--text)]'
            )}
          >
            {isActive && (
              <motion.span
                layoutId={`tab-bg-${groupId}`}
                className="absolute inset-0 rounded-full bg-gradient-to-r from-white to-white shadow-[0_6px_18px_-8px_rgba(255,255,255,0.8)]"
                transition={{ type: 'spring', stiffness: 450, damping: 34 }}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {Icon && <Icon size={14} />}
              {tab.label}
              {tab.count !== undefined && (
                <span className={cn('rounded-full px-1.5 py-px text-[10px] font-semibold tabular', isActive ? 'bg-black/10 text-black' : 'bg-[var(--card-2)] text-[var(--muted)]')}>
                  {tab.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}


// ---------------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------------

const MODAL_SIZES = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
  full: 'max-w-6xl',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'md',
  hideClose = false,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof MODAL_SIZES;
  hideClose?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-4">
          <motion.div
            className="absolute inset-0 bg-black/65 backdrop-blur-md"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title || 'Dialog'}
            initial={{ opacity: 0, scale: 0.96, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 12 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'liquid-glass relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[32px] sm:rounded-[36px]',
              MODAL_SIZES[size]
            )}
          >
            {(title || !hideClose) && (
              <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border)] px-5 py-4 sm:px-6">
                <div className="min-w-0">
                  {title && <h2 className="font-display text-lg font-semibold text-[var(--text)]">{title}</h2>}
                  {subtitle && <p className="mt-1 text-xs leading-relaxed text-[var(--text-2)]">{subtitle}</p>}
                </div>
                {!hideClose && (
                  <button type="button" onClick={onClose} className="rounded-full p-2 text-[var(--muted)] transition hover:bg-white/5 hover:text-[var(--text)]" aria-label="Close dialog">
                    <X size={18} />
                  </button>
                )}
              </div>
            )}
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
            {footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] bg-black/10 px-5 py-4 sm:px-6">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 'max-w-md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex justify-end">
          <motion.div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            className={cn('liquid-glass relative z-10 my-3 mr-3 flex h-[calc(100%-1.5rem)] w-full flex-col rounded-[32px]', width)}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--text)]">{title}</h2>
                {subtitle && <p className="mt-0.5 text-xs text-[var(--text-2)]">{subtitle}</p>}
              </div>
              <button type="button" onClick={onClose} className="rounded-full p-2 text-[var(--muted)] transition hover:bg-white/5 hover:text-[var(--text)]" aria-label="Close panel">
                <X size={18} />
              </button>
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">{children}</div>
            {footer && <div className="shrink-0 border-t border-[var(--border)] px-5 py-3.5">{footer}</div>}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={loading ? () => undefined : onCancel}
      title={title}
      size="sm"
      hideClose={loading}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        {danger && (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-400/10 text-zinc-400">
            <AlertTriangle size={19} />
          </span>
        )}
        <div className="min-w-0 flex-1 text-sm leading-relaxed text-[var(--text-2)]">
          {message && <div>{message}</div>}
          {children}
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Data display helpers
// ---------------------------------------------------------------------------

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-5 py-10 text-center', className)}>
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--purple-soft)] text-[var(--violet)]">
        <Icon size={21} />
      </span>
      <p className="font-display text-sm font-semibold text-[var(--text)]">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-2)]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} aria-hidden="true" />;
}

export function CardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card p-4">
          <Skeleton className="h-8 w-8 rounded-xl" />
          <Skeleton className="mt-4 h-3 w-24" />
          <Skeleton className="mt-2 h-7 w-32" />
          <Skeleton className="mt-3 h-2.5 w-20" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-[var(--border)] px-4 py-3">
        <Skeleton className="h-4 w-40" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-[var(--border)] px-4 py-3.5 last:border-0">
          <Skeleton className="h-9 w-9 rounded-xl" />
          <div className="flex-1">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="mt-2 h-2.5 w-1/4" />
          </div>
          <Skeleton className="hidden h-3.5 w-20 sm:block" />
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card flex flex-col items-center justify-center px-5 py-10 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-400/10 text-zinc-400">
        <AlertTriangle size={21} />
      </span>
      <p className="font-display text-sm font-semibold text-[var(--text)]">Something went wrong</p>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--text-2)]">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Alert({
  tone = 'info',
  title,
  children,
  icon,
  className,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger' | 'purple';
  title?: string;
  children?: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  const map = {
    info: { bg: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.16)', color: '#d4d4d8' },
    success: { bg: 'rgba(255,255,255,0.08)', border: 'rgba(255,255,255,0.22)', color: '#ffffff' },
    warning: { bg: 'rgba(255,255,255,0.06)', border: 'rgba(255,255,255,0.18)', color: '#d4d4d8' },
    danger: { bg: 'rgba(255,255,255,0.04)', border: 'rgba(255,255,255,0.28)', color: '#ffffff' },
    purple: { bg: 'rgba(255,255,255,0.06)', border: 'rgba(255,255,255,0.18)', color: '#ffffff' },
  }[tone];
  const Icon = icon;
  return (
    <div className={cn('rounded-2xl border p-3.5 text-[12.5px] leading-relaxed', className)} style={{ background: map.bg, borderColor: map.border }}>
      <div className="flex items-start gap-2.5">
        {Icon && (
          <span className="mt-0.5 shrink-0" style={{ color: map.color }}>
            <Icon size={16} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          {title && <p className="font-semibold text-[var(--text)]">{title}</p>}
          {children && <div className={cn(title && 'mt-0.5', 'text-[var(--text-2)]')}>{children}</div>}
        </div>
      </div>
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'purple',
  className,
  onClick,
  title,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: LucideIcon;
  tone?: 'purple' | 'green' | 'amber' | 'red' | 'blue' | 'neutral';
  className?: string;
  onClick?: () => void;
  title?: string;
}) {
  const toneColor: Record<string, string> = {
    purple: 'var(--violet)',
    green: 'var(--green)',
    amber: 'var(--amber)',
    red: 'var(--red)',
    blue: 'var(--blue)',
    neutral: 'var(--text-2)',
  };
  const color = toneColor[tone];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={title}
      className={cn('card card-hover group relative overflow-hidden p-4 text-left', onClick && 'cursor-pointer', className)}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12px] font-medium text-[var(--text-2)]">{label}</p>
        {Icon && (
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition group-hover:scale-105"
            style={{ color, background: `color-mix(in srgb, ${color} 12%, transparent)`, borderColor: `color-mix(in srgb, ${color} 22%, transparent)` }}
          >
            <Icon size={15} />
          </span>
        )}
      </div>
      <p className="tabular mt-3 truncate font-display text-[24px] font-bold leading-none text-[var(--text)] sm:text-[27px]">{value}</p>
      {sub && <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--muted)]">{sub}</p>}
      <span className="pointer-events-none absolute -right-8 -top-10 h-24 w-24 rounded-full opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-25" style={{ background: color }} aria-hidden="true" />
    </Tag>
  );
}

export function Pagination({
  page,
  pages,
  total,
  onPage,
}: {
  page: number;
  pages: number;
  total?: number;
  onPage: (page: number) => void;
}) {
  if (pages <= 1) {
    return total !== undefined ? <p className="text-xs text-[var(--muted)]">{total} record{total === 1 ? '' : 's'}</p> : null;
  }
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-xs text-[var(--muted)]">
        Page {page} of {pages}{total !== undefined ? ` · ${total} records` : ''}
      </p>
      <div className="flex items-center gap-1.5">
        <Button variant="secondary" size="sm" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <ChevronLeft size={14} /> Prev
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Next page">
          Next <ChevronRight size={14} />
        </Button>
      </div>
    </div>
  );
}

export function CopyButton({ text, label = 'Copy', onCopied, variant = 'secondary', size = 'sm', className }: { text: string; label?: string; onCopied?: () => void; variant?: ButtonVariant; size?: ButtonSize; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopied(true);
      onCopied?.();
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard failure: the full URL is visible next to the button so the user can copy it manually
    }
  };
  return (
    <Button variant={variant} size={size} icon={copied ? Check : undefined} onClick={copy} className={className}>
      {copied ? 'Copied' : label}
    </Button>
  );
}


export function Divider({ className }: { className?: string }) {
  return <div className={cn('h-px w-full bg-[var(--border)]', className)} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border border-[var(--border)] bg-[var(--card-2)] px-1.5 py-0.5 font-sans text-[10px] font-medium text-[var(--muted)]">
      {children}
    </kbd>
  );
}

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className={cn('mx-auto w-full max-w-[1480px] px-4 pb-24 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8', className)}
    >
      {children}
    </motion.div>
  );
}
