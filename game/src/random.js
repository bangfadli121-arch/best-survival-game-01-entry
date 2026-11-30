// Emberwood — deterministic random numbers (mulberry32), so ?seed=N always
// builds the same forest and ?shot= scenes are reproducible.

/** Build a seeded generator: returns a float in [0, 1). */
export function createRandom(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function next() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max] inclusive, from a generator. */
export function randomInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Float in [min, max), from a generator. */
export function randomRange(rng, min, max) {
  return min + rng() * (max - min);
}

/** Pick one element of an array, from a generator. */
export function randomPick(rng, items) {
  return items[Math.floor(rng() * items.length)];
}
