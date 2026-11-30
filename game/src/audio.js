// Emberwood — all sound is synthesised with WebAudio: no audio files, no
// network. Created lazily on the first user gesture, so autoplay rules pass.

let audioCtx = null;
let master = null;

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
