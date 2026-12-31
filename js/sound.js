// Sound effects, all synthesized with the Web Audio API (no sound files). Browsers
// only allow audio after a key press or tap, so the audio engine starts on the first one.
// M toggles mute; the choice is remembered.

const MUTE_KEY = 'star-siege-mute';
const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
let ac = null;
let master = null;
let noiseBuf = null;
let muted = (() => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
})();
const VOLUME = 0.55;
const lastPlayed = {};

function start() {
  if (!AC) return null;
  if (!ac) {
    ac = new AC();
    master = ac.createGain();
    master.gain.value = muted ? 0 : VOLUME;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    master.connect(comp);
    comp.connect(ac.destination);
    // Two seconds of white noise, reused by every noisy sound
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}

export function initSound() {
  const unlock = () => start();
  addEventListener('keydown', unlock);
  addEventListener('pointerdown', unlock);
}

export const isMuted = () => muted;

export function toggleMute() {
  muted = !muted;
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // private mode: not remembered
  }
  if (master) master.gain.setTargetAtTime(muted ? 0 : VOLUME, ac.currentTime, 0.02);
  if (!muted) play('blip');
  return muted;
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------
function env(g, t, vol, attack, dur) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}

// A tone that slides from f0 to f1
function tone({ type = 'square', f0, f1 = f0, dur, vol, at = 0, attack = 0.005, detune = 0, out = master }) {
  const t = ac.currentTime + at;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.detune.value = detune;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  env(g, t, vol, attack, dur);
  o.connect(g);
  g.connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

// Filtered noise whose filter sweeps from f0 to f1 (explosions, cracks, whooshes)
function noise({ dur, vol, f0, f1 = f0, type = 'lowpass', q = 0.8, at = 0, attack = 0.004, out = master }) {
  const t = ac.currentTime + at;
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = ac.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ac.createGain();
  env(g, t, vol, attack, dur);
  src.connect(f);
  f.connect(g);
  g.connect(out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.05);
}

const note = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note number to Hz

function melody(notes, { type = 'triangle', step = 0.09, len = 0.14, vol = 0.18, at = 0 } = {}) {
  notes.forEach((n, i) => {
    if (n == null) return;
    tone({ type, f0: note(n), dur: len, vol, at: at + i * step, attack: 0.01 });
    tone({ type: 'sine', f0: note(n + 12), dur: len * 0.8, vol: vol * 0.25, at: at + i * step, attack: 0.01 });
  });
}

// ---------------------------------------------------------------------------
// The sounds
// ---------------------------------------------------------------------------
const SOUNDS = {
  blip() {
    tone({ type: 'square', f0: 880, f1: 1320, dur: 0.07, vol: 0.08 });
  },
  start() {
    melody([72, 76, 79, 84], { step: 0.06, len: 0.1, vol: 0.14 });
  },
  // Fighter cannon: a short bright "pew" (player 2 a little lower)
  shot(who = 0) {
    const k = who ? 0.84 : 1;
    tone({ type: 'square', f0: 1500 * k, f1: 420 * k, dur: 0.09, vol: 0.07 });
    tone({ type: 'triangle', f0: 2400 * k, f1: 900 * k, dur: 0.06, vol: 0.05 });
  },
  // Glorp bolt: a buzzy downward zap
  zap() {
    tone({ type: 'sawtooth', f0: 620, f1: 160, dur: 0.16, vol: 0.045 });
  },
  // Boss orb: a wet "bloop"
  orb() {
    tone({ type: 'sine', f0: 170, f1: 520, dur: 0.11, vol: 0.13 });
    tone({ type: 'triangle', f0: 340, f1: 90, dur: 0.14, vol: 0.06, at: 0.02 });
  },
  // A Glorp loses its outer shell
  crack() {
    noise({ dur: 0.09, vol: 0.22, f0: 3200, f1: 1200, type: 'bandpass', q: 2.5 });
    tone({ type: 'square', f0: 900, f1: 260, dur: 0.08, vol: 0.05 });
  },
  // A Glorp bursts
  pop() {
    noise({ dur: 0.28, vol: 0.28, f0: 3500, f1: 250 });
    tone({ type: 'sine', f0: 260, f1: 55, dur: 0.22, vol: 0.18 });
  },
  bossHit() {
    tone({ type: 'square', f0: 190, f1: 95, dur: 0.07, vol: 0.08 });
    noise({ dur: 0.06, vol: 0.12, f0: 2500, f1: 600 });
  },
  // Fireball (the chains on dying ships); kept short and varied
  blast() {
    noise({ dur: 0.35 + Math.random() * 0.2, vol: 0.2, f0: 1400 + Math.random() * 800, f1: 90 });
  },
  playerBoom() {
    noise({ dur: 0.9, vol: 0.45, f0: 1800, f1: 80 });
    tone({ type: 'sine', f0: 150, f1: 32, dur: 0.85, vol: 0.32 });
    tone({ type: 'sawtooth', f0: 420, f1: 60, dur: 0.5, vol: 0.05 });
  },
  bigBoom() {
    noise({ dur: 1.2, vol: 0.5, f0: 2500, f1: 60 });
    tone({ type: 'sine', f0: 110, f1: 28, dur: 1.1, vol: 0.4 });
  },
  hugeBoom() {
    noise({ dur: 2.6, vol: 0.7, f0: 3000, f1: 40, attack: 0.01 });
    noise({ dur: 1.2, vol: 0.35, f0: 7000, f1: 900, type: 'bandpass', q: 0.7 });
    tone({ type: 'sine', f0: 80, f1: 22, dur: 2.4, vol: 0.5 });
    tone({ type: 'sawtooth', f0: 55, f1: 30, dur: 1.6, vol: 0.08 });
  },
  // Shield tears apart: a falling, wobbling glassy sweep with crackle
  shieldBreak() {
    for (const d of [-14, 0, 17]) tone({ type: 'sine', f0: 2100, f1: 260, dur: 0.45, vol: 0.06, detune: d * 10 });
    noise({ dur: 0.5, vol: 0.2, f0: 6000, f1: 700, type: 'bandpass', q: 3 });
  },
  pickup(kind) {
    if (kind === 'shot') melody([84, 88], { step: 0.05, len: 0.08, vol: 0.12 });
    else if (kind === 'shield') {
      tone({ type: 'sine', f0: 520, f1: 1560, dur: 0.3, vol: 0.12 });
      tone({ type: 'sine', f0: 780, f1: 2340, dur: 0.3, vol: 0.06, at: 0.04 });
    } else if (kind === 'beam') {
      tone({ type: 'sawtooth', f0: 110, f1: 880, dur: 0.35, vol: 0.07 });
      melody([79, 86], { step: 0.08, len: 0.12, vol: 0.12, at: 0.18 });
    } else if (kind === 'life') melody([76, 79, 84, 88, 91], { step: 0.07, len: 0.14, vol: 0.15 });
    else melody([84], { len: 0.1, vol: 0.1 });
  },
  // Beam cannon charging: a rising whine with a growing rumble
  beamCharge(duration = 0.2) {
    const t = ac.currentTime;
    const o = ac.createOscillator();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(1100, t + duration);
    f.type = 'lowpass';
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(5000, t + duration);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.13, t + duration * 0.92);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration + 0.03);
    o.connect(f);
    f.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + duration + 0.08);
    noise({ dur: duration, vol: 0.12, f0: 200, f1: 1600, attack: duration * 0.7 });
  },
  // Beam cannon blast: a roaring, sustained burst with a deep boom under it
  beamFire() {
    noise({ dur: 1.1, vol: 0.55, f0: 7000, f1: 300, attack: 0.01 });
    noise({ dur: 0.9, vol: 0.25, f0: 1200, f1: 1200, type: 'bandpass', q: 1.5, at: 0.05 });
    tone({ type: 'sawtooth', f0: 70, f1: 45, dur: 0.95, vol: 0.12 });
    tone({ type: 'sine', f0: 90, f1: 25, dur: 1.2, vol: 0.45 });
  },
  // Spirals fading: scattered high glassy pings
  shimmer() {
    for (let i = 0; i < 9; i++) {
      tone({ type: 'sine', f0: 1800 + Math.random() * 2600, dur: 0.25, vol: 0.025, at: Math.random() * 0.9, attack: 0.02 });
    }
  },
  levelStart() {
    melody([60, 64, 67, 72, null, 72], { step: 0.08, len: 0.12, vol: 0.13 });
  },
  bossIntro() {
    tone({ type: 'sawtooth', f0: 55, dur: 1.6, vol: 0.1, attack: 0.3 });
    tone({ type: 'sawtooth', f0: 58.3, dur: 1.6, vol: 0.1, attack: 0.3 });
    melody([45, 44, 45, 41], { type: 'square', step: 0.32, len: 0.3, vol: 0.07, at: 0.2 });
  },
  clear() {
    melody([67, 72, 76, 79, 84], { step: 0.07, len: 0.16, vol: 0.14 });
  },
  gameOver() {
    melody([67, 64, 60, 55], { step: 0.28, len: 0.32, vol: 0.15 });
    tone({ type: 'sine', f0: 98, f1: 49, dur: 1.4, vol: 0.15, at: 0.84 });
  },
  victory() {
    melody([72, 76, 79, 84, null, 79, 84, 88], { step: 0.12, len: 0.22, vol: 0.15 });
  },
};

// Minimum time between two plays of the same sound, so chains don't pile up
const GAP = { blast: 0.05, shot: 0.03, zap: 0.04, pop: 0.03, crack: 0.03, bossHit: 0.04, orb: 0.03 };

export function play(name, arg) {
  if (muted || !ac || ac.state !== 'running') return;
  const fn = SOUNDS[name];
  if (!fn) return;
  const now = ac.currentTime;
  if (GAP[name] && now - (lastPlayed[name] || -1) < GAP[name]) return;
  lastPlayed[name] = now;
  try {
    fn(arg);
  } catch {
    // never let a sound break the game
  }
}
