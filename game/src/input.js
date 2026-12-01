// Emberwood — keyboard + mouse input. WASD/arrows move, mouse click or Space
// swings the axe, 1-5 pick a hotbar slot, E eats, B opens the build menu,
// P or Escape pauses. Edge-triggered actions are consumed once per press.

export const ACTION_CONFIRM = 'confirm';
export const ACTION_PAUSE = 'pause';
export const ACTION_EAT = 'eat';
export const ACTION_BUILD = 'build';
export const ACTION_INVENTORY = 'inventory';
export const ACTION_CHEST = 'chest';
export const ACTION_SWING = 'swing';
export const ACTION_MUTE = 'mute';
export const ACTION_WEAPON = 'weapon';

const KEY_ACTIONS = {
  Enter: ACTION_CONFIRM,
  ' ': ACTION_CONFIRM,
  p: ACTION_PAUSE,
  P: ACTION_PAUSE,
  Escape: ACTION_PAUSE,
  e: ACTION_EAT,
  E: ACTION_EAT,
  b: ACTION_BUILD,
  B: ACTION_BUILD,
  i: ACTION_INVENTORY,
  I: ACTION_INVENTORY,
  f: ACTION_CHEST,
  F: ACTION_CHEST,
  m: ACTION_MUTE,
  M: ACTION_MUTE,
  q: ACTION_WEAPON,
  Q: ACTION_WEAPON,
};

/** Create the input state bound to a canvas element. */
export function createInput(canvas) {
  const keys = new Set();
  const pressed = new Set();
  const mouse = { x: 0, y: 0, down: false, clicked: false };
  let hotbarPressed = 0;

  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = 1280 / rect.width;
    const scaleY = 720 / rect.height;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  function onKeyDown(event) {
    if (event.repeat) return;
    keys.add(event.key);
    const action = KEY_ACTIONS[event.key];
    if (action) pressed.add(action);
    if (event.key >= '1' && event.key <= '9') hotbarPressed = Number(event.key);
    if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
    }
  }

  function onKeyUp(event) {
    keys.delete(event.key);
  }

  function onMouseMove(event) {
    const p = toLogical(event);
    mouse.x = p.x;
    mouse.y = p.y;
  }

  function onMouseDown(event) {
    const p = toLogical(event);
    mouse.x = p.x;
    mouse.y = p.y;
    mouse.down = true;
    mouse.clicked = true;
  }

  function onMouseUp() {
    mouse.down = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  // Right-click should never pop a menu over the game.
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    /** Held movement vector, normalised, from WASD or arrow keys. */
    moveVector() {
      let x = 0;
      let y = 0;
      if (keys.has('a') || keys.has('A') || keys.has('ArrowLeft')) x -= 1;
      if (keys.has('d') || keys.has('D') || keys.has('ArrowRight')) x += 1;
      if (keys.has('w') || keys.has('W') || keys.has('ArrowUp')) y -= 1;
      if (keys.has('s') || keys.has('S') || keys.has('ArrowDown')) y += 1;
      if (x !== 0 && y !== 0) {
        const len = Math.hypot(x, y);
        x /= len;
        y /= len;
      }
      return { x, y };
    },

    /** True while Space is held (also a swing trigger). */
    swingHeld() {
      return keys.has(' ');
    },

    /** True once per mouse click; consumed by endFrame. */
    mouseClicked() {
      return mouse.clicked;
    },

    mouse() {
      return mouse;
    },

    /** True once per press of the named action; consumed by endFrame. */
    wasPressed(action) {
      return pressed.has(action);
    },

    /** Hotbar slot number pressed since the last frame (0 = none). */
    hotbarPressed() {
      return hotbarPressed;
    },

    /** Clear all edge-triggered state; call once per frame after reading. */
    endFrame() {
      pressed.clear();
      mouse.clicked = false;
      hotbarPressed = 0;
    },
  };
}
