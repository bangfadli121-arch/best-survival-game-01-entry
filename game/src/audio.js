// Emberwood — all sound is synthesised with WebAudio: no audio files, no
// network. Created lazily on the first user gesture, so autoplay rules pass.

let audioCtx = null;
let master = null;
let muted = false;
let droneNodes = null;

/** Muted or not (M key). Stored on the module so the HUD can read it. */
export function isMuted() {
  return muted;
}

/** Toggle the master gain; returns the new muted state. */
export function toggleMute() {
  muted = !muted;
  if (master && audioCtx) master.gain.value = muted ? 0 : 0.16;
  return muted;
}

/** Create (or reuse) the audio context; safe to call before any gesture. */
export function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  try {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
    master = audioCtx.createGain();
    master.gain.value = 0.16;
    master.connect(audioCtx.destination);
  } catch {
    audioCtx = null;
  }
  return audioCtx;
}

function tone(freq, duration, type, slideTo, volume) {
  const ctx = ensureAudio();
  if (!ctx || !master) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ctx.currentTime + duration);
  gain.gain.setValueAtTime(volume || 0.5, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  osc.connect(gain);
  gain.connect(master);
  osc.start();
  osc.stop(ctx.currentTime + duration + 0.02);
}

function noiseBurst(duration, filterFreq, volume) {
  const ctx = ensureAudio();
  if (!ctx || !master) return;
  const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = filterFreq || 1200;
  const gain = ctx.createGain();
  gain.gain.value = volume || 0.4;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  src.start();
}

/** Axe swung through empty air: a short whoosh. */
export function playSwing() {
  noiseBurst(0.12, 2400, 0.22);
}

/** Sword or spear swung: a sharper, brighter whoosh. */
export function playSwordSwing() {
  noiseBurst(0.1, 3400, 0.25);
  tone(880, 0.09, 'sine', 320, 0.18);
}

/** A bow loosed: a quick twang and a whoosh. */
export function playBow() {
  tone(1400, 0.08, 'triangle', 300, 0.3);
  noiseBurst(0.09, 2800, 0.2);
}

/** Blade connecting with fur: a metallic clang + thud. */
export function playSwordHit() {
  tone(220, 0.12, 'square', 110, 0.35);
  noiseBurst(0.06, 3200, 0.3);
  tone(90, 0.14, 'triangle', 55, 0.4);
}

/** An enemy falls: a low thud and a falling note. */
export function playSlay() {
  tone(160, 0.3, 'sawtooth', 50, 0.4);
  noiseBurst(0.18, 500, 0.35);
  setTimeout(() => tone(523, 0.18, 'triangle', null, 0.3), 90);
}

/** A bear lumbers in: a long low growl. */
export function playBearGrowl() {
  tone(95, 0.9, 'sawtooth', 48, 0.5);
  noiseBurst(0.7, 300, 0.3);
}

/** Fire crackle near a campfire: tiny random pops. */
export function playCrackle() {
  noiseBurst(0.03 + Math.random() * 0.04, 1800 + Math.random() * 1200, 0.12 + Math.random() * 0.12);
}

/** Night drone: two low detuned oscillators with a slow breathing gain.
 * Starts once at nightfall, stops at dawn. No-ops without an audio context. */
export function startNightDrone() {
  const ctx = ensureAudio();
  if (!ctx || !master || droneNodes) return;
  try {
    const g = ctx.createGain();
    g.gain.value = 0.0;
    g.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 2);
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.value = 55;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = 82.4;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.08;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain);
    lfoGain.connect(g.gain);
    o1.connect(g);
    o2.connect(g);
    g.connect(master);
    o1.start();
    o2.start();
    lfo.start();
    droneNodes = { g, o1, o2, lfo };
  } catch {
    droneNodes = null;
  }
}

export function stopNightDrone() {
  if (!droneNodes || !audioCtx) return;
  try {
    const { g, o1, o2, lfo } = droneNodes;
    g.gain.linearRampToValueAtTime(0, audioCtx.currentTime + 0.8);
    setTimeout(() => { try { o1.stop(); o2.stop(); lfo.stop(); } catch { /* already stopped */ } }, 900);
  } catch {
    // Drone already gone.
  }
  droneNodes = null;
}

/** Axe hitting wood or stone: a short woody knock. */
export function playChop() {
  noiseBurst(0.09, 900, 0.5);
  tone(140, 0.08, 'triangle', 70, 0.4);
}

/** Something gathered: a bright two-note pluck. */
export function playPickup() {
  tone(660, 0.09, 'sine', null, 0.4);
  setTimeout(() => tone(880, 0.12, 'sine', null, 0.35), 60);
}

/** Something crafted: a warm little arpeggio. */
export function playCraft() {
  tone(392, 0.1, 'triangle', null, 0.4);
  setTimeout(() => tone(523, 0.1, 'triangle', null, 0.4), 80);
  setTimeout(() => tone(659, 0.16, 'triangle', null, 0.4), 160);
}

/** The player is hurt: a low thud. */
export function playHurt() {
  tone(180, 0.25, 'sawtooth', 60, 0.5);
  noiseBurst(0.15, 500, 0.4);
}

/** Wolves arrive at nightfall: a long falling howl. */
export function playHowl() {
  tone(520, 0.9, 'sine', 260, 0.25);
  setTimeout(() => tone(440, 0.7, 'sine', 300, 0.18), 250);
}

/** Eating: a soft munch. */
export function playEat() {
  noiseBurst(0.07, 700, 0.35);
  setTimeout(() => noiseBurst(0.07, 700, 0.3), 120);
}

/** Winning the fifth night: a rising dawn chord. */
export function playWin() {
  [523, 659, 784, 1046].forEach((f, i) => {
    setTimeout(() => tone(f, 0.5, 'triangle', null, 0.35), i * 120);
  });
}

/** A UI click. */
export function playClick() {
  tone(740, 0.05, 'square', null, 0.2);
}

/** One soft background-music note (day: calm pluck, night: low tense tone).
 * The caller picks the pitch; volume stays low so it never fights the SFX. */
export function playBgmNote(freq, type, volume) {
  tone(freq, 1.4, type || 'triangle', null, volume || 0.07);
}
