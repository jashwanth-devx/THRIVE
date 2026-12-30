import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { Logo } from '../Logo';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/format';

const NAV = [
  { label: 'How it works', href: '#how-it-works' },
  { label: 'Leaderboard', to: '/leaderboard' },
  { label: 'About', to: '/about' },
];

export function PublicLayout() {
  const { user } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.hash]);

  const isHome = location.pathname === '/';

  return (
    <div className="flex min-h-screen flex-col">
      <header className={cn('no-print sticky top-3 z-40 mx-3 transition-all duration-300 sm:mx-5', scrolled ? 'glass rounded-full border border-[var(--border-strong)] shadow-[0_20px_50px_-28px_rgba(0,0,0,0.9)]' : 'border border-transparent bg-transparent')}>
        <div className="mx-auto flex h-[64px] w-full max-w-7xl items-center justify-between gap-4 px-5 sm:px-7">
          <Logo to="/" />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
            {NAV.map((item) =>
              item.to ? (
                <Link key={item.label} to={item.to} className="rounded-full px-4 py-2 text-[13.5px] font-medium text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]">
                  {item.label}
                </Link>
              ) : (
                <a
                  key={item.label}
                  href={isHome ? item.href : `/${item.href}`}
                  className="rounded-full px-4 py-2 text-[13.5px] font-medium text-[var(--text-2)] transition hover:bg-[var(--purple-soft)] hover:text-[var(--text)]"
                >
                  {item.label}
                </a>
              )
            )}
          </nav>
          <div className="flex items-center gap-2">
            {user ? (
              <Link
                to="/app/overview"
                className="hidden h-10 items-center gap-1.5 rounded-full bg-gradient-to-r from-white to-white px-5 text-[13px] font-semibold text-black shadow-[0_8px_24px_-10px_rgba(255,255,255,0.8)] transition hover:brightness-110 sm:inline-flex"
              >
                Open dashboard <ArrowUpRight size={14} />
              </Link>
            ) : (
              <Link
                to="/login"
                className="hidden h-10 items-center gap-1.5 rounded-full bg-gradient-to-r from-white to-white px-5 text-[13px] font-semibold text-black shadow-[0_8px_24px_-10px_rgba(255,255,255,0.8)] transition hover:brightness-110 sm:inline-flex"
              >
                Member login <ArrowUpRight size={14} />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setMobileOpen((open) => !open)}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)]/60 text-[var(--text)] md:hidden"
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
        {mobileOpen && (
          <div className="glass mt-2 rounded-[28px] border border-[var(--border-strong)] px-4 pb-4 pt-2 md:hidden">
            <nav className="flex flex-col" aria-label="Mobile navigation">
              {NAV.map((item) =>
                item.to ? (
                  <Link key={item.label} to={item.to} className="rounded-full px-4 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--purple-soft)]">
                    {item.label}
                  </Link>
                ) : (
                  <a key={item.label} href={isHome ? item.href : `/${item.href}`} className="rounded-full px-4 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--purple-soft)]">
                    {item.label}
                  </a>
                )
              )}
              <Link to={user ? '/app/overview' : '/login'} className="mt-3 inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-white to-white text-sm font-semibold text-black">
                {user ? 'Open dashboard' : 'Member login'} <ArrowUpRight size={15} />
              </Link>
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="no-print relative mt-auto border-t border-[var(--border)] bg-[var(--bg-2)]/40">
        <div className="mx-auto grid w-full max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr_1fr] lg:px-8">
          <div className="max-w-sm">
            <Logo to="/" />
            <p className="mt-4 text-sm leading-relaxed text-[var(--text-2)]">
              A private community for ambitious people building their future. Track the work. Verify the money. Compete with people who are building alongside you.
            </p>
            <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)]/60 px-3 py-1.5 text-[11px] text-[var(--text-2)]">
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-300" /> Only Verified records count in public totals
            </p>
          </div>
          <div>
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">Platform</p>
            <ul className="space-y-2.5 text-sm text-[var(--text-2)]">
              <li><Link className="transition hover:text-[var(--text)]" to="/leaderboard">Leaderboard</Link></li>
              <li><a className="transition hover:text-[var(--text)]" href={isHome ? '#how-it-works' : '/#how-it-works'}>How it works</a></li>
              <li><Link className="transition hover:text-[var(--text)]" to="/login">Member login</Link></li>
            </ul>
          </div>
          <div>
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">Community</p>
            <ul className="space-y-2.5 text-sm text-[var(--text-2)]">
              <li><Link className="transition hover:text-[var(--text)]" to="/about">About THRIVE</Link></li>
              <li><a className="transition hover:text-[var(--text)]" href={isHome ? '#milestones' : '/#milestones'}>Milestones</a></li>
              <li><a className="transition hover:text-[var(--text)]" href={isHome ? '#members' : '/#members'}>Top members</a></li>
            </ul>
          </div>
          <div>
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">Legal & support</p>
            <ul className="space-y-2.5 text-sm text-[var(--text-2)]">
              <li><Link className="transition hover:text-[var(--text)]" to="/privacy">Privacy</Link></li>
              <li><Link className="transition hover:text-[var(--text)]" to="/terms">Terms</Link></li>
              <li><Link className="transition hover:text-[var(--text)]" to="/contact">Contact</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-[var(--border)]">
          <div className="mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-[11.5px] text-[var(--muted)] sm:flex-row sm:px-6 lg:px-8">
            <p>© {new Date().getFullYear()} THRIVE. Built for people who build.</p>
            <p>Private proof. Public scoreboard. No shortcuts.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
