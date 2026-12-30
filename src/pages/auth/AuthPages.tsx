import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { Logo } from '../../components/Logo';
import { Alert, Badge, Button, Card, Field, Input, Skeleton, Textarea } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ApiError, api, errorFields, errorMessage } from '../../lib/api';
import { useFetch } from '../../lib/hooks';
import { cn, roleLabel } from '../../lib/format';
import { registerSchema } from '../../shared/validation';
import type { AuthResponse } from '../../shared/types';

function AuthShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.02fr_0.98fr]">
      <aside className="relative hidden min-h-screen flex-col justify-between overflow-hidden border-r border-[var(--border)] p-10 lg:flex xl:p-14">
        <div className="dot-grid pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_78%)]" aria-hidden="true" />
        <div className="pointer-events-none absolute -left-24 top-1/3 h-[420px] w-[420px] rounded-full bg-[var(--purple)]/20 blur-[110px]" aria-hidden="true" />
        <div className="relative">
          <Logo to="/" />
        </div>
        <div className="relative max-w-lg">
          <Badge tone="purple" dot className="mb-5">Private entrepreneur community</Badge>
          <h1 className="font-display text-[42px] font-extrabold leading-[1.05] tracking-[-0.035em] xl:text-[50px]">
            Your ambition deserves a <span className="text-gradient">scoreboard.</span>
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-[var(--text-2)]">
            Track the work, verify the money, and compete with people who are building alongside you. Proof comes first. Verified profit is the score.
          </p>
          <div className="mt-8 grid grid-cols-3 gap-2.5">
            {[
              { icon: FileCheck2, label: 'Proof first' },
              { icon: ShieldCheck, label: 'Human review' },
              { icon: Trophy, label: 'Verified ranks' },
            ].map((f) => (
              <div key={f.label} className="glass rounded-2xl border border-[var(--border)] px-3 py-3">
                <f.icon size={16} className="text-[var(--violet)]" />
                <p className="mt-2 text-[11.5px] font-medium text-[var(--text)]">{f.label}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="relative flex items-center gap-2 text-[11.5px] text-[var(--muted)]">
          <Lock size={12} /> Approval-gated access · Private proof storage · Audited admin actions
        </div>
      </aside>

      <div className="relative flex min-h-screen flex-col">
        <div className="flex items-center justify-between gap-3 px-5 py-5 sm:px-8 lg:justify-end">
          <div className="lg:hidden"><Logo to="/" /></div>
          <Link to="/" className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-2)] transition hover:text-[var(--violet)]">
            <ArrowLeft size={14} /> Back to home
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-4 pb-12 pt-2 sm:px-8">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className={cn('w-full', wide ? 'max-w-[500px]' : 'max-w-[420px]')}
          >
            {children}
          </motion.div>
        </div>
      </div>
    </div>
  );
}

function PasswordField({
  value,
  onChange,
  placeholder = 'Enter your password',
  autoComplete = 'current-password',
  error,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  error?: string;
  id: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <Field label="Password" error={error} required>
      <div className="relative">
        <Lock size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
        <Input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          className="h-11 pl-10 pr-11"
          aria-invalid={!!error}
          required
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[var(--muted)] transition hover:text-[var(--text)]"
          aria-label={show ? 'Hide password' : 'Show password'}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

const DEMO_ACCOUNTS = [
  { label: 'Owner', name: 'Aarav Mehta', email: 'owner@thrive.local', password: 'ThriveOwner#2026', tone: 'purple' as const },
  { label: 'Admin', name: 'Riya Kapoor', email: 'riya@thrive.local', password: 'ThriveMember#2026', tone: 'green' as const },
];

export function LoginPage() {
  const { user, login, loading: authLoading } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '/app/overview';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (!authLoading && user) return <Navigate to={from} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const nextErrors: Record<string, string> = {};
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (!password) nextErrors.password = 'Enter your password.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setLoading(true);
    try {
      const signedIn = await login(email.trim(), password);
      toast.success(`Welcome back, ${signedIn.displayName.split(' ')[0]}`, 'You are signed in to your workspace.');
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_SUSPENDED') {
        navigate('/suspended', { replace: true });
        return;
      }
      setError(errorMessage(err));
      setErrors(errorFields(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <div className="mb-7">
        <Badge tone="purple" className="mb-4"><Sparkles size={11} /> Member access</Badge>
        <h1 className="font-display text-[30px] font-bold leading-tight text-[var(--text)]">Welcome back.</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-2)]">Sign in to see your verified results, pending reviews and this week&apos;s standings.</p>
      </div>

      <Card className="p-5 sm:p-6">
        <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
          {error && (
            <Alert tone="danger" icon={AlertCircle}>{error}</Alert>
          )}
          <Field label="Email address" error={errors.email} required>
            <div className="relative">
              <Mail size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <Input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="h-11 pl-10"
                aria-invalid={!!errors.email}
                required
              />
            </div>
          </Field>
          <PasswordField id="login-password" value={password} onChange={setPassword} error={errors.password} />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11.5px] text-[var(--muted)]">Sessions last up to 30 days.</span>
            <Link to="/forgot-password" className="text-[12px] font-medium text-[var(--violet)] hover:underline">Forgot password?</Link>
          </div>
          <Button type="submit" size="lg" loading={loading} icon={LogIn} className="w-full">
            {loading ? 'Signing in...' : 'Sign in'}
          </Button>
        </form>
      </Card>

      <div className="mt-5 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--card)]/40 p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">Development demo accounts</p>
          <Badge tone="amber">Demo</Badge>
        </div>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">Seeded for local testing. Data is sample data, not real money.</p>
        <div className="mt-3 space-y-2">
          {DEMO_ACCOUNTS.map((account) => (
            <div key={account.email} className="flex flex-wrap items-center justify-between gap-2 rounded-full border border-[var(--border)] bg-[var(--card-2)]/45 px-3 py-2.5">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[12px] font-semibold text-[var(--text)]">{account.name} <Badge tone={account.tone} className="!py-0 !text-[9.5px]">{account.label}</Badge></p>
                <p className="mono mt-0.5 truncate text-[10.5px] text-[var(--muted)]">{account.email} · {account.password}</p>
              </div>
              <button
                type="button"
                onClick={() => { setEmail(account.email); setPassword(account.password); setError(null); setErrors({}); toast.info('Demo details filled', 'Select Sign in to continue.'); }}
                className="shrink-0 rounded-lg border border-[var(--border-strong)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text)] transition hover:border-[var(--purple)] hover:text-[var(--violet)]"
              >
                Fill {account.label.toLowerCase()}
              </button>
            </div>
          ))}
        </div>
        <p className="mt-2.5 text-[10.5px] leading-relaxed text-[var(--muted)]">Change these accounts with OWNER_EMAIL, OWNER_PASSWORD, MEMBER_EMAIL and MEMBER_PASSWORD before using real data.</p>
      </div>

      <p className="mt-5 text-center text-[12px] text-[var(--muted)]">
        New here? <Link to="/register" className="font-medium text-[var(--violet)] hover:underline">Create an account</Link>. An administrator must approve it before you can enter the workspace. You can also join with an invitation link.
      </p>
    </AuthShell>
  );
}

// ---------------------------------------------------------------------------
// Accept invitation
// ---------------------------------------------------------------------------

interface InviteInfo {
  valid: boolean;
  status: string;
  email: string;
  role: 'member' | 'admin';
  invitedByName: string;
  expiresAt: string;
}

export function InvitePage() {
  const { token = '' } = useParams();
  const { setSession, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { data, loading, error } = useFetch<InviteInfo>(token ? `/api/auth/invite/${encodeURIComponent(token)}` : null);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [bio, setBio] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const errs: Record<string, string> = {};
    if (displayName.trim().length < 2) errs.displayName = 'Enter your name (2+ characters).';
    if (!/^[a-z0-9_]{3,24}$/.test(username.trim().toLowerCase())) errs.username = 'Use 3–24 lowercase letters, numbers or underscores.';
    if (password.length < 10) errs.password = 'Use at least 10 characters.';
    else if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) errs.password = 'Add at least one letter and one number.';
    if (confirm !== password) errs.confirm = 'Passwords do not match.';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setSubmitting(true);
    try {
      const response = await api<AuthResponse>('/api/auth/accept-invite', {
        method: 'POST',
        body: { token, displayName: displayName.trim(), username: username.trim().toLowerCase(), password, bio: bio.trim() || undefined },
      });
      setSession(response);
      toast.success('Welcome to THRIVE', 'Your account is ready. Complete your profile and add your first project.');
      navigate('/app/overview', { replace: true });
    } catch (err) {
      setFormError(errorMessage(err));
      setErrors(errorFields(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !data) {
    return (
      <AuthShell wide>
        <Skeleton className="h-6 w-32" />
        <Skeleton className="mt-4 h-9 w-64" />
        <div className="card mt-6 space-y-4 p-6">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-11 w-full rounded-full" />)}
        </div>
      </AuthShell>
    );
  }

  if (error || !data || !data.valid) {
    const status = data?.status;
    const message =
      status === 'Expired'
        ? 'This invitation expired. Ask the community owner to create a fresh one-time link.'
        : status === 'Accepted'
          ? 'This invitation was already used. Sign in with the account you created.'
          : status === 'Revoked'
            ? 'This invitation was revoked by an administrator.'
            : error || 'This invitation link is not valid. Check that you copied the full link.';
    return (
      <AuthShell>
        <Card className="p-7 text-center">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-400/10 text-zinc-400"><ShieldAlert size={25} /></span>
          <h1 className="font-display text-2xl font-bold">Invitation unavailable</h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-2)]">{message}</p>
          <div className="mt-6 flex flex-col gap-2">
            <Link to="/login"><Button variant="primary" className="w-full">Go to Member Login</Button></Link>
            <Link to="/"><Button variant="ghost" className="w-full">Back to homepage</Button></Link>
          </div>
        </Card>
      </AuthShell>
    );
  }

  return (
    <AuthShell wide>
      <div className="mb-6">
        <Badge tone="purple" className="mb-4"><UserPlus size={11} /> Invitation accepted</Badge>
        <h1 className="font-display text-[30px] font-bold leading-tight">Create your member account.</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-2)]">
          <span className="font-medium text-[var(--text)]">{data.invitedByName}</span> invited <span className="font-medium text-[var(--text)]">{data.email}</span> as {data.role === 'admin' ? 'an administrator' : 'a member'}.
        </p>
      </div>
      <Card className="p-5 sm:p-6">
        <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
          {formError && <Alert tone="danger" icon={AlertCircle}>{formError}</Alert>}
          {user && (
            <Alert tone="warning" icon={ShieldAlert}>
              You are signed in as {user.displayName}. Accepting this invitation will switch your session to the new account.
            </Alert>
          )}
          <Field label="Display name" error={errors.displayName} required>
            <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="How members will see you" autoComplete="name" maxLength={60} aria-invalid={!!errors.displayName} required />
          </Field>
          <Field label="Username" error={errors.username} hint="Your public profile link will be /m/username" required>
            <Input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))} placeholder="yourname" autoComplete="username" maxLength={24} className="font-mono" aria-invalid={!!errors.username} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Field label="Password" error={errors.password} hint="At least 10 characters with a letter and a number." required>
                <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Create a strong password" autoComplete="new-password" aria-invalid={!!errors.password} required />
              </Field>
            </div>
            <div>
              <Field label="Confirm password" error={errors.confirm} required>
                <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat the password" autoComplete="new-password" aria-invalid={!!errors.confirm} required />
              </Field>
            </div>
          </div>
          <Field label="Short bio" hint="Optional. Appears on your public profile if you keep it public." error={errors.bio}>
            <Textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder="What are you building?" rows={3} maxLength={240} />
          </Field>
          <div className="rounded-full border border-[var(--border)] bg-[var(--card-2)]/45 px-3.5 py-3 text-[11.5px] leading-relaxed text-[var(--text-2)]">
            Expires {new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(data.expiresAt))}. This link works once.
          </div>
          <Button type="submit" size="lg" loading={submitting} className="w-full">
            {submitting ? 'Creating your account...' : 'Create account'} <ArrowRight size={16} />
          </Button>
        </form>
      </Card>
    </AuthShell>
  );
}

// ---------------------------------------------------------------------------
// Forgot password
// ---------------------------------------------------------------------------

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    setLoading(true);
    try {
      const data = await api<{ message: string }>('/api/auth/forgot-password', { method: 'POST', body: { email: email.trim() } });
      setMessage(data.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <Badge tone="purple" className="mb-4"><KeyRound size={11} /> Account recovery</Badge>
      <h1 className="font-display text-[30px] font-bold leading-tight">Reset your password.</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--text-2)]">
        Password reset links are created by a community administrator and sent to you privately. This edition does not send automatic email.
      </p>
      <Card className="mt-6 p-5 sm:p-6">
        {message ? (
          <div className="space-y-4">
            <Alert tone="info" icon={Mail} title="Check with your community owner">{message}</Alert>
            <ol className="space-y-2 text-[13px] leading-relaxed text-[var(--text-2)]">
              <li><span className="font-medium text-[var(--text)]">1.</span> Contact the owner or an administrator.</li>
              <li><span className="font-medium text-[var(--text)]">2.</span> Ask for a one-time password reset link for your account.</li>
              <li><span className="font-medium text-[var(--text)]">3.</span> Open the link, choose a new password, then sign in. The link expires after 60 minutes.</li>
            </ol>
            <Link to="/login"><Button variant="primary" className="w-full">Back to sign in</Button></Link>
          </div>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
            {error && <Alert tone="danger" icon={AlertCircle}>{error}</Alert>}
            <Field label="Email address" required>
              <div className="relative">
                <Mail size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="h-11 pl-10" autoComplete="email" required />
              </div>
            </Field>
            <Button type="submit" size="lg" loading={loading} className="w-full">Request reset instructions</Button>
            <Link to="/login" className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-[var(--text-2)] hover:text-[var(--text)]">
              <ArrowLeft size={13} /> Back to sign in
            </Link>
          </form>
        )}
      </Card>
    </AuthShell>
  );
}

// ---------------------------------------------------------------------------
// Reset password with token
// ---------------------------------------------------------------------------

export function ResetPasswordPage() {
  const { token = '' } = useParams();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (password.length < 10) errs.password = 'Use at least 10 characters.';
    else if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) errs.password = 'Add at least one letter and one number.';
    if (confirm !== password) errs.confirm = 'Passwords do not match.';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    if (token.length < 20) {
      setError('This reset link is not valid. Ask the owner for a new link.');
      return;
    }
    setLoading(true);
    try {
      await api('/api/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(true);
      toast.success('Password updated', 'You can now sign in with your new password.');
    } catch (err) {
      setError(errorMessage(err));
      setErrors(errorFields(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <Badge tone="purple" className="mb-4"><KeyRound size={11} /> One-time reset link</Badge>
      <h1 className="font-display text-[30px] font-bold leading-tight">Choose a new password.</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--text-2)]">For safety, every existing session on your account will be signed out.</p>
      <Card className="mt-6 p-5 sm:p-6">
        {done ? (
          <div className="space-y-4 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-300/10 text-zinc-300"><CheckCircle2 size={26} /></span>
            <div>
              <h2 className="font-display text-lg font-semibold">Password updated</h2>
              <p className="mt-1 text-sm leading-relaxed text-[var(--text-2)]">Sign in with your new password. This reset link cannot be used again.</p>
            </div>
            <Link to="/login"><Button variant="primary" size="lg" className="w-full">Go to Member Login</Button></Link>
          </div>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
            {error && <Alert tone="danger" icon={AlertCircle}>{error}</Alert>}
            <PasswordField id="reset-password" value={password} onChange={setPassword} placeholder="New password (10+ characters)" autoComplete="new-password" error={errors.password} />
            <Field label="Confirm new password" error={errors.confirm} required>
              <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat the new password" autoComplete="new-password" aria-invalid={!!errors.confirm} className="h-11" required />
            </Field>
            <Button type="submit" size="lg" loading={loading} className="w-full">{loading ? 'Updating password...' : 'Update password'}</Button>
            <Link to="/login" className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-[var(--text-2)] hover:text-[var(--text)]">
              <ArrowLeft size={13} /> Back to sign in
            </Link>
          </form>
        )}
      </Card>
    </AuthShell>
  );
}

// ---------------------------------------------------------------------------
// Status pages
// ---------------------------------------------------------------------------

function StatusScreen({
  icon: Icon,
  tone,
  eyebrow,
  title,
  description,
  children,
}: {
  icon: typeof Lock;
  tone: 'purple' | 'red' | 'amber' | 'blue';
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const toneMap = {
    purple: { bg: 'bg-zinc-200/10', text: 'text-zinc-200', border: 'border-zinc-200/25' },
    red: { bg: 'bg-zinc-400/10', text: 'text-zinc-400', border: 'border-zinc-400/25' },
    amber: { bg: 'bg-zinc-300/10', text: 'text-zinc-300', border: 'border-zinc-300/25' },
    blue: { bg: 'bg-zinc-300/10', text: 'text-zinc-300', border: 'border-zinc-300/25' },
  }[tone];
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }} className="w-full max-w-lg">
        <div className="mb-8 flex justify-center"><Logo to="/" /></div>
        <Card className="p-7 text-center sm:p-9">
          <span className={cn('mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border', toneMap.bg, toneMap.text, toneMap.border)}>
            <Icon size={25} />
          </span>
          <p className="mt-5 text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">{eyebrow}</p>
          <h1 className="mt-2 font-display text-[26px] font-bold leading-tight">{title}</h1>
          <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-[var(--text-2)]">{description}</p>
          <div className="mt-7 flex flex-col justify-center gap-2 sm:flex-row">{children}</div>
        </Card>
      </motion.div>
    </div>
  );
}

export function UnauthorizedPage() {
  return (
    <StatusScreen icon={ShieldAlert} tone="red" eyebrow="403 · Unauthorized" title="You do not have access to that page." description="This area needs administrator permissions. If you think this is a mistake, ask the community owner to check your role.">
      <Link to="/app/overview"><Button variant="primary" icon={ArrowLeft}>Back to Overview</Button></Link>
      <Link to="/"><Button variant="secondary">Go to homepage</Button></Link>
    </StatusScreen>
  );
}

export function SuspendedPage() {
  return (
    <StatusScreen icon={Lock} tone="amber" eyebrow="Account suspended" title="This account is suspended." description="Protected actions are disabled. Contact the community owner if you believe this is a mistake. Pending and verified records stay preserved while access is limited.">
      <Link to="/login"><Button variant="primary" icon={LogIn}>Try another account</Button></Link>
      <Link to="/"><Button variant="secondary">Back to homepage</Button></Link>
    </StatusScreen>
  );
}

export function NotFoundPage() {
  const { user } = useAuth();
  return (
    <StatusScreen icon={Users} tone="purple" eyebrow="404 · Not found" title="This page does not exist." description="The link may be old, or the page may have moved. Head back to a place you know.">
      <Link to={user ? '/app/overview' : '/'}><Button variant="primary" icon={ArrowLeft}>{user ? 'Back to Overview' : 'Back to homepage'}</Button></Link>
      {!user && <Link to="/login"><Button variant="secondary">Member Login</Button></Link>}
    </StatusScreen>
  );
}

// ---------------------------------------------------------------------------
// Open registration with administrator approval
// ---------------------------------------------------------------------------

export function RegisterPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [bio, setBio] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pending, setPending] = useState(false);

  if (user) return <Navigate to="/app/overview" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const parsed = registerSchema.safeParse({ displayName: displayName.trim(), username: username.trim().toLowerCase(), email: email.trim(), password, bio: bio.trim() || undefined });
    const nextErrors: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    if (confirm !== password) nextErrors.confirm = 'Passwords do not match.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSubmitting(true);
    try {
      await api('/api/auth/register', {
        method: 'POST',
        body: { displayName: displayName.trim(), username: username.trim().toLowerCase(), email: email.trim(), password, bio: bio.trim() || undefined },
      });
      setPending(true);
      toast.success('Registration submitted', 'An administrator must approve your account before you can sign in.');
    } catch (err) {
      setFormError(errorMessage(err));
      if (err instanceof ApiError) setErrors(errorFields(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (pending) {
    return (
      <AuthShell>
        <Card className="p-7 text-center">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--purple-soft)] text-[var(--violet)]"><CheckCircle2 size={26} /></span>
          <h1 className="font-display text-[24px] font-bold">Waiting for approval.</h1>
          <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-2)]">
            Your account was created. An administrator must review and approve new members before they can open the workspace. This protects the community and its verified records.
          </p>
          <p className="mt-3 text-[12px] leading-relaxed text-[var(--muted)]">
            Email verification and approval emails are not configured in this deployment. You will be able to sign in as soon as an administrator approves your account. If it takes long, contact the community owner.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <Link to="/login"><Button variant="primary" className="w-full">Back to sign in</Button></Link>
            <Link to="/"><Button variant="secondary" className="w-full">Go to homepage</Button></Link>
          </div>
        </Card>
      </AuthShell>
    );
  }

  return (
    <AuthShell wide>
      <div className="mb-6">
        <Badge tone="purple" className="mb-4"><UserPlus size={11} /> Create account</Badge>
        <h1 className="font-display text-[30px] font-bold leading-tight">Join THRIVE.</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-2)]">Register with your email. An administrator approves every new account before it can enter the workspace.</p>
      </div>
      <Card className="p-5 sm:p-6">
        <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
          {formError && <Alert tone="danger" icon={AlertCircle}>{formError}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" error={errors.displayName} required>
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your name" autoComplete="name" className="h-11" aria-invalid={!!errors.displayName} required />
            </Field>
            <Field label="Username" error={errors.username} required hint="3–24 lowercase letters, numbers or underscores.">
              <Input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} placeholder="yourname" autoComplete="username" className="h-11" aria-invalid={!!errors.username} required />
            </Field>
          </div>
          <Field label="Email address" error={errors.email} required>
            <div className="relative">
              <Mail size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" className="h-11 pl-10" aria-invalid={!!errors.email} required />
            </div>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <PasswordField id="register-password" value={password} onChange={setPassword} placeholder="At least 10 characters" autoComplete="new-password" error={errors.password} />
            <Field label="Confirm password" error={errors.confirm} required>
              <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat password" autoComplete="new-password" className="h-11" aria-invalid={!!errors.confirm} required />
            </Field>
          </div>
          <Field label="Short bio (optional)" error={errors.bio}>
            <Input value={bio} onChange={(e) => setBio(e.target.value)} placeholder="What are you building?" className="h-11" maxLength={240} />
          </Field>
          <p className="text-[11px] leading-relaxed text-[var(--muted)]">Email verification mail is not sent because no email provider is configured. Administrator approval is required before dashboard access. By registering you agree to the <Link to="/terms" className="text-[var(--violet)] hover:underline">terms</Link> and <Link to="/privacy" className="text-[var(--violet)] hover:underline">privacy policy</Link>.</p>
          <Button type="submit" size="lg" loading={submitting} icon={UserPlus} className="w-full">
            {submitting ? 'Creating account...' : 'Create account'}
          </Button>
        </form>
      </Card>
      <p className="mt-5 text-center text-[12px] text-[var(--muted)]">
        Already a member? <Link to="/login" className="font-medium text-[var(--violet)] hover:underline">Sign in</Link>. Have an invitation link? Open it to join directly.
      </p>
    </AuthShell>
  );
}
