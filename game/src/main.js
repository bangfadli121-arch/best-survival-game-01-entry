// Emberwood: Survive 5 Nights — boot and the one loop. Input is read every
// frame, the world advances in fixed 1/60 s steps, and the renderer paints
// what is there. Screens: title, play, paused, game over, win.
//
// ?seed=N fixes the forest. ?shot=cover|night|build|title (with &seed=N)
// stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.

import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import {
  craftRecipe, createWorld, cycleWeapon, depositItem, eatFood, eatGoldenApple, EVENT_BEAR, EVENT_BOSS, EVENT_BOW, EVENT_CHOP, EVENT_CRAFT, EVENT_EAT,
  EVENT_HOWL, EVENT_HURT, EVENT_OVER, EVENT_PICKUP, EVENT_SLAY, EVENT_SWING, EVENT_SWORD_HIT,
  EVENT_SWORD_SWING, EVENT_WIN, nearestChest, updateWorld, withdrawItem,
} from './world.js';
import {
  ACTION_BUILD, ACTION_CHEST, ACTION_CONFIRM, ACTION_EAT, ACTION_INVENTORY, ACTION_MUTE, ACTION_PAUSE, ACTION_WEAPON, createInput,
} from './input.js';
import {
  buildMenuRect, buildMenuRowRect, createRenderer, hintPillRect, inventoryCellAt, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN,
} from './render.js';
import { stageShot } from './shots.js';
import {
  ensureAudio, isMuted, playBearGrowl, playBgmNote, playBow, playChop, playClick, playCraft,
  playCrackle, playEat, playHowl, playHurt, playPickup, playSlay, playSwing,
  playSwordHit, playSwordSwing, playWin, startNightDrone, stopNightDrone, toggleMute,
} from './audio.js';
import { RECIPES } from './config.js';

/** The longest frame the loop catches up on; a longer stall is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);
const input = createInput(canvas);

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function writeBest(nights) {
  try {
    window.localStorage.setItem(BEST_KEY, String(nights));
  } catch {
    // Private mode: the run still counts, it just is not remembered.
  }
}

function announce(text) {
  status.textContent = text;
}

function playEventSounds(world) {
  for (const event of world.events) {
    if (event === EVENT_CHOP) playChop();
    else if (event === EVENT_SWING) playSwing();
    else if (event === EVENT_SWORD_SWING) playSwordSwing();
    else if (event === EVENT_SWORD_HIT) playSwordHit();
    else if (event === EVENT_SLAY) playSlay();
    else if (event === EVENT_BEAR) playBearGrowl();
    else if (event === EVENT_BOSS) playBearGrowl();
    else if (event === EVENT_BOW) playBow();
    else if (event === EVENT_PICKUP) playPickup();
    else if (event === EVENT_CRAFT) playCraft();
    else if (event === EVENT_HURT) playHurt();
    else if (event === EVENT_HOWL) playHowl();
    else if (event === EVENT_EAT) playEat();
    else if (event === EVENT_WIN) playWin();
  }
  world.events.length = 0;
}

// --- background music: calm plucks by day, tense drone + low notes at night ---
const DAY_NOTES = [523, 587, 659, 784, 880];
const NIGHT_NOTES = [110, 116.5, 98, 123.5];
let bgmTimer = 0;
let droneOn = false;
let crackleTimer = 0;

function tickAmbience(world, delta) {
  // Night drone follows the night itself.
  if (world.isNight && !droneOn) {
    startNightDrone();
    droneOn = true;
  } else if (!world.isNight && droneOn) {
    stopNightDrone();
    droneOn = false;
  }
  // Fire crackle when standing near a lit campfire.
  const nearFire = world.campfires.some((f) => f.lit
    && Math.hypot(f.x - world.player.x, f.y - world.player.y) < 200);
  if (nearFire) {
    crackleTimer -= delta;
    if (crackleTimer <= 0) {
      crackleTimer = 0.25 + Math.random() * 0.65;
      playCrackle();
    }
  }
  // BGM: one soft note every couple of seconds (silent while muted).
  bgmTimer -= delta;
  if (bgmTimer <= 0 && !isMuted()) {
    if (world.isNight) {
      bgmTimer = 3.5 + Math.random() * 2;
      playBgmNote(NIGHT_NOTES[Math.floor(Math.random() * NIGHT_NOTES.length)], 'sawtooth', 0.045);
    } else {
      bgmTimer = 2 + Math.random() * 1.6;
      playBgmNote(DAY_NOTES[Math.floor(Math.random() * DAY_NOTES.length)], 'triangle', 0.06);
    }
  }
}

// --- staged screenshot scenes: no loop, just the frame ---
if (shot) {
  stageShot(shot, createRandom(seed), (state, screen) => {
    renderer.draw(state, screen, state.time);
  });
} else {
  // --- the live game ---
  let world = createWorld(createRandom(seed));
  world.bestNights = readBest();
  let screen = SCREEN_TITLE;
  let last = performance.now();
  let elapsed = 0;

  function resetRun() {
    world = createWorld(createRandom(Math.floor(Math.random() * 4294967296)));
    world.bestNights = readBest();
    screen = SCREEN_PLAY;
    announce('Day 1. Gather wood, stone, berries and fiber before night falls.');
  }

  function saveBestIfBeaten() {
    const survived = world.won ? 5 : world.day - 1;
    if (survived > readBest()) writeBest(survived);
    world.bestNights = readBest();
  }

  function frame(now) {
    const delta = Math.min(MAX_FRAME, (now - last) / 1000);
    last = now;
    elapsed += delta;

    if (screen === SCREEN_TITLE) {
      world.time += delta;
      if (input.wasPressed(ACTION_CONFIRM) || input.mouseClicked()) {
        ensureAudio();
        playClick();
        screen = SCREEN_PLAY;
        announce('Day 1. Gather wood, stone, berries and fiber before night falls.');
      }
    } else if (screen === SCREEN_PLAY) {
      if (input.wasPressed(ACTION_PAUSE)) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else {
        // Build menu: number keys pick a recipe, Enter/click crafts it.
        if (input.wasPressed(ACTION_BUILD)) {
          world.buildOpen = !world.buildOpen;
          if (world.buildOpen) {
            world.inventoryOpen = false;
            world.chestOpen = -1;
          }
          playClick();
        }
        // Backpack (I): toggles the inventory panel, closing build/chest.
        if (input.wasPressed(ACTION_INVENTORY)) {
          world.inventoryOpen = !world.inventoryOpen;
          if (world.inventoryOpen) world.buildOpen = false;
          else world.chestOpen = -1;
          playClick();
        }
        // Chest (F): open/close the nearest chest within 80 px.
        if (input.wasPressed(ACTION_CHEST)) {
          const near = nearestChest(world);
          if (near >= 0) {
            if (world.chestOpen === near) {
              world.chestOpen = -1;
            } else {
              world.chestOpen = near;
              world.inventoryOpen = true;
              world.buildOpen = false;
            }
            playClick();
          } else {
            world.message = 'No storage chest nearby — craft one (B)';
            world.messageTimer = 2;
          }
        }
        // Inventory clicks: pack cell stores into the open chest, chest cell
        // takes back; a Golden Apple in the pack is eaten on click — unless
        // a chest is open, where the click stores it like any resource.
        // The controls pill (bottom right) opens the backpack.
        if (world.inventoryOpen && input.mouseClicked()) {
          const m = input.mouse();
          const hit = inventoryCellAt(world, m.x, m.y);
          if (hit) {
            if (hit.zone === 'backpack' && hit.item === 'golden_apple' && world.chestOpen < 0) {
              if (eatGoldenApple(world)) playEat();
            } else if (hit.zone === 'backpack' && world.chestOpen >= 0) {
              if (depositItem(world, hit.item)) playClick();
            } else if (hit.zone === 'chest') {
              if (withdrawItem(world, hit.item)) playClick();
            }
          }
        } else if (!world.inventoryOpen && !world.buildOpen && input.mouseClicked()) {
          const m = input.mouse();
          const pill = hintPillRect();
          if (m.x >= pill.x && m.x <= pill.x + pill.w && m.y >= pill.y && m.y <= pill.y + pill.h) {
            world.inventoryOpen = true;
            playClick();
          }
        }
        if (input.wasPressed(ACTION_MUTE)) {
          world.muted = toggleMute();
          world.message = world.muted ? 'Sound muted (M to unmute)' : 'Sound on';
          world.messageTimer = 2;
        }
        if (input.wasPressed(ACTION_WEAPON)) {
          cycleWeapon(world);
          playClick();
        }
        const hot = input.hotbarPressed();
        if (world.buildOpen && hot >= 1 && hot <= RECIPES.length) {
          world.buildSelected = hot - 1;
          if (craftRecipe(world, RECIPES[world.buildSelected].id)) {
            world.buildOpen = false;
          }
        } else if (hot >= 1 && hot <= 5) {
          world.selectedSlot = hot - 1;
        }
        if (input.wasPressed(ACTION_EAT)) eatFood(world);
        if (world.buildOpen && input.wasPressed(ACTION_CONFIRM)) {
          if (craftRecipe(world, RECIPES[world.buildSelected].id)) world.buildOpen = false;
        }
        if (world.buildOpen && input.mouseClicked()) {
          const m = input.mouse();
          const { x: menuX, y: menuY, w: menuW } = buildMenuRect();
          for (let i = 0; i < RECIPES.length; i += 1) {
            const row = buildMenuRowRect(menuY, i);
            if (m.x >= menuX + 18 && m.x <= menuX + menuW - 18 && m.y >= row.y && m.y <= row.y + row.h) {
              world.buildSelected = i;
              if (craftRecipe(world, RECIPES[i].id)) world.buildOpen = false;
              break;
            }
          }
        }
        // The simulation freezes while a menu is open (build or backpack).
        if (!world.buildOpen && !world.inventoryOpen) {
          let acc = 0;
          while (acc < delta) {
            const step = Math.min(STEP, delta - acc);
            updateWorld(world, input, step);
            acc += step;
          }
          playEventSounds(world);
        }
        tickAmbience(world, delta);
        if (world.over) {
          screen = SCREEN_OVER;
          saveBestIfBeaten();
          announce(`You fell on day ${world.day}. Press R to try again.`);
        } else if (world.won) {
          screen = SCREEN_WIN;
          saveBestIfBeaten();
          announce('You survived all 5 nights!');
        }
      }
    } else if (screen === SCREEN_PAUSED) {
      if (input.wasPressed(ACTION_PAUSE)) {
        screen = SCREEN_PLAY;
        announce('Back to the forest.');
      }
    } else if (screen === SCREEN_OVER || screen === SCREEN_WIN) {
      if (input.wasPressed(ACTION_CONFIRM) || input.mouseClicked()) {
        resetRun();
      }
    }

    renderer.draw(world, screen, elapsed);
    input.endFrame();
    requestAnimationFrame(frame);
  }

  // R is handled as a plain key check so it works on end screens.
  window.addEventListener('keydown', (event) => {
    if ((event.key === 'r' || event.key === 'R') && (screen === SCREEN_OVER || screen === SCREEN_WIN)) {
      resetRun();
    }
  });

  announce('Emberwood: survive 5 nights. Press Enter to play.');
  requestAnimationFrame(frame);
}
