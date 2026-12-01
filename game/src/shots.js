// Emberwood — deterministic staged scenes behind ?shot=cover|night|build|title.
// Each one plays the real rules forward from a fresh seeded world (or sets the
// state directly for the title), paints twice, and sets window.__shotReady so
// a screenshot tool knows the frame is final. Same seed, same frame.

import { FIRST_DAY_SECONDS, NIGHT_SECONDS, STEP } from './config.js';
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

function placeWolf(state, x, y) {
  state.wolves.push({
    x, y, hp: 3, flash: 0, kx: 0, ky: 0, attackTimer: 0, phase: 1.2, howled: true,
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
    // DAY action: player mid-chop beside a tree, lit campfire + wall built,
    // a wolf prowling at the right edge, full HUD.
    fastForward(state, 18);
    giveStarterKit(state);
    state.player.x = 520;
    state.player.y = 400;
    state.player.facing = -1;
    state.player.faceY = -0.2;
    state.player.swingTimer = 0.2;
    state.player.swingActive = true;
    state.player.swingAngle = -2.4;
    const tree = state.trees[0];
    if (tree) { tree.x = 470; tree.y = 372; tree.hits = 2; }
    placeCamp(state, 700, 430);
    placeWallRow(state, 780, 470, 3);
    placeWolf(state, 1090, 300);
    state.message = 'Day 1 — chop wood, build before dark!';
    state.messageTimer = 10;
  } else if (name === 'night') {
    // NIGHT: campfire and torch glow, wolves waiting outside the light.
    fastForward(state, FIRST_DAY_SECONDS + 12);
    giveStarterKit(state);
    state.player.x = 620;
    state.player.y = 400;
    state.inv.torch = 2;
    placeCamp(state, 700, 430);
    placeWallRow(state, 780, 470, 3);
    state.wolves = [];
    placeWolf(state, 480, 260);
    placeWolf(state, 940, 560);
    placeWolf(state, 1080, 320);
    state.hearts = 4;
    state.hunger = 55;
    state.message = 'Night 1 — stay in the light!';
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
    state.buildSelected = 0;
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
