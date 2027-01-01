import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowDown, ArrowUp, Check, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLife, type Row } from '../context/LifeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { Modal } from '../components/ui';
import { annualProgress, reflectionPrompt } from '../shared/growth';
import { localDay, moneyRows, moneyText } from './types';
import { Progress } from './Visuals';
import { playUiSound } from './sound';

const input = 'field-input';

export function GrowthOnboarding() {
  const { user } = useAuth(), { data } = useLife();
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => { setDismissed(false); }, [user?.id]);
  if (!user || !data || data.profileDetails?.onboarding_complete || dismissed) return null;
  return (
    <Modal open onClose={() => setDismissed(true)} title="Welcome to Thrive" subtitle="Set up your private workspace at your own pace.">
      <ProfileEditor onboarding onDone={() => setDismissed(true)} />
    </Modal>
  );
}

function GamingHonestyBanner({ hours }: { hours: number }) {
  const high = hours > 10;
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={high ? 'lock-in' : 'good'}
        initial={{ opacity: 0, y: 8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className={high ? 'gaming-callout alert' : 'gaming-callout calm'}
        role="status"
      >
        {high ? (
          <>
            <p className="gaming-callout-title">Bro, you spent more than 10 hours gaming? LOCK THE FUCK IN.</p>
            <p className="gaming-callout-sub">Your time is valuable. Decide what deserves your attention and start taking control of it.</p>
          </>
        ) : (
          <>
            <p className="gaming-callout-title">Solid discipline.</p>
            <p className="gaming-callout-sub">Keeping gaming balanced gives you more room for the habits and goals that matter most to you.</p>
          </>
        )}
      </motion.div>
    </AnimatePresence>
  );
}

function ProfileEditor({ onboarding = false, onDone }: { onboarding?: boolean; onDone?: () => void }) {
  const { data, save } = useLife(), { user, refresh } = useAuth(), toast = useToast();
  const d = data?.profileDetails?.details || {};
  const existing2027 = (data?.annualGoals || []).find(g => String(g.start_date).startsWith('2027'));
  const [step, setStep] = useState(Math.min(2, Math.max(0, Number(d.onboardingStep) || 0)));
  const [busy, setBusy] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() => ({
    displayName: user?.displayName || '',
    avatarUrl: user?.avatarUrl || '',
    age: String(d.age || ''),
    height: String(d.height || ''),
    weight: String(d.weight || ''),
    goals: d.goals || '',
    scrolling: d.scrolling || '',
    phoneTime: d.phoneTime || '',
    distraction: d.distraction || '',
    bodyGoal: d.bodyGoal || '',
    earningGoal2027: d.earningGoal2027 ? String(d.earningGoal2027) : existing2027 ? String(existing2027.target) : '',
    earningCurrency2027: d.earningCurrency2027 || existing2027?.currency || 'INR',
    gamingHours30d: d.gamingHours30d !== undefined && d.gamingHours30d !== null ? String(d.gamingHours30d) : '',
  }));
  const [caution, setCaution] = useState(!!d.medicalCaution);
  const set = (k: string, v: string) => setValues(x => ({ ...x, [k]: v }));
  const field = (k: string, label: string, type = 'text', placeholder = '') => (
    <label>
      {label}
      <input
        className={input}
        type={type}
        value={values[k]}
        placeholder={placeholder}
        min={k === 'age' ? 13 : k === 'height' ? 50 : k === 'weight' ? 20 : k === 'earningGoal2027' ? 1 : k === 'gamingHours30d' ? 0 : undefined}
        max={k === 'age' ? 120 : k === 'height' ? 260 : k === 'weight' ? 500 : k === 'gamingHours30d' ? 744 : undefined}
        step={type === 'number' ? 'any' : undefined}
        onChange={e => set(k, e.target.value)}
      />
    </label>
  );

  const parsedGaming = values.gamingHours30d !== '' && Number.isFinite(Number(values.gamingHours30d))
    ? Number(values.gamingHours30d)
    : null;

  async function persist(complete = false) {
    setBusy(true);
    try {
      const earningNum = values.earningGoal2027 ? Number(values.earningGoal2027) : null;
      const earningCur = (values.earningCurrency2027 === 'USD' ? 'USD' : 'INR') as 'INR' | 'USD';
      const gamingNum = values.gamingHours30d !== '' && Number.isFinite(Number(values.gamingHours30d))
        ? Number(values.gamingHours30d)
        : null;

      const details: Record<string, unknown> = {
        medicalCaution: caution,
        earningGoal2027: earningNum && earningNum > 0 ? earningNum : null,
        earningCurrency2027: earningCur,
        gamingHours30d: gamingNum !== null && gamingNum >= 0 && gamingNum <= 744 ? gamingNum : null,
        ...(onboarding ? { onboardingStep: complete ? 2 : Math.min(2, step + 1) } : {}),
      };
      for (const k of ['age', 'height', 'weight']) details[k] = values[k] ? Number(values[k]) : null;
      for (const k of ['goals', 'scrolling', 'phoneTime', 'distraction', 'bodyGoal']) details[k] = values[k];

      await save(async () => {
        await api('/api/life/profile-details', {
          method: 'PUT',
          body: {
            ...(values.displayName.trim() ? { displayName: values.displayName.trim() } : {}),
            avatarUrl: values.avatarUrl.trim(),
            details,
            ...(complete ? { onboardingComplete: true } : {}),
          },
        });
        if (earningNum && earningNum > 0) {
          const payload = {
            target: earningNum,
            currency: earningCur,
            start_date: '2027-01-01',
            deadline: '2027-12-31',
          };
          if (existing2027) {
            await api('/api/life/annual-goals/' + existing2027.id, { method: 'PATCH', body: payload });
          } else {
            await api('/api/life/annual-goals', { method: 'POST', body: payload });
          }
        }
      });
      await refresh();
      playUiSound('tap');
      if (onboarding && step < 2) setStep(step + 1);
      else if (complete) onDone?.();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="life-form profile-editor">
      {onboarding && <p className="life-eyebrow">Step {step + 1} of 3</p>}

      {(!onboarding || step === 0) && (
        <>
          <h3>Your profile</h3>
          {field('displayName', 'Display name')}
          {field('avatarUrl', 'Profile picture HTTPS URL (optional)')}
          {field('age', 'Age (optional)', 'number')}
          {field('goals', 'Personal goals', 'text', 'What would you like to work toward?')}
          <div className="earning-question-card">
            <h3>How much are you planning to earn in 2027?</h3>
            <p className="life-muted">Connected privately to your 2027 annual earnings goal. Only recorded income counts—never savings, transfers, or expenses.</p>
            <div className="life-form-grid">
              {field('earningGoal2027', '2027 annual earning target', 'number', 'e.g. 1200000')}
              <label>
                Preferred currency
                <select className={input} value={values.earningCurrency2027} onChange={e => set('earningCurrency2027', e.target.value)}>
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </label>
            </div>
          </div>
        </>
      )}

      {(!onboarding || step === 1) && (
        <>
          <h3>Lifestyle & screen-time check</h3>
          <div className="gaming-question-card">
            {field('gamingHours30d', 'Be honest. How many hours have you spent playing games in the past 30 days?', 'number', 'e.g. 12')}
            <p className="life-small">Self-reported estimate only—Thrive never monitors your device screen time or shares this publicly.</p>
            {parsedGaming !== null && parsedGaming >= 0 && <GamingHonestyBanner hours={parsedGaming} />}
          </div>
          {field('scrolling', 'Approximate daily scrolling', 'text', 'e.g. 1–2 hours')}
          {field('phoneTime', 'How often do you lose track of phone time?')}
          {field('distraction', 'What usually distracts you?')}
          <p className="life-muted">Try a short phone-free interval, then choose a walk, a workout, or another activity you enjoy.</p>
        </>
      )}

      {(!onboarding || step === 2) && (
        <>
          <h3>Body preferences</h3>
          <BodyGoalPicker value={values.bodyGoal} onChange={v => set('bodyGoal', v)} />
          {field('height', 'Height (cm, optional)', 'number')}
          {field('weight', 'Current weight (kg, optional)', 'number')}
          <label className="life-check">
            <input type="checkbox" checked={caution} onChange={e => setCaution(e.target.checked)} />
            Prefer non-prescriptive guidance for health or personal reasons
          </label>
        </>
      )}

      <div className="life-actions">
        {onboarding && step > 0 && (
          <button type="button" className="life-button secondary" onClick={() => setStep(step - 1)}>Back</button>
        )}
        <button type="button" className="life-button" disabled={busy} onClick={() => void persist(!onboarding || step === 2)}>
          {onboarding ? (step === 2 ? 'Finish setup' : 'Save and continue') : 'Save profile'}
        </button>
        {onboarding && (
          <button type="button" className="life-button secondary" disabled={busy} onClick={() => void persist(step === 2)}>
            Skip step
          </button>
        )}
      </div>
      <p className="life-muted"><Lock size={13} /> Personal measurements, earning targets, and onboarding answers stay private.</p>
    </div>
  );
}

const bodyGoals = [
  'Lean / athletic',
  'Muscular',
  'Bodybuilding / muscular development',
  'Strength and performance',
  'General fitness',
  'Healthy weight management',
] as const;

function BodyGoalArt({ index }: { index: number }) {
  // Six visually distinct monochrome manga-inspired illustrations with subtle motion
  switch (index) {
    case 0: // Lean / athletic — streamlined sprinter silhouette with wind lines
      return (
        <svg viewBox="0 0 72 86" className="body-goal-svg goal-lean" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <g className="goal-motion-lean">
            <circle cx="42" cy="14" r="6" fill="currentColor" fillOpacity="0.16" />
            <path d="M38 22l-6 18 14 10-8 24M32 40l-14 6 6 12M40 24l14 8-4 8M31 44l-14 26" />
            <path d="M8 26h14M6 34h18M12 42h10" strokeOpacity="0.45" strokeWidth="1.2" className="speed-line" />
          </g>
        </svg>
      );
    case 1: // Muscular — broad-shouldered athletic torso
      return (
        <svg viewBox="0 0 72 86" className="body-goal-svg goal-muscular" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
          <g className="goal-motion-breathe">
            <circle cx="36" cy="13" r="6.5" fill="currentColor" fillOpacity="0.18" />
            <path d="M18 27Q25 21 36 22Q47 21 54 27L59 43L52 46L47 34L44 50L48 79L41 79L36 58L31 79L24 79L28 50L25 34L20 46L13 43Z" fill="currentColor" fillOpacity="0.1" />
            <path d="M26 33q10 5 20 0M29 41h14M36 29v19" strokeOpacity="0.6" strokeWidth="1.2" />
          </g>
        </svg>
      );
    case 2: // Bodybuilding / muscular development — double-bicep heroic pose
      return (
        <svg viewBox="0 0 72 86" className="body-goal-svg goal-bodybuilding" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
          <g className="goal-motion-breathe">
            <circle cx="36" cy="15" r="6.5" fill="currentColor" fillOpacity="0.2" />
            <path d="M23 26L14 23L9 10L16 9L20 18L26 21L36 23L46 21L52 18L56 9L63 10L58 23L49 26L46 47L51 79L42 79L36 56L30 79L21 79L26 47Z" fill="currentColor" fillOpacity="0.14" />
            <path d="M27 33q9 6 18 0M36 26v22M29 41q7 3 14 0" strokeOpacity="0.65" strokeWidth="1.2" />
          </g>
        </svg>
      );
    case 3: // Strength and performance — barbell power stance
      return (
        <svg viewBox="0 0 72 86" className="body-goal-svg goal-strength" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <g className="goal-motion-lift">
            <line x1="6" y1="22" x2="66" y2="22" strokeWidth="2.4" />
            <rect x="8" y="13" width="6" height="18" rx="1.5" fill="currentColor" fillOpacity="0.3" />
            <rect x="58" y="13" width="6" height="18" rx="1.5" fill="currentColor" fillOpacity="0.3" />
            <circle cx="36" cy="30" r="6" fill="currentColor" fillOpacity="0.16" />
            <path d="M25 38l-4-16M47 38l4-16M25 38h22l-3 18 6 22h-7l-7-17-7 17h-7l6-22Z" fill="currentColor" fillOpacity="0.1" />
          </g>
        </svg>
      );
    case 4: // General fitness — balanced active stance with energy halo
      return (
        <svg viewBox="0 0 72 86" className="body-goal-svg goal-fitness" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="36" cy="43" r="29" strokeOpacity="0.22" strokeDasharray="5 5" className="goal-orbit-spin" />
          <circle cx="36" cy="17" r="6" fill="currentColor" fillOpacity="0.18" />
          <path d="M18 33l18-6 18 6M36 27v24M36 51l-12 24M36 51l12 24" strokeWidth="2.2" />
          <circle cx="36" cy="43" r="19" strokeOpacity="0.16" />
        </svg>
      );
    default: // Healthy weight management — calm wellness silhouette with breathing rings
      return (
        <svg viewBox="0 0 72 86" className="body-goal-svg goal-wellness" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="36" cy="46" r="26" strokeOpacity="0.22" className="goal-pulse-ring" />
          <circle cx="36" cy="46" r="18" strokeOpacity="0.34" className="goal-pulse-ring" />
          <circle cx="36" cy="24" r="6" fill="currentColor" fillOpacity="0.16" />
          <path d="M36 33c-8 7-10 15-8 23h16c2-8 0-16-8-23Z" fill="currentColor" fillOpacity="0.12" />
          <path d="M22 61q14 7 28 0" strokeOpacity="0.7" />
        </svg>
      );
  }
}

function BodyGoalPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="body-options">
      {bodyGoals.map((g, i) => {
        const selected = value === g;
        return (
          <motion.button
            type="button"
            key={g}
            aria-pressed={selected}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className={selected ? 'selected' : ''}
            onClick={() => {
              onChange(g);
              playUiSound('tap');
            }}
          >
            <BodyGoalArt index={i} />
            <span>{g}</span>
            {selected && <Check size={15} className="body-check" />}
          </motion.button>
        );
      })}
    </div>
  );
}

export function ProfilePage() {
  const { data, save } = useLife(), toast = useToast();
  const [codes, setCodes] = useState<string[]>([]);
  const [avatar, setAvatar] = useState(false);
  const [bio, setBio] = useState('');
  const [milestonesText, setMilestonesText] = useState('');

  useEffect(() => {
    setCodes(
      (data?.badges || [])
        .filter(b => b.showcase_position !== null)
        .sort((a, b) => a.showcase_position - b.showcase_position)
        .map(b => b.code),
    );
    setAvatar(!!data?.profileDetails?.show_avatar);
    const d = data?.profileDetails?.details || {};
    setBio(typeof d.publicBio === 'string' ? d.publicBio : '');
    setMilestonesText(Array.isArray(d.publicMilestones) ? d.publicMilestones.join('\n') : '');
  }, [data]);

  function move(i: number, delta: number) {
    setCodes(old => {
      const next = [...old];
      [next[i], next[i + delta]] = [next[i + delta], next[i]];
      return next;
    });
  }

  async function saveShowcase() {
    try {
      const milestones = milestonesText
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 6);
      await save(async () => {
        await api('/api/life/showcase', { method: 'PUT', body: { codes } });
        await api('/api/life/profile-details', {
          method: 'PUT',
          body: {
            showAvatar: avatar,
            details: { publicBio: bio.trim().slice(0, 280), publicMilestones: milestones },
          },
        });
      });
      playUiSound('tap');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <>
      <section className="life-panel">
        <h2>Private profile</h2>
        <ProfileEditor />
      </section>
      <section className="life-panel">
        <h2>Public profile & achievement showcase</h2>
        <p className="life-muted">Only what you explicitly enter or select here can appear on your public leaderboard profile. Finances, journal, body data, and onboarding answers are never exposed.</p>
        <div className="life-form">
          <label>
            Public biography (optional)
            <textarea
              className={input}
              rows={2}
              maxLength={280}
              value={bio}
              onChange={e => setBio(e.target.value)}
              placeholder="A short bio visible to other participants when you opt in to the leaderboard…"
            />
          </label>
          <label>
            Public milestones or goals (optional, one per line, max 6)
            <textarea
              className={input}
              rows={3}
              value={milestonesText}
              onChange={e => setMilestonesText(e.target.value)}
              placeholder={'Run a 10K\nStay consistent for 90 days'}
            />
          </label>
        </div>
        <h3>Earned achievements</h3>
        <p className="life-muted">Choose up to six eligible earned badges. Financial badges remain private.</p>
        {(data?.badges || []).map(b => (
          <label className="life-check" key={b.code}>
            <input
              type="checkbox"
              disabled={!b.showcase_allowed || (!codes.includes(b.code) && codes.length >= 6)}
              checked={codes.includes(b.code)}
              onChange={e => setCodes(c => (e.target.checked ? [...c, b.code] : c.filter(x => x !== b.code)))}
            />
            {b.title}
            {!b.showcase_allowed ? ' · private' : ''}
          </label>
        ))}
        {!data?.badges?.length && <p className="life-muted">Earned achievements will appear here.</p>}
        <h3>Showcase order</h3>
        {codes.map((c, i) => (
          <div className="life-list-row" key={c}>
            <span>{data?.badges.find(b => b.code === c)?.title}</span>
            <div className="life-actions">
              <button className="life-icon" disabled={!i} aria-label="Move up" onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
              <button className="life-icon" disabled={i === codes.length - 1} aria-label="Move down" onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
            </div>
          </div>
        ))}
        <label className="life-check">
          <input type="checkbox" checked={avatar} onChange={e => setAvatar(e.target.checked)} />
          Show my profile picture on the leaderboard
        </label>
        <button className="life-button" onClick={() => void saveShowcase()}>Save showcase</button>
      </section>
    </>
  );
}

export function JournalPage() {
  const { data, save } = useLife(), toast = useToast(), day = data?.today || localDay();
  const [editing, setEditing] = useState<Row | null>(null);
  const [reflection, setReflection] = useState('');
  const [notes, setNotes] = useState('');
  const [entryDay, setEntryDay] = useState(day);
  const [busy, setBusy] = useState(false);

  function edit(r: Row | null) {
    setEditing(r);
    setReflection(r?.reflection || '');
    setNotes(r?.notes || '');
    setEntryDay(r?.day || day);
  }

  async function persist(e: React.FormEvent) {
    e.preventDefault();
    if (!reflection.trim() && !notes.trim()) return;
    setBusy(true);
    try {
      await save(async () => {
        await api('/api/life/journal' + (editing ? '/' + editing.id : ''), {
          method: editing ? 'PATCH' : 'POST',
          body: { day: entryDay, reflection, notes, gratitude: editing?.gratitude || '' },
        });
      });
      playUiSound('journalSave');
      edit(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function archive(r: Row) {
    if (!confirm('Archive this note? Its history will be retained.')) return;
    try {
      await save(async () => {
        await api('/api/life/journal/' + r.id, { method: 'DELETE' });
      });
      if (editing?.id === r.id) edit(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <>
      <section className="life-panel journal-atmosphere">
        <span className="life-eyebrow">Private journal · {entryDay}</span>
        <h2>{editing ? 'Edit entry' : 'Personal reflection'}</h2>
        <p className="life-muted">Completely optional—write whenever you feel like reflecting.</p>
        <p className="reflection-prompt">{reflectionPrompt(entryDay)}</p>
        <form className="life-form" onSubmit={persist}>
          <label>Date<input className={input} type="date" value={entryDay} required onChange={e => setEntryDay(e.target.value)} /></label>
          <label>
            Reflection <span className="life-muted">Optional</span>
            <textarea className={input} rows={4} value={reflection} onChange={e => setReflection(e.target.value)} placeholder="Write a response if you feel like it…" />
          </label>
          <label>
            Personal note
            <textarea className={input} rows={5} value={notes} onChange={e => setNotes(e.target.value)} placeholder="It was like this today..." />
          </label>
          <div className="life-actions">
            <button className="life-button" type="submit" disabled={busy || (!reflection.trim() && !notes.trim())}>Save entry</button>
            {editing && <button type="button" className="life-button secondary" onClick={() => edit(null)}>Cancel edit</button>}
          </div>
        </form>
      </section>
      <section className="life-panel">
        <h2>Private entries</h2>
        {(data?.journal || []).slice().sort((a, b) => b.day.localeCompare(a.day)).map(r => (
          <article className="journal-entry" key={r.id}>
            <div className="life-list-row">
              <strong>{r.day}</strong>
              <div className="life-actions">
                <button className="life-icon" aria-label="Edit entry" onClick={() => edit(r)}><Pencil size={15} /></button>
                <button className="life-icon" aria-label="Archive entry" onClick={() => void archive(r)}><Trash2 size={15} /></button>
              </div>
            </div>
            <p className="journal-text">{[r.reflection, r.notes].filter(Boolean).join('\n\n')}</p>
            {r.gratitude && <details><summary>Historical entry text</summary><p className="journal-text">{r.gratitude}</p></details>}
          </article>
        ))}
        {!data?.journal?.length && <p className="life-muted">Your saved entries will appear here.</p>}
      </section>
    </>
  );
}

export function AnnualGoal() {
  const { data, save } = useLife(), toast = useToast(), today = data?.today || localDay(), year = today.slice(0, 4);
  const [editing, setEditing] = useState<Row | null>(null);
  const [target, setTarget] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [start, setStart] = useState(year + '-01-01');
  const [deadline, setDeadline] = useState(year + '-12-31');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  function edit(g: Row | null) {
    setEditing(g);
    setTarget(g ? String(g.target) : '');
    setCurrency(g?.currency || 'INR');
    setStart(g?.start_date || year + '-01-01');
    setDeadline(g?.deadline || year + '-12-31');
    setOpen(true);
  }

  async function persist(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await save(async () => {
        await api('/api/life/annual-goals' + (editing ? '/' + editing.id : ''), {
          method: editing ? 'PATCH' : 'POST',
          body: { target: Number(target), currency, start_date: start, deadline },
        });
      });
      playUiSound('tap');
      setOpen(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function archive(g: Row) {
    if (!confirm('Archive this earning goal?')) return;
    try {
      await save(async () => {
        await api('/api/life/annual-goals/' + g.id, { method: 'DELETE' });
      });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <section className="life-panel">
      <div className="life-section-head">
        <div>
          <h2>Annual earning goal</h2>
          <p>Calculated from recorded income only. Savings, transfers, and expenses are never counted.</p>
        </div>
        <button className="life-button" onClick={() => edit(null)}><Plus size={15} /> Add goal</button>
      </div>
      {(data?.annualGoals || []).map(g => {
        const income = moneyRows(data!).map(r => ({ kind: String(r.kind), amount: Number(r.amount), currency: String(r.currency), day: String(r.day) }));
        const p = annualProgress({ target: Number(g.target), start_date: g.start_date, deadline: g.deadline, currency: g.currency }, income, today);
        const fmt = (n: number | null) => (n === null ? 'Deadline passed' : moneyText(n, g.currency));
        return (
          <article className="journal-entry" key={g.id}>
            <div className="life-list-row">
              <strong>{moneyText(p.earned, g.currency)} / {moneyText(Number(g.target), g.currency)}</strong>
              <div className="life-actions">
                <button className="life-icon" aria-label="Edit earning goal" onClick={() => edit(g)}><Pencil size={15} /></button>
                <button className="life-icon" aria-label="Archive earning goal" onClick={() => void archive(g)}><Trash2 size={15} /></button>
              </div>
            </div>
            <Progress value={p.percent} />
            <p>{p.percent.toFixed(1)}% · {moneyText(p.remaining, g.currency)} remaining</p>
            <div className="life-list-row"><span>Deadline</span><strong>{g.deadline}</strong></div>
            <div className="life-list-row"><span>Time remaining</span><strong>{p.months.toFixed(1)} months · {p.days} days</strong></div>
            {([['Monthly average', p.monthly], ['Weekly average', p.weekly], ['Daily average', p.daily]] as const).map(([label, n]) => (
              <div className="life-list-row" key={label}><span>{label}</span><strong>{fmt(n)}</strong></div>
            ))}
            <div className="earning-bars" aria-label="Recorded income over time">
              {Array.from({ length: 12 }, (_, i) => {
                const m = g.start_date.slice(0, 4) + '-' + String(i + 1).padStart(2, '0');
                const n = moneyRows(data!).filter(r => r.kind === 'income' && r.currency === g.currency && r.day.startsWith(m) && r.day >= g.start_date && r.day <= g.deadline && r.day <= today).reduce((a, r) => a + Number(r.amount), 0);
                return <span key={m} title={m + ' · ' + moneyText(n, g.currency)} style={{ height: Math.min(100, (n / Number(g.target)) * 100) + '%' }} />;
              })}
            </div>
          </article>
        );
      })}
      {!data?.annualGoals?.length && (
        <p className="life-muted">Set a target here or in your <Link to="/app/profile" className="life-link">profile</Link> to track 2027 earnings from recorded income.</p>
      )}
      {open && (
        <Modal open onClose={() => setOpen(false)} title={editing ? 'Edit earning goal' : 'Annual earning goal'}>
          <form className="life-form" onSubmit={persist}>
            <label>Target amount<input className={input} type="number" min=".01" step=".01" required value={target} onChange={e => setTarget(e.target.value)} /></label>
            <label>Currency<select className={input} value={currency} onChange={e => setCurrency(e.target.value)}><option>INR</option><option>USD</option></select></label>
            <label>Start date<input className={input} type="date" required value={start} onChange={e => setStart(e.target.value)} /></label>
            <label>Deadline<input className={input} type="date" required min={start} value={deadline} onChange={e => setDeadline(e.target.value)} /></label>
            <p className="life-muted">Already earned is taken from your income entries. <Link to="/app/money" className="life-link">Record income</Link></p>
            <button className="life-button" disabled={busy}>Save goal</button>
          </form>
        </Modal>
      )}
    </section>
  );
}

export function RestorePanel() {
  const { data, save } = useLife(), toast = useToast(), today = data?.today || localDay();
  const [day, setDay] = useState(''), [habit, setHabit] = useState(''), [busy, setBusy] = useState(false);
  const used = (data?.restores || []).filter(r => String(r.allowance_month).slice(0, 7) === today.slice(0, 7)).length;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await save(async () => {
        await api('/api/life/restores', { body: { day, tracker: 'habit', trackerId: habit } });
      });
      playUiSound('streak');
      setDay('');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="life-panel">
      <h2>Streak restores</h2>
      <p>{Math.max(0, 3 - used)} of 3 restores remaining this month.</p>
      <p className="life-muted">Restores preserve a daily habit streak without recording a completed activity or awarding XP.</p>
      <form className="life-form" onSubmit={submit}>
        <label>
          Daily habit
          <select className={input} required value={habit} onChange={e => setHabit(e.target.value)}>
            <option value="">Choose a daily habit</option>
            {(data?.habits || []).filter(h => h.target_period === 'daily').map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        </label>
        <label>Missed day<input className={input} type="date" min={today.slice(0, 7) + '-01'} max={today} required value={day} onChange={e => setDay(e.target.value)} /></label>
        <button className="life-button" disabled={busy || used >= 3}>Restore day</button>
      </form>
      {(data?.restores || []).filter(r => r.tracker === 'habit').map(r => (
        <div className="life-list-row" key={r.id}><span>{String(r.day).slice(0, 10)} · {r.tracker}</span><strong>Restored</strong></div>
      ))}
    </section>
  );
}

const foods = [
  ['Idli', '2 medium', 120, 4], ['Dosa', '1 medium', 170, 4], ['Cooked rice', '1 cup', 205, 4],
  ['Sambar', '1 cup', 140, 7], ['Rasam', '1 cup', 50, 2], ['Curd', '1 cup', 150, 8],
  ['Eggs', '2 cooked', 145, 13], ['Milk', '250 ml', 150, 8], ['Dal', '1 cup cooked', 200, 14],
  ['Chickpeas', '1 cup cooked', 270, 15], ['Peanuts', '30 g', 170, 7], ['Paneer', '100 g', 265, 18],
  ['Chicken', '100 g cooked', 165, 31], ['Fish', '100 g cooked', 140, 23], ['Vegetables', '1 cup cooked', 80, 3],
  ['Fruit', '1 medium', 90, 1], ['Oats', '40 g dry', 150, 5],
] as const;

export function BodyPlanner() {
  const { data, save } = useLife(), toast = useToast(), d = data?.profileDetails?.details || {};
  const [food, setFood] = useState(''), [customFood, setCustomFood] = useState('');
  const [servings, setServings] = useState('1'), [cal, setCal] = useState(''), [protein, setProtein] = useState('');
  const today = data?.today || localDay();
  const cautious = !!d.medicalCaution || (Number(d.age || 0) < 18 && !!d.age);
  const selected = foods.find(f => f[0] === food);

  function select(v: string) {
    setFood(v);
    const f = foods.find(x => x[0] === v);
    if (f) {
      setCal(String(f[2]));
      setProtein(String(f[3]));
    }
  }

  async function log(e: React.FormEvent) {
    e.preventDefault();
    try {
      await save(async () => {
        await api('/api/life/meals', {
          body: { day: today, food: food === 'custom' ? customFood : food, servings: Number(servings), calories: Number(cal), protein: Number(protein) },
        });
      });
      playUiSound('tap');
      setFood('');
      setCustomFood('');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const meals = (data?.meals || []).filter(m => m.day === today);

  return (
    <>
      <section className="life-panel">
        <h2>Body goals</h2>
        <p className="life-muted">Goal horizon · December 31, 2027. Choose a goal and update your private preferences in your profile.</p>
        <BodyGoalPicker
          value={d.bodyGoal || ''}
          onChange={v => {
            void save(async () => {
              await api('/api/life/profile-details', { method: 'PUT', body: { details: { bodyGoal: v } } });
            }).catch(e => toast.error(errorMessage(e)));
          }}
        />
        <Link className="life-link" to="/app/profile">Edit body preferences</Link>
      </section>
      <section className="life-panel">
        <h2>South Indian meal ideas</h2>
        <p>{cautious ? 'For personalized nutrition or supplement advice, speak with a qualified clinician or dietitian.' : 'Adapt portions to your needs. Include a variety of vegetables, pulses, and other foods you enjoy.'}</p>
        <div className="life-grid">
          {['Idli with sambar and vegetables', 'Dosa with sambar and curd', 'Rice with dal, rasam and vegetables', 'Oats with fruit and milk or a suitable alternative'].map(x => (
            <div className="life-list-row" key={x}>{x}</div>
          ))}
        </div>
        <p className="life-muted">Check ingredients for personal needs. Estimates vary with recipes and preparation. <a className="life-link" href="https://www.nin.res.in/dietaryguidelines/" target="_blank" rel="noreferrer">ICMR-NIN dietary guidance</a></p>
      </section>
      <section className="life-panel">
        <h2>Meal log</h2>
        <form className="life-form" onSubmit={log}>
          <label>
            Food and serving
            <select className={input} required value={food} onChange={e => { select(e.target.value); if (e.target.value === 'custom') { setCal(''); setProtein(''); } }}>
              <option value="">Choose a food</option>
              {foods.map(f => <option key={f[0]} value={f[0]}>{f[0]} · {f[1]}</option>)}
              <option value="custom">Other food</option>
            </select>
          </label>
          {food === 'custom' && (
            <label>Item and serving size<input className={input} required maxLength={120} value={customFood} onChange={e => setCustomFood(e.target.value)} /></label>
          )}
          {(selected || food === 'custom') && (
            <>
              <p className="life-muted">Approximate values per serving. Adjust to match your recipe or food label.</p>
              {([['Servings', servings, setServings], ['kcal per serving', cal, setCal], ['Protein grams per serving', protein, setProtein]] as const).map(([label, v, setFn]) => (
                <label key={label}>
                  {label}
                  <input className={input} type="number" min={label === 'Servings' ? '.01' : '0'} step="any" required value={v} onChange={e => setFn(e.target.value)} />
                </label>
              ))}
            </>
          )}
          <button className="life-button" disabled={!selected && !(food === 'custom' && customFood.trim())}>Log meal today</button>
        </form>
        {meals.map(m => (
          <div className="life-list-row" key={m.id}>
            <span>{m.food} · {m.servings} servings</span>
            <strong>{Math.round(m.calories * m.servings)} kcal · {Math.round(m.protein * m.servings)} g protein</strong>
          </div>
        ))}
      </section>
    </>
  );
}
