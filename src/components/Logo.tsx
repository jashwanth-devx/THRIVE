import { Link } from 'react-router-dom';
import { TrendingUp } from 'lucide-react';
import { cn } from '../lib/format';

export function Logo({
  to = '/',
  collapsed = false,
  compact = false,
  className,
}: {
  to?: string;
  collapsed?: boolean;
  compact?: boolean;
  className?: string;
}) {
  return (
    <Link to={to} className={cn('group inline-flex items-center gap-2.5 focus-visible:outline-none', className)} aria-label="THRIVE home">
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-zinc-100 via-white to-zinc-300 text-black shadow-[0_8px_24px_-8px_rgba(255,255,255,0.8)] ring-1 ring-white/20 transition-transform duration-200 group-hover:scale-[1.04]">
        <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.35),transparent_55%)]" aria-hidden="true" />
        <TrendingUp size={18} strokeWidth={2.4} className="relative" aria-hidden="true" />
      </span>
      {!collapsed && !compact && (
        <span className="flex flex-col leading-none">
          <span className="font-display text-[17px] font-extrabold tracking-[0.2em] text-[var(--text)]">THRIVE</span>
          <span className="mt-1 text-[8.5px] font-medium uppercase tracking-[0.24em] text-[var(--muted)]">Build. Earn. Grow.</span>
        </span>
      )}
    </Link>
  );
}
