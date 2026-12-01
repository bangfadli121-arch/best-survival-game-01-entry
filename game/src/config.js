// Emberwood: Survive 5 Nights — every tuning number and colour in one place.
// The arena is a fixed 1280x720 logical field; the renderer scales it to the
// window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** Fixed simulation step, in seconds: 60 updates a second whatever the display rate. */
export const STEP = 1 / 60;

/** One full cycle: 75 s of day, then 45 s of night. Survive 5 nights to win.
 * The very first day is shorter (55 s) so the first wolves arrive while a
 * judge is still watching. */
export const DAY_SECONDS = 75;
export const FIRST_DAY_SECONDS = 55;
export const NIGHT_SECONDS = 45;
export const CYCLE_SECONDS = DAY_SECONDS + NIGHT_SECONDS;
export const NIGHTS_TO_WIN = 5;

export const PLAYER = {
  radius: 16,
  speed: 235,
  swingRange: 72,
  swingCooldown: 0.34,
  swingArc: 1.9,
  invulnerable: 1.4,
};

export const HEARTS_MAX = 5;
export const HUNGER_MAX = 100;
/** Hunger drained per second: slow by day, faster at night, worse when sprinting is not a thing. */
export const HUNGER_DRAIN_DAY = 0.38;
export const HUNGER_DRAIN_NIGHT = 0.70;
/** Seconds of empty hunger before losing one heart. */
export const STARVE_TICK = 5;
/** Hearts regained per second while resting beside a lit campfire. */
export const CAMPFIRE_HEAL = 1 / 22;

export const TREE = { hits: 3, woodPerHit: 2, woodBonus: 2 };
export const ROCK = { hits: 3, stonePerHit: 2 };
export const BUSH = { hits: 2, berriesPerHit: 2 };
export const FIBER_TUFT = { hits: 1, fiberPerHit: 2 };

export const WOLF = {
  hp: 3,
  speedDay: 0,
  speedBase: 126,
  speedPerNight: 9,
  attackDamage: 1,
  attackCooldown: 1.2,
  attackRange: 34,
  /** Wolves will not step inside this radius of a lit campfire. */
  campfireFear: 78,
  /** Inside a campfire's glow they slow to this fraction of speed. */
  glowSlow: 0.55,
  glowRadius: 175,
};

/** Crafting recipes. A cooked meal can only be made beside a lit campfire. */
export const RECIPES = [
  { id: 'campfire', name: 'Campfire', cost: { wood: 5, stone: 3 }, needsFire: false, desc: 'Light + safety. Heals you nearby.' },
  { id: 'torch', name: 'Torch', cost: { wood: 2, fiber: 1 }, needsFire: false, desc: 'Carried light. Wolves keep their distance.' },
  { id: 'wall', name: 'Wooden Wall', cost: { wood: 4 }, needsFire: false, desc: 'Blocks wolves. Place it in front of you.' },
  { id: 'meal', name: 'Cooked Meal', cost: { berries: 2 }, needsFire: true, desc: 'Restores 35 hunger. Needs a campfire.' },
];

export const FOOD = { berryHunger: 10, mealHunger: 35 };

/** Hotbar slots: 1 axe, then the four gathered resources. */
export const HOTBAR = [
  { id: 'axe', label: 'Axe', key: '1' },
  { id: 'wood', label: 'Wood', key: '2' },
  { id: 'stone', label: 'Stone', key: '3' },
  { id: 'berries', label: 'Berries', key: '4' },
  { id: 'fiber', label: 'Fiber', key: '5' },
];

export const PALETTE = {
  grass: '#5da244',
  grassDark: '#4c8a38',
  grassLight: '#79bd58',
  dirt: '#8a6b45',
  dirtDark: '#6f5433',
  trunk: '#6b4a2b',
  trunkDark: '#54371f',
  canopy: '#2f7d32',
  canopyLight: '#43a047',
  canopyDark: '#256b29',
  rock: '#8d9aa5',
  rockDark: '#6e7c88',
  berry: '#c62828',
  berryBush: '#2e7d32',
  fiber: '#cddc39',
  woodPanel: '#7a5230',
  woodPanelDark: '#5d3d22',
  woodEdge: '#4a2f18',
  parchment: '#f5e6c8',
  ink: '#2b1d10',
  heart: '#e53935',
  heartEmpty: '#5b3a3a',
  hunger: '#ff9800',
  hungerEmpty: '#4a3418',
  text: '#fff8e7',
  muted: '#d7c9a8',
  night: '#0b1026',
  wolf: '#5d6b7a',
  wolfDark: '#37474f',
  wolfEye: '#ff5252',
  flame: '#ff9800',
  flameCore: '#ffeb3b',
  playerSkin: '#f1c27d',
  playerShirt: '#4a7c59',
  playerPants: '#5d4037',
  hat: '#e8c15a',
  hatBand: '#8d6e63',
};

/** Light radii at night, in pixels: campfire glow, held torch, bare player. */
export const CAMPFIRE_GLOW_RADIUS = 185;
export const TORCH_LIGHT_RADIUS = 125;
export const PLAYER_LIGHT_RADIUS = 90;

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best run is kept between visits (this browser only). */
export const BEST_KEY = 'emberwood-best-nights';
