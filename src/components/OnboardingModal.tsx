import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Bell, Check, Globe, LayoutDashboard, ShieldCheck, Sparkles, Target, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { Alert, Button, Field, Input, Modal, Select, Textarea, Toggle } from './ui';
import { GOAL_CATEGORIES, timezoneOptions } from '../shared/validation';

const STEPS = ['Welcome', 'Profile', 'Currency & time', 'Notifications', 'First goal'] as const;

export function OnboardingModal() {
  const { user, prefs, refresh } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [socialX, setSocialX] = useState('');
  const [socialLinkedin, setSocialLinkedin] = useState('');
  const [socialWebsite, setSocialWebsite] = useState('');
  const [currency, setCurrency] = useState<'INR' | 'USD'>(user?.displayCurrency === 'USD' ? 'USD' : 'INR');
  const [timezone, setTimezone] = useState(user?.timezone || 'Asia/Kolkata');
  const [prefState, setPrefState] = useState({ proofUpdates: true, deadlines: true, leaderboard: true, achievements: true, community: true });
  const [goalTitle, setGoalTitle] = useState('');
  const [goalCategory, setGoalCategory] = useState<string>(GOAL_CATEGORIES[0]);
  const [goalTarget, setGoalTarget] = useState('1');
  const [goalUnit, setGoalUnit] = useState('verified client');
  const [goalDeadline, setGoalDeadline] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const storageKey = user ? `thrive_onboarding_${user.id}` : '';

  useEffect(() => {
    if (!user || user.onboardingCompleted) {
      setOpen(false);
      return;
    }
    setBio(user.bio || '');
    setAvatarUrl(user.avatarUrl || '');
    setCoverUrl(user.coverUrl || '');
    setSocialX(user.socialLinks?.x || '');
    setSocialLinkedin(user.socialLinks?.linkedin || '');
    setSocialWebsite(user.socialLinks?.website || '');
    setCurrency(user.displayCurrency === 'USD' ? 'USD' : 'INR');
    setTimezone(user.timezone || 'Asia/Kolkata');
    if (prefs) {
      setPrefState({
        proofUpdates: prefs.proofUpdates,
        deadlines: prefs.deadlines,
        leaderboard: prefs.leaderboard,
        achievements: prefs.achievements,
        community: prefs.community,
      });
    }
    let savedStep = 0;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) savedStep = Math.max(0, Math.min(STEPS.length - 1, Number(JSON.parse(raw).step) || 0));
    } catch {
      // ignore bad local storage
    }
    setStep(savedStep);
    setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.onboardingCompleted]);

  useEffect(() => {
    if (!open || !storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ step, at: new Date().toISOString() }));
    } catch {
      // ignore
    }
  }, [open, step, storageKey]);

  if (!user || !open) return null;

  const complete = async (finish: boolean) => {
    setError(null);
    setBusy(true);
    try {
      const profileBody: Record<string, unknown> = {
        displayName: user.displayName,
        username: user.username,
        bio: bio.trim() || undefined,
        avatarColor: user.avatarColor || undefined,
        avatarUrl: avatarUrl.trim() || undefined,
        coverUrl: coverUrl.trim() || undefined,
        socialLinks: {
          x: socialX.trim() || undefined,
          linkedin: socialLinkedin.trim() || undefined,
          website: socialWebsite.trim() || undefined,
        },
        publicProfile: user.publicProfile,
        displayCurrency: finish ? currency : user.displayCurrency,
        timezone: finish ? timezone : user.timezone,
        onboardingCompleted: true,
      };
      await api('/api/auth/profile', { method: 'PATCH', body: profileBody });
      if (finish) {
        await api('/api/auth/notification-preferences', {
          method: 'PATCH',
          body: { ...prefState, emailEnabled: prefs?.emailEnabled ?? false },
        });
        if (goalTitle.trim().length >= 2) {
          await api('/api/goals', {
            method: 'POST',
            body: {
              title: goalTitle.trim(),
              goalType: goalCategory,
              targetValue: goalTarget,
              currentValue: 0,
              unit: goalUnit.trim() || 'units',
              deadline: goalDeadline || undefined,
              visibility: 'private',
              isChallenge: false,
            },
          });
        }
      }
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      await refresh();
      setOpen(false);
      if (finish) {
        toast.success('Workspace ready', 'Your preferences are saved. Add verified proof to start climbing.');
        navigate('/app/overview');
      } else {
        toast.info('Onboarding skipped', 'You can change every preference later in Settings.');
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitGoalStep = (event: FormEvent) => {
    event.preventDefault();
    void complete(true);
  };

  const next = () => {
    if (step === STEPS.length - 1) return;
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  return (
    <Modal
      open={open}
      onClose={() => void complete(false)}
      title="Welcome to THRIVE"
      subtitle={`Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => void complete(false)} disabled={busy}>Skip setup</Button>
          {step > 0 && <Button variant="secondary" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={busy}>Back</Button>}
          {step < STEPS.length - 1 ? (
            <Button variant="primary" icon={ArrowRight} onClick={next} disabled={busy}>Continue</Button>
          ) : (
            <Button variant="primary" icon={Check} loading={busy} onClick={() => void complete(true)}>Finish setup</Button>
          )}
        </>
      }
    >
      <div className="mb-4 flex gap-1.5" aria-hidden="true">
        {STEPS.map((s, i) => <span key={s} className={`h-1 flex-1 rounded-full transition ${i <= step ? 'bg-[var(--purple)]' : 'bg-[var(--border)]'}`} />)}
      </div>
      {error && <Alert tone="danger" className="mb-4">{error}</Alert>}

      {step === 0 && (
        <div className="space-y-4">
          <div className="rounded-[28px] border border-[var(--purple)]/30 bg-[var(--purple-soft)]/25 p-6">
            <Sparkles size={20} className="text-[var(--violet)]" />
            <h3 className="mt-3 font-display text-[22px] font-bold leading-tight">Build. Earn. Grow. Repeat.</h3>
            <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-[var(--text-2)]">
              THRIVE is a proof-based financial workspace and competition. Log real income with private evidence, let an administrator verify it, and watch verified profit, not claims, decide your rank.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { icon: ShieldCheck, title: 'Evidence first', text: 'Every earning needs proof. Nothing is auto-verified.' },
              { icon: Globe, title: 'INR and USD kept separate', text: 'Original amounts never change. Conversions store the rate and date.' },
              { icon: Target, title: 'Goals and habits', text: 'Turn verified results into daily routines and measurable targets.' },
            ].map((f) => (
              <div key={f.title} className="rounded-[24px] border border-[var(--border)] bg-[var(--card-2)]/40 p-4">
                <f.icon size={17} className="text-[var(--violet)]" />
                <p className="mt-2 text-[12.5px] font-semibold">{f.title}</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-2)]">{f.text}</p>
              </div>
            ))}
          </div>
          <p className="text-[11.5px] leading-relaxed text-[var(--muted)]">This takes about two minutes. Your progress is saved, and you can skip any non-essential step.</p>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-[13px] font-semibold"><User size={15} className="text-[var(--violet)]" /> Profile setup <span className="font-normal text-[var(--muted)]">· optional</span></div>
          <Field label="Short bio" hint="Shown on your public profile when public visibility is on."><Textarea value={bio} onChange={(e) => setBio(e.target.value)} className="min-h-[80px]" maxLength={400} placeholder="What are you building?" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Avatar image URL" hint="HTTPS image link. Leave empty to use your initials."><Input value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://..." className="h-11" /></Field>
            <Field label="Cover image URL"><Input value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} placeholder="https://..." className="h-11" /></Field>
            <Field label="X / Twitter handle"><Input value={socialX} onChange={(e) => setSocialX(e.target.value)} placeholder="@yourname" className="h-11" /></Field>
            <Field label="LinkedIn"><Input value={socialLinkedin} onChange={(e) => setSocialLinkedin(e.target.value)} placeholder="linkedin.com/in/..." className="h-11" /></Field>
            <Field label="Website"><Input value={socialWebsite} onChange={(e) => setSocialWebsite(e.target.value)} placeholder="https://your-site.com" className="h-11" /></Field>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-[13px] font-semibold"><Globe size={15} className="text-[var(--violet)]" /> Currency & timezone</div>
          <Field label="Display currency" hint="Summary totals show in this currency. Original transaction amounts never change.">
            <Select value={currency} onChange={(e) => setCurrency(e.target.value as 'INR' | 'USD')} className="h-11">
              <option value="INR">INR ₹ (Indian Rupee)</option>
              <option value="USD">USD $ (US Dollar)</option>
            </Select>
          </Field>
          <Field label="Timezone" hint="Habit streaks, deadlines and your local day use this timezone.">
            <Select value={timezone} onChange={(e) => setTimezone(e.target.value)} className="h-11">
              {timezoneOptions.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </Select>
          </Field>
          <Alert tone="purple" icon={ShieldCheck}>The community reporting currency is controlled by the owner and locks once real transactions exist. INR and USD are never added as the same unit.</Alert>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold"><Bell size={15} className="text-[var(--violet)]" /> Notification preferences</div>
          {[
            ['proofUpdates', 'Proof decisions', 'Approved, rejected, disputed or more evidence requested.'],
            ['deadlines', 'Deadlines', 'Tasks and goals that are due soon or overdue.'],
            ['leaderboard', 'Leaderboard', 'Weekly results and archived ranking updates.'],
            ['achievements', 'Achievements', 'New badges, levels and streaks.'],
            ['community', 'Community', 'Comments, likes and celebrations on your activity.'],
          ].map(([key, label, desc]) => (
            <Toggle
              key={key}
              checked={prefState[key as keyof typeof prefState]}
              onChange={(checked) => setPrefState((p) => ({ ...p, [key]: checked }))}
              label={label}
              description={desc}
            />
          ))}
          <p className="text-[11px] text-[var(--muted)]">In-app notifications always stay in your notification center. Email delivery is not configured in this deployment, so email alerts stay off.</p>
        </div>
      )}

      {step === 4 && (
        <form onSubmit={submitGoalStep} className="space-y-4">
          <div className="flex items-center gap-2 text-[13px] font-semibold"><Target size={15} className="text-[var(--violet)]" /> Set your first goal <span className="font-normal text-[var(--muted)]">· optional</span></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Goal title" hint="Make it measurable."><Input value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} placeholder="Close my first paid project" className="h-11" maxLength={140} /></Field>
            <Field label="Category"><Select value={goalCategory} onChange={(e) => setGoalCategory(e.target.value)} className="h-11">{GOAL_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
            <Field label="Target"><Input value={goalTarget} onChange={(e) => setGoalTarget(e.target.value)} inputMode="decimal" className="h-11" /></Field>
            <Field label="Unit"><Input value={goalUnit} onChange={(e) => setGoalUnit(e.target.value)} placeholder="clients, tasks, INR" className="h-11" maxLength={24} /></Field>
            <Field label="Deadline (optional)"><Input type="date" value={goalDeadline} onChange={(e) => setGoalDeadline(e.target.value)} className="h-11" /></Field>
          </div>
          <div className="rounded-[24px] border border-[var(--border)] bg-[var(--card-2)]/40 p-4">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold"><LayoutDashboard size={15} className="text-[var(--violet)]" /> Quick tour</div>
            <ul className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">
              <li>• <strong className="text-[var(--text)]">Earnings</strong> holds submitted, pending and verified income. New earnings need private proof.</li>
              <li>• <strong className="text-[var(--text)]">Expenses</strong> holds costs, budgets and recurring payments. Expenses never count as revenue.</li>
              <li>• <strong className="text-[var(--text)]">Projects and Goals</strong> hold tasks (Kanban, list, calendar), goals and habit check-ins.</li>
              <li>• <strong className="text-[var(--text)]">Leaderboard</strong> ranks verified performance. Archived periods never change.</li>
              <li>• Press <kbd className="rounded bg-[var(--card)] px-1.5 py-0.5 text-[10px]">Ctrl / ⌘ + K</kbd> to search records and pages.</li>
            </ul>
          </div>
          <p className="text-[11px] text-[var(--muted)]">Select “Finish setup” to save these preferences and open your overview.</p>
        </form>
      )}
    </Modal>
  );
}
