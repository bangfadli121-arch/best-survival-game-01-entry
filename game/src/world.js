// Emberwood — the world: forest, resources, wolves, campfires, walls, hunger,
// day/night clock and crafting. Pure simulation; rendering lives in render.js.

import {
  BUSH, CAMPFIRE_HEAL, CYCLE_SECONDS, DAY_SECONDS, FIBER_TUFT, FIELD, FIRST_DAY_SECONDS, FOOD,
  HEARTS_MAX, HUNGER_DRAIN_DAY, HUNGER_DRAIN_NIGHT, HUNGER_MAX, NIGHTS_TO_WIN,
  NIGHT_SECONDS, PLAYER, RECIPES, ROCK, STARVE_TICK, TREE, WOLF,
} from './config.js';
import { randomInt, randomRange } from './random.js';

export const EVENT_HIT = 'hit';
export const EVENT_SWING = 'swing';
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
const CLEAR_RADIUS = 130;

/** Distance helpers. */
function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function scatter(rng, count, minGap, avoid) {
  const placed = [];
  let guard = 0;
  while (placed.length < count && guard < count * 60) {
    guard += 1;
    const x = MARGIN + rng() * (FIELD.width - MARGIN * 2);
    const y = 96 + rng() * (FIELD.height - 96 - MARGIN);
    if (dist(x, y, SPAWN.x, SPAWN.y) < CLEAR_RADIUS) continue;
    if (avoid && avoid.some((p) => dist(x, y, p.x, p.y) < minGap)) continue;
    if (placed.some((p) => dist(x, y, p.x, p.y) < minGap)) continue;
    placed.push({ x, y });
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
  const trees = scatter(rng, 26, 62).map((p) => ({
    ...p, kind: 'tree', hits: TREE.hits, maxHits: TREE.hits, sway: rng() * Math.PI * 2,
  }));
  const rocks = scatter(rng, 14, 58, trees).map((p) => ({
    ...p, kind: 'rock', hits: ROCK.hits, maxHits: ROCK.hits, size: 16 + rng() * 12,
  }));
  const bushes = scatter(rng, 12, 56, [...trees, ...rocks]).map((p) => ({
    ...p, kind: 'bush', hits: BUSH.hits, maxHits: BUSH.hits, berries: 5 + randomInt(rng, 0, 3),
  }));
  const tufts = scatter(rng, 18, 44, [...trees, ...rocks, ...bushes]).map((p) => ({
    ...p, kind: 'fiber', hits: FIBER_TUFT.hits, maxHits: FIBER_TUFT.hits,
  }));

  return {
    rng,
    time: 0,
    day: 1,
    isNight: false,
    timeInPhase: 0,
    phaseTotal: FIRST_DAY_SECONDS,
    duskWarned: false,
    player: {
      x: SPAWN.x, y: SPAWN.y, vx: 0, vy: 0, facing: 1, faceY: 0,
      walkPhase: 0, moving: false, swingTimer: 0, swingAngle: 0,
      swingActive: false, invulnerable: 0, hurtFlash: 0,
    },
    hearts: HEARTS_MAX,
    hunger: HUNGER_MAX,
    starveTimer: 0,
    healTimer: 0,
    inv: { wood: 0, stone: 0, berries: 0, fiber: 0, torch: 0, meal: 0 },
    selectedSlot: 0,
    trees, rocks, bushes, tufts, speckles,
    campfires: [],
    walls: [],
    wolves: [],
    particles: [],
    floats: [],
    events: [],
    buildOpen: false,
    buildSelected: 0,
    nightSpawned: 0,
    wolvesSlain: 0,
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
  } else if (recipe.id === 'torch') {
    state.inv.torch += 1;
    addFloat(state, p.x, p.y - 30, '+1 Torch', '#ffe082');
  } else if (recipe.id === 'meal') {
    state.inv.meal += 1;
    addFloat(state, p.x, p.y - 30, '+1 Cooked Meal', '#ffcc80');
  }
  state.crafted += 1;
  state.events.push(EVENT_CRAFT);
  burst(state, p.x, p.y - 10, '#ffeb3b', 10);
  return true;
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

/** Keyboard swing (Space) auto-aim: the nearest wolf or resource node within
 * 110 px of the player — close enough that the 72 px swing actually reaches
 * it — else a point in the player's facing direction. */
export function nearestSwingTarget(state) {
  const p = state.player;
  let best = null;
  let bestD = 110;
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
  return { x: p.x + p.facing * PLAYER.swingRange, y: p.y + p.faceY * PLAYER.swingRange };
}

/** Swing the axe toward a point: harvest a resource or hit a wolf. */
export function swingAxe(state, targetX, targetY) {
  const p = state.player;
  if (p.swingTimer > 0 || state.over || state.won) return;
  p.swingTimer = PLAYER.swingCooldown;
  p.swingActive = true;
  const dx = targetX - p.x;
  const dy = targetY - p.y;
  const len = Math.hypot(dx, dy) || 1;
  p.facing = dx / len;
  p.faceY = dy / len;
  p.swingAngle = Math.atan2(dy, dx);
  const reachX = p.x + p.facing * PLAYER.swingRange;
  const reachY = p.y + p.faceY * PLAYER.swingRange;

  // Wolves first: a hit hurts, a kill drops fur (fiber).
  for (const wolf of state.wolves) {
    if (wolf.hp <= 0) continue;
    if (dist(reachX, reachY, wolf.x, wolf.y) < 46) {
      wolf.hp -= 1;
      wolf.flash = 0.25;
      wolf.kx = p.facing * 260;
      wolf.ky = p.faceY * 260;
      burst(state, wolf.x, wolf.y - 10, '#b0bec5', 8);
      state.events.push(EVENT_HIT);
      if (wolf.hp <= 0) {
        state.wolvesSlain += 1;
        state.inv.fiber += 2;
        state.gathered += 2;
        addFloat(state, wolf.x, wolf.y - 26, '+2 fiber (wolf pelt)', '#e6ee9c');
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
    // A swing through empty air still whooshes.
    state.events.push(EVENT_SWING);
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

function spawnWolves(state) {
  const count = Math.min(1 + state.day, 5);
  state.nightSpawned = count;
  const first = state.wolves.length;
  for (let i = 0; i < count; i += 1) {
    const side = state.rng();
    let x;
    let y;
    if (side < 0.25) { x = 40; y = 140 + state.rng() * 540; }
    else if (side < 0.5) { x = FIELD.width - 40; y = 140 + state.rng() * 540; }
    else if (side < 0.75) { x = 60 + state.rng() * 1160; y = 120; }
    else { x = 60 + state.rng() * 1160; y = FIELD.height - 40; }
    state.wolves.push({
      x, y, hp: WOLF.hp, flash: 0, kx: 0, ky: 0,
      attackTimer: 0, phase: state.rng() * Math.PI * 2, howled: false,
    });
  }
  // From night 2 on, one wolf is bold: it ignores the campfire's edge, so
  // camping beside the fire is no longer 100% safe.
  if (state.day >= 2 && state.wolves.length > first) {
    state.wolves[first].bold = true;
  }
  state.events.push(EVENT_HOWL);
  state.message = `Night ${state.day} — shadow wolves are hunting!`;
  state.messageTimer = 3;
}

function dawn(state) {
  // Fresh sprouts each morning keep the loop going.
  const sprout = (kind) => {
    const spots = scatter(state.rng, 3, 60);
    for (const s of spots) {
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

function hurtPlayer(state, amount) {
  const p = state.player;
  if (p.invulnerable > 0 || state.over) return;
  state.hearts -= amount;
  p.invulnerable = PLAYER.invulnerable;
  p.hurtFlash = 0.35;
  state.events.push(EVENT_HURT);
  burst(state, p.x, p.y - 12, '#e53935', 12);
  if (state.hearts <= 0) {
    state.hearts = 0;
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
  if (resting && state.hearts < HEARTS_MAX) {
    state.healTimer += dt;
    if (state.healTimer >= 1 / CAMPFIRE_HEAL) {
      state.healTimer = 0;
      state.hearts = Math.min(HEARTS_MAX, state.hearts + 1);
      addFloat(state, p.x, p.y - 34, '+1 heart', '#ef9a9a');
    }
  } else {
    state.healTimer = 0;
  }

  // --- wolves: chase by day they do not exist; at night they hunt ---
  for (const wolf of state.wolves) {
    if (wolf.hp <= 0) continue;
    wolf.phase += dt * 8;
    if (wolf.flash > 0) wolf.flash -= dt;
    if (wolf.attackTimer > 0) wolf.attackTimer -= dt;
    const d = dist(wolf.x, wolf.y, p.x, p.y);
    const fire = nearestLitCampfire(state, wolf.x, wolf.y);
    const inGlow = fire !== null && fire.dist < WOLF.glowRadius;
    let wSpeed = (WOLF.speedBase + WOLF.speedPerNight * (state.day - 1)) * (inGlow ? WOLF.glowSlow : 1);
    // A lit campfire is a wall of light: wolves stop at its edge — except
    // the bold wolf, which pushes straight through to the player.
    if (!wolf.bold && fire !== null && fire.dist < WOLF.campfireFear && d > 90) wSpeed = 0;
    // A held torch keeps them at arm's length.
    if (state.inv.torch > 0 && d < 64) wSpeed *= 0.4;
    if (d > 4) {
      wolf.x += ((p.x - wolf.x) / d) * wSpeed * dt;
      wolf.y += ((p.y - wolf.y) / d) * wSpeed * dt;
    }
    // Walls block wolves; a wolf chews through a wall it is pressed against.
    for (const wall of state.walls) {
      if (wall.hp <= 0) continue;
      const wd = dist(wolf.x, wolf.y, wall.x, wall.y);
      if (wd < 34) {
        wolf.x += ((wolf.x - wall.x) / (wd || 1)) * 40 * dt;
        wolf.y += ((wolf.y - wall.y) / (wd || 1)) * 40 * dt;
        wall.hp -= dt * 0.6;
        if (wall.hp <= 0) burst(state, wall.x, wall.y, '#8d6e63', 10);
      }
    }
    wolf.x += wolf.kx * dt;
    wolf.y += wolf.ky * dt;
    wolf.kx *= 0.86;
    wolf.ky *= 0.86;
    wolf.x = Math.max(20, Math.min(FIELD.width - 20, wolf.x));
    wolf.y = Math.max(110, Math.min(FIELD.height - 20, wolf.y));
    if (d < WOLF.attackRange && wolf.attackTimer <= 0) {
      wolf.attackTimer = WOLF.attackCooldown;
      hurtPlayer(state, WOLF.attackDamage);
    }
  }
  state.wolves = state.wolves.filter((w) => w.hp > 0);
  state.walls = state.walls.filter((w) => w.hp > 0);

  // --- campfire flames flicker; particles and floating text age out ---
  for (const fire of state.campfires) fire.flame += dt;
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
  if (state.messageTimer > 0) state.messageTimer -= dt;
}
