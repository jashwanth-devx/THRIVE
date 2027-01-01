// Original, locally synthesized Web Audio soundscapes and subtle UI interaction sounds.
// Singleton engine keeps playback alive across THRIVE page navigation and tab switches
// (subject to browser/OS autoplay and background policies). Never autoplays on load.

export type SoundscapeId = 'zen' | 'rain' | 'forest' | 'focus';
export type UiSoundId =
  | 'tap'
  | 'habitAdd'
  | 'habitComplete'
  | 'waterAdd'
  | 'waterRemove'
  | 'journalSave'
  | 'goalComplete'
  | 'achievement'
  | 'streak';

export const SOUNDSCAPES: { id: SoundscapeId; label: string; description: string }[] = [
  { id: 'zen', label: 'Zen', description: 'Peaceful meditation atmosphere' },
  { id: 'rain', label: 'Rain', description: 'Realistic gentle rainfall' },
  { id: 'forest', label: 'Forest', description: 'Calming canopy ambience' },
  { id: 'focus', label: 'Deep Focus', description: 'Smooth low-distraction tone' },
];

export interface SoundPrefs {
  ambientOn: boolean;
  soundscape: SoundscapeId;
  volume: number;
  uiSounds: boolean;
  milestoneSounds: boolean;
}

const DEFAULT_PREFS: SoundPrefs = {
  ambientOn: false,
  soundscape: 'zen',
  volume: 0.45,
  uiSounds: true,
  milestoneSounds: true,
};

const STORAGE_KEY = 'thrive-sound-prefs';

export function loadSoundPrefs(): SoundPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS };
    const validScapes = SOUNDSCAPES.map(s => s.id);
    return {
      ambientOn: ambientEngine.isPlaying(),
      soundscape: validScapes.includes(raw.soundscape) ? raw.soundscape : 'zen',
      volume: typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.max(0, Math.min(1, raw.volume)) : 0.45,
      uiSounds: raw.uiSounds !== false,
      milestoneSounds: raw.milestoneSounds !== false,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveSoundPrefs(prefs: SoundPrefs) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        soundscape: prefs.soundscape,
        volume: prefs.volume,
        uiSounds: prefs.uiSounds,
        milestoneSounds: prefs.milestoneSounds,
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

let sharedCtx: AudioContext | null = null;
function getCtx(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new AudioCtor();
    return sharedCtx;
  } catch {
    return null;
  }
}

function createNoiseBuffer(ctx: AudioContext, seconds = 5, color: 'pink' | 'brown' = 'pink') {
  const size = ctx.sampleRate * seconds;
  const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  if (color === 'brown') {
    let last = 0;
    for (let i = 0; i < size; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.4;
    }
  } else {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < size; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
  }
  return buffer;
}

class AmbientEngine {
  private master: GainNode | null = null;
  private layerGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private current: SoundscapeId | null = null;
  private playing = false;
  private listeners = new Set<() => void>();

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  isPlaying() {
    return this.playing;
  }

  getActiveId(): SoundscapeId | null {
    return this.current;
  }

  private buildLayer(ctx: AudioContext, id: SoundscapeId, dest: AudioNode) {
    const nodes: AudioNode[] = [];
    const track = <T extends AudioNode>(n: T): T => { nodes.push(n); return n; };

    if (id === 'zen') {
      // Soft singing-bowl meditation harmonics with slow breathing LFO
      const lfo = track(ctx.createOscillator());
      const lfoGain = track(ctx.createGain());
      lfo.frequency.value = 0.12;
      lfoGain.gain.value = 0.018;
      lfo.start();
      const padGain = track(ctx.createGain());
      padGain.gain.value = 0.55;
      lfo.connect(lfoGain).connect(padGain.gain);
      padGain.connect(dest);
      [110, 164.81, 220, 329.63].forEach((f, i) => {
        const osc = track(ctx.createOscillator());
        const g = track(ctx.createGain());
        osc.type = 'sine';
        osc.frequency.value = f;
        osc.detune.value = i === 2 ? 3 : i === 3 ? -3 : 0;
        g.gain.value = 0.12 / (i + 1);
        osc.connect(g).connect(padGain);
        osc.start();
      });
    } else if (id === 'rain') {
      // Realistic gentle rainfall: filtered pink noise bed + soft droplet shimmer
      const bed = track(ctx.createBufferSource());
      bed.buffer = createNoiseBuffer(ctx, 5, 'pink');
      bed.loop = true;
      const hp = track(ctx.createBiquadFilter());
      hp.type = 'highpass';
      hp.frequency.value = 380;
      const lp = track(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 2800;
      const g1 = track(ctx.createGain());
      g1.gain.value = 0.34;
      bed.connect(hp).connect(lp).connect(g1).connect(dest);
      bed.start();

      const drops = track(ctx.createBufferSource());
      drops.buffer = createNoiseBuffer(ctx, 4, 'pink');
      drops.loop = true;
      const bp = track(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.value = 4200;
      bp.Q.value = 1.4;
      const g2 = track(ctx.createGain());
      g2.gain.value = 0.08;
      drops.connect(bp).connect(g2).connect(dest);
      drops.start();
    } else if (id === 'forest') {
      // Calming canopy breeze + soft high rustle
      const canopy = track(ctx.createBufferSource());
      canopy.buffer = createNoiseBuffer(ctx, 5, 'brown');
      canopy.loop = true;
      const bp = track(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.value = 460;
      bp.Q.value = 0.65;
      const lfo = track(ctx.createOscillator());
      const lfoGain = track(ctx.createGain());
      lfo.frequency.value = 0.11;
      lfoGain.gain.value = 190;
      lfo.connect(lfoGain).connect(bp.frequency);
      lfo.start();
      const g1 = track(ctx.createGain());
      g1.gain.value = 0.38;
      canopy.connect(bp).connect(g1).connect(dest);
      canopy.start();

      const leaves = track(ctx.createBufferSource());
      leaves.buffer = createNoiseBuffer(ctx, 4, 'pink');
      leaves.loop = true;
      const hp = track(ctx.createBiquadFilter());
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const lp = track(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 4600;
      const lfo2 = track(ctx.createOscillator());
      const lfo2Gain = track(ctx.createGain());
      lfo2.frequency.value = 0.18;
      lfo2Gain.gain.value = 0.035;
      lfo2.start();
      const g2 = track(ctx.createGain());
      g2.gain.value = 0.055;
      lfo2.connect(lfo2Gain).connect(g2.gain);
      leaves.connect(hp).connect(lp).connect(g2).connect(dest);
      leaves.start();
    } else {
      // Deep Focus: smooth low-distraction warm chord drone with gentle lowpass sweep
      const lp = track(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 340;
      const lfo = track(ctx.createOscillator());
      const lfoGain = track(ctx.createGain());
      lfo.frequency.value = 0.06;
      lfoGain.gain.value = 120;
      lfo.connect(lfoGain).connect(lp.frequency);
      lfo.start();
      lp.connect(dest);
      [82.41, 123.47, 164.81, 246.94].forEach((f, i) => {
        const osc = track(ctx.createOscillator());
        const g = track(ctx.createGain());
        osc.type = i % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.value = f;
        g.gain.value = i === 0 ? 0.14 : 0.09 / i;
        osc.connect(g).connect(lp);
        osc.start();
      });
    }
    return nodes;
  }

  private disposeNodes(nodes: AudioNode[], delayMs = 450) {
    window.setTimeout(() => {
      for (const n of nodes) {
        try {
          if ('stop' in n && typeof (n as OscillatorNode).stop === 'function') {
            (n as OscillatorNode).stop();
          }
          n.disconnect();
        } catch {
          // already stopped
        }
      }
    }, delayMs);
  }

  async play(id: SoundscapeId, volume: number) {
    const ctx = getCtx();
    if (!ctx) return false;
    await ctx.resume();

    if (!this.master) {
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(ctx.destination);
    }

    // Only rebuild layer if switching soundscapes or no active layer exists
    if (this.current !== id || !this.layerGain) {
      const oldGain = this.layerGain;
      const oldNodes = this.activeNodes;
      if (oldGain) {
        oldGain.gain.cancelScheduledValues(ctx.currentTime);
        oldGain.gain.setTargetAtTime(0, ctx.currentTime, 0.14);
        this.disposeNodes([...oldNodes, oldGain], 550);
      }

      const nextGain = ctx.createGain();
      nextGain.gain.value = 0;
      nextGain.connect(this.master);
      const nextNodes = this.buildLayer(ctx, id, nextGain);
      nextGain.gain.setTargetAtTime(1, ctx.currentTime, 0.22);

      this.layerGain = nextGain;
      this.activeNodes = nextNodes;
      this.current = id;
    }

    this.master.gain.cancelScheduledValues(ctx.currentTime);
    this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)) * 0.72, ctx.currentTime, 0.22);
    this.playing = true;
    this.emit();
    return true;
  }

  setVolume(volume: number) {
    if (sharedCtx && this.master && this.playing) {
      this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)) * 0.72, sharedCtx.currentTime, 0.1);
    }
  }

  stop() {
    if (sharedCtx && this.master) {
      this.master.gain.cancelScheduledValues(sharedCtx.currentTime);
      this.master.gain.setTargetAtTime(0, sharedCtx.currentTime, 0.16);
    }
    this.playing = false;
    this.emit();
  }
}

export const ambientEngine = new AmbientEngine();

const MILESTONE_EVENTS = new Set<UiSoundId>(['goalComplete', 'achievement', 'streak']);

function tone(ctx: AudioContext, freq: number, startOffset: number, dur: number, vol: number, type: OscillatorType = 'sine', endFreq?: number) {
  const t0 = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export function playUiSound(id: UiSoundId) {
  const prefs = loadSoundPrefs();
  if (MILESTONE_EVENTS.has(id) ? !prefs.milestoneSounds : !prefs.uiSounds) return;
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const scale = Math.max(0.1, Math.min(1, prefs.volume || 0.45));
  switch (id) {
    case 'tap':
      tone(ctx, 520, 0, 0.045, 0.03 * scale, 'sine', 420);
      break;
    case 'habitAdd':
      tone(ctx, 392, 0, 0.09, 0.045 * scale, 'sine');
      tone(ctx, 523.25, 0.055, 0.12, 0.045 * scale, 'sine');
      break;
    case 'habitComplete':
      tone(ctx, 523.25, 0, 0.11, 0.055 * scale, 'triangle');
      tone(ctx, 659.25, 0.07, 0.18, 0.055 * scale, 'sine');
      break;
    case 'waterAdd':
      tone(ctx, 420, 0, 0.09, 0.045 * scale, 'sine', 760);
      break;
    case 'waterRemove':
      tone(ctx, 520, 0, 0.09, 0.038 * scale, 'sine', 300);
      break;
    case 'journalSave':
      tone(ctx, 330, 0, 0.14, 0.045 * scale, 'sine');
      tone(ctx, 440, 0.08, 0.22, 0.04 * scale, 'sine');
      break;
    case 'goalComplete':
      tone(ctx, 392, 0, 0.15, 0.06 * scale, 'triangle');
      tone(ctx, 493.88, 0.09, 0.16, 0.06 * scale, 'triangle');
      tone(ctx, 587.33, 0.18, 0.22, 0.065 * scale, 'sine');
      tone(ctx, 783.99, 0.28, 0.34, 0.055 * scale, 'sine');
      break;
    case 'achievement':
      tone(ctx, 523.25, 0, 0.14, 0.06 * scale, 'sine');
      tone(ctx, 659.25, 0.08, 0.16, 0.06 * scale, 'sine');
      tone(ctx, 783.99, 0.16, 0.2, 0.06 * scale, 'sine');
      tone(ctx, 1046.5, 0.24, 0.38, 0.055 * scale, 'triangle');
      break;
    case 'streak':
      tone(ctx, 440, 0, 0.1, 0.055 * scale, 'triangle');
      tone(ctx, 554.37, 0.07, 0.12, 0.055 * scale, 'triangle');
      tone(ctx, 659.25, 0.14, 0.28, 0.065 * scale, 'sine');
      break;
  }
}
