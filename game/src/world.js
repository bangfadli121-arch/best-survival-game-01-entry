// Emberwood — the world: forest, resources, wolves, campfires, walls, hunger,
// day/night clock and crafting. Pure simulation; rendering lives in render.js.

import {
  BEAR, BOSS, BUSH, CAMPFIRE_HEAL, COLD_DRAIN, CYCLE_SECONDS, DAY_SECONDS, FIBER_TUFT, FIELD, FIRST_DAY_SECONDS, FOOD,
  GOLDEN_APPLE, HP_MAX, HP_PER_HEART, HUNGER_DRAIN_DAY, HUNGER_DRAIN_NIGHT, HUNGER_MAX, NIGHTS_TO_WIN,
  NIGHT_COMP, NIGHT_SECONDS, PLAYER, RECIPES, ROCK, STARVE_TICK, TREE, WEAPONS, WEAPON_ORDER,
  WELLFED_REGEN, WELLFED_THRESHOLD, WOLF,
} from './config.js';
import { randomInt, randomRange } from './random.js';

export const EVENT_HIT = 'hit';
export const EVENT_SWING = 'swing';
export const EVENT_SWORD_SWING = 'swordSwing';
export const EVENT_SWORD_HIT = 'swordHit';
export const EVENT_SLAY = 'slay';
export const EVENT_BEAR = 'bear';
export const EVENT_BOSS = 'boss';
export const EVENT_BOW = 'bow';
export const EVENT_OVER = 'over';
export const EVENT_WIN = 'win';
export const EVENT_CHOP = 'chop';
export const EVENT_PICKUP = 'pickup';
export const EVENT_CRAFT = 'craft';
export const EVENT_HURT = 'hurt';
export const EVENT_HOWL = 'howl';
export const EVENT_EAT = 'eat';

const SPAWN = { x: 640, y: 360 };
const MARGIN = 46;
const CLEAR_RADIUS = 150;

// Dirt paths (v4.7): worn trails from the spawn clearing to the obelisk,
// the fallen giant log and the pond. Nodes keep off them so the map reads
// as groves + clearings + trails, not a random scatter.
const PATHS = [
  { ax: 640, ay: 360, bx: 150, by: 470 },
  { ax: 640, ay: 360, bx: 1130, by: 430 },
  { ax: 640, ay: 360, bx: 1060, by: 195 },
];
function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function nearPath(x, y, margin) {
  return PATHS.some((p) => distToSeg(x, y, p.ax, p.ay, p.bx, p.by) < margin);
}

/** Distance helpers. */
function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** Visual-radius rules (v5.0): spacing is computed from what render.js
 * actually draws, so canopies can no longer merge into one blob.
 * Replicates the painter's hash + scale: pine canopy ~24*scale, oak
 * ~38*scale; rock sprite half-width 0.8*size (max 22); bush ~28. */
function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function isPineAt(x, y, pineFlag) {
  return Boolean(pineFlag) || hash01(x * 0.73 + y * 0.31) < 0.38;
}
function treeRadius(x, y, pineFlag) {
  const scale = 0.85 + hash01(x * 0.37 + y * 0.11) * 0.35;
  return (isPineAt(x, y, pineFlag) ? 24 : 38) * scale;
}
const ROCK_R_MAX = 22;
const BUSH_R = 25; // effective visual radius: sprite is 56 wide but the
// leafy mass is narrower; two bushes 50px apart still read as two blobs
// thanks to their dark outlines.
/** Visual radius of an already-placed node (tree/rock/bush). */
function nodeRadius(n) {
  if (n.kind === 'tree') return treeRadius(n.x, n.y, n.pine);
  if (n.kind === 'rock') return 0.8 * (n.size || 28);
  if (n.kind === 'bush') return BUSH_R;
  return 20;
}

function scatter(rng, count, minGap, avoid) {
  const placed = [];
  let guard = 0;
  while (placed.length < count && guard < count * 60) {
    guard += 1;
    const x = MARGIN + rng() * (FIELD.width - MARGIN * 2);
    const y = 96 + rng() * (FIELD.height - 96 - MARGIN);
    if (dist(x, y, SPAWN.x, SPAWN.y) < CLEAR_RADIUS) continue;
    if (nearPath(x, y, 48)) continue;
    if (((x - 1060) / 105) ** 2 + ((y - 195) / 62) ** 2 <= 1) continue;
    if (avoid && avoid.some((p) => dist(x, y, p.x, p.y) < minGap)) continue;
    if (placed.some((p) => dist(x, y, p.x, p.y) < minGap)) continue;
    placed.push({ x, y });
  }
  return placed;
}

/** Place `count` points clustered around the given ellipse centers
 * (groves), with the same spawn-clear / path-corridor rules as scatter,
 * plus a keep-out around the pond so no trunk stands in water.
 * Spacing is radius-based (v5.0): a candidate at (x, y) with visual radius
 * candRadius(x, y) must sit at least candRadius + otherRadius + pad away
 * from every other node, so canopies and boulders never touch.
 * If the strict pad cannot fit all `count` points (random sampling jams
 * at high density), later phases relax the pad by 2px at a time — never
 * below 0, so radii still never overlap, they just breathe less. */
function clusterScatter(rng, count, centers, candRadius, pad, avoid) {
  const placed = [];
  const phases = [...new Set([pad, Math.max(0, pad - 2), Math.max(0, pad - 4)])];
  for (const ph of phases) {
    let guard = 0;
    while (placed.length < count && guard < count * 1500) {
      guard += 1;
      const c = centers[Math.floor(rng() * centers.length)];
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng());
      const x = c.x + Math.cos(a) * r * c.rx;
      const y = c.y + Math.sin(a) * r * c.ry;
      if (x < MARGIN || x > FIELD.width - MARGIN) continue;
      if (y < 96 || y > FIELD.height - MARGIN) continue;
      if (dist(x, y, SPAWN.x, SPAWN.y) < CLEAR_RADIUS) continue;
      if (nearPath(x, y, 48)) continue;
      // Keep trunks out of the pond (north-east, 1060/195, rx 95 ry 52).
      if (((x - 1060) / 105) ** 2 + ((y - 195) / 62) ** 2 <= 1) continue;
      const cr = candRadius(x, y);
      if (avoid && avoid.some((p) => dist(x, y, p.x, p.y) < cr + nodeRadius(p) + ph)) continue;
      if (placed.some((p) => dist(x, y, p.x, p.y) < cr + p.r + ph)) continue;
      placed.push({ x, y, r: cr });
    }
    if (placed.length >= count) break;
  }
  return placed;
}

/** Build a fresh world from a seeded generator. */
export function createWorld(rng) {
  const speckles = [];
  for (let i = 0; i < 260; i += 1) {
    speckles.push({
      x: rng() * FIELD.width,
      y: rng() * FIELD.height,
      r: 1 + rng() * 2.4,
      shade: rng(),
      flower: rng() < 0.06,
    });
  }
  // v5.0 spaced layout: trees grow in 3 groves (pine grove north-west,
  // a second grove north-centre, a third south-centre), rocks sit in 2
  // clusters, bushes hug the berry field and the south grove — with an open
  // clearing around spawn and worn trails kept free of nodes. Every node
  // keeps its own breathing room (canopy radius + neighbour radius + pad),
  // so no two canopies or boulders ever touch or merge into a blob.
  const treeGap = (pineFlag) => (x, y) => treeRadius(x, y, pineFlag);
  const groveA = clusterScatter(rng, 10, [{ x: 185, y: 205, rx: 175, ry: 110 }], treeGap(true), 4).map(({ x, y }) => ({
    x, y, kind: 'tree', hits: TREE.hits, maxHits: TREE.hits, sway: rng() * Math.PI * 2, pine: true,
  }));
  const groveB = clusterScatter(rng, 9, [{ x: 830, y: 165, rx: 160, ry: 95 }], treeGap(undefined), 4, groveA).map(({ x, y }) => ({
    x, y, kind: 'tree', hits: TREE.hits, maxHits: TREE.hits, sway: rng() * Math.PI * 2,
  }));
  const groveC = clusterScatter(rng, 7, [{ x: 690, y: 615, rx: 155, ry: 80 }], treeGap(undefined), 4, [...groveA, ...groveB]).map(({ x, y }) => ({
    x, y, kind: 'tree', hits: TREE.hits, maxHits: TREE.hits, sway: rng() * Math.PI * 2,
  }));
  const trees = [...groveA, ...groveB, ...groveC];
  const rocks = [
    ...clusterScatter(rng, 8, [{ x: 1060, y: 565, rx: 150, ry: 85 }], () => ROCK_R_MAX, 6, trees),
    ...clusterScatter(rng, 6, [{ x: 330, y: 145, rx: 150, ry: 70 }], () => ROCK_R_MAX, 6, trees),
  ].map(({ x, y }) => ({
    x, y, kind: 'rock', hits: ROCK.hits, maxHits: ROCK.hits, size: 16 + rng() * 12,
  }));
  const bushes = [
    ...clusterScatter(rng, 7, [{ x: 195, y: 565, rx: 175, ry: 85 }], () => BUSH_R, 0, [...trees, ...rocks]),
    ...clusterScatter(rng, 5, [{ x: 540, y: 615, rx: 140, ry: 75 }], () => BUSH_R, 0, [...trees, ...rocks]),
  ].map(({ x, y }) => ({
    x, y, kind: 'bush', hits: BUSH.hits, maxHits: BUSH.hits, berries: 5 + randomInt(rng, 0, 3),
  }));
  // Fiber tufts grow at the foot of trees and bushes, not out in the open.
  const tufts = [];
  {
    const anchors = [...trees, ...rocks, ...bushes];
    let guard = 0;
    while (tufts.length < 18 && guard < 18 * 60) {
      guard += 1;
      const a = anchors[Math.floor(rng() * anchors.length)];
      const ang = rng() * Math.PI * 2;
      const d = 38 + rng() * 38;
      const x = a.x + Math.cos(ang) * d;
      const y = a.y + Math.sin(ang) * d * 0.8;
      if (x < MARGIN || x > FIELD.width - MARGIN) continue;
      if (y < 96 || y > FIELD.height - MARGIN) continue;
      if (dist(x, y, SPAWN.x, SPAWN.y) < CLEAR_RADIUS) continue;
      if (nearPath(x, y, 40)) continue;
      if (tufts.some((p) => dist(x, y, p.x, p.y) < 44)) continue;
      tufts.push({ x, y, kind: 'fiber', hits: FIBER_TUFT.hits, maxHits: FIBER_TUFT.hits });
    }
  }
  // Terrain variety: a pond (north-east) and a dark pine grove (north-west)
  // so the world is not one flat green. Both are visual zones; the pond is
  // shallow and walkable, the grove is just darker ground + pines.
  const pond = { x: 1060, y: 195, rx: 95, ry: 52 };
  const grove = { x: 185, y: 205, rx: 150, ry: 105 };
  // Three readable biomes: Forest (dense pines, north-west), Rocky Area
  // (grey ground + clustered rocks, south-east), Berry Field (dense berry
  // bushes on yellow-green ground, south-west). The clusters are extra
  // nodes on top of the base scatter, so gathering rates stay the same.
  const rocky = { x: 1060, y: 565, rx: 155, ry: 92 };
  const berryField = { x: 195, y: 565, rx: 175, ry: 92 };
  // Biome extras keep off the trails and the spawn clearing too (v4.7:
  // a berry bush was sitting on the obelisk trail). v5.0: they also keep
  // the same radius-based breathing room as the clusters — and return null
  // instead of falling back to the zone centre (which could sit on top of
  // another node) when no spaced spot is found.
  const placeInZone = (zone, sx, sy, avoid, candRadius, pad) => {
    for (const ph of [...new Set([pad, Math.max(0, pad - 2)])]) {
      for (let tries = 0; tries < 600; tries += 1) {
        const x = zone.x + (rng() - 0.5) * zone.rx * sx;
        const y = zone.y + (rng() - 0.5) * zone.ry * sy;
        if (dist(x, y, SPAWN.x, SPAWN.y) < CLEAR_RADIUS) continue;
        if (nearPath(x, y, 48)) continue;
        if (((x - 1060) / 105) ** 2 + ((y - 195) / 62) ** 2 <= 1) continue;
        if (avoid && avoid.some((n) => dist(x, y, n.x, n.y) < candRadius(x, y) + nodeRadius(n) + ph)) continue;
        return { x, y };
      }
    }
    return null;
  };
  for (let i = 0; i < 5; i += 1) {
    const spot = placeInZone(grove, 1.6, 1.5, [...trees, ...rocks, ...bushes], (x, y) => treeRadius(x, y, true), 4);
    if (!spot) continue;
    trees.push({
      ...spot,
      kind: 'tree', hits: TREE.hits, maxHits: TREE.hits,
      sway: rng() * Math.PI * 2, pine: true,
    });
  }
  for (let i = 0; i < 6; i += 1) {
    const spot = placeInZone(rocky, 1.8, 1.7, [...trees, ...rocks, ...bushes], () => ROCK_R_MAX, 6);
    if (!spot) continue;
    rocks.push({
      ...spot,
      kind: 'rock', hits: ROCK.hits, maxHits: ROCK.hits, size: 16 + rng() * 12,
    });
  }
  for (let i = 0; i < 6; i += 1) {
    const spot = placeInZone(berryField, 1.8, 1.6, [...trees, ...rocks, ...bushes], () => BUSH_R, 0);
    if (!spot) continue;
    bushes.push({
      ...spot,
      kind: 'bush', hits: BUSH.hits, maxHits: BUSH.hits, berries: 5 + randomInt(rng, 0, 3),
    });
  }

  // --- v4.4 visual decor (seeded, decoration only — no gameplay effect) ---
  // Ground patches: small faint blotches of light/dark green, dirt and grey
  // so no stretch of grass reads flat. Tint follows the biome under it.
  // (v4.7: shrunk + faded + spaced — the big overlapping blobs read as
  // blotches when zoomed in.)
  const inZone = (x, y, z) => ((x - z.x) / z.rx) ** 2 + ((y - z.y) / z.ry) ** 2 <= 1;
  const groundPatches = [];
  const patchColors = {
    light: 'rgba(166,214,110,0.10)',
    dark: 'rgba(24,74,38,0.10)',
    dirt: 'rgba(170,140,90,0.08)',
    mid: 'rgba(110,180,90,0.08)',
    deep: 'rgba(16,52,26,0.09)',
    grey: 'rgba(130,128,122,0.14)',
    berry: 'rgba(200,210,100,0.12)',
  };
  for (let i = 0; i < 90; i += 1) {
    let x = 0;
    let y = 0;
    let ok = false;
    for (let tries = 0; tries < 40 && !ok; tries += 1) {
      x = rng() * FIELD.width;
      y = rng() * FIELD.height;
      ok = groundPatches.every((p) => dist(x, y, p.x, p.y) >= 55);
    }
    let color;
    if (inZone(x, y, rocky)) color = rng() < 0.6 ? patchColors.grey : patchColors.dirt;
    else if (inZone(x, y, berryField)) color = rng() < 0.6 ? patchColors.berry : patchColors.light;
    else if (inZone(x, y, grove)) color = rng() < 0.6 ? patchColors.deep : patchColors.dark;
    else color = [patchColors.light, patchColors.dark, patchColors.dirt, patchColors.mid, patchColors.deep][Math.floor(rng() * 5)];
    groundPatches.push({
      x, y, rx: 20 + rng() * 35, ry: 10 + rng() * 16, rot: (rng() - 0.5) * 0.6, color,
    });
  }
  // Small ground detail: grass tufts, flowers, pebbles, mushrooms, twigs.
  // Density follows the biome: flowers in the Berry Field, pebbles in the
  // Rocky Area, dark grass and mushrooms in the grove.
  const groundDecor = [];
  const decorAnchors = [...trees, ...rocks, ...bushes, ...tufts];
  for (let i = 0; i < 240; i += 1) {
    // v4.7: decor hugs the nodes (or lines the trails) instead of
    // scattering evenly across the whole map.
    let x;
    let y;
    if (rng() < 0.85) {
      const a = decorAnchors[Math.floor(rng() * decorAnchors.length)];
      const ang = rng() * Math.PI * 2;
      const d = 18 + rng() * 48;
      x = a.x + Math.cos(ang) * d;
      y = a.y + Math.sin(ang) * d * 0.8;
    } else {
      const p = PATHS[Math.floor(rng() * PATHS.length)];
      const tt = rng();
      x = p.ax + (p.bx - p.ax) * tt + (rng() - 0.5) * 56;
      y = p.ay + (p.by - p.ay) * tt + (rng() - 0.5) * 44;
    }
    x = Math.max(8, Math.min(FIELD.width - 8, x));
    y = Math.max(90, Math.min(FIELD.height - 8, y));
    let kind;
    const r = rng();
    if (inZone(x, y, rocky)) kind = r < 0.55 ? 'pebble' : r < 0.8 ? 'grass' : 'twig';
    else if (inZone(x, y, berryField)) kind = r < 0.4 ? 'flower' : r < 0.7 ? 'grass' : r < 0.85 ? 'pebble' : 'twig';
    else if (inZone(x, y, grove)) kind = r < 0.6 ? 'grass' : r < 0.75 ? 'mushroom' : r < 0.9 ? 'twig' : 'flower';
    else kind = r < 0.55 ? 'grass' : r < 0.7 ? 'flower' : r < 0.85 ? 'pebble' : r < 0.93 ? 'twig' : 'mushroom';
    // v4.5 rare kinds (decoration only): a few golden flowers and a few
    // glow-capped mushrooms that shine at night. Same 240 items, same
    // counts everywhere else — only the kind label changes.
    if (kind === 'flower' && rng() < 0.12) kind = 'goldflower';
    else if (kind === 'mushroom' && rng() < 0.4) kind = 'glowshroom';
    groundDecor.push({ x, y, kind, v: rng() });
  }
  // Force the exact rare counts v4.5 established (6 goldflowers, 6
  // glowshrooms) no matter how the rng sequence falls after the v4.7
  // re-layout: convert extras down, top up from the base kind if short.
  const forceRareCount = (kind, base, target) => {
    let have = groundDecor.filter((d) => d.kind === kind).length;
    for (const d of groundDecor) {
      if (have <= target) break;
      if (d.kind === kind) { d.kind = base; have -= 1; }
    }
    for (const d of groundDecor) {
      if (have >= target) break;
      if (d.kind === base) { d.kind = kind; have += 1; }
    }
  };
  forceRareCount('goldflower', 'flower', 6);
  forceRareCount('glowshroom', 'mushroom', 6);
  // Two big landmarks as visual anchors (static, no collision, no gameplay):
  // an ancient rune monolith (south-west) and a fallen giant trunk (east).
  const landmarks = [
    { kind: 'monolith', x: 150, y: 470 },
    { kind: 'giantlog', x: 1130, y: 430 },
  ];
  return {
    rng,
    time: 0,
    day: 1,
    isNight: false,
    timeInPhase: 0,
    phaseTotal: FIRST_DAY_SECONDS,
    duskWarned: false,
    pond,
    grove,
    biomes: { rocky, berryField },
    emberTimer: 0,
    leafTimer: 0,
    nightComp: { wolves: 0, bears: 0 },
    muted: false,
    nightAlpha: 0,
    shake: 0,
    bossMoment: 0,
    cold: false,
    wellFed: false,
    wellFedTimer: 0,
    player: {
      x: SPAWN.x, y: SPAWN.y, vx: 0, vy: 0, facing: 1, faceY: 0,
      walkPhase: 0, moving: false, swingTimer: 0, swingAngle: 0,
      swingActive: false, invulnerable: 0, hurtFlash: 0, weapon: 'axe',
    },
    hp: HP_MAX,
    hunger: HUNGER_MAX,
    starveTimer: 0,
    healTimer: 0,
    inv: { wood: 0, stone: 0, berries: 0, fiber: 0, torch: 0, meal: 0, sword: 0, spear: 0, bow: 0, golden_apple: 0 },
    selectedSlot: 0,
    trees, rocks, bushes, tufts, speckles, groundPatches, groundDecor, landmarks,
    campfires: [],
    walls: [],
    traps: [],
    chests: [],
    wolves: [],
    arrows: [],
    particles: [],
    floats: [],
    events: [],
    buildOpen: false,
    buildSelected: 0,
    inventoryOpen: false,
    chestOpen: -1,
    nightSpawned: 0,
    wolvesSlain: 0,
    bossSlain: false,
    gathered: 0,
    crafted: 0,
    over: false,
    won: false,
    message: '',
    messageTimer: 0,
  };
}

/** Seconds left in the current phase, and its name. */
export function phaseInfo(state) {
  return {
    isNight: state.isNight,
    left: Math.max(0, state.phaseTotal - state.timeInPhase),
    total: state.phaseTotal,
  };
}

function addFloat(state, x, y, text, color) {
  state.floats.push({ x, y, text, color: color || '#fff8e7', life: 1.1 });
}

function burst(state, x, y, color, count) {
  for (let i = 0; i < count; i += 1) {
    const a = state.rng() * Math.PI * 2;
    const sp = randomRange(state.rng, 30, 100);
    state.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 20,
      life: 0.5 + state.rng() * 0.4, maxLife: 0.9, color, size: 2 + state.rng() * 3,
    });
  }
}

function nearestLitCampfire(state, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const fire of state.campfires) {
    if (!fire.lit) continue;
    const d = dist(x, y, fire.x, fire.y);
    if (d < bestD) {
      bestD = d;
      best = fire;
    }
  }
  return best === null ? null : { fire: best, dist: bestD };
}

function nearLitCampfire(state, x, y, radius) {
  const found = nearestLitCampfire(state, x, y);
  return found !== null && found.dist <= radius;
}

/** Can the named recipe be crafted right now? Returns a reason string or ''. */
export function craftBlockedReason(state, recipe) {
  if (recipe.needsFire && !nearLitCampfire(state, state.player.x, state.player.y, 150)) {
    return 'Need a lit campfire nearby';
  }
  for (const [key, need] of Object.entries(recipe.cost)) {
    if ((state.inv[key] || 0) < need) return `Need ${need - (state.inv[key] || 0)} more ${key}`;
  }
  return '';
}

/** Craft a recipe by id. Returns true when it was built. */
export function craftRecipe(state, recipeId) {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe) return false;
  if (craftBlockedReason(state, recipe) !== '') return false;
  for (const [key, need] of Object.entries(recipe.cost)) state.inv[key] -= need;
  const p = state.player;
  if (recipe.id === 'campfire') {
    const fx = p.x + p.facing * 52;
    const fy = p.y + p.faceY * 52 + 26;
    state.campfires.push({
      x: Math.max(60, Math.min(FIELD.width - 60, fx)),
      y: Math.max(120, Math.min(FIELD.height - 50, fy)),
      lit: true, flame: 0,
    });
    addFloat(state, p.x, p.y - 30, 'Campfire built!', '#ffb74d');
  } else if (recipe.id === 'wall') {
    const wx = p.x + p.facing * 46;
    const wy = p.y + p.faceY * 46 + 18;
    state.walls.push({
      x: Math.max(50, Math.min(FIELD.width - 50, wx)),
      y: Math.max(110, Math.min(FIELD.height - 40, wy)),
      hp: 4,
    });
    addFloat(state, p.x, p.y - 30, 'Wall raised!', '#d7ccc8');
  } else if (recipe.id === 'trap') {
    const tx = p.x + p.facing * 46;
    const ty = p.y + p.faceY * 46 + 18;
    state.traps.push({
      x: Math.max(50, Math.min(FIELD.width - 50, tx)),
      y: Math.max(110, Math.min(FIELD.height - 40, ty)),
      armed: true,
    });
    addFloat(state, p.x, p.y - 30, 'Spike trap set!', '#d7ccc8');
  } else if (recipe.id === 'chest') {
    // Storage chest: a wooden box in front of the player, solid like a
    // campfire, opened with F when standing close to it.
    const cx = p.x + p.facing * 46;
    const cy = p.y + p.faceY * 46 + 18;
    state.chests.push({
      x: Math.max(50, Math.min(FIELD.width - 50, cx)),
      y: Math.max(110, Math.min(FIELD.height - 40, cy)),
      items: { wood: 0, stone: 0, berries: 0, fiber: 0, torch: 0, meal: 0, golden_apple: 0 },
    });
    addFloat(state, p.x, p.y - 30, 'Storage Chest placed! (F to open)', '#ffd54f');
  } else if (recipe.id === 'torch') {
    state.inv.torch += 1;
    addFloat(state, p.x, p.y - 30, '+1 Torch', '#ffe082');
  } else if (recipe.id === 'sword' || recipe.id === 'spear' || recipe.id === 'bow') {
    state.inv[recipe.id] += 1;
    p.weapon = recipe.id;
    addFloat(state, p.x, p.y - 30, `${recipe.name} equipped! (Q to switch)`, '#ffe082');
  } else if (recipe.id === 'meal') {
    state.inv.meal += 1;
    addFloat(state, p.x, p.y - 30, '+1 Cooked Meal', '#ffcc80');
  }
  state.crafted += 1;
  state.events.push(EVENT_CRAFT);
  burst(state, p.x, p.y - 10, '#ffeb3b', 10);
  return true;
}

/** Items that fit in a storage chest (resources + Golden Apple — weapons stay on you). */
export const STORABLE = ['wood', 'stone', 'berries', 'fiber', 'torch', 'meal', 'golden_apple'];

/** The open chest's index, or -1 when no chest is open. */
export function openChestIndex(state) {
  if (state.chestOpen < 0 || state.chestOpen >= state.chests.length) return -1;
  return state.chestOpen;
}

/** Move one unit of a resource from the pack into the open chest. */
export function depositItem(state, itemId) {
  const i = openChestIndex(state);
  if (i < 0 || !STORABLE.includes(itemId)) return false;
  if ((state.inv[itemId] || 0) <= 0) return false;
  state.inv[itemId] -= 1;
  const chest = state.chests[i];
  chest.items[itemId] = (chest.items[itemId] || 0) + 1;
  return true;
}

/** Move one unit of a resource from the open chest back into the pack. */
export function withdrawItem(state, itemId) {
  const i = openChestIndex(state);
  if (i < 0 || !STORABLE.includes(itemId)) return false;
  const chest = state.chests[i];
  if ((chest.items[itemId] || 0) <= 0) return false;
  chest.items[itemId] -= 1;
  state.inv[itemId] = (state.inv[itemId] || 0) + 1;
  return true;
}

/** Index of the nearest chest within 80 px of the player, or -1. */
export function nearestChest(state) {
  let best = -1;
  let bestD = 80;
  for (let i = 0; i < state.chests.length; i += 1) {
    const d = dist(state.player.x, state.player.y, state.chests[i].x, state.chests[i].y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Cycle to the next owned weapon (axe is always owned). */
export function cycleWeapon(state) {
  const owned = WEAPON_ORDER.filter((w) => w === 'axe' || (state.inv[w] || 0) > 0);
  const i = owned.indexOf(state.player.weapon);
  state.player.weapon = owned[(i + 1) % owned.length];
  addFloat(state, state.player.x, state.player.y - 30, `${WEAPONS[state.player.weapon].name} ready`, '#ffe082');
  return state.player.weapon;
}

/** Eat the best food available: cooked meal first, else a raw berry. */
export function eatFood(state) {
  if (state.inv.meal > 0) {
    state.inv.meal -= 1;
    state.hunger = Math.min(HUNGER_MAX, state.hunger + FOOD.mealHunger);
    addFloat(state, state.player.x, state.player.y - 34, `+${FOOD.mealHunger} hunger`, '#ffcc80');
    state.events.push(EVENT_EAT);
    return true;
  }
  if (state.inv.berries > 0) {
    state.inv.berries -= 1;
    state.hunger = Math.min(HUNGER_MAX, state.hunger + FOOD.berryHunger);
    addFloat(state, state.player.x, state.player.y - 34, `+${FOOD.berryHunger} hunger`, '#ef9a9a');
    state.events.push(EVENT_EAT);
    return true;
  }
  state.message = 'Nothing to eat — gather berries!';
  state.messageTimer = 2;
  return false;
}

/** Eat a Golden Apple from the pack: +50 HP and Well-fed for 30 s. */
export function eatGoldenApple(state) {
  if ((state.inv.golden_apple || 0) <= 0) return false;
  state.inv.golden_apple -= 1;
  state.hp = Math.min(HP_MAX, state.hp + GOLDEN_APPLE.healHp);
  state.wellFedTimer = GOLDEN_APPLE.wellFedSeconds;
  addFloat(state, state.player.x, state.player.y - 34, `+${GOLDEN_APPLE.healHp} HP — Well-fed!`, '#ffd54f');
  state.events.push(EVENT_EAT);
  return true;
}

/** Fiber + Golden Apple loot when a wolf, bear or boss dies. THE ALPHA
 * always drops one Golden Apple; a Pack Leader drops one 25% of the time. */
function awardKillLoot(state, wolf) {
  const loot = wolf.kind === 'boss' ? 5 : wolf.kind === 'bear' ? 2 : 1 + Math.floor(state.rng() * 2);
  state.inv.fiber += loot;
  state.gathered += loot;
  const apple = wolf.kind === 'boss' || (wolf.type === 'leader' && state.rng() < 0.25);
  if (apple) {
    state.inv.golden_apple += 1;
    addFloat(state, wolf.x, wolf.y - 66, 'Golden Apple! Eat it in the bag: +50 HP', '#ffd54f');
  }
  return loot;
}

/** Keyboard swing (Space) auto-aim: the nearest wolf or resource node within
 * 110 px of the player — close enough that the swing actually reaches
 * it — else a point in the player's facing direction. */
export function nearestSwingTarget(state) {
  const p = state.player;
  const weapon = WEAPONS[p.weapon] || WEAPONS.axe;
  let best = null;
  let bestD = Math.max(110, weapon.range);
  for (const wolf of state.wolves) {
    if (wolf.hp <= 0) continue;
    const d = dist(p.x, p.y, wolf.x, wolf.y);
    if (d < bestD) {
      bestD = d;
      best = { x: wolf.x, y: wolf.y };
    }
  }
  const nodes = [...state.trees, ...state.rocks, ...state.bushes, ...state.tufts];
  for (const node of nodes) {
    if (node.hits <= 0) continue;
    const d = dist(p.x, p.y, node.x, node.y);
    if (d < bestD) {
      bestD = d;
      best = { x: node.x, y: node.y };
    }
  }
  if (best) return best;
  return { x: p.x + p.facing * weapon.range, y: p.y + p.faceY * weapon.range };
}

/** Swing the equipped weapon toward a point: harvest a resource or hit a wolf. */
export function swingAxe(state, targetX, targetY) {
  const p = state.player;
  const weapon = WEAPONS[p.weapon] || WEAPONS.axe;
  if (p.swingTimer > 0 || state.over || state.won) return;
  p.swingTimer = weapon.cooldown;
  p.swingActive = true;
  const dx = targetX - p.x;
  const dy = targetY - p.y;
  const len = Math.hypot(dx, dy) || 1;
  p.facing = dx / len;
  p.faceY = dy / len;
  p.swingAngle = Math.atan2(dy, dx);
  if (p.weapon === 'bow') {
    // A bow looses an arrow: it flies straight and hurts the first wolf it
    // touches. Arrows only hunt wolves — they cannot harvest.
    const arrowSpeed = 520;
    state.arrows.push({
      x: p.x + p.facing * 20, y: p.y + p.faceY * 20 - 6,
      vx: p.facing * arrowSpeed, vy: p.faceY * arrowSpeed,
      life: weapon.range / arrowSpeed + 0.15, damage: weapon.damage,
    });
    state.events.push(EVENT_BOW);
    return;
  }
  const reachX = p.x + p.facing * weapon.range;
  const reachY = p.y + p.faceY * weapon.range;

  // Wolves, bears and the boss first: a hit hurts, a kill drops fiber.
  for (const wolf of state.wolves) {
    if (wolf.hp <= 0) continue;
    const hitR = wolf.kind === 'boss' ? 64 : wolf.kind === 'bear' ? 58 : 46;
    if (dist(reachX, reachY, wolf.x, wolf.y) < hitR) {
      wolf.hp -= weapon.damage;
      wolf.flash = 0.25;
      wolf.kx = p.facing * weapon.knock;
      wolf.ky = p.faceY * weapon.knock;
      addFloat(state, wolf.x, wolf.y - 30, `-${weapon.damage}`, '#ff5252');
      burst(state, wolf.x, wolf.y - 10, '#ef5350', 8);
      state.events.push(p.weapon === 'axe' ? EVENT_HIT : EVENT_SWORD_HIT);
      if (wolf.hp <= 0) {
        state.wolvesSlain += 1;
        const loot = awardKillLoot(state, wolf);
        if (wolf.kind === 'boss') {
          state.bossSlain = true;
          addFloat(state, wolf.x, wolf.y - 48, `THE ALPHA is slain! +${loot} fiber`, '#ffd54f');
        } else {
          addFloat(state, wolf.x, wolf.y - 48, wolf.kind === 'bear' ? `Bear slain! +${loot} fiber` : `Wolf slain! +${loot} fiber`, '#e6ee9c');
        }
        state.events.push(EVENT_SLAY);
      }
      return;
    }
  }

  const nodes = [
    ...state.trees.map((n) => ({ node: n, kind: 'tree', r: 30 })),
    ...state.rocks.map((n) => ({ node: n, kind: 'rock', r: 30 })),
    ...state.bushes.map((n) => ({ node: n, kind: 'bush', r: 30 })),
    ...state.tufts.map((n) => ({ node: n, kind: 'fiber', r: 26 })),
  ];
  let best = null;
  let bestD = Infinity;
  for (const entry of nodes) {
    if (entry.node.hits <= 0) continue;
    const d = dist(reachX, reachY, entry.node.x, entry.node.y);
    if (d < entry.r + 14 && d < bestD) {
      bestD = d;
      best = entry;
    }
  }
  if (!best) {
    // A swing through empty air still whooshes (sharper for a blade).
    state.events.push(p.weapon === 'axe' ? EVENT_SWING : EVENT_SWORD_SWING);
    return;
  }
  const node = best.node;
  node.hits -= 1;
  state.events.push(EVENT_CHOP);
  if (best.kind === 'tree') {
    state.inv.wood += TREE.woodPerHit;
    state.gathered += TREE.woodPerHit;
    addFloat(state, node.x, node.y - 44, `+${TREE.woodPerHit} wood`, '#a1887f');
    burst(state, node.x, node.y - 8, '#8d6e63', 8);
    if (node.hits <= 0) {
      state.inv.wood += TREE.woodBonus;
      addFloat(state, node.x, node.y - 62, `Tree felled! +${TREE.woodBonus} wood`, '#ffcc80');
      burst(state, node.x, node.y - 8, '#a1887f', 16);
    }
  } else if (best.kind === 'rock') {
    state.inv.stone += ROCK.stonePerHit;
    state.gathered += ROCK.stonePerHit;
    addFloat(state, node.x, node.y - 34, `+${ROCK.stonePerHit} stone`, '#b0bec5');
    burst(state, node.x, node.y - 6, '#90a4ae', 8);
  } else if (best.kind === 'bush') {
    state.inv.berries += BUSH.berriesPerHit;
    state.gathered += BUSH.berriesPerHit;
    addFloat(state, node.x, node.y - 34, `+${BUSH.berriesPerHit} berries`, '#ef9a9a');
    burst(state, node.x, node.y - 6, '#c62828', 7);
  } else {
    state.inv.fiber += FIBER_TUFT.fiberPerHit;
    state.gathered += FIBER_TUFT.fiberPerHit;
    addFloat(state, node.x, node.y - 30, `+${FIBER_TUFT.fiberPerHit} fiber`, '#e6ee9c');
    burst(state, node.x, node.y - 4, '#cddc39', 7);
  }
  state.events.push(EVENT_PICKUP);
}

function spawnEdge(rng) {
  const side = rng();
  if (side < 0.25) return { x: 40, y: 140 + rng() * 540 };
  if (side < 0.5) return { x: FIELD.width - 40, y: 140 + rng() * 540 };
  if (side < 0.75) return { x: 60 + rng() * 1160, y: 120 };
  return { x: 60 + rng() * 1160, y: FIELD.height - 40 };
}

function spawnWolves(state) {
  const comp = NIGHT_COMP[Math.min(state.day, 5)] || NIGHT_COMP[5];
  state.nightComp = { wolves: comp.wolves, bears: comp.bears, boss: comp.boss || 0 };
  state.nightSpawned = comp.wolves + comp.bears + (comp.boss || 0);
  const first = state.wolves.length;
  // Enemy state machine, three roles:
  // - Scout: orbits the firelight's edge, watches, never attacks directly.
  // - Aggressive: hunts the player, slides around walls to find a gap.
  // - Pack Leader (night 4+): bigger, tougher, howls in 2 reinforcements.
  // - THE ALPHA (night 5 only): the boss. Huge, 30 HP, hits for 2 hearts,
  //   shrugs off firelight, and howls in reinforcements at half HP.
  const leaders = state.day >= 4 ? 1 : 0;
  const scouts = state.day >= 2 ? 2 : 0;
  for (let i = 0; i < comp.wolves; i += 1) {
    const pos = spawnEdge(state.rng);
    let type = 'aggressive';
    let hp = WOLF.hp;
    if (i < leaders) { type = 'leader'; hp = 5; }
    else if (i < leaders + scouts) type = 'scout';
    state.wolves.push({
      kind: 'wolf', type, x: pos.x, y: pos.y, hp, maxHp: hp,
      flash: 0, kx: 0, ky: 0, attackTimer: 0, phase: state.rng() * Math.PI * 2,
      howled: false, lungeT: 2 + state.rng() * 2, lunging: 0, fleeT: 0,
      slideT: 0, summoned: false, bold: false,
    });
  }
  for (let i = 0; i < comp.bears; i += 1) {
    const pos = spawnEdge(state.rng);
    state.wolves.push({
      kind: 'bear', type: 'bear', x: pos.x, y: pos.y, hp: BEAR.hp, maxHp: BEAR.hp,
      flash: 0, kx: 0, ky: 0, attackTimer: 0, phase: state.rng() * Math.PI * 2,
      howled: false, lungeT: 0, lunging: 0, fleeT: 0,
      slideT: 0, summoned: false, bold: true,
    });
  }
  if (comp.boss > 0) {
    const pos = spawnEdge(state.rng);
    state.wolves.push({
      kind: 'boss', type: 'boss', x: pos.x, y: pos.y, hp: BOSS.hp, maxHp: BOSS.hp,
      flash: 0, kx: 0, ky: 0, attackTimer: 0, phase: state.rng() * Math.PI * 2,
      howled: false, lungeT: 0, lunging: 0, fleeT: 0,
      slideT: 0, summoned: false, bold: true,
    });
    state.events.push(EVENT_BOSS);
    // v4.9 boss moment: an ember burst where THE ALPHA appears, a short
    // screen shake and a fading orange vignette — all over within a second.
    burst(state, pos.x, pos.y - 10, '#ff9800', 16);
    burst(state, pos.x, pos.y - 10, '#ffd54f', 12);
    burst(state, pos.x, pos.y - 10, '#ff7043', 8);
    state.shake = 14;
    state.bossMoment = 0.9;
  }
  // From night 2 on, one wolf is bold: it ignores the campfire's edge, so
  // camping beside the fire is no longer 100% safe.
  if (comp.bold > 0 && state.wolves.length > first) {
    state.wolves[first].bold = true;
  }
  state.events.push(EVENT_HOWL);
  if (comp.bears > 0) state.events.push(EVENT_BEAR);
  if (comp.boss > 0) {
    state.message = `Night 5 — THE ALPHA has come! Slay the Pack Leader!`;
  } else {
    state.message = `Night ${state.day} — ${comp.wolves} wolves${comp.bears > 0 ? ` + ${comp.bears} bear${comp.bears > 1 ? 's' : ''}` : ''} are hunting!`;
  }
  state.messageTimer = 3;
}

function dawn(state) {
  // Fresh sprouts each morning keep the loop going. v5.0: sprouts keep
  // the same radius-based breathing room as the initial layout (and stay
  // off the trails / pond), so a regrown tree never lands on another node.
  // (A flat min-gap cannot work here: an oak canopy reaches 46px, so a
  // sprout 62px from its trunk would still sit under its crown.)
  const sproutSpot = (kind) => {
    const candR = kind === 'tree' ? (x, y) => treeRadius(x, y, undefined) : kind === 'bush' ? () => BUSH_R : () => 24; // fiber: 24 + 20 (tuft node radius) = 44, same as initial tufts
    const pad = kind === 'tree' ? 4 : 0;
    for (let tries = 0; tries < 400; tries += 1) {
      const x = MARGIN + state.rng() * (FIELD.width - MARGIN * 2);
      const y = 96 + state.rng() * (FIELD.height - 96 - MARGIN);
      if (dist(x, y, SPAWN.x, SPAWN.y) < CLEAR_RADIUS) continue;
      if (nearPath(x, y, 48)) continue;
      if (((x - 1060) / 105) ** 2 + ((y - 195) / 62) ** 2 <= 1) continue;
      const nodes = [...state.trees, ...state.rocks, ...state.bushes, ...state.tufts];
      if (nodes.some((n) => dist(x, y, n.x, n.y) < candR(x, y) + nodeRadius(n) + pad)) continue;
      return { x, y };
    }
    return null;
  };
  const sprout = (kind) => {
    for (let i = 0; i < 3; i += 1) {
      const s = sproutSpot(kind);
      if (!s) continue;
      if (kind === 'tree') state.trees.push({ ...s, kind: 'tree', hits: TREE.hits, maxHits: TREE.hits, sway: state.rng() * 6 });
      if (kind === 'bush') state.bushes.push({ ...s, kind: 'bush', hits: BUSH.hits, maxHits: BUSH.hits, berries: 5 });
      if (kind === 'fiber') state.tufts.push({ ...s, kind: 'fiber', hits: FIBER_TUFT.hits, maxHits: FIBER_TUFT.hits });
    }
  };
  sprout('tree');
  sprout('bush');
  sprout('fiber');
  for (const bush of state.bushes) {
    if (bush.hits <= 0) { bush.hits = BUSH.hits; bush.berries = 5; }
  }
  for (const rock of state.rocks) {
    if (rock.hits <= 0) rock.hits = 1;
  }
  state.message = `Day ${state.day} — gather, build, and be ready for night.`;
  state.messageTimer = 3;
}

function hurtPlayer(state, heartsAmount) {
  const p = state.player;
  if (p.invulnerable > 0 || state.over) return;
  state.hp -= heartsAmount * HP_PER_HEART;
  p.invulnerable = PLAYER.invulnerable;
  p.hurtFlash = 0.35;
  state.shake = 9;
  state.events.push(EVENT_HURT);
  burst(state, p.x, p.y - 12, '#e53935', 12);
  if (state.hp <= 0) {
    state.hp = 0;
    state.over = true;
    state.events.push(EVENT_OVER);
  }
}

/** Advance the simulation by dt seconds, reading held input. */
export function updateWorld(state, input, dt) {
  if (state.over || state.won) return;
  const p = state.player;

  // --- clock: day 75 s, night 45 s, then the next day ---
  state.time += dt;
  state.timeInPhase += dt;
  if (state.timeInPhase >= state.phaseTotal) {
    state.timeInPhase = 0;
    if (!state.isNight) {
      state.isNight = true;
      state.phaseTotal = NIGHT_SECONDS;
      spawnWolves(state);
    } else {
      state.isNight = false;
      state.phaseTotal = DAY_SECONDS;
      state.day += 1;
      state.duskWarned = false;
      // Dawn breaks the hunt: surviving wolves melt back into the forest.
      state.wolves = [];
      if (state.inv.torch > 0) state.inv.torch -= 1;
      if (state.day > NIGHTS_TO_WIN) {
        state.won = true;
        state.events.push(EVENT_WIN);
        return;
      }
      dawn(state);
    }
  }
  // Dusk warning: 10 s before the first night falls, once per day.
  if (!state.isNight && !state.duskWarned && state.phaseTotal - state.timeInPhase <= 10) {
    state.duskWarned = true;
    state.message = 'Night falls soon — get to your fire!';
    state.messageTimer = 3;
  }

  // --- movement, blocked by arena bounds, trees, rocks, walls and campfires ---
  const mv = input.moveVector();
  p.moving = mv.x !== 0 || mv.y !== 0;
  if (p.moving) {
    p.facing = mv.x !== 0 ? mv.x : p.facing;
    p.faceY = mv.y;
    p.walkPhase += dt * 11;
  }
  const speed = PLAYER.speed;
  let nx = p.x + mv.x * speed * dt;
  let ny = p.y + mv.y * speed * dt;
  nx = Math.max(24, Math.min(FIELD.width - 24, nx));
  ny = Math.max(104, Math.min(FIELD.height - 24, ny));
  const solid = [
    ...state.trees.filter((t) => t.hits > 0).map((t) => ({ x: t.x, y: t.y, r: 20 })),
    ...state.rocks.filter((r) => r.hits > 0).map((r) => ({ x: r.x, y: r.y, r: r.size * 0.8 })),
    ...state.walls.map((w) => ({ x: w.x, y: w.y, r: 24 })),
    ...state.campfires.map((f) => ({ x: f.x, y: f.y, r: 22 })),
    ...state.chests.map((c) => ({ x: c.x, y: c.y, r: 24 })),
  ];
  let blocked = false;
  for (const s of solid) {
    if (dist(nx, ny, s.x, s.y) < s.r + PLAYER.radius - 4) { blocked = true; break; }
  }
  if (!blocked) {
    p.x = nx;
    p.y = ny;
  }

  // --- swing: Space auto-aims at the nearest wolf/node; mouse click aims at the mouse ---
  if (input.swingHeld()) {
    const t = nearestSwingTarget(state);
    swingAxe(state, t.x, t.y);
  } else if (input.mouseClicked()) {
    swingAxe(state, input.mouse().x, input.mouse().y);
  }
  if (p.swingTimer > 0) {
    p.swingTimer -= dt;
    if (p.swingTimer <= 0) p.swingActive = false;
  }
  if (p.invulnerable > 0) p.invulnerable -= dt;
  if (p.hurtFlash > 0) p.hurtFlash -= dt;

  // --- hunger: faster at night; empty hunger eats hearts; campfire heals ---
  const drain = state.isNight ? HUNGER_DRAIN_NIGHT : HUNGER_DRAIN_DAY;
  const resting = nearLitCampfire(state, p.x, p.y, 130);
  state.hunger = Math.max(0, state.hunger - drain * dt * (resting && state.isNight ? 0.4 : 1));
  if (state.hunger <= 0) {
    state.starveTimer += dt;
    if (state.starveTimer >= STARVE_TICK) {
      state.starveTimer = 0;
      hurtPlayer(state, 1);
      state.message = 'You are starving — eat something!';
      state.messageTimer = 2.5;
    }
  } else {
    state.starveTimer = 0;
  }
  if (resting && state.hp < HP_MAX) {
    state.healTimer += dt;
    if (state.healTimer >= 1 / CAMPFIRE_HEAL) {
      state.healTimer = 0;
      state.hp = Math.min(HP_MAX, state.hp + HP_PER_HEART);
      addFloat(state, p.x, p.y - 34, `+${HP_PER_HEART} HP`, '#ef9a9a');
    }
  } else {
    state.healTimer = 0;
  }

  // --- status: Cold drains HP at night far from fire; Well-fed regens it ---
  state.cold = state.isNight && !nearLitCampfire(state, p.x, p.y, 150) && state.inv.torch <= 0;
  state.wellFed = state.hunger > WELLFED_THRESHOLD || state.wellFedTimer > 0;
  if (state.cold) state.hp -= COLD_DRAIN * dt;
  if (state.wellFed) state.hp = Math.min(HP_MAX, state.hp + WELLFED_REGEN * dt);
  if (state.hp <= 0 && !state.over) {
    state.hp = 0;
    state.over = true;
    state.events.push(EVENT_OVER);
  }

  // --- wolves and bears: at night they hunt, each in its own way ---
  for (const wolf of state.wolves) {
    if (wolf.hp <= 0) continue;
    wolf.phase += dt * 8;
    if (wolf.flash > 0) wolf.flash -= dt;
    if (wolf.attackTimer > 0) wolf.attackTimer -= dt;
    const isBear = wolf.kind === 'bear';
    const isBoss = wolf.kind === 'boss';
    const d = dist(wolf.x, wolf.y, p.x, p.y);
    const fire = nearestLitCampfire(state, wolf.x, wolf.y);
    const inGlow = fire !== null && fire.dist < WOLF.glowRadius;
    const baseSpeed = isBear ? BEAR.speed : isBoss ? BOSS.speed : (WOLF.speedBase + WOLF.speedPerNight * (state.day - 1));
    const attackRange = isBear ? BEAR.attackRange : isBoss ? BOSS.attackRange : WOLF.attackRange;
    const attackDamage = isBear ? BEAR.attackDamage : isBoss ? BOSS.attackDamage : WOLF.attackDamage;
    const attackCooldown = isBear ? BEAR.attackCooldown : isBoss ? BOSS.attackCooldown : WOLF.attackCooldown;
    let wSpeed = baseSpeed * (inGlow && !isBear && !isBoss ? WOLF.glowSlow : 1);
    // A lit campfire is a wall of light: wolves stop at its edge — except
    // the bold wolf, the bear and the boss, which push straight through.
    if (!wolf.bold && !isBear && !isBoss && fire !== null && fire.dist < WOLF.campfireFear && d > 90) wSpeed = 0;
    // A held torch keeps them at arm's length — aggressive wolves push
    // through it, scouts and leaders hold off, bears and the boss only slow.
    if (state.inv.torch > 0) {
      if (isBear || isBoss) wSpeed *= 0.7;
      else if (wolf.type !== 'aggressive' && d < 95) wSpeed = 0;
      else if (d < 64) wSpeed *= 0.4;
    }
    // Steering per state-machine role:
    // - Scout: orbits the player at ~150 px and never closes in.
    // - Aggressive: runs straight in; pressed against a wall it slides
    //   along it looking for a gap before it starts chewing through.
    // - Pack Leader: like Aggressive, but slower and tougher.
    // - Bear: straight in, smashing whatever is in the way.
    let mx = 0;
    let my = 0;
    if (d > 4) {
      mx = (p.x - wolf.x) / d;
      my = (p.y - wolf.y) / d;
    }
    if (wolf.type === 'scout' && !isBear) {
      const inward = d > 155 ? 0.45 : d < 135 ? -0.45 : 0;
      const tx = -my;
      const ty = mx;
      mx = mx * inward + tx * 0.95;
      my = my * inward + ty * 0.95;
      const ml = Math.hypot(mx, my) || 1;
      mx /= ml;
      my /= ml;
      wSpeed *= 0.85;
    } else if (wolf.type === 'leader' || wolf.type === 'boss') {
      // The Pack Leader (and the boss) howl in 2 reinforcements at half HP.
      if (wolf.type === 'leader') wSpeed *= 0.85;
      if (!wolf.summoned && wolf.hp < wolf.maxHp * 0.5) {
        wolf.summoned = true;
        for (let i = 0; i < 2; i += 1) {
          const pos = spawnEdge(state.rng);
          state.wolves.push({
            kind: 'wolf', type: 'aggressive', x: pos.x, y: pos.y,
            hp: WOLF.hp, maxHp: WOLF.hp, flash: 0, kx: 0, ky: 0,
            attackTimer: 0, phase: state.rng() * Math.PI * 2, howled: true,
            lungeT: 0, lunging: 0, fleeT: 0, slideT: 0, summoned: false, bold: false,
          });
        }
        addFloat(state, wolf.x, wolf.y - 40, wolf.type === 'boss'
          ? 'THE ALPHA howls — reinforcements!'
          : 'The Pack Leader howls — reinforcements!', '#ff8a80');
        state.events.push(EVENT_HOWL);
      }
    }
    // Remember whether a wall is in the way before moving, for the slide.
    let wallNear = null;
    for (const wall of state.walls) {
      if (wall.hp <= 0) continue;
      if (dist(wolf.x, wolf.y, wall.x, wall.y) < (isBear ? 42 : 34)) { wallNear = wall; break; }
    }
    if (wallNear && wolf.type === 'aggressive' && wolf.slideT < 2.5) {
      // Slide along the wall instead of chewing: look for a gap first.
      wolf.slideT += dt;
      const wx = wolf.x - wallNear.x;
      const wy = wolf.y - wallNear.y;
      const wl = Math.hypot(wx, wy) || 1;
      const sx = -wy / wl;
      const sy = wx / wl;
      mx = mx * 0.25 + sx * 0.9;
      my = my * 0.25 + sy * 0.9;
      const ml = Math.hypot(mx, my) || 1;
      mx /= ml;
      my /= ml;
    }
    wolf.x += mx * wSpeed * dt;
    wolf.y += my * wSpeed * dt;
    // Walls block wolves; a wolf chews through a wall it is pressed against.
    // A bear smashes through much faster.
    for (const wall of state.walls) {
      if (wall.hp <= 0) continue;
      const wd = dist(wolf.x, wolf.y, wall.x, wall.y);
      if (wd < (isBear || isBoss ? 46 : 34)) {
        wolf.x += ((wolf.x - wall.x) / (wd || 1)) * 40 * dt;
        wolf.y += ((wolf.y - wall.y) / (wd || 1)) * 40 * dt;
        wall.hp -= dt * (isBear ? 1.5 : isBoss ? 1.2 : wolf.slideT >= 2.5 ? 0.6 : 0.15);
        if (wall.hp <= 0) burst(state, wall.x, wall.y, '#8d6e63', 10);
      }
    }
    wolf.x += wolf.kx * dt;
    wolf.y += wolf.ky * dt;
    wolf.kx *= 0.86;
    wolf.ky *= 0.86;
    wolf.x = Math.max(20, Math.min(FIELD.width - 20, wolf.x));
    wolf.y = Math.max(110, Math.min(FIELD.height - 20, wolf.y));
    // Spike traps: stepping on one costs 2 HP and springs it (one use).
    for (const trap of state.traps) {
      if (!trap.armed) continue;
      if (dist(wolf.x, wolf.y, trap.x, trap.y) < 26) {
        trap.armed = false;
        wolf.hp -= 2;
        wolf.flash = 0.25;
        const kd = Math.hypot(wolf.x - trap.x, wolf.y - trap.y) || 1;
        wolf.kx += ((wolf.x - trap.x) / kd) * 240;
        wolf.ky += ((wolf.y - trap.y) / kd) * 240;
        burst(state, trap.x, trap.y, '#e53935', 8);
        addFloat(state, wolf.x, wolf.y - 40, 'Trap! -2', '#ff5252');
        if (wolf.hp <= 0) {
          state.wolvesSlain += 1;
          const loot = awardKillLoot(state, wolf);
          if (wolf.kind === 'boss') {
            state.bossSlain = true;
            addFloat(state, wolf.x, wolf.y - 48, `THE ALPHA is slain! +${loot} fiber`, '#ffd54f');
          } else {
            addFloat(state, wolf.x, wolf.y - 48, wolf.kind === 'bear' ? `Bear slain! +${loot} fiber` : `Wolf slain! +${loot} fiber`, '#e6ee9c');
          }
          state.events.push(EVENT_SLAY);
        }
        break;
      }
    }
    if (wolf.hp > 0 && d < attackRange && wolf.attackTimer <= 0 && wolf.type !== 'scout') {
      wolf.attackTimer = attackCooldown;
      hurtPlayer(state, attackDamage);
    }
  }
  state.wolves = state.wolves.filter((w) => w.hp > 0);
  state.walls = state.walls.filter((w) => w.hp > 0);
  state.traps = state.traps.filter((t) => t.armed);

  // --- arrows fly straight and hurt the first wolf they touch ---
  for (const arrow of state.arrows) {
    arrow.x += arrow.vx * dt;
    arrow.y += arrow.vy * dt;
    arrow.life -= dt;
    if (arrow.life <= 0) continue;
    for (const wolf of state.wolves) {
      if (wolf.hp <= 0) continue;
      const hitR = wolf.kind === 'boss' ? 58 : wolf.kind === 'bear' ? 52 : 34;
      if (dist(arrow.x, arrow.y, wolf.x, wolf.y) < hitR) {
        wolf.hp -= arrow.damage;
        wolf.flash = 0.25;
        wolf.kx += (arrow.vx / 520) * 140;
        wolf.ky += (arrow.vy / 520) * 140;
        addFloat(state, wolf.x, wolf.y - 30, `-${arrow.damage}`, '#ff5252');
        burst(state, wolf.x, wolf.y - 10, '#ef5350', 6);
        state.events.push(EVENT_SWORD_HIT);
        arrow.life = 0;
        if (wolf.hp <= 0) {
          state.wolvesSlain += 1;
          const loot = awardKillLoot(state, wolf);
          if (wolf.kind === 'boss') {
            state.bossSlain = true;
            addFloat(state, wolf.x, wolf.y - 48, `THE ALPHA is slain! +${loot} fiber`, '#ffd54f');
          } else {
            addFloat(state, wolf.x, wolf.y - 48, wolf.kind === 'bear' ? `Bear slain! +${loot} fiber` : `Wolf slain! +${loot} fiber`, '#e6ee9c');
          }
          state.events.push(EVENT_SLAY);
        }
        break;
      }
    }
  }
  state.arrows = state.arrows.filter((a) => a.life > 0 && a.x > 0 && a.x < FIELD.width && a.y > 90 && a.y < FIELD.height);

  // --- campfire flames flicker; particles and floating text age out ---
  for (const fire of state.campfires) fire.flame += dt;
  // Ambient life: embers rise off every lit campfire, leaves drift down by day.
  state.emberTimer -= dt;
  if (state.emberTimer <= 0) {
    state.emberTimer = 0.14;
    for (const fire of state.campfires) {
      if (!fire.lit) continue;
      state.particles.push({
        x: fire.x + (state.rng() - 0.5) * 16, y: fire.y - 6,
        vx: (state.rng() - 0.5) * 12, vy: -34 - state.rng() * 26,
        life: 0.7 + state.rng() * 0.5, maxLife: 1.2,
        color: state.rng() < 0.5 ? '#ffca28' : '#ff7043', size: 1.5 + state.rng() * 1.5,
      });
    }
  }
  if (!state.isNight) {
    state.leafTimer -= dt;
    if (state.leafTimer <= 0) {
      state.leafTimer = 0.45;
      state.particles.push({
        x: 60 + state.rng() * (FIELD.width - 120), y: 80,
        vx: (state.rng() - 0.5) * 14, vy: 12 + state.rng() * 10,
        life: 3.5 + state.rng() * 2, maxLife: 5.5,
        color: ['#c9a227', '#8a9a5b', '#7cb342'][Math.floor(state.rng() * 3)],
        size: 2 + state.rng() * 1.5,
      });
    }
  }
  for (const pt of state.particles) {
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 60 * dt;
    pt.life -= dt;
  }
  state.particles = state.particles.filter((pt) => pt.life > 0);
  for (const f of state.floats) {
    f.y -= 26 * dt;
    f.life -= dt;
  }
  state.floats = state.floats.filter((f) => f.life > 0);
  // --- smooth day/night transition (about 3 s) and screen-shake decay ---
  const targetAlpha = state.isNight ? 1 : 0;
  const step = dt / 3;
  state.nightAlpha = targetAlpha > state.nightAlpha
    ? Math.min(targetAlpha, state.nightAlpha + step)
    : Math.max(targetAlpha, state.nightAlpha - step);
  state.shake = Math.max(0, state.shake - dt * 28);
  if (state.bossMoment > 0) state.bossMoment = Math.max(0, state.bossMoment - dt);
  if (state.wellFedTimer > 0) state.wellFedTimer = Math.max(0, state.wellFedTimer - dt);

  if (state.messageTimer > 0) state.messageTimer -= dt;
}
