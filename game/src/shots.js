// Emberwood — deterministic staged scenes behind ?shot=cover|night|build|title.
// Each one plays the real rules forward from a fresh seeded world (or sets the
// state directly for the title), paints twice, and sets window.__shotReady so
// a screenshot tool knows the frame is final. Same seed, same frame.

import { DAY_SECONDS, FIRST_DAY_SECONDS, NIGHT_SECONDS, STEP } from './config.js';
import { createWorld, updateWorld } from './world.js';
import { SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN, spritesReady } from './render.js';

/** Step a world forward without input for `seconds`, in fixed steps. */
function fastForward(state, seconds) {
  const idle = {
    moveVector: () => ({ x: 0, y: 0 }),
    swingHeld: () => false,
    mouseClicked: () => false,
    mouse: () => ({ x: 640, y: 360 }),
    wasPressed: () => false,
    hotbarPressed: () => 0,
  };
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) updateWorld(state, idle, STEP);
}

function giveStarterKit(state) {
  state.inv.wood = 12;
  state.inv.stone = 8;
  state.inv.berries = 6;
  state.inv.fiber = 5;
  state.inv.torch = 1;
  state.inv.meal = 1;
}

function placeCamp(state, x, y) {
  state.campfires.push({ x, y, lit: true, flame: 0.4 });
}

function placeWallRow(state, x, y, count) {
  for (let i = 0; i < count; i += 1) {
    state.walls.push({ x: x + i * 46, y, hp: 4 });
  }
}

function placeWolf(state, x, y, type = 'aggressive') {
  state.wolves.push({
    kind: 'wolf', type, x, y, hp: 3, maxHp: 3, flash: 0, kx: 0, ky: 0,
    attackTimer: 0, phase: 1.2, howled: true, lungeT: 2, lunging: 0, fleeT: 0,
    slideT: 0, summoned: false, bold: false,
  });
}

function placeBear(state, x, y) {
  state.wolves.push({
    kind: 'bear', type: 'bear', x, y, hp: 12, maxHp: 12, flash: 0, kx: 0, ky: 0,
    attackTimer: 0, phase: 1.2, howled: true, lungeT: 0, lunging: 0, fleeT: 0,
    slideT: 0, summoned: false, bold: true,
  });
}

function placeBoss(state, x, y, hp = 30) {
  state.wolves.push({
    kind: 'boss', type: 'boss', x, y, hp, maxHp: 30, flash: 0, kx: 0, ky: 0,
    attackTimer: 0, phase: 1.2, howled: true, lungeT: 0, lunging: 0, fleeT: 0,
    slideT: 0, summoned: false, bold: true,
  });
}

/**
 * Stage one named scene. Returns the screen the renderer should paint.
 * `render` is called with (state, screen) to paint; call it twice so the
 * canvas is settled before __shotReady is set.
 */
export function stageShot(name, rng, render) {
  const state = createWorld(rng);
  state.bestNights = 3;
  let screen = SCREEN_PLAY;

  if (name === 'cover') {
    // DAY combat: hero with a wooden sword mid-swing at THE ALPHA itself —
    // the boss is the focal point, campfire + tent + wall behind, pond and
    // pine grove framing the scene, rocky ground and berry field in frame.
    fastForward(state, 18);
    giveStarterKit(state);
    state.inv.wood = 14;
    state.inv.stone = 9;
    state.inv.sword = 1;
    state.player.weapon = 'sword';
    state.player.x = 520;
    state.player.y = 400;
    state.player.facing = 1;
    state.player.faceY = -0.1;
    state.player.swingTimer = 0.35;
    state.player.swingActive = true;
    state.player.swingAngle = -0.11;
    const tree = state.trees[0];
    if (tree) { tree.x = 470; tree.y = 372; tree.hits = 2; }
    placeCamp(state, 700, 430);
    placeWallRow(state, 780, 470, 3);
    // v4.9: a golden chest stands by the campfire so the cover reads
    // different from v4.7 at a glance; the hero already holds a Golden Apple.
    state.chests.push({
      x: 650, y: 470,
      items: { wood: 0, stone: 0, berries: 0, fiber: 0, torch: 0, meal: 0, golden_apple: 0 },
    });
    state.inv.golden_apple = 1;
    placeBoss(state, 640, 388, 22);
    placeWolf(state, 1090, 300, 'scout');
    state.floats.push({ x: 640, y: 300, text: '-2', color: '#ff5252', life: 1.0 });
    state.message = 'The Pack Leader has come — sword ready!';
    state.messageTimer = 10;
  } else if (name === 'night') {
    // NIGHT 5: the boss fight. THE ALPHA (wounded, 18/30) + 2 bears + wolves
    // close in on the firelight, damage numbers in the air, the boss bar
    // across the bottom — combat is the focal point.
    fastForward(state, FIRST_DAY_SECONDS + NIGHT_SECONDS + DAY_SECONDS + NIGHT_SECONDS + 10);
    giveStarterKit(state);
    state.day = 5;
    state.over = false;
    state.nightAlpha = 1;
    state.cold = false; // staged beside the fire (and holding a torch): not cold
    state.inv.wood = 14;
    state.inv.stone = 9;
    state.inv.sword = 1;
    state.player.weapon = 'sword';
    state.player.x = 620;
    state.player.y = 400;
    state.inv.torch = 2;
    state.nightComp = { wolves: 12, bears: 2, boss: 1 };
    placeCamp(state, 700, 430);
    placeWallRow(state, 780, 470, 3);
    state.wolves = [];
    placeBoss(state, 880, 300, 18);
    placeBear(state, 480, 260);
    placeBear(state, 1080, 320);
    placeWolf(state, 940, 560, 'aggressive');
    placeWolf(state, 1080, 520, 'scout');
    state.wolves[3].hp = 2;
    state.wolves[3].flash = 0.2;
    state.floats.push({ x: 940, y: 520, text: '-2', color: '#ff5252', life: 1.0 });
    state.floats.push({ x: 880, y: 250, text: '-2', color: '#ff5252', life: 0.9 });
    state.hp = 80;
    state.hunger = 55;
    state.message = 'Night 5 — THE ALPHA has come!';
    state.messageTimer = 10;
    // v4.9: the boss moment is caught mid-burst — embers flying off THE
    // ALPHA, vignette up, banner glowing gold.
    state.inv.golden_apple = 1;
    state.bossMoment = 0.55;
    state.shake = 10;
    for (let i = 0; i < 26; i += 1) {
      const a = (i / 26) * Math.PI * 2;
      const sp = 40 + (i % 5) * 18;
      state.particles.push({
        x: 880, y: 290, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
        life: 0.6, maxLife: 0.9, color: ['#ff9800', '#ffd54f', '#ff7043'][i % 3], size: 2 + (i % 3),
      });
    }
  } else if (name === 'bossmoment') {
    // v4.9 verification only: THE ALPHA's spawn moment, full HP, centre
    // frame — ember burst frozen mid-flight, vignette up, banner glowing.
    fastForward(state, FIRST_DAY_SECONDS + NIGHT_SECONDS + DAY_SECONDS + NIGHT_SECONDS + 10);
    giveStarterKit(state);
    state.day = 5;
    state.isNight = true;
    state.nightAlpha = 1;
    state.cold = false;
    state.inv.wood = 14;
    state.inv.stone = 9;
    state.inv.sword = 1;
    state.inv.golden_apple = 1;
    state.player.weapon = 'sword';
    state.player.x = 620;
    state.player.y = 400;
    state.inv.torch = 2;
    state.nightComp = { wolves: 12, bears: 2, boss: 1 };
    placeCamp(state, 700, 430);
    placeWallRow(state, 780, 470, 3);
    state.wolves = [];
    placeBoss(state, 880, 300, 30);
    placeWolf(state, 940, 560, 'aggressive');
    placeWolf(state, 1080, 520, 'scout');
    state.bossMoment = 0.6;
    state.shake = 10;
    for (let i = 0; i < 30; i += 1) {
      const a = (i / 30) * Math.PI * 2;
      const sp = 40 + (i % 5) * 20;
      state.particles.push({
        x: 880, y: 290, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
        life: 0.65, maxLife: 0.9, color: ['#ff9800', '#ffd54f', '#ff7043'][i % 3], size: 2 + (i % 3),
      });
    }
    state.hp = 100;
    state.hunger = 80;
    state.message = 'Night 5 — THE ALPHA has come!';
    state.messageTimer = 10;
  } else if (name === 'build') {
    // Build menu open over a lived-in day camp, with enough for every recipe.
    fastForward(state, 26);
    giveStarterKit(state);
    state.inv.wood = 14;
    state.inv.stone = 9;
    state.player.x = 600;
    state.player.y = 400;
    placeCamp(state, 700, 430);
    placeWallRow(state, 780, 470, 2);
    state.buildOpen = true;
    state.buildSelected = 1;
    state.message = '';
    state.messageTimer = 0;
  } else if (name === 'inventory') {
    // v4.8: backpack open over a lived-in day camp — the 4x4 grid with the
    // gathered resources, chest hint on the right side of the panel.
    fastForward(state, 18);
    giveStarterKit(state);
    state.inv.wood = 14;
    state.inv.stone = 9;
    state.inv.sword = 1;
    state.inv.golden_apple = 1;
    state.player.weapon = 'sword';
    state.player.x = 600;
    state.player.y = 400;
    placeCamp(state, 700, 430);
    placeWallRow(state, 780, 470, 2);
    state.inventoryOpen = true;
    state.message = '';
    state.messageTimer = 0;
  } else if (name === 'chest') {
    // v4.8: storage chest placed beside the camp, open with items inside —
    // pack grid on the left, chest grid on the right, both readable.
    fastForward(state, 18);
    giveStarterKit(state);
    state.inv.wood = 14;
    state.inv.stone = 9;
    state.inv.sword = 1;
    state.inv.golden_apple = 1;
    state.player.weapon = 'sword';
    state.player.x = 660;
    state.player.y = 420;
    state.player.facing = 1;
    state.player.faceY = 0;
    placeCamp(state, 700, 430);
    placeWallRow(state, 780, 470, 2);
    state.chests.push({
      x: 740, y: 470,
      items: { wood: 3, stone: 2, berries: 4, fiber: 1, torch: 0, meal: 1, golden_apple: 1 },
    });
    state.chestOpen = 0;
    state.inventoryOpen = true;
    state.message = '';
    state.messageTimer = 0;
  } else if (name === 'chestworld') {
    // v4.8 verification only: the chest as it sits in the world — wooden box
    // with gold trim, "F — Open Chest" prompt, player standing close. Panel
    // closed so the world rendering itself can be checked.
    fastForward(state, 18);
    giveStarterKit(state);
    state.inv.wood = 14;
    state.inv.stone = 9;
    state.inv.sword = 1;
    state.player.weapon = 'sword';
    state.player.x = 700;
    state.player.y = 440;
    state.player.facing = 1;
    state.player.faceY = 0;
    placeCamp(state, 700, 430);
    placeWallRow(state, 780, 470, 2);
    state.chests.push({
      x: 740, y: 470,
      items: { wood: 3, stone: 2, berries: 4, fiber: 1, torch: 0, meal: 1 },
    });
    state.message = '';
    state.messageTimer = 0;
  } else if (name === 'title') {
    // Title screen over the living world, late afternoon. The hero stands
    // off to one side so no text ever sits on top of them.
    fastForward(state, 52);
    giveStarterKit(state);
    state.player.x = 430;
    state.player.y = 540;
    placeCamp(state, 1020, 560);
    screen = SCREEN_TITLE;
  } else {
    fastForward(state, 10);
  }

  // Paint only after the sprites have arrived, otherwise the shot catches
  // the code-drawn fallback.
  spritesReady().then(() => {
    render(state, screen);
    render(state, screen);
    window.__shotReady = true;
    window.__shotState = state;
    window.__shotScreen = screen;
  });
  return { state, screen };
}

export { SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN, NIGHT_SECONDS };
