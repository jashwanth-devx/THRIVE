import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useSpring } from 'framer-motion';
import { SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import { SOUNDSCAPES, ambientEngine, loadSoundPrefs, playUiSound, saveSoundPrefs, type SoundPrefs, type SoundscapeId } from './sound';

export type DayPhase = 'morning' | 'afternoon' | 'evening' | 'night';

export function getDayPhase(date = new Date()): DayPhase {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}

export function ZenScene() {
  const [phase, setPhase] = useState<DayPhase>(() => getDayPhase());
  useEffect(() => {
    const sync = () => setPhase(getDayPhase());
    sync();
    const timer = setInterval(sync, 30000);
    return () => clearInterval(timer);
  }, []);

  const sky = {
    morning: ['#1d1d20', '#5a5a60', '#c7c7cc'],
    afternoon: ['#3a3a40', '#7e7e85', '#dadadf'],
    evening: ['#161618', '#45454b', '#8d8d94'],
    night: ['#020203', '#0a0a0d', '#19191f'],
  }[phase];

  const isNight = phase === 'night';
  const showSun = !isNight;
  const sunCy = phase === 'morning' ? 148 : phase === 'afternoon' ? 68 : 168;
  const sunCx = phase === 'morning' ? 545 : phase === 'afternoon' ? 565 : 590;
  const sunR = phase === 'afternoon' ? 38 : 44;

  return (
    <svg
      className={`zen-scene zen-phase-${phase}`}
      viewBox="0 0 760 320"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <pattern id="zen-hatch" width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M0 5L5 0" stroke="#8a8a8a" strokeWidth=".65" />
        </pattern>
        <pattern id="zen-lines" width="12" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 3h8" stroke="#a0a0a0" strokeWidth=".6" />
        </pattern>
        <linearGradient id="zen-sky" x2="0" y2="1">
          <stop offset="0" stopColor={sky[0]} className="zen-sky-stop" />
          <stop offset="0.62" stopColor={sky[1]} className="zen-sky-stop" />
          <stop offset="1" stopColor={sky[2]} className="zen-sky-stop" />
        </linearGradient>
        <radialGradient id="sun-glow">
          <stop offset="0" stopColor="#ffffff" stopOpacity={phase === 'afternoon' ? '0.45' : '0.32'} />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="zen-fade">
          <stop stopColor="#0a0a0a" stopOpacity="0.96" />
          <stop offset=".38" stopColor="#0a0a0a" stopOpacity=".72" />
          <stop offset=".78" stopColor="#0a0a0a" stopOpacity="0" />
        </linearGradient>
        <g id="zen-pine" stroke="#777" strokeWidth=".8" fill="#111">
          <path d="M0 0l-5 12 3-2-9 12 5-2-13 14 8-3-15 15 14-5-17 16 23-8 3 12h5l2-12 23 8-17-16 14 5-15-15 8 3-13-14 5 2-9-12 3 2z" />
          <path d="M0 10v48m0-34l-8 9m8 0l10 10m-10-4l-14 12" fill="none" opacity=".5" />
        </g>
      </defs>

      <rect width="760" height="320" fill="url(#zen-sky)" className="zen-sky-rect" />

      {/* Night stars & moon */}
      {isNight && (
        <g className="zen-stars">
          {[
            [295, 36, 1.4], [340, 62, 1], [392, 24, 1.6], [448, 52, 1.1], [505, 30, 1.3],
            [560, 58, 1], [615, 22, 1.7], [670, 44, 1.2], [720, 28, 1.5], [322, 92, 0.9],
            [478, 86, 1.2], [648, 88, 1], [705, 76, 1.4], [420, 108, 0.9], [532, 102, 1.1],
            [258, 56, 1], [590, 96, 0.8], [742, 62, 1.1],
          ].map(([x, y, r], i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={r}
              fill="#f5f5f5"
              className="zen-star"
              style={{ animationDelay: `${(i * 0.45) % 4}s` }}
            />
          ))}
          <g className="zen-moon">
            <circle cx="605" cy="68" r="44" fill="url(#sun-glow)" />
            <circle cx="605" cy="68" r="24" fill="#e5e5e5" opacity="0.92" />
            <circle cx="614" cy="62" r="20" fill="#08080a" />
          </g>
        </g>
      )}

      {/* Morning / Afternoon / Evening Sun + animated rays */}
      {showSun && (
        <g className={`zen-sun zen-sun-${phase}`}>
          <circle cx={sunCx} cy={sunCy} r={sunR * 2.5} fill="url(#sun-glow)" className="zen-sun-halo" />
          <circle cx={sunCx} cy={sunCy} r={sunR} fill="#f2f2f2" opacity={phase === 'evening' ? 0.78 : 0.9} />
          <circle cx={sunCx} cy={sunCy} r={sunR + 7} fill="none" stroke="#e5e5e5" opacity="0.28" />
          {phase === 'afternoon' && (
            <g className="zen-rays" stroke="#ffffff" strokeWidth="1" opacity="0.16">
              {[-60, -25, 10, 45].map((dx, i) => (
                <line key={i} x1={sunCx + dx * 0.35} y1={sunCy + 42} x2={sunCx + dx * 2.4} y2="290" />
              ))}
            </g>
          )}
        </g>
      )}

      {/* Drifting monochrome clouds */}
      <g className="zen-cloud" fill="none" stroke={isNight ? '#666' : '#d4d4d8'} opacity={isNight ? 0.16 : 0.42}>
        <path d="M245 49q34-13 70-5t62-4m-150 18q41-12 84-4m113 25q23-9 47-3t45-4m85-28q41-8 87 0t81-5" />
        <path d="M272 67h52m64-38h34m217 39h70" strokeWidth="2.2" />
      </g>
      <g className="zen-cloud-slow" fill="none" stroke={isNight ? '#555' : '#e4e4e7'} opacity={isNight ? 0.12 : 0.32}>
        <path d="M310 112q28-10 60-4t50-3m110-12q36-9 72-2t58-4" strokeWidth="1.6" />
      </g>

      {/* Distant mountain ridge */}
      <path
        d="M0 205l62-36 30 10 61-51 46 37 61-55 34 30 62-72 43 49 37-35 48 60 43-38 31 32 50-52 53 53 44-26 65 44 50-33 40 30v133H0z"
        fill={isNight ? '#151518' : phase === 'afternoon' ? '#58585f' : '#3a3a40'}
        stroke="#777"
      />
      <path
        d="M260 110l34 30 62-72 43 49-27-13-16-25-16 36-19 8-16 27-21-12z"
        fill={isNight ? '#2a2a30' : '#bcbcc2'}
        opacity=".55"
      />

      {/* Midground range with hatch shading */}
      <path
        d="M0 230l94-32 41 12 71-52 51 34 64-42 57 37 58-41 41 29 49-29 63 40 44-33 57 32 70-40v175H0z"
        fill={isNight ? '#101013' : '#26262a'}
        stroke="#666"
      />
      <path
        d="M0 238l94-40 41 12 71-52 51 34 64-42 57 37 58-41 41 29 49-29 63 40 44-33 57 32 70-40v34L0 280z"
        fill="url(#zen-hatch)"
        opacity=".4"
      />

      {/* Rolling mist */}
      <g className="zen-mist" fill="none" stroke={isNight ? '#777' : '#d4d4d8'} opacity={isNight ? 0.16 : 0.28} strokeLinecap="round">
        <path d="M201 204q83-11 150-3t132-8m-68 18q86-13 169-5t156-9" strokeWidth="4" />
        <path d="M270 219q84-9 161-3m101-22q68-7 126-2" strokeWidth="2" />
      </g>

      {/* Foreground & temple silhouette */}
      <path
        d="M0 258l84-20 57 11 63-22 61 18 58-15 44 9 73-14 67 12 62-18 64 12 65-18 62 8v99H0z"
        fill={isNight ? '#09090b' : '#18181b'}
      />
      <path d="M259 320l124-66 71-15 41 5-72 25-46 51z" fill={isNight ? '#1c1c20' : '#4a4a50'} />
      <path d="M259 320l124-66 71-15 41 5-72 25-46 51z" fill="url(#zen-lines)" opacity=".55" />
      <g fill="#0c0c0e" stroke="#666" strokeWidth="1">
        <path d="M563 224v-33h52v33z M557 191q15-4 20-15h24q5 11 20 15z M570 176q13-3 18-13h4q6 10 18 13z" />
        <path d="M570 223v-28m10 28v-28m18 28v-28m10 28v-28m-21 27v-25h8v25" fill="none" />
      </g>

      {[[691, 222, 0.9], [721, 210, 1.2], [752, 217, 1.1], [657, 245, 0.6], [31, 259, 0.8], [4, 244, 1.2]].map(([x, y, s], i) => (
        <use key={i} href="#zen-pine" transform={`translate(${x} ${y}) scale(${s})`} />
      ))}

      {/* Subtle floating night particles / morning dew motes */}
      <g className="zen-particles" fill="#f5f5f5" opacity={isNight ? 0.48 : 0.22}>
        {[[330, 200], [410, 175], [490, 225], [560, 150], [640, 195], [705, 165], [460, 255]].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i % 2 ? 1.5 : 2.1} style={{ animationDelay: `${i * 0.7}s` }} />
        ))}
      </g>

      <rect width="760" height="320" fill="url(#zen-fade)" />
    </svg>
  );
}

export function BloomFlower({ progress }: { progress: number }) {
  const p = Math.max(0, Math.min(100, progress)) / 100;
  const reduced = useReducedMotion();
  const raw = useMotionValue(p);
  const spring = useSpring(raw, { stiffness: 88, damping: 20 });
  const [bloom, setBloom] = useState(p);
  const [pulseKey, setPulseKey] = useState(0);
  const prevRef = useRef(p);

  useMotionValueEvent(spring, 'change', setBloom);
  useEffect(() => {
    raw.set(p);
    if (p > prevRef.current + 0.001) {
      setPulseKey(k => k + 1);
    }
    prevRef.current = p;
    if (reduced) {
      spring.jump(p);
      setBloom(p);
    }
  }, [p, raw, spring, reduced]);

  // Keep a visible bud/half-bloom floor so petals are unmistakably legible even at 0%.
  const openFactor = 0.28 + 0.72 * Math.max(0, Math.min(1, bloom));

  return (
    <div className="bloom-wrap" aria-label={`${Math.round(p * 100)} percent habit completion, flower bloom`}>
      <svg className="bloom-flower" viewBox="0 0 200 200" role="img" aria-hidden="true">
        <defs>
          <linearGradient id="petal-shade" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#ffffff" />
            <stop offset=".45" stopColor="#bdbdc2" />
            <stop offset="1" stopColor="#3f3f46" />
          </linearGradient>
          <radialGradient id="flower-core">
            <stop stopColor="#ffffff" />
            <stop offset=".6" stopColor="#a1a1aa" />
            <stop offset="1" stopColor="#52525b" />
          </radialGradient>
        </defs>
        {pulseKey > 0 && !reduced && (
          <motion.circle
            key={pulseKey}
            cx="100"
            cy="91"
            initial={{ r: 22, opacity: 0.75 }}
            animate={{ r: 92, opacity: 0 }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
            fill="none"
            stroke="#ffffff"
            strokeWidth="2"
          />
        )}
        <path
          d="M101 106q-7 41 0 82m-1-32q-24-32-47-24 11 24 47 30m0 13q26-36 48-31-13 24-47 35"
          fill="#2d2d32"
          stroke="#a1a1aa"
          strokeWidth="1.25"
        />
        <g transform="translate(100 91)">
          <g className="bloom-head">
            {[{ n: 12, r: 1, o: 15 }, { n: 9, r: 0.74, o: 0 }, { n: 7, r: 0.5, o: 22 }].map((layer, j) =>
              Array.from({ length: layer.n }, (_, i) => {
                const a = (i * 360) / layer.n + layer.o;
                const angle = a > 180 ? a - 360 : a;
                return (
                  <g
                    key={`${j}-${i}`}
                    transform={`rotate(${angle * openFactor}) scale(${layer.r * (0.58 + 0.42 * openFactor)} ${layer.r * (0.76 + 0.24 * openFactor)})`}
                  >
                    <path
                      d="M0 4C-24-12-28-39 0-68 28-39 24-12 0 4Z"
                      fill="url(#petal-shade)"
                      fillOpacity={0.78 + 0.22 * p}
                      stroke="#f4f4f5"
                      strokeOpacity={0.55 + 0.35 * p}
                      strokeWidth=".9"
                    />
                    <path
                      d="M0 1Q-8-24 0-60m-1 51Q-16-30-5-48m6 40Q14-28 6-49"
                      fill="none"
                      stroke="#3f3f46"
                      strokeWidth=".8"
                      opacity=".65"
                    />
                  </g>
                );
              }),
            )}
            <circle r={9 + 5 * p} fill="url(#flower-core)" stroke="#f4f4f5" strokeWidth="1" />
            {Array.from({ length: 10 }, (_, i) => (
              <circle key={i} cx={Math.cos(i * 0.628) * 6} cy={Math.sin(i * 0.628) * 6} r="1.15" fill="#3f3f46" />
            ))}
          </g>
        </g>
        <g className="flower-particles" fill="#f4f4f5" opacity={0.28 + 0.55 * p}>
          {[[29, 65], [163, 42], [177, 98], [39, 103], [75, 25], [137, 22]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i % 2 ? 1.4 : 2.1} />
          ))}
        </g>
      </svg>
      <span className="bloom-caption">{Math.round(p * 100)}% bloom</span>
    </div>
  );
}

export function FocusScene() {
  return (
    <svg className="focus-scene" viewBox="0 0 620 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <circle cx="310" cy="48" r="25" fill="#aaa" opacity=".75" />
      <g fill="#252525" stroke="#777" strokeWidth="1">
        <path d="M0 91l47-17 35 12 58-41 50 32 44-17 45 28 44-17 47 19 47-35 40 25 47-42 61 44 65-18v76H0z" />
        <path d="M0 106l63-19 53 19 58-20 51 16 50-10 47 15 51-12 56 13 53-20 58 15 80-19v56H0z" fill="#151515" />
      </g>
      <g className="zen-mist" fill="none" stroke="#aaa" opacity=".35">
        {[112, 119, 127, 135].map((y, i) => (
          <path key={y} d={`M${210 - i * 25} ${y}q100-5 200 0`} />
        ))}
      </g>
    </svg>
  );
}

export function AmbientToggle({ compact = false }: { compact?: boolean }) {
  const [prefs, setPrefs] = useState<SoundPrefs>(() => loadSoundPrefs());
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 100, left: 20, width: 310 });

  // Sync with singleton engine so playback persists across navigation & tab switches
  useEffect(() => {
    return ambientEngine.subscribe(() => {
      setPrefs(p => ({
        ...p,
        ambientOn: ambientEngine.isPlaying(),
        soundscape: ambientEngine.getActiveId() || p.soundscape,
      }));
    });
  }, []);

  function updatePosition() {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.min(324, window.innerWidth - 24);
    const estHeight = 310;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top = spaceBelow >= estHeight || rect.top < estHeight
      ? Math.min(window.innerHeight - estHeight - 12, Math.max(12, rect.bottom + 10))
      : Math.max(12, rect.top - estHeight - 10);
    const left = Math.min(window.innerWidth - width - 12, Math.max(12, rect.left));
    setPos({ top, left, width });
  }

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onResize = () => updatePosition();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  async function toggleMute() {
    if (ambientEngine.isPlaying()) {
      ambientEngine.stop();
      setPrefs(p => ({ ...p, ambientOn: false }));
    } else {
      const ok = await ambientEngine.play(prefs.soundscape, prefs.volume);
      if (ok) {
        setPrefs(p => ({ ...p, ambientOn: true }));
        playUiSound('tap');
      }
    }
  }

  async function changeSoundscape(id: SoundscapeId) {
    const next = { ...prefs, soundscape: id, ambientOn: true };
    setPrefs(next);
    saveSoundPrefs(next);
    await ambientEngine.play(id, next.volume);
    playUiSound('tap');
  }

  function changeVolume(v: number) {
    const next = { ...prefs, volume: v };
    setPrefs(next);
    saveSoundPrefs(next);
    ambientEngine.setVolume(v);
  }

  function toggleCategory(key: 'uiSounds' | 'milestoneSounds') {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    saveSoundPrefs(next);
    if (next[key]) playUiSound(key === 'milestoneSounds' ? 'streak' : 'tap');
  }

  return (
    <div className="ambient-control" ref={triggerRef}>
      <button
        type="button"
        className="life-button secondary"
        aria-pressed={prefs.ambientOn}
        onClick={() => void toggleMute()}
      >
        {prefs.ambientOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
        {prefs.ambientOn ? SOUNDSCAPES.find(s => s.id === prefs.soundscape)?.label : 'Sound off'}
      </button>
      {!compact && (
        <button
          type="button"
          className="life-icon"
          aria-label="Sound settings"
          aria-expanded={open}
          onClick={() => setOpen(o => !o)}
        >
          <SlidersHorizontal size={15} />
        </button>
      )}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={popRef}
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.97 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="sound-popover"
              style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 140 }}
              role="dialog"
              aria-label="Sound settings"
            >
              <div className="sound-popover-head">
                <strong>Ambient soundscapes</strong>
                <button
                  type="button"
                  className="life-link"
                  onClick={() => void toggleMute()}
                >
                  {prefs.ambientOn ? 'Mute' : 'Play'}
                </button>
              </div>
              <div className="sound-scapes">
                {SOUNDSCAPES.map(s => {
                  const active = prefs.soundscape === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={active && prefs.ambientOn}
                      className={active ? (prefs.ambientOn ? 'active playing' : 'active') : ''}
                      onClick={() => void changeSoundscape(s.id)}
                    >
                      <strong>{s.label}</strong>
                      <span>{s.description}</span>
                    </button>
                  );
                })}
              </div>
              <label className="life-label">
                Volume · {Math.round(prefs.volume * 100)}%
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={prefs.volume}
                  onChange={e => changeVolume(Number(e.target.value))}
                />
              </label>
              <label className="life-check">
                <input type="checkbox" checked={prefs.uiSounds} onChange={() => toggleCategory('uiSounds')} />
                Button & action sounds
              </label>
              <label className="life-check">
                <input type="checkbox" checked={prefs.milestoneSounds} onChange={() => toggleCategory('milestoneSounds')} />
                Goal, streak & achievement sounds
              </label>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

export function SoundSettingsPanel() {
  const [prefs, setPrefs] = useState<SoundPrefs>(() => loadSoundPrefs());

  useEffect(() => {
    return ambientEngine.subscribe(() => {
      setPrefs(p => ({
        ...p,
        ambientOn: ambientEngine.isPlaying(),
        soundscape: ambientEngine.getActiveId() || p.soundscape,
      }));
    });
  }, []);

  async function selectScape(id: SoundscapeId) {
    const next = { ...prefs, soundscape: id, ambientOn: true };
    setPrefs(next);
    saveSoundPrefs(next);
    await ambientEngine.play(id, next.volume);
    playUiSound('tap');
  }

  async function toggleAmbient() {
    if (ambientEngine.isPlaying()) {
      ambientEngine.stop();
      setPrefs(p => ({ ...p, ambientOn: false }));
    } else {
      const ok = await ambientEngine.play(prefs.soundscape, prefs.volume);
      if (ok) setPrefs(p => ({ ...p, ambientOn: true }));
    }
  }

  function setVol(v: number) {
    const next = { ...prefs, volume: v };
    setPrefs(next);
    saveSoundPrefs(next);
    ambientEngine.setVolume(v);
  }

  function toggleCat(key: 'uiSounds' | 'milestoneSounds') {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    saveSoundPrefs(next);
    if (next[key]) playUiSound(key === 'milestoneSounds' ? 'achievement' : 'tap');
  }

  return (
    <section className="life-panel">
      <div className="life-section-head">
        <div>
          <h2>Sound design</h2>
          <p>Four original synthesized ambient soundscapes that keep playing as you navigate Thrive. Always starts muted.</p>
        </div>
        <button type="button" className="life-button secondary" aria-pressed={prefs.ambientOn} onClick={() => void toggleAmbient()}>
          {prefs.ambientOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
          {prefs.ambientOn ? 'Mute ambient' : 'Play ambient'}
        </button>
      </div>
      <div className="sound-scapes grid">
        {SOUNDSCAPES.map(s => (
          <button
            key={s.id}
            type="button"
            aria-pressed={prefs.soundscape === s.id && prefs.ambientOn}
            className={prefs.soundscape === s.id ? (prefs.ambientOn ? 'active playing' : 'active') : ''}
            onClick={() => void selectScape(s.id)}
          >
            <strong>{s.label}</strong>
            <span>{s.description}</span>
          </button>
        ))}
      </div>
      <label className="life-label">
        Master volume · {Math.round(prefs.volume * 100)}%
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={prefs.volume}
          onChange={e => setVol(Number(e.target.value))}
        />
      </label>
      <label className="life-check">
        <input type="checkbox" checked={prefs.uiSounds} onChange={() => toggleCat('uiSounds')} />
        Enable button & interaction sounds (taps, habits, water, journal)
      </label>
      <label className="life-check">
        <input type="checkbox" checked={prefs.milestoneSounds} onChange={() => toggleCat('milestoneSounds')} />
        Enable milestone sounds (goals, streaks, achievements)
      </label>
    </section>
  );
}
