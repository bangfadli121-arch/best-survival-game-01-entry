// Emberwood — all drawing: the forest, the character, wolves, firelight, night,
// and the HUD. Canvas only, no images; every sprite is drawn fresh, layered
// with gradients, rim light and soft shadows so the wood feels deep, not flat.

import {
  CAMPFIRE_GLOW_RADIUS, CYCLE_SECONDS, DAY_SECONDS, FIELD, FONT, HEARTS_MAX,
  HOTBAR, HP_MAX, HP_PER_HEART, HUNGER_MAX, NIGHTS_TO_WIN, PALETTE, PLAYER_LIGHT_RADIUS, RECIPES,
  TORCH_LIGHT_RADIUS, WEAPONS,
} from './config.js';
import { craftBlockedReason, phaseInfo } from './world.js';

/** The build menu's rectangle, shared by the renderer and the click
 * hit-test in main.js so the rows always line up. Rows are 46 px tall on a
 * 52 px pitch, so the 9-row menu (568 px) sits exactly where the 8-row
 * v4.7 menu sat — clear of the HUD clock and the hotbar. */
const BUILD_ROW_TOP = 76;
const BUILD_ROW_PITCH = 52;
const BUILD_ROW_H = 46;
export function buildMenuRect() {
  const w = 560;
  const h = BUILD_ROW_TOP + RECIPES.length * BUILD_ROW_PITCH + 24;
  return { x: (FIELD.width - w) / 2, y: (FIELD.height - h) / 2, w, h };
}
/** One recipe row's y + height, shared by the painter and the hit-test. */
export function buildMenuRowRect(menuY, i) {
  return { y: menuY + BUILD_ROW_TOP + i * BUILD_ROW_PITCH, h: BUILD_ROW_H };
}

/** Last controls-hint pill rectangle (set by drawHUD each frame), so a
 * click on the pill can toggle the backpack. */
let LAST_HINT_RECT = { x: 0, y: 0, w: 0, h: 0 };
export function hintPillRect() {
  return { ...LAST_HINT_RECT };
}

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';

const GOLD = '#ffd67a';
const GOLD_DIM = 'rgba(255,214,122,0.55)';
const GLASS = 'rgba(22,17,10,0.78)';
const INK_SOFT = 'rgba(0,0,0,0.35)';

/** Generated pixel-art sprites (Stardew Valley style). The game falls back
 * to code drawing for any sprite that has not finished loading, so a missing
 * file never breaks the frame. In the phone preview the same names are fed
 * as data: URIs through window.__EMBERWOOD_ASSETS. */
const SPRITES = {};
const SPRITE_NAMES = ['player', 'wolf', 'oak', 'pine', 'rock', 'bush', 'fiber', 'campfire'];
const spritePromises = SPRITE_NAMES.map((name) => new Promise((resolve) => {
  const img = new Image();
  const override = window.__EMBERWOOD_ASSETS && window.__EMBERWOOD_ASSETS[name];
  img.onload = resolve;
  img.onerror = resolve;
  img.src = override || `./assets/${name}.png`;
  SPRITES[name] = img;
}));
/** Resolves once every sprite has loaded or failed (max 3 s), so staged
 * screenshots never catch the code-drawn fallback mid-load. */
export function spritesReady() {
  return Promise.race([
    Promise.all(spritePromises),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
}
function spriteReady(name) {
  const img = SPRITES[name];
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}
/** Draw a sprite with its feet at (cx, feetY) and the given height. */
function drawSprite(ctx, img, cx, feetY, h) {
  const w = h * (img.naturalWidth / img.naturalHeight);
  ctx.drawImage(img, cx - w / 2, feetY - h, w, h);
}

/** Outlined sprite variants (Forager-style dark outline, 2px): the dark
 * silhouette is drawn in 8 directions behind the sprite, cached once per
 * sprite name so the per-frame cost is one drawImage. */
const OUTLINE_CACHE = {};
const OUTLINE_COLOR = '#14210e';
function outlinedSprite(name) {
  const img = spriteReady(name);
  if (!img) return null;
  if (OUTLINE_CACHE[name]) return OUTLINE_CACHE[name];
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const sil = document.createElement('canvas');
  sil.width = w;
  sil.height = h;
  const sctx = sil.getContext('2d');
  sctx.drawImage(img, 0, 0);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = OUTLINE_COLOR;
  sctx.fillRect(0, 0, w, h);
  const c = document.createElement('canvas');
  c.width = w + 6;
  c.height = h + 6;
  const octx = c.getContext('2d');
  for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    octx.drawImage(sil, 3 + dx, 3 + dy);
  }
  octx.drawImage(img, 3, 3);
  OUTLINE_CACHE[name] = c;
  return c;
}
/** Same placement as drawSprite, but with the dark outline variant when the
 * sprite has loaded (falls back to the plain sprite otherwise). */
function drawSpriteOutlined(ctx, img, name, cx, feetY, h) {
  const outlined = outlinedSprite(name);
  if (!outlined) {
    drawSprite(ctx, img, cx, feetY, h);
    return;
  }
  const s = h / img.naturalHeight;
  const tw = s * (img.naturalWidth + 6);
  const th = s * (img.naturalHeight + 6);
  ctx.drawImage(outlined, cx - s * (img.naturalWidth / 2 + 3), feetY - s * (img.naturalHeight + 3), tw, th);
}

/** Deterministic 0..1 hash from a number — stable variation per tree/rock. */
function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

/** Round-rect helper (works even where roundRect is missing). */
function panel(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Dark glass panel with a thin gold edge — the HUD's signature surface. */
function glassPanel(ctx, x, y, w, h, r) {
  panel(ctx, x, y, w, h, r || 10);
  ctx.fillStyle = GLASS;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = GOLD_DIM;
  ctx.stroke();
  // Faint top sheen so the panel reads as glass, not a flat box.
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 8, y + 1.5);
  ctx.lineTo(x + w - 8, y + 1.5);
  ctx.stroke();
  ctx.restore();
}

function circle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** 1px vertical hairline divider between HUD zones. */
function hairlineV(ctx, x, y0, y1) {
  ctx.strokeStyle = 'rgba(255,214,122,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 0.5, y0);
  ctx.lineTo(x + 0.5, y1);
  ctx.stroke();
}

/** 1px horizontal hairline, e.g. the gold rule under a heading. */
function hairlineH(ctx, x0, x1, y, color) {
  ctx.strokeStyle = color || 'rgba(255,214,122,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();
}

/** One night pip: a small moon, filled gold once that night is survived. */
function moonPip(ctx, x, y, r, filled) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = filled ? '#ffeb3b' : 'rgba(255,248,231,0.22)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,235,59,0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Soft ellipse shadow under a thing standing on the ground. */
function groundShadow(ctx, x, y, rx, ry, alpha) {
  ctx.fillStyle = `rgba(0,0,0,${alpha || 0.25})`;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Radial glow: warm light pooled on the ground or in the air. */
function glow(ctx, x, y, r, color, alpha) {
  const g = ctx.createRadialGradient(x, y, 2, x, y, r);
  g.addColorStop(0, color.replace('A', String(alpha)));
  g.addColorStop(1, color.replace('A', '0'));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawHeart(ctx, x, y, size, filled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 16, size / 16);
  ctx.beginPath();
  ctx.moveTo(0, 5);
  ctx.bezierCurveTo(-9, -3, -6, -10, 0, -4);
  ctx.bezierCurveTo(6, -10, 9, -3, 0, 5);
  ctx.closePath();
  if (filled) {
    const g = ctx.createRadialGradient(-3, -5, 1, 0, 0, 12);
    g.addColorStop(0, '#ff8a80');
    g.addColorStop(0.55, '#e53935');
    g.addColorStop(1, '#b71c1c');
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = '#3a2a26';
  }
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = filled ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.18)';
  ctx.stroke();
  if (filled) {
    // Shine dot.
    circle(ctx, -3.5, -4.5, 1.8, 'rgba(255,255,255,0.75)');
  }
  ctx.restore();
}

function drawGround(ctx, state, time) {
  // Layered green with hue variation (Stardew): sunlit yellow-green top,
  // mid green, deep blue-green forest floor at the bottom.
  const g = ctx.createLinearGradient(0, 0, 0, FIELD.height);
  g.addColorStop(0, '#71b356');
  g.addColorStop(0.45, '#58a345');
  g.addColorStop(1, '#3c7a2e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  // Canopy ceiling (Stardew Secret Woods): a dark tree line along the top
  // edge so the map reads as layered depth, not a flat lawn.
  for (let i = 0; i < 26; i += 1) {
    const cx = hash(i * 3.7 + 1) * FIELD.width;
    const cy = -14 + hash(i * 9.2 + 3) * 46;
    const r = 34 + hash(i * 5.5 + 7) * 34;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(22,56,28,0.9)' : i % 3 === 1 ? 'rgba(29,74,36,0.9)' : 'rgba(16,44,22,0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const topShade = ctx.createLinearGradient(0, 0, 0, 70);
  topShade.addColorStop(0, 'rgba(10,30,12,0.4)');
  topShade.addColorStop(1, 'rgba(10,30,12,0)');
  ctx.fillStyle = topShade;
  ctx.fillRect(0, 0, FIELD.width, 70);
  // Seeded ground patches (Forager): big soft blotches of light/dark green,
  // dirt and grey — no stretch of grass reads flat.
  for (const p of state.groundPatches || []) {
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx, p.ry, p.rot || 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Dirt trails (v4.7): worn paths from the spawn clearing to the obelisk,
  // the fallen log and the pond — soft overlapping ellipses, same dirt tone
  // as the spawn clearing, drawn under the nodes.
  for (const [ax, ay, bx, by] of [[640, 360, 150, 470], [640, 360, 1130, 430], [640, 360, 1060, 195]]) {
    const len = Math.hypot(bx - ax, by - ay);
    const steps = Math.ceil(len / 16);
    const ang = Math.atan2(by - ay, bx - ax);
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      ctx.fillStyle = 'rgba(138,107,69,0.10)';
      ctx.beginPath();
      ctx.ellipse(x, y, 24, 13, ang, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(138,107,69,0.16)';
      ctx.beginPath();
      ctx.ellipse(x, y, 15, 8, ang, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Terrain variety: the pond (north-east) and the dark pine grove
  // (north-west) break the flat green into readable zones.
  if (state.pond) {
    const pond = state.pond;
    ctx.fillStyle = 'rgba(46,90,60,0.5)';
    ctx.beginPath();
    ctx.ellipse(pond.x, pond.y, pond.rx + 10, pond.ry + 8, 0, 0, Math.PI * 2);
    ctx.fill();
    const wg = ctx.createRadialGradient(pond.x, pond.y, 8, pond.x, pond.y, pond.rx);
    wg.addColorStop(0, '#7fc4d8');
    wg.addColorStop(0.75, '#4a90b8');
    wg.addColorStop(1, '#35719c');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.ellipse(pond.x, pond.y, pond.rx, pond.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    // Dark outline around the water (Forager): the pond reads as a shape.
    ctx.strokeStyle = 'rgba(18,48,66,0.65)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(pond.x - 22, pond.y - 12, 16, 4, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(pond.x + 28, pond.y + 8, 11, 3, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  if (state.grove) {
    const grove = state.grove;
    ctx.fillStyle = 'rgba(20,50,22,0.45)';
    ctx.beginPath();
    ctx.ellipse(grove.x, grove.y, grove.rx, grove.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    // Dappled light under the pine canopy: bright flecks + dark shade blobs.
    for (let i = 0; i < 14; i += 1) {
      const dx = (hash(i * 3.3 + 8) - 0.5) * grove.rx * 1.7;
      const dy = (hash(i * 7.1 + 9) - 0.5) * grove.ry * 1.6;
      ctx.fillStyle = hash(i * 5.9) < 0.5 ? 'rgba(255,240,170,0.13)' : 'rgba(8,26,12,0.16)';
      ctx.beginPath();
      ctx.ellipse(grove.x + dx, grove.y + dy, 14 + hash(i) * 22, 8 + hash(i * 2.7) * 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Three biomes, readable at a glance: the Forest grove above, the Rocky
  // Area (grey, stony ground, south-east) and the Berry Field (pale
  // yellow-green ground thick with bushes, south-west).
  if (state.biomes) {
    const { rocky, berryField } = state.biomes;
    ctx.fillStyle = 'rgba(120,118,110,0.68)';
    ctx.beginPath();
    ctx.ellipse(rocky.x, rocky.y, rocky.rx, rocky.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(96,102,112,0.5)';
    ctx.beginPath();
    ctx.ellipse(rocky.x + 26, rocky.y - 22, 70, 36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(90,88,82,0.5)';
    ctx.beginPath();
    ctx.ellipse(rocky.x - 30, rocky.y + 18, 60, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 14; i += 1) {
      const px = rocky.x + (hash(i * 3.3 + 21) - 0.5) * rocky.rx * 1.7;
      const py = rocky.y + (hash(i * 7.9 + 33) - 0.5) * rocky.ry * 1.6;
      circle(ctx, px, py, 2 + hash(i * 5.1) * 3, hash(i) < 0.5 ? 'rgba(90,88,82,0.6)' : 'rgba(160,158,150,0.55)');
    }
    ctx.fillStyle = 'rgba(190,200,90,0.45)';
    ctx.beginPath();
    ctx.ellipse(berryField.x, berryField.y, berryField.rx, berryField.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(220,225,120,0.35)';
    ctx.beginPath();
    ctx.ellipse(berryField.x + 40, berryField.y - 14, 70, 34, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Warm sun pool in the middle of the clearing (v4.5: a touch warmer).
  const sun = ctx.createRadialGradient(640, 320, 40, 640, 320, 520);
  sun.addColorStop(0, 'rgba(255,244,180,0.13)');
  sun.addColorStop(1, 'rgba(255,244,180,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  // Dappled light through the canopy: soft warm blobs, fixed positions.
  for (let i = 0; i < 16; i += 1) {
    const x = hash(i * 3.1 + 1) * FIELD.width;
    const y = hash(i * 7.7 + 2) * FIELD.height;
    const r = 42 + hash(i * 5.3 + 4) * 70;
    const gg = ctx.createRadialGradient(x, y, 4, x, y, r);
    gg.addColorStop(0, 'rgba(255,240,170,0.10)');
    gg.addColorStop(1, 'rgba(255,240,170,0)');
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Soft mottling from the world seed.
  for (const s of state.speckles) {
    if (s.flower) {
      circle(ctx, s.x, s.y, 3, '#fff176');
      circle(ctx, s.x, s.y, 1.4, '#f57f17');
    } else {
      ctx.fillStyle = s.shade < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.07)';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Ground detail from the seeded world: grass tufts, flowers, pebbles,
  // mushrooms and twigs — density varies per biome, so the floor is never
  // one flat green (Stardew Secret Woods).
  ctx.lineCap = 'round';
  for (const d of state.groundDecor || []) {
    if (d.kind === 'grass') {
      const h = 5 + (d.v % 1) * 5;
      ctx.strokeStyle = d.v < 0.33 ? 'rgba(74,138,53,0.6)' : d.v < 0.66 ? 'rgba(124,195,92,0.55)' : 'rgba(190,210,90,0.5)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(d.x - 3, d.y);
      ctx.quadraticCurveTo(d.x - 3, d.y - h, d.x - 5, d.y - h - 2);
      ctx.moveTo(d.x, d.y);
      ctx.quadraticCurveTo(d.x, d.y - h - 1, d.x + 1, d.y - h - 3);
      ctx.moveTo(d.x + 3, d.y);
      ctx.quadraticCurveTo(d.x + 3, d.y - h, d.x + 5, d.y - h - 2);
      ctx.stroke();
    } else if (d.kind === 'flower') {
      const cols = ['#fff176', '#f8bbd0', '#ffffff', '#ffcc80'];
      const c = cols[Math.floor(d.v * cols.length) % cols.length];
      for (let k = 0; k < 5; k += 1) {
        const a = (k / 5) * Math.PI * 2;
        circle(ctx, d.x + Math.cos(a) * 2.6, d.y + Math.sin(a) * 2.6, 1.8, c);
      }
      circle(ctx, d.x, d.y, 1.6, '#f57f17');
    } else if (d.kind === 'goldflower') {
      // v4.5 rare golden flower: bigger gold petals, bright core, sparkle.
      ctx.save();
      ctx.shadowColor = 'rgba(255,200,40,0.9)';
      ctx.shadowBlur = 6;
      for (let k = 0; k < 6; k += 1) {
        const a = (k / 6) * Math.PI * 2;
        circle(ctx, d.x + Math.cos(a) * 3.4, d.y + Math.sin(a) * 3.4, 2.4, '#ffd54f');
      }
      circle(ctx, d.x, d.y, 2.2, '#ff8f00');
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(d.x - 4.5, d.y - 8, 1.4, 1.4);
    } else if (d.kind === 'pebble') {
      ctx.fillStyle = 'rgba(140,140,134,0.7)';
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, 3 + d.v * 3, 2 + d.v * 2, d.v * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,60,56,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (d.kind === 'glowshroom') {
      // v4.5 rare glow mushroom: teal cap that shines at night (the glow
      // halo itself is painted in the post-night pass, drawNightGlows).
      ctx.save();
      ctx.shadowColor = 'rgba(80,220,200,0.8)';
      ctx.shadowBlur = 5;
      ctx.fillStyle = '#4dd0c4';
      ctx.beginPath();
      ctx.arc(d.x, d.y - 2, 3.8, Math.PI, 0);
      ctx.fill();
      ctx.restore();
      circle(ctx, d.x - 1.2, d.y - 4, 0.8, '#e0f7fa');
      ctx.fillStyle = '#fff8e7';
      ctx.fillRect(d.x - 1, d.y - 2, 2, 4);
    } else if (d.kind === 'mushroom') {
      ctx.fillStyle = '#ef5350';
      ctx.beginPath();
      ctx.arc(d.x, d.y - 2, 3.5, Math.PI, 0);
      ctx.fill();
      circle(ctx, d.x - 1, d.y - 4, 0.8, '#fff');
      ctx.fillStyle = '#fff8e7';
      ctx.fillRect(d.x - 1, d.y - 2, 2, 4);
    } else {
      // Twig.
      ctx.strokeStyle = 'rgba(120,90,50,0.6)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(d.x - 6, d.y + 2);
      ctx.lineTo(d.x + 6, d.y - 2);
      ctx.stroke();
    }
  }
  // Fallen leaves, a few autumn flecks on the green.
  const leafColors = ['#c9a227', '#b5651d', '#8a9a5b'];
  for (let i = 0; i < 46; i += 1) {
    const x = hash(i * 23.1 + 11) * FIELD.width;
    const y = hash(i * 29.7 + 13) * FIELD.height;
    ctx.fillStyle = leafColors[i % 3];
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(x, y, 4, 2.2, hash(i) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Dirt clearing where the player starts, soft-edged.
  const dirt = ctx.createRadialGradient(640, 360, 10, 640, 360, 120);
  dirt.addColorStop(0, 'rgba(138,107,69,0.55)');
  dirt.addColorStop(0.7, 'rgba(138,107,69,0.35)');
  dirt.addColorStop(1, 'rgba(138,107,69,0)');
  ctx.fillStyle = dirt;
  ctx.beginPath();
  ctx.ellipse(640, 360, 120, 58, 0, 0, Math.PI * 2);
  ctx.fill();
  // Vignette: darker forest edges so the middle feels lit.
  const vg = ctx.createRadialGradient(640, 360, 240, 640, 360, 780);
  vg.addColorStop(0, 'rgba(8,20,6,0)');
  vg.addColorStop(1, 'rgba(8,20,6,0.36)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
}

function drawTree(ctx, tree, time) {
  const h1 = hash(tree.x * 0.37 + tree.y * 0.11);
  const h2 = hash(tree.x * 0.73 + tree.y * 0.31);
  const scale = 0.85 + h1 * 0.35;
  const sway = Math.sin(time * 0.9 + tree.sway) * 2.2;
  const dead = tree.hits <= 0;
  groundShadow(ctx, tree.x + 6, tree.y + 4, 26 * scale, 8 * scale, 0.34);
  ctx.save();
  ctx.translate(tree.x, tree.y);
  ctx.scale(scale, scale);
  if (dead) {
    // Stump with growth rings and one brave sprout.
    ctx.fillStyle = '#8d6e63';
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a1887f';
    ctx.beginPath();
    ctx.ellipse(0, -2, 11, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6d4c41';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, -2, 7, 3, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, -2, 3.5, 1.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#558b2f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(6, -4);
    ctx.quadraticCurveTo(9, -12, 7, -16);
    ctx.stroke();
    circle(ctx, 7, -17, 2.5, '#7cb342');
    ctx.restore();
    return;
  }
  const sprite = spriteReady((tree.pine || h2 < 0.38) ? 'pine' : 'oak');
  if (sprite) {
    ctx.save();
    ctx.translate(sway, 0);
    drawSpriteOutlined(ctx, sprite, (tree.pine || h2 < 0.38) ? 'pine' : 'oak', 0, 4, 100);
    ctx.restore();
    if (tree.hits < tree.maxHits) {
      // White chop wedges on the trunk so damage still reads.
      ctx.fillStyle = 'rgba(240,244,220,0.95)';
      ctx.beginPath();
      ctx.moveTo(-6, -14); ctx.lineTo(2, -8); ctx.lineTo(-2, -2); ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(2, -20); ctx.lineTo(8, -14); ctx.lineTo(3, -10); ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }
  const cx = sway;
  if (tree.pine || h2 < 0.38) {
    // --- Pine: three stacked, shaded tiers with a lit edge. ---
    ctx.fillStyle = PALETTE.trunkDark;
    ctx.fillRect(-4, -20, 8, 24);
    const tiers = [
      { y: -22, w: 46, h: 30, c1: '#2f7d32', c2: '#1d5c26' },
      { y: -42, w: 36, h: 26, c1: '#388e3c', c2: '#256b29' },
      { y: -60, w: 25, h: 22, c1: '#43a047', c2: '#2e7d32' },
    ];
    for (const t of tiers) {
      const gg = ctx.createLinearGradient(cx - t.w / 2, 0, cx + t.w / 2, 0);
      gg.addColorStop(0, t.c2);
      gg.addColorStop(0.5, t.c1);
      gg.addColorStop(1, t.c2);
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.moveTo(cx - t.w / 2, t.y + t.h);
      ctx.lineTo(cx, t.y);
      ctx.lineTo(cx + t.w / 2, t.y + t.h);
      ctx.closePath();
      ctx.fill();
      // Dark outline so the tiers read against the grass.
      ctx.strokeStyle = 'rgba(14,36,12,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
      // Lit left edge.
      ctx.strokeStyle = 'rgba(190,255,170,0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - t.w / 2, t.y + t.h);
      ctx.lineTo(cx, t.y);
      ctx.stroke();
    }
    circle(ctx, cx + 8, -34, 1.8, '#a5d6a7');
    circle(ctx, cx - 6, -48, 1.8, '#a5d6a7');
  } else {
    // --- Oak: tapered bark trunk, root flare, layered gradient canopy. ---
    ctx.fillStyle = PALETTE.trunkDark;
    ctx.beginPath();
    ctx.moveTo(-7, 4);
    ctx.lineTo(-5, -30);
    ctx.lineTo(5, -30);
    ctx.lineTo(7, 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.trunk;
    ctx.beginPath();
    ctx.moveTo(-5, 4);
    ctx.lineTo(-3.5, -30);
    ctx.lineTo(1.5, -30);
    ctx.lineTo(3, 4);
    ctx.closePath();
    ctx.fill();
    // Bark grooves.
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-2, -28);
    ctx.lineTo(-2.5, -6);
    ctx.moveTo(2, -28);
    ctx.lineTo(2.5, -8);
    ctx.stroke();
    // Root flare (v4.7): kept tight under the trunk — no wide flare
    // spreading onto the grass (fadli: "masa akar nya di luar").
    ctx.fillStyle = PALETTE.trunkDark;
    ctx.beginPath();
    ctx.ellipse(0, 3, 6, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    const cy = -48;
    const damaged = tree.hits < tree.maxHits;
    const canopy = (x, y, r, c1, c2) => {
      const gg = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      gg.addColorStop(0, c1);
      gg.addColorStop(1, c2);
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      // Dark outline so the crown reads against the grass.
      ctx.strokeStyle = 'rgba(14,36,12,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
    };
    // Back lobes, darker, for depth.
    canopy(cx - 18, cy + 8, 20, '#2a6b2d', '#1d5c26');
    canopy(cx + 18, cy + 8, 20, '#2a6b2d', '#1d5c26');
    canopy(cx, cy + 2, 22, '#35823a', '#256b29');
    if (!damaged) {
      // Full crown: bright main dome + sunlit crown.
      canopy(cx, cy - 12, 25, '#7cc35c', '#2f7d32');
      canopy(cx - 11, cy - 16, 14, '#93d47e', '#43a047');
      canopy(cx + 9, cy - 2, 12, '#8fce62', '#43a047');
    } else {
      // Chopped: thinner crown, leaning with the sway.
      canopy(cx + sway * 0.6, cy - 10, 20, '#6db04e', '#2f7d32');
      // Chop marks on the trunk.
      ctx.fillStyle = '#e8dcc0';
      ctx.beginPath();
      ctx.moveTo(-5, -12);
      ctx.lineTo(1, -8);
      ctx.lineTo(-5, -4);
      ctx.closePath();
      ctx.fill();
    }
    // Rim light along the sunlit crown edge.
    ctx.strokeStyle = 'rgba(200,255,180,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy - 12, 25, Math.PI * 1.05, Math.PI * 1.75);
    ctx.stroke();
    // Sun flecks on the leaves.
    circle(ctx, cx - 14, cy - 2, 2.5, '#aeea00');
    circle(ctx, cx + 12, cy - 14, 2.5, '#aeea00');
    circle(ctx, cx + 2, cy - 22, 2, '#c5e1a5');
  }
  ctx.restore();
}

function drawRock(ctx, rock) {
  const s = rock.size;
  groundShadow(ctx, rock.x, rock.y + 5, s * 0.95, s * 0.4, 0.36);
  if (rock.hits <= 0) {
    ctx.fillStyle = PALETTE.rockDark;
    ctx.beginPath();
    ctx.ellipse(rock.x, rock.y + 2, s * 0.6, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(rock.x - 3, rock.y, s * 0.3, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const rockImg = spriteReady('rock');
  if (rockImg) {
    // Real pixel-art boulder; cracks drawn on top still show the damage.
    drawSpriteOutlined(ctx, rockImg, 'rock', rock.x, rock.y + 5, s * 1.6);
    if (rock.hits < rock.maxHits) {
      ctx.strokeStyle = '#2f3d47';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rock.x, rock.y - s * 0.7);
      ctx.lineTo(rock.x + 5, rock.y - s * 0.2);
      ctx.lineTo(rock.x - 2, rock.y + 2);
      ctx.stroke();
      if (rock.hits <= 1) {
        ctx.beginPath();
        ctx.moveTo(rock.x - s * 0.4, rock.y - s * 0.4);
        ctx.lineTo(rock.x - s * 0.1, rock.y);
        ctx.stroke();
      }
    }
    return;
  }
  // Faceted boulder: dark left face, bright top, mid right face.
  ctx.strokeStyle = 'rgba(20,30,36,0.6)';
  ctx.lineWidth = 2;
  ctx.fillStyle = '#5d6b76';
  ctx.beginPath();
  ctx.moveTo(rock.x - s, rock.y + 4);
  ctx.lineTo(rock.x - s * 0.55, rock.y - s * 0.85);
  ctx.lineTo(rock.x - s * 0.1, rock.y - s * 0.7);
  ctx.lineTo(rock.x - s * 0.2, rock.y + 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#9aa7b1';
  ctx.beginPath();
  ctx.moveTo(rock.x - s * 0.55, rock.y - s * 0.85);
  ctx.lineTo(rock.x + s * 0.35, rock.y - s);
  ctx.lineTo(rock.x + s, rock.y + 4);
  ctx.lineTo(rock.x - s * 0.2, rock.y + 4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#7d8b96';
  ctx.beginPath();
  ctx.moveTo(rock.x + s * 0.35, rock.y - s);
  ctx.lineTo(rock.x + s, rock.y + 4);
  ctx.lineTo(rock.x + s * 0.55, rock.y + 5);
  ctx.lineTo(rock.x + s * 0.15, rock.y - s * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Sunlit top edge.
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath();
  ctx.ellipse(rock.x - s * 0.15, rock.y - s * 0.72, 8, 3, -0.35, 0, Math.PI * 2);
  ctx.fill();
  // Cracks show how much mining is left.
  if (rock.hits < rock.maxHits) {
    ctx.strokeStyle = '#455a64';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rock.x, rock.y - s * 0.7);
    ctx.lineTo(rock.x + 5, rock.y - s * 0.2);
    ctx.lineTo(rock.x - 2, rock.y + 2);
    ctx.stroke();
    if (rock.hits <= 1) {
      ctx.beginPath();
      ctx.moveTo(rock.x - s * 0.4, rock.y - s * 0.4);
      ctx.lineTo(rock.x - s * 0.1, rock.y);
      ctx.stroke();
    }
  }
}

function drawBush(ctx, bush, time) {
  const sway = Math.sin(time * 1.4 + bush.x) * 1.5;
  groundShadow(ctx, bush.x, bush.y + 3, 20, 6, 0.3);
  const bushImg = spriteReady('bush');
  if (bushImg) {
    // Real pixel-art berry bush. Picked clean (hits 0) it fades, so the
    // player can still tell at a glance that the berries are gone.
    if (bush.hits <= 0) ctx.globalAlpha = 0.45;
    drawSpriteOutlined(ctx, bushImg, 'bush', bush.x + sway, bush.y + 3, 56);
    ctx.globalAlpha = 1;
    return;
  }
  const bx = bush.x + sway;
  const blob = (x, y, r, c1, c2) => {
    const gg = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
    gg.addColorStop(0, c1);
    gg.addColorStop(1, c2);
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(14,36,12,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  blob(bx - 13, bush.y - 5, 13, '#3a8a3e', '#256b29');
  blob(bx + 13, bush.y - 5, 13, '#3a8a3e', '#256b29');
  blob(bx, bush.y - 12, 16, '#58a84e', '#2e7d32');
  blob(bx - 7, bush.y - 16, 9, '#7cc35c', '#43a047');
  if (bush.hits > 0) {
    // Glossy berries with a specular dot each.
    const berries = [[-11, -14], [6, -19], [15, -8], [-2, -6]];
    for (const [dx, dy] of berries) {
      const gg = ctx.createRadialGradient(bx + dx - 1, bush.y + dy - 1, 0.5, bx + dx, bush.y + dy, 4.5);
      gg.addColorStop(0, '#ff8a80');
      gg.addColorStop(0.5, '#e53935');
      gg.addColorStop(1, '#8e0000');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(bx + dx, bush.y + dy, 4, 0, Math.PI * 2);
      ctx.fill();
      circle(ctx, bx + dx - 1.2, bush.y + dy - 1.2, 1.2, 'rgba(255,255,255,0.85)');
    }
  }
}

function drawFiberTuft(ctx, tuft, time) {
  if (tuft.hits <= 0) return;
  const sway = Math.sin(time * 2 + tuft.x * 0.7) * 2;
  groundShadow(ctx, tuft.x, tuft.y + 1, 10, 3, 0.2);
  const fiberImg = spriteReady('fiber');
  if (fiberImg) {
    // Real pixel-art wheat tuft, swaying with the wind.
    drawSprite(ctx, fiberImg, tuft.x + sway, tuft.y + 1, 56);
    return;
  }
  ctx.strokeStyle = '#d9c25a';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (let i = -2; i <= 2; i += 1) {
    const tipX = tuft.x + i * 5 + sway * 1.6;
    const tipY = tuft.y - 17 - Math.abs(i);
    ctx.beginPath();
    ctx.moveTo(tuft.x + i * 4, tuft.y);
    ctx.quadraticCurveTo(tuft.x + i * 4 + sway, tuft.y - 10, tipX, tipY);
    ctx.stroke();
    // Grain head.
    ctx.fillStyle = '#f2e394';
    ctx.beginPath();
    ctx.ellipse(tipX, tipY - 2, 2.4, 4, sway * 0.06, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The camp around a lit fire: a little A-frame tent and a log pile, so a
 * built campfire reads as a camp, not a lone flame. Pure decoration. */
function drawCampProps(ctx, fire) {
  const tx = fire.x - 78;
  const ty = fire.y + 22;
  // Tent: canvas A-frame, two poles, dark doorway.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(tx, ty + 2, 30, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5d4037';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(tx - 26, ty);
  ctx.lineTo(tx - 4, ty - 34);
  ctx.moveTo(tx + 26, ty);
  ctx.lineTo(tx + 4, ty - 34);
  ctx.stroke();
  const tg = ctx.createLinearGradient(tx, ty - 34, tx, ty);
  tg.addColorStop(0, '#d7a86a');
  tg.addColorStop(1, '#a67c44');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(tx - 28, ty);
  ctx.lineTo(tx, ty - 36);
  ctx.lineTo(tx + 28, ty);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,14,8,0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.moveTo(tx - 8, ty);
  ctx.lineTo(tx, ty - 16);
  ctx.lineTo(tx + 8, ty);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,235,190,0.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(tx - 14, ty - 18);
  ctx.lineTo(tx, ty - 36);
  ctx.lineTo(tx + 14, ty - 18);
  ctx.stroke();
  // Log pile: three stacked cut logs.
  const lx = fire.x + 56;
  const ly = fire.y + 16;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(lx, ly + 4, 20, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const [dx, dy] of [[-8, 0], [8, 0], [0, -7]]) {
    ctx.fillStyle = '#6d4c41';
    panel(ctx, lx + dx - 11, ly + dy - 4, 22, 8, 4);
    ctx.fill();
    ctx.fillStyle = '#d7ccc8';
    ctx.beginPath();
    ctx.arc(lx + dx + 10, ly + dy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6d4c41';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(lx + dx + 10, ly + dy, 1.6, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Big static landmarks (v4.4): visual anchors so the map has focal points.
 * No collision, no gameplay — pure scenery, drawn from state.landmarks. */
function drawLandmark(ctx, lm) {
  if (lm.kind === 'monolith') {
    groundShadow(ctx, lm.x + 6, lm.y + 4, 40, 10, 0.4);
    // v4.6 GOLDEN STONE OBELISK (Forager): warm stone-gold, graded with
    // a dark edge + soft highlight — NOT flat neon yellow. Dark bronze
    // plaque carries a big readable crescent-moon + cross rune.
    const g = ctx.createLinearGradient(lm.x - 24, 0, lm.x + 24, 0);
    g.addColorStop(0, '#7a4d08');
    g.addColorStop(0.25, '#a97b1e');
    g.addColorStop(0.5, '#d9ab45');
    g.addColorStop(0.75, '#e8c25a');
    g.addColorStop(1, '#6e4308');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(lm.x - 24, lm.y);
    ctx.lineTo(lm.x - 22, lm.y - 92);
    ctx.lineTo(lm.x, lm.y - 118);
    ctx.lineTo(lm.x + 22, lm.y - 92);
    ctx.lineTo(lm.x + 24, lm.y);
    ctx.closePath();
    ctx.fill();
    // Vertical shading: light from the top, darker toward the base.
    const shade = ctx.createLinearGradient(0, lm.y - 118, 0, lm.y);
    shade.addColorStop(0, 'rgba(255,235,180,0.16)');
    shade.addColorStop(0.6, 'rgba(255,235,180,0)');
    shade.addColorStop(1, 'rgba(40,25,0,0.22)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.moveTo(lm.x - 24, lm.y);
    ctx.lineTo(lm.x - 22, lm.y - 92);
    ctx.lineTo(lm.x, lm.y - 118);
    ctx.lineTo(lm.x + 22, lm.y - 92);
    ctx.lineTo(lm.x + 24, lm.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(38,22,2,0.9)';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Stepped base, dark bronze.
    ctx.fillStyle = '#7c5208';
    ctx.fillRect(lm.x - 30, lm.y - 8, 60, 8);
    ctx.strokeStyle = 'rgba(38,22,2,0.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(lm.x - 30, lm.y - 8, 60, 8);
    ctx.fillStyle = '#5d3d06';
    ctx.fillRect(lm.x - 36, lm.y - 2, 72, 4);
    // Gold trim bands, muted.
    ctx.fillStyle = 'rgba(232,194,90,0.85)';
    ctx.fillRect(lm.x - 22, lm.y - 26, 44, 3);
    ctx.fillRect(lm.x - 21, lm.y - 88, 42, 3);
    // Dark bronze plaque so the rune reads at 1280x720.
    ctx.fillStyle = '#4a2f06';
    panel(ctx, lm.x - 16, lm.y - 82, 32, 50, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,194,90,0.9)';
    ctx.lineWidth = 2;
    panel(ctx, lm.x - 16, lm.y - 82, 32, 50, 6);
    ctx.stroke();
    // Glowing rune: big crescent moon above a cross, bright gold on dark.
    ctx.save();
    ctx.shadowColor = 'rgba(255,217,94,1)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#ffd95e';
    ctx.beginPath();
    ctx.arc(lm.x, lm.y - 66, 10, 0.9, Math.PI * 2 - 0.9, false);
    ctx.arc(lm.x + 5, lm.y - 68, 8.5, Math.PI * 2 - 0.9, 0.9, false);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // Cross below the moon.
    ctx.save();
    ctx.shadowColor = 'rgba(255,217,94,1)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#ffd95e';
    ctx.fillRect(lm.x - 2.5, lm.y - 52, 5, 16);
    ctx.fillRect(lm.x - 8, lm.y - 47, 16, 5);
    ctx.restore();
    // Faint cracks + moss at the base, kept subtle on the gold.
    ctx.strokeStyle = 'rgba(90,50,0,0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(lm.x - 12, lm.y - 12);
    ctx.lineTo(lm.x - 6, lm.y - 30);
    ctx.lineTo(lm.x - 14, lm.y - 44);
    ctx.stroke();
    ctx.fillStyle = 'rgba(90,140,70,0.7)';
    ctx.beginPath();
    ctx.ellipse(lm.x - 18, lm.y - 4, 10, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(lm.x + 16, lm.y - 3, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (lm.kind === 'giantlog') {
    groundShadow(ctx, lm.x + 6, lm.y + 8, 80, 10, 0.4);
    // Fallen ancient trunk: long bark log, cut end with growth rings.
    const g = ctx.createLinearGradient(lm.x - 78, 0, lm.x + 78, 0);
    g.addColorStop(0, '#5d4037');
    g.addColorStop(0.5, '#8d6e63');
    g.addColorStop(1, '#4e342e');
    ctx.fillStyle = g;
    panel(ctx, lm.x - 78, lm.y - 18, 156, 34, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(14,24,14,0.65)';
    ctx.lineWidth = 3;
    panel(ctx, lm.x - 78, lm.y - 18, 156, 34, 16);
    ctx.stroke();
    // Bark grooves.
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 5; i += 1) {
      const bx = lm.x - 60 + i * 30;
      ctx.beginPath();
      ctx.moveTo(bx, lm.y - 16);
      ctx.quadraticCurveTo(bx + 6, lm.y, bx - 2, lm.y + 14);
      ctx.stroke();
    }
    // Cut end with growth rings.
    ctx.fillStyle = '#d7ccc8';
    ctx.beginPath();
    ctx.arc(lm.x + 78, lm.y - 1, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(14,24,14,0.65)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(lm.x + 78, lm.y - 1, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lm.x + 78, lm.y - 1, 5, 0, Math.PI * 2);
    ctx.stroke();
    // Moss + mushrooms on top (v4.5: two glowing teal mushrooms + clearer moss).
    ctx.fillStyle = 'rgba(90,140,70,0.75)';
    ctx.beginPath();
    ctx.ellipse(lm.x - 30, lm.y - 16, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(lm.x + 20, lm.y - 17, 12, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(lm.x + 52, lm.y - 16, 14, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const [mx2, my2] of [[-44, -20], [8, -22]]) {
      ctx.fillStyle = '#ef5350';
      ctx.beginPath();
      ctx.arc(lm.x + mx2, lm.y + my2, 4, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#fff8e7';
      ctx.fillRect(lm.x + mx2 - 1, lm.y + my2, 2, 5);
    }
    // Glowing teal mushrooms (their night halo is in drawNightGlows).
    for (const [gx, gy] of [[-58, -21], [34, -22]]) {
      ctx.save();
      ctx.shadowColor = 'rgba(80,220,200,0.9)';
      ctx.shadowBlur = 6;
      ctx.fillStyle = '#4dd0c4';
      ctx.beginPath();
      ctx.arc(lm.x + gx, lm.y + gy, 4.5, Math.PI, 0);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#fff8e7';
      ctx.fillRect(lm.x + gx - 1, lm.y + gy, 2, 5);
    }
  }
}

function drawCampfire(ctx, fire) {
  drawCampProps(ctx, fire);
  const flick = Math.sin(fire.flame * 9) * 3 + Math.sin(fire.flame * 23) * 1.5;
  // Scorched earth under the fire.
  ctx.fillStyle = 'rgba(20,12,6,0.4)';
  ctx.beginPath();
  ctx.ellipse(fire.x, fire.y + 4, 30, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  const fireImg = spriteReady('campfire');
  if (fireImg) {
    // Real pixel-art campfire: stone ring, crossed logs, tall flame. The
    // flame breathes (height wobbles with the flicker) and embers keep
    // rising off it, so the fire feels alive instead of frozen.
    drawSpriteOutlined(ctx, fireImg, 'campfire', fire.x, fire.y + 4, 100 + flick);
    for (let i = 0; i < 8; i += 1) {
      const p = ((fire.flame * 0.7 + i * 0.23) % 1);
      const ex = fire.x + Math.sin(i * 9.3 + fire.flame * 2) * 8 * p;
      const ey = fire.y - 8 - p * 46;
      ctx.globalAlpha = (1 - p) * 0.9;
      circle(ctx, ex, ey, 1.8, i % 2 ? '#ffca28' : '#ff7043');
    }
    ctx.globalAlpha = 1;
    return;
  }
  // Stone ring: varied grey stones, each with a lit top.
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2;
    const sx = fire.x + Math.cos(a) * 20;
    const sy = fire.y + Math.sin(a) * 9;
    circle(ctx, sx, sy, 5.5, i % 2 ? '#7d8b96' : '#6e7c88');
    circle(ctx, sx - 1, sy - 1.5, 2, 'rgba(255,255,255,0.25)');
  }
  // Crossed logs with cut ends showing rings.
  ctx.save();
  ctx.translate(fire.x, fire.y);
  ctx.rotate(0.5);
  ctx.fillStyle = '#4e342e';
  ctx.fillRect(-14, -3.5, 28, 7);
  ctx.fillStyle = '#6d4c41';
  ctx.fillRect(-14, -3.5, 28, 3);
  ctx.rotate(-1);
  ctx.fillStyle = '#4e342e';
  ctx.fillRect(-14, -3.5, 28, 7);
  ctx.fillStyle = '#6d4c41';
  ctx.fillRect(-14, -3.5, 28, 3);
  ctx.restore();
  circle(ctx, fire.x + 13, fire.y - 5, 3.4, '#a1887f');
  circle(ctx, fire.x + 13, fire.y - 5, 1.6, '#6d4c41');
  // Flame: three layered teardrops, orange to white-hot core.
  const h = 30 + flick;
  const flame = (w, hh, c1, c2) => {
    const gg = ctx.createLinearGradient(fire.x, fire.y, fire.x, fire.y - hh);
    gg.addColorStop(0, c1);
    gg.addColorStop(1, c2);
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.moveTo(fire.x - w, fire.y);
    ctx.quadraticCurveTo(fire.x - w - 3, fire.y - hh * 0.6, fire.x + flick * 0.4, fire.y - hh);
    ctx.quadraticCurveTo(fire.x + w + 3, fire.y - hh * 0.6, fire.x + w, fire.y);
    ctx.closePath();
    ctx.fill();
  };
  flame(11, h, '#ff6d00', '#ff9800');
  flame(7.5, h * 0.72, '#ffb300', '#ffca28');
  flame(4, h * 0.45, '#fffde7', '#ffeb3b');
  // Rising embers.
  for (let i = 0; i < 5; i += 1) {
    const p = ((fire.flame * 0.7 + i * 0.23) % 1);
    const ex = fire.x + Math.sin(i * 9.3 + fire.flame * 2) * 8 * p;
    const ey = fire.y - 8 - p * 46;
    ctx.globalAlpha = (1 - p) * 0.9;
    circle(ctx, ex, ey, 1.8, i % 2 ? '#ffca28' : '#ff7043');
  }
  ctx.globalAlpha = 1;
}

function drawWall(ctx, wall) {
  groundShadow(ctx, wall.x, wall.y + 4, 26, 6, 0.34);
  // Three horizontal logs with end rings, lashed together.
  for (let i = 0; i < 3; i += 1) {
    const y = wall.y - 26 + i * 10;
    const gg = ctx.createLinearGradient(wall.x - 22, y, wall.x + 22, y);
    gg.addColorStop(0, '#6d4c41');
    gg.addColorStop(0.5, '#8d6e63');
    gg.addColorStop(1, '#5d4037');
    ctx.fillStyle = gg;
    panel(ctx, wall.x - 22, y, 44, 8, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,14,8,0.6)';
    ctx.lineWidth = 1.5;
    panel(ctx, wall.x - 22, y, 44, 8, 4);
    ctx.stroke();
    ctx.fillStyle = '#a1887f';
    ctx.beginPath();
    ctx.arc(wall.x - 21, y + 4, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6d4c41';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(wall.x - 21, y + 4, 1.8, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Rope lashings.
  ctx.fillStyle = '#4e342e';
  ctx.fillRect(wall.x - 14, wall.y - 27, 4, 30);
  ctx.fillRect(wall.x + 10, wall.y - 27, 4, 30);
  // Lit top edge.
  ctx.fillStyle = 'rgba(255,235,190,0.35)';
  ctx.fillRect(wall.x - 22, wall.y - 26, 44, 2);
}

/** A spike trap: three sharpened stakes on a low wooden frame. */
function drawTrap(ctx, trap) {
  groundShadow(ctx, trap.x, trap.y + 3, 18, 4, 0.34);
  ctx.fillStyle = '#6d4c41';
  ctx.fillRect(trap.x - 16, trap.y - 2, 32, 4);
  for (const dx of [-11, 0, 11]) {
    const sg = ctx.createLinearGradient(trap.x + dx, trap.y - 12, trap.x + dx, trap.y);
    sg.addColorStop(0, '#eceff1');
    sg.addColorStop(1, '#90a4ae');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(trap.x + dx, trap.y - 13);
    ctx.lineTo(trap.x + dx + 4, trap.y);
    ctx.lineTo(trap.x + dx - 4, trap.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,30,36,0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

/** A storage chest: a wooden box with a gold-trimmed lid. Solid, opened
 * with F when the player stands close. The open lid + warm glow show it
 * is the one currently open. */
function drawChest(ctx, chest, state, index) {
  const open = state.chestOpen === index;
  groundShadow(ctx, chest.x, chest.y + 6, 24, 6, 0.36);
  const x = chest.x - 22;
  const y = chest.y - 14;
  // v4.9 golden chest: warm light always spills from the slightly ajar
  // lid — soft when closed, bright when open. Never neon, never a blob.
  const glowA = open ? 0.35 : 0.16;
  const g = ctx.createRadialGradient(chest.x, chest.y - 8, 4, chest.x, chest.y - 8, 52);
  g.addColorStop(0, `rgba(255,190,60,${glowA})`);
  g.addColorStop(1, 'rgba(255,190,60,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(chest.x, chest.y - 8, 52, 0, Math.PI * 2);
  ctx.fill();
  // Body: warm wood planks with a dark edge.
  const bg = ctx.createLinearGradient(x, y, x, y + 30);
  bg.addColorStop(0, '#8d6e63');
  bg.addColorStop(0.5, '#7a5230');
  bg.addColorStop(1, '#5d3d22');
  ctx.fillStyle = bg;
  panel(ctx, x, y, 44, 30, 5);
  ctx.fill();
  ctx.strokeStyle = '#4a2f18';
  ctx.lineWidth = 2;
  panel(ctx, x, y, 44, 30, 5);
  ctx.stroke();
  // Plank seams.
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 15, y + 2);
  ctx.lineTo(x + 15, y + 28);
  ctx.moveTo(x + 29, y + 2);
  ctx.lineTo(x + 29, y + 28);
  ctx.stroke();
  // Light spilling from the ajar lid: a thin gold wedge under the lid.
  ctx.fillStyle = 'rgba(255,205,90,0.55)';
  ctx.beginPath();
  ctx.moveTo(chest.x - 18, y + 2);
  ctx.lineTo(chest.x + 18, y + 2);
  ctx.lineTo(chest.x + 14, y + 8);
  ctx.lineTo(chest.x - 14, y + 8);
  ctx.closePath();
  ctx.fill();
  // Lid: gold-trimmed, always slightly ajar (light spills out), tilted
  // further open when this chest is open.
  ctx.save();
  ctx.translate(chest.x, y + 2);
  ctx.rotate(open ? -0.5 : -0.16);
  ctx.fillStyle = '#a67c44';
  panel(ctx, -22, -10, 44, 12, 5);
  ctx.fill();
  ctx.strokeStyle = '#4a2f18';
  ctx.lineWidth = 2;
  panel(ctx, -22, -10, 44, 12, 5);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,214,122,0.95)';
  ctx.fillRect(-22, -2, 44, 3);
  ctx.restore();
  // Gold corner studs on the body.
  ctx.fillStyle = '#ffd54f';
  for (const [sx, sy] of [[x + 4, y + 5], [x + 40, y + 5], [x + 4, y + 25], [x + 40, y + 25]]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  // Gold clasp.
  ctx.fillStyle = '#ffd54f';
  ctx.fillRect(chest.x - 3, chest.y + 2, 6, 7);
  ctx.strokeStyle = 'rgba(74,47,24,0.8)';
  ctx.lineWidth = 1;
  ctx.strokeRect(chest.x - 3, chest.y + 2, 6, 7);
  // Rising gold sparkles, deterministic on world time so staged shots
  // stay stable: three motes drifting up off the lid, fading as they rise.
  for (let i = 0; i < 3; i += 1) {
    const h = hash(index * 7 + i * 13 + 3);
    const ph = (state.time * 0.45 + h) % 1;
    const sx = chest.x + Math.sin(h * 20 + state.time * 0.8) * 9;
    const sy = chest.y - 12 - ph * 26;
    ctx.globalAlpha = (1 - ph) * 0.85;
    circle(ctx, sx, sy, 1.6 + h, '#ffd54f');
  }
  ctx.globalAlpha = 1;
}

/** "F — Open Chest" prompt above a nearby closed chest. Drawn last in the
 * world layer (after the actors and the night fog) so the player sprite
 * and the dark never cover it. */
function drawChestPrompt(ctx, chest, state) {
  const near = Math.hypot(state.player.x - chest.x, state.player.y - chest.y) < 80;
  if (!near) return;
  const label = 'F — Open Chest';
  ctx.font = 'bold 12px ' + FONT;
  const w = ctx.measureText(label).width + 18;
  ctx.fillStyle = 'rgba(10,14,8,0.65)';
  panel(ctx, chest.x - w / 2, chest.y - 52, w, 22, 11);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,122,0.5)';
  ctx.lineWidth = 1;
  panel(ctx, chest.x - w / 2, chest.y - 52, w, 22, 11);
  ctx.stroke();
  ctx.fillStyle = '#ffd67a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, chest.x, chest.y - 41);
  ctx.textBaseline = 'alphabetic';
}

/** One inventory item, drawn in code (no emoji): a small readable glyph. */
function drawItemIcon(ctx, id, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = 'round';
  if (id === 'wood') {
    ctx.fillStyle = '#8d6e63';
    panel(ctx, -13, -6, 26, 12, 6);
    ctx.fill();
    ctx.strokeStyle = '#5d4037';
    ctx.lineWidth = 1.5;
    panel(ctx, -13, -6, 26, 12, 6);
    ctx.stroke();
    ctx.fillStyle = '#d7ccc8';
    ctx.beginPath();
    ctx.arc(12, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(12, 0, 2.5, 0, Math.PI * 2);
    ctx.stroke();
  } else if (id === 'stone') {
    ctx.fillStyle = '#9aa7b1';
    ctx.beginPath();
    ctx.moveTo(-11, 6);
    ctx.lineTo(-7, -9);
    ctx.lineTo(5, -11);
    ctx.lineTo(12, 4);
    ctx.lineTo(4, 9);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#5d6b76';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.ellipse(-2, -6, 5, 2.5, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (id === 'berries') {
    for (const [dx, dy] of [[-7, 3], [6, -4], [7, 6]]) {
      const g = ctx.createRadialGradient(dx - 1, dy - 1, 0.5, dx, dy, 5);
      g.addColorStop(0, '#ff8a80');
      g.addColorStop(0.5, '#e53935');
      g.addColorStop(1, '#8e0000');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(dx, dy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      circle(ctx, dx - 1.2, dy - 1.2, 1.2, 'rgba(255,255,255,0.85)');
    }
    ctx.fillStyle = '#43a047';
    ctx.beginPath();
    ctx.ellipse(0, -9, 6, 2.5, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (id === 'fiber') {
    ctx.strokeStyle = '#d9c25a';
    ctx.lineWidth = 2.5;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * 6, 10);
      ctx.quadraticCurveTo(i * 6 + 1, -2, i * 7, -10);
      ctx.stroke();
      ctx.fillStyle = '#f2e394';
      ctx.beginPath();
      ctx.ellipse(i * 7, -11, 2.4, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (id === 'torch') {
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-4, 10);
    ctx.lineTo(3, -2);
    ctx.stroke();
    ctx.fillStyle = '#ff9800';
    ctx.beginPath();
    ctx.moveTo(3, -2);
    ctx.quadraticCurveTo(-1, -12, 5, -16);
    ctx.quadraticCurveTo(10, -10, 8, -2);
    ctx.closePath();
    ctx.fill();
    circle(ctx, 4.5, -7, 2, '#ffeb3b');
  } else if (id === 'meal') {
    ctx.fillStyle = '#8d6e63';
    ctx.beginPath();
    ctx.arc(0, -1, 11, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff7043';
    ctx.beginPath();
    ctx.arc(0, -1, 8.5, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-4, -12);
    ctx.quadraticCurveTo(-6, -15, -4, -18);
    ctx.moveTo(3, -12);
    ctx.quadraticCurveTo(5, -15, 3, -18);
    ctx.stroke();
  } else if (id === 'sword') {
    ctx.save();
    ctx.rotate(-0.7);
    ctx.fillStyle = '#8d6e63';
    ctx.fillRect(-2, 2, 4, 8);
    ctx.fillStyle = '#ffb300';
    ctx.fillRect(-7, 0, 14, 3);
    const g = ctx.createLinearGradient(0, 0, 0, -20);
    g.addColorStop(0, '#eceff1');
    g.addColorStop(1, '#90a4ae');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-2.5, 0);
    ctx.lineTo(0, -20);
    ctx.lineTo(2.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (id === 'spear') {
    ctx.save();
    ctx.rotate(-0.7);
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 12);
    ctx.lineTo(0, -8);
    ctx.stroke();
    ctx.fillStyle = '#b0bec5';
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(-4, -7);
    ctx.lineTo(4, -7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (id === 'bow') {
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-2, 0, 13, -1.1, 1.1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,248,231,0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-2 + Math.cos(-1.1) * 13, Math.sin(-1.1) * 13);
    ctx.lineTo(6, 0);
    ctx.lineTo(-2 + Math.cos(1.1) * 13, Math.sin(1.1) * 13);
    ctx.stroke();
  } else if (id === 'golden_apple') {
    // A golden apple: warm gold gradient, shine, stem + leaf.
    const g = ctx.createRadialGradient(-3, -4, 1, 0, 0, 13);
    g.addColorStop(0, '#fff176');
    g.addColorStop(0.45, '#ffb300');
    g.addColorStop(1, '#ff8f00');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 1, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,60,0,0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    ctx.ellipse(-4, -4, 3.5, 2, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6d4c41';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.quadraticCurveTo(1, -13, 3, -14);
    ctx.stroke();
    ctx.fillStyle = '#43a047';
    ctx.beginPath();
    ctx.ellipse(6, -11, 4.5, 2.2, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Tiny golden apple for the HUD chip: gold orb + leaf, no emoji. */
function drawMiniApple(ctx, cx, cy) {
  const g = ctx.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, 7);
  g.addColorStop(0, '#fff176');
  g.addColorStop(0.5, '#ffb300');
  g.addColorStop(1, '#ff8f00');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,60,0,0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#43a047';
  ctx.beginPath();
  ctx.ellipse(cx + 4, cy - 6, 3, 1.6, -0.5, 0, Math.PI * 2);
  ctx.fill();
}

/** Inventory panel geometry: two 4x4 grids (pack left, chest right) on one
 * dark glass panel. Shared by the painter and the click hit-test so the
 * cells always line up. */
const INV_ITEMS = ['wood', 'stone', 'berries', 'fiber', 'torch', 'meal', 'sword', 'spear', 'bow', 'golden_apple'];
const INV_LABELS = {
  wood: 'Wood', stone: 'Stone', berries: 'Berries', fiber: 'Fiber', torch: 'Torch',
  meal: 'Meal', sword: 'Sword', spear: 'Spear', bow: 'Bow', golden_apple: 'Golden Apple',
};
const CHEST_ITEMS = ['wood', 'stone', 'berries', 'fiber', 'torch', 'meal', 'golden_apple'];
const INV_CELL = 60;
const INV_GAP = 8;

export function inventoryLayout(state) {
  const x = 320;
  const y = 180;
  const w = 640;
  const h = 360;
  const gridW = 4 * INV_CELL + 3 * INV_GAP;
  const gx0 = x + 28;
  const gx1 = x + w - 28 - gridW;
  const gy = y + 64;
  const cells = (gx, ids) => ids.map((id, i) => ({
    id,
    x: gx + (i % 4) * (INV_CELL + INV_GAP),
    y: gy + Math.floor(i / 4) * (INV_CELL + INV_GAP),
    w: INV_CELL,
    h: INV_CELL,
  }));
  const backpack = cells(gx0, [...INV_ITEMS, null, null, null, null, null, null]);
  const chest = state.chestOpen >= 0
    ? cells(gx1, [...CHEST_ITEMS, null, null, null, null, null, null, null, null, null])
    : [];
  return { x, y, w, h, gx0, gx1, gy, backpack, chest };
}

/** Which inventory cell (if any) sits under a logical mouse point. */
export function inventoryCellAt(state, mx, my) {
  if (!state.inventoryOpen) return null;
  const L = inventoryLayout(state);
  for (const c of L.backpack) {
    if (c.id && mx >= c.x && mx <= c.x + c.w && my >= c.y && my <= c.y + c.h) {
      return { zone: 'backpack', item: c.id };
    }
  }
  for (const c of L.chest) {
    if (c.id && mx >= c.x && mx <= c.x + c.w && my >= c.y && my <= c.y + c.h) {
      return { zone: 'chest', item: c.id };
    }
  }
  return null;
}

function drawInvGrid(ctx, cells, counts) {
  for (const c of cells) {
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    panel(ctx, c.x, c.y, c.w, c.h, 6);
    ctx.fill();
    ctx.strokeStyle = c.id ? 'rgba(255,214,122,0.35)' : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    panel(ctx, c.x, c.y, c.w, c.h, 6);
    ctx.stroke();
    if (!c.id) continue;
    drawItemIcon(ctx, c.id, c.x + c.w / 2, c.y + c.h / 2 - 6);
    ctx.textAlign = 'center';
    ctx.font = INV_LABELS[c.id].length > 8 ? 'bold 8px ' + FONT : 'bold 9px ' + FONT;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(INV_LABELS[c.id], c.x + c.w / 2, c.y + c.h - 6);
    const n = counts[c.id] || 0;
    if (n > 0) {
      ctx.textAlign = 'right';
      ctx.font = 'bold 13px ' + FONT;
      ctx.fillStyle = '#ffd67a';
      ctx.fillText(String(n), c.x + c.w - 6, c.y + 16);
    }
  }
}

/** The backpack panel (I): the 4x4 pack grid, and the open chest's grid
 * beside it. Click a pack item to store it, a chest item to take it back. */
function drawInventoryPanel(ctx, state) {
  ctx.fillStyle = 'rgba(5,8,5,0.55)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  const L = inventoryLayout(state);
  glassPanel(ctx, L.x, L.y, L.w, L.h, 14);
  ctx.textAlign = 'left';
  ctx.save();
  ctx.shadowColor = 'rgba(255,180,0,0.7)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 22px ' + FONT;
  ctx.fillText('Backpack', L.x + 28, L.y + 38);
  ctx.restore();
  hairlineH(ctx, L.x + 28, L.x + L.w - 28, L.y + 50);
  drawInvGrid(ctx, L.backpack, state.inv);
  if (state.chestOpen >= 0) {
    const chest = state.chests[state.chestOpen];
    ctx.textAlign = 'left';
    ctx.save();
    ctx.shadowColor = 'rgba(255,180,0,0.7)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = GOLD;
    ctx.font = 'bold 22px ' + FONT;
    ctx.fillText('Storage Chest', L.gx1, L.y + 38);
    ctx.restore();
    drawInvGrid(ctx, L.chest, chest ? chest.items : {});
    ctx.textAlign = 'center';
    ctx.font = '12px ' + FONT;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('Click a pack item to store it  •  Click a chest item to take it back  •  I to close', FIELD.width / 2, L.y + L.h - 16);
  } else {
    ctx.textAlign = 'left';
    ctx.font = 'bold 16px ' + FONT;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('Storage Chest', L.gx1, L.y + 38);
    ctx.font = '13px ' + FONT;
    ctx.fillStyle = 'rgba(215,201,168,0.85)';
    ctx.fillText('No chest open.', L.gx1, L.y + 84);
    ctx.fillText('Craft a Storage Chest (B),', L.gx1, L.y + 108);
    ctx.fillText('place it, stand close', L.gx1, L.y + 128);
    ctx.fillText('and press F to open it.', L.gx1, L.y + 148);
    ctx.textAlign = 'center';
    ctx.font = '12px ' + FONT;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('Click the Golden Apple to eat it (+50 HP)  •  I to close', FIELD.width / 2, L.y + L.h - 16);
  }
}

/** v4.9 boss moment: a warm orange vignette that flares when THE ALPHA
 * spawns and fades within a second. World layer only — never the HUD. */
function drawBossMoment(ctx, state) {
  const a = Math.max(0, Math.min(1, (state.bossMoment || 0) / 0.9));
  if (a <= 0) return;
  const g = ctx.createRadialGradient(640, 360, 260, 640, 360, 720);
  g.addColorStop(0, 'rgba(255,90,20,0)');
  g.addColorStop(1, `rgba(255,90,20,${0.30 * a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
}

/** The boss's nameplate: "PACK LEADER" in gold over a wide HP bar, drawn in
 * screen space so it stays readable whatever the sprite scale is. v4.5:
 * bigger text with a red-hot glow, so THE ALPHA reads as the threat. */
function drawBossLabel(ctx, wolf) {
  const w = 140;
  const x = wolf.x - w / 2;
  const y = wolf.y - 128;
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px ' + FONT;
  ctx.save();
  ctx.shadowColor = 'rgba(255,40,20,0.9)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#ffd54f';
  ctx.fillText('PACK LEADER', wolf.x, y + 12);
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  panel(ctx, x, y + 16, w, 9, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,213,79,0.8)';
  ctx.lineWidth = 1;
  panel(ctx, x, y + 16, w, 9, 4);
  ctx.stroke();
  const frac = Math.max(0, wolf.hp / wolf.maxHp);
  ctx.fillStyle = frac > 0.5 ? '#ff7043' : '#e53935';
  if (frac > 0.01) {
    panel(ctx, x + 1, y + 17, (w - 2) * frac, 7, 3);
    ctx.fill();
  }
}

function drawWolf(ctx, wolf, time, playerX) {
  const bob = Math.sin(wolf.phase) * 2;
  const flash = wolf.flash > 0;
  // Wolves hunt the player: face them.
  const dir = playerX !== undefined && playerX < wolf.x ? -1 : 1;
  const isBear = wolf.kind === 'bear';
  const isBoss = wolf.kind === 'boss';
  const sizeScale = isBoss ? 2.1 : isBear ? 1.7 : wolf.type === 'leader' ? 1.25 : wolf.type === 'scout' ? 0.9 : 1;
  const typeColor = isBoss ? '#ff3d00' : isBear ? '#ff8a65' : wolf.type === 'scout' ? '#4dd0e1' : wolf.type === 'leader' ? '#ffd54f' : '#ff5252';
  ctx.save();
  ctx.translate(wolf.x, wolf.y + bob * 0.4);
  ctx.scale(sizeScale, sizeScale);
  // Role marker dot + HP bar, so the state machine reads at a glance.
  ctx.fillStyle = typeColor;
  ctx.beginPath();
  ctx.arc(0, -46, 3.5, 0, Math.PI * 2);
  ctx.fill();
  if (wolf.hp < wolf.maxHp) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(-18, -58, 36, 5);
    ctx.fillStyle = wolf.hp / wolf.maxHp > 0.5 ? '#7cb342' : '#ef5350';
    ctx.fillRect(-18, -58, 36 * (wolf.hp / wolf.maxHp), 5);
  }
  // Bears are drawn in code (brown, big) even when the wolf sprite loads.
  const wolfSprite = isBear ? null : spriteReady('wolf');
  if (wolfSprite) {
    // v4.6: NO red aura blob (v4.5's flat red smear read as a stain).
    // The boss reads through its glowing red eye + nameplate only.
    groundShadow(ctx, 0, 12 - bob * 0.4, 22, 6, 0.34);
    ctx.save();
    ctx.scale(-dir, 1); // sprite faces left; flip when hunting right
    drawSpriteOutlined(ctx, wolfSprite, 'wolf', 0, 10, 42);
    ctx.restore();
    // v4.5: the boss's eye burns red — the sprite's head sits ~29px to the
    // side it faces, ~17px above its feet (sprite faces left, eye on the
    // left of the unflipped image).
    if (isBoss) {
      const ex = 29 * dir;
      const ey = -17;
      const eg = ctx.createRadialGradient(ex, ey, 0.5, ex, ey, 9);
      eg.addColorStop(0, 'rgba(255,60,40,0.95)');
      eg.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = eg;
      ctx.beginPath();
      ctx.arc(ex, ey, 9, 0, Math.PI * 2);
      ctx.fill();
      circle(ctx, ex, ey, 3, '#ff3d00');
      circle(ctx, ex + 1, ey - 1, 1.1, '#ffffff');
    }
    if (flash) {
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(0, -4, 22, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    if (isBoss) drawBossLabel(ctx, wolf);
    return;
  }
  ctx.scale(dir, 1);
  // v4.6: no red aura blob here either (see sprite path above).
  groundShadow(ctx, 0, 12 - bob * 0.4, 22, 6, 0.34);
  const body = flash ? '#eceff1' : isBoss ? '#3d2b2b' : isBear ? '#6d4c41' : wolf.type === 'leader' ? '#455a64' : '#5d6b7a';
  const dark = flash ? '#eceff1' : isBoss ? '#241414' : isBear ? '#4e342e' : wolf.type === 'leader' ? '#263238' : '#37474f';
  // Bushy tail.
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.moveTo(-14, -8);
  ctx.lineTo(-32, -18 + bob);
  ctx.lineTo(-30, -4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-14, -8);
  ctx.lineTo(-29, -15 + bob);
  ctx.lineTo(-27, -5);
  ctx.closePath();
  ctx.fill();
  // Body: gradient from slate back to dark belly.
  const bg = ctx.createLinearGradient(0, -20, 0, 2);
  bg.addColorStop(0, flash ? '#eceff1' : '#7d8b96');
  bg.addColorStop(0.6, body);
  bg.addColorStop(1, dark);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(0, -8, 21, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(14,24,14,0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Rim light along the back.
  ctx.strokeStyle = 'rgba(200,220,255,0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, -8, 21, 11, 0, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  // Legs, mid-stride, with paws.
  const stride = Math.sin(wolf.phase) * 5;
  ctx.strokeStyle = dark;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-12, -2); ctx.lineTo(-12 + stride, 10);
  ctx.moveTo(10, -2); ctx.lineTo(10 - stride, 10);
  ctx.moveTo(-4, -2); ctx.lineTo(-4 - stride, 10);
  ctx.moveTo(14, -2); ctx.lineTo(14 + stride * 0.6, 10);
  ctx.stroke();
  // Ears with pink inner.
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.moveTo(11, -17); ctx.lineTo(15, -30); ctx.lineTo(20, -18); ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(20, -17); ctx.lineTo(24, -30); ctx.lineTo(28, -18); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#8d6e63';
  ctx.beginPath();
  ctx.moveTo(14, -19); ctx.lineTo(16, -26); ctx.lineTo(18.5, -19); ctx.closePath();
  ctx.fill();
  // Head + snout + nose.
  circle(ctx, 21, -12, 10, body);
  ctx.strokeStyle = 'rgba(14,24,14,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(21, -12, 10, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.moveTo(26, -16);
  ctx.lineTo(36, -11);
  ctx.lineTo(26, -7);
  ctx.closePath();
  ctx.fill();
  circle(ctx, 35, -11, 2.6, '#1a1a1a');
  // Glowing eyes with halo.
  for (const ex of [19, 26]) {
    const eg = ctx.createRadialGradient(ex, -16, 0.5, ex, -16, 7);
    eg.addColorStop(0, 'rgba(255,82,82,0.85)');
    eg.addColorStop(1, 'rgba(255,82,82,0)');
    ctx.fillStyle = eg;
    ctx.beginPath();
    ctx.arc(ex, -16, 7, 0, Math.PI * 2);
    ctx.fill();
    circle(ctx, ex, -16, 2.4, '#ff5252');
    circle(ctx, ex + 0.8, -16.8, 0.9, '#ffffff');
  }
  ctx.restore();
  if (isBoss) drawBossLabel(ctx, wolf);
}

/** The equipped weapon in the player's hand: axe, wooden sword or stone
 * spear. Drawn for both the sprite and the code-drawn body. */
function drawWeapon(ctx, player, y) {
  const weapon = WEAPONS[player.weapon] || WEAPONS.axe;
  const x = player.x;
  const armAngle = player.swingActive
    ? player.swingAngle - 1.6 + (1 - player.swingTimer / weapon.cooldown) * 2.4
    : -0.7;
  const hx = x + player.facing * 12;
  const hy = y - 4;
  const tipX = hx + Math.cos(armAngle) * (weapon === WEAPONS.spear ? 46 : weapon === WEAPONS.sword ? 34 : 18);
  const tipY = hy + Math.sin(armAngle) * (weapon === WEAPONS.spear ? 46 : weapon === WEAPONS.sword ? 34 : 18);
  if (player.weapon === 'bow') {
    // Bow: a curved arc with a taut string, held out toward the aim. The
    // string pulls back while the shot is loosed.
    const bx = hx + Math.cos(armAngle) * 10;
    const by = hy + Math.sin(armAngle) * 10;
    const pull = player.swingActive ? 14 : 6;
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(bx, by, 20, armAngle - 1.2, armAngle + 1.2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,248,231,0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(bx + Math.cos(armAngle - 1.2) * 20, by + Math.sin(armAngle - 1.2) * 20);
    ctx.lineTo(bx + Math.cos(armAngle) * pull, by + Math.sin(armAngle) * pull);
    ctx.lineTo(bx + Math.cos(armAngle + 1.2) * 20, by + Math.sin(armAngle + 1.2) * 20);
    ctx.stroke();
  } else if (player.weapon === 'sword') {
    // Wooden sword: brown grip, gold guard, pale steel blade.
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + Math.cos(armAngle) * 12, hy + Math.sin(armAngle) * 12);
    ctx.stroke();
    const gx = hx + Math.cos(armAngle) * 12;
    const gy = hy + Math.sin(armAngle) * 12;
    ctx.strokeStyle = '#ffb300';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(gx - Math.sin(armAngle) * 7, gy + Math.cos(armAngle) * 7);
    ctx.lineTo(gx + Math.sin(armAngle) * 7, gy - Math.cos(armAngle) * 7);
    ctx.stroke();
    const bg = ctx.createLinearGradient(gx, gy, tipX, tipY);
    bg.addColorStop(0, '#eceff1');
    bg.addColorStop(1, '#90a4ae');
    ctx.strokeStyle = bg;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.fillStyle = '#eceff1';
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - Math.cos(armAngle) * 6 - Math.sin(armAngle) * 3, tipY - Math.sin(armAngle) * 6 + Math.cos(armAngle) * 3);
    ctx.lineTo(tipX - Math.cos(armAngle) * 6 + Math.sin(armAngle) * 3, tipY - Math.sin(armAngle) * 6 - Math.cos(armAngle) * 3);
    ctx.closePath();
    ctx.fill();
    // Glint: a bright edge along the blade + a star sparkle at the tip
    // while the swing is in flight, so the weapon reads in motion.
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(armAngle) * 14, gy + Math.sin(armAngle) * 14);
    ctx.lineTo(gx + Math.cos(armAngle) * 26, gy + Math.sin(armAngle) * 26);
    ctx.stroke();
    if (player.swingActive) {
      const prog = 1 - player.swingTimer / weapon.cooldown;
      ctx.save();
      ctx.globalAlpha = 0.9 * (1 - prog);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      const r = 7 + prog * 4;
      ctx.beginPath();
      ctx.moveTo(tipX - r, tipY);
      ctx.lineTo(tipX + r, tipY);
      ctx.moveTo(tipX, tipY - r);
      ctx.lineTo(tipX, tipY + r);
      ctx.stroke();
      ctx.restore();
    }
  } else if (player.weapon === 'spear') {
    // Stone spear: long shaft, lashed stone tip.
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(hx - Math.cos(armAngle) * 10, hy - Math.sin(armAngle) * 10);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.fillStyle = '#b0bec5';
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - Math.cos(armAngle) * 12 - Math.sin(armAngle) * 5, tipY - Math.sin(armAngle) * 12 + Math.cos(armAngle) * 5);
    ctx.lineTo(tipX - Math.cos(armAngle) * 12 + Math.sin(armAngle) * 5, tipY - Math.sin(armAngle) * 12 - Math.cos(armAngle) * 5);
    ctx.closePath();
    ctx.fill();
  } else {
    // Axe: wooden handle + steel head.
    const axeX = hx + Math.cos(armAngle) * 18;
    const axeY = hy + Math.sin(armAngle) * 18;
    ctx.strokeStyle = '#8d6e63';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(axeX, axeY);
    ctx.stroke();
    const ag = ctx.createLinearGradient(axeX, axeY - 6, axeX + 10, axeY + 6);
    ag.addColorStop(0, '#eceff1');
    ag.addColorStop(1, '#78909c');
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.moveTo(axeX, axeY);
    ctx.lineTo(axeX + 11, axeY - 5);
    ctx.lineTo(axeX + 11, axeY + 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(axeX + 2, axeY - 3);
    ctx.lineTo(axeX + 9, axeY - 4);
    ctx.stroke();
  }
}

function drawPlayer(ctx, player, time, hasTorch) {
  const bob = player.moving ? Math.abs(Math.sin(player.walkPhase)) * 3 : Math.sin(time * 2) * 0.8;
  const flash = player.hurtFlash > 0 && Math.floor(time * 14) % 2 === 0;
  const x = player.x;
  const y = player.y - bob;
  ctx.save();
  if (flash) ctx.globalAlpha = 0.45;
  groundShadow(ctx, player.x, player.y + 12, 16, 5, 0.34);
  const playerSprite = spriteReady('player');
  if (playerSprite) {
    // Pixel-art sprite: mirror the axe side when facing left, lean into a swing.
    ctx.save();
    ctx.translate(x, y + 12);
    if (player.facing < 0) ctx.scale(-1, 1);
    if (player.swingActive) ctx.rotate((1 - player.swingTimer / (WEAPONS[player.weapon] || WEAPONS.axe).cooldown - 0.5) * 0.25);
    ctx.translate(-x, -(y + 12));
    drawSpriteOutlined(ctx, playerSprite, 'player', x, y + 12, 74);
    ctx.restore();
  } else {
  // Code-drawn body, scaled up ~18% so the hero reads at a glance.
  ctx.save();
  ctx.translate(x, y + 12);
  ctx.scale(1.18, 1.18);
  ctx.translate(-x, -(y + 12));
  const stride = player.moving ? Math.sin(player.walkPhase) * 6 : 0;
  // Boots.
  ctx.fillStyle = '#4e342e';
  panel(ctx, x - 8 + stride * 0.5, y + 8, 7, 5, 2);
  ctx.fill();
  panel(ctx, x + 1 - stride * 0.5, y + 8, 7, 5, 2);
  ctx.fill();
  // Legs.
  ctx.strokeStyle = PALETTE.playerPants;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 5, y + 2); ctx.lineTo(x - 5 + stride, y + 10);
  ctx.moveTo(x + 5, y + 2); ctx.lineTo(x + 5 - stride, y + 10);
  ctx.stroke();
  // Body: tunic with a soft vertical gradient + fold lines + belt.
  const tg = ctx.createLinearGradient(x, y - 12, x, y + 6);
  tg.addColorStop(0, '#66a878');
  tg.addColorStop(1, '#3c6b4a');
  ctx.fillStyle = tg;
  panel(ctx, x - 11, y - 12, 22, 18, 7);
  ctx.fill();
  ctx.strokeStyle = 'rgba(14,30,12,0.6)';
  ctx.lineWidth = 1.5;
  panel(ctx, x - 11, y - 12, 22, 18, 7);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - 4, y - 10);
  ctx.lineTo(x - 4, y + 4);
  ctx.moveTo(x + 4, y - 10);
  ctx.lineTo(x + 4, y + 4);
  ctx.stroke();
  ctx.fillStyle = '#3e2723';
  ctx.fillRect(x - 11, y + 2, 22, 3);
  ctx.fillStyle = GOLD;
  ctx.fillRect(x - 2, y + 1, 4, 5);
  // Head with a soft skin gradient.
  const hg = ctx.createRadialGradient(x - 3, y - 23, 2, x, y - 20, 11);
  hg.addColorStop(0, '#f7c98b');
  hg.addColorStop(1, '#e0a05c');
  circle(ctx, x, y - 20, 10, '#e0a05c');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.arc(x, y - 20, 10, 0, Math.PI * 2);
  ctx.fill();
  // Straw hat: wide brim + dome + band + weave lines.
  const hatg = ctx.createLinearGradient(x, y - 32, x, y - 22);
  hatg.addColorStop(0, '#f0cd6e');
  hatg.addColorStop(1, '#d9a93f');
  ctx.fillStyle = hatg;
  ctx.beginPath();
  ctx.ellipse(x, y - 26, 17, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,14,8,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - 27, 9, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,85,20,0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y - 27, 6.5, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.fillStyle = PALETTE.hatBand;
  ctx.fillRect(x - 9, y - 29, 18, 3);
  // Eyes + brows, looking where the player faces.
  ctx.fillStyle = '#212121';
  circle(ctx, x - 3.5 + player.facing * 1.5, y - 20, 1.5, '#212121');
  circle(ctx, x + 3.5 + player.facing * 1.5, y - 20, 1.5, '#212121');
  ctx.strokeStyle = '#6d4c41';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x - 5 + player.facing, y - 23.5);
  ctx.lineTo(x - 2 + player.facing, y - 23.5);
  ctx.moveTo(x + 2 + player.facing, y - 23.5);
  ctx.lineTo(x + 5 + player.facing, y - 23.5);
  ctx.stroke();
  ctx.restore();
  } // else: code-drawn body (fallback when the sprite has not loaded)
  drawWeapon(ctx, player, y);
  // Held torch: little flame + glow in the off hand (v4.5: warmer, bigger).
  if (hasTorch) {
    const tx = x - player.facing * 13;
    const ty = y - 8;
    glow(ctx, tx, ty - 4, 24, 'rgba(255,170,60,A)', 0.5);
    ctx.fillStyle = '#ff9800';
    ctx.beginPath();
    ctx.moveTo(tx - 3, ty);
    ctx.quadraticCurveTo(tx - 3.5, ty - 9, tx, ty - 12);
    ctx.quadraticCurveTo(tx + 3.5, ty - 9, tx + 3, ty);
    ctx.closePath();
    ctx.fill();
    circle(ctx, tx, ty - 4, 1.8, '#ffeb3b');
  }
  ctx.restore();
  // Swing arc swoosh, fading as the swing finishes (not for the bow).
  if (player.swingActive && player.weapon !== 'bow') {
    const weapon = WEAPONS[player.weapon] || WEAPONS.axe;
    const progress = 1 - player.swingTimer / weapon.cooldown;
    ctx.save();
    ctx.globalAlpha = 0.7 * (1 - progress);
    ctx.strokeStyle = '#fffde7';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y - 6, 44, player.swingAngle - 1.1 + progress * 1.4, player.swingAngle + 0.4 + progress * 1.4);
    ctx.stroke();
    ctx.restore();
  }
}

function drawNight(ctx, state, time) {
  // Smooth transition: nightAlpha eases 0 -> 1 over ~3 s at dusk, back at dawn.
  const alpha = state.nightAlpha || 0;
  if (alpha < 0.02) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  // Moon with a cold glow, below the HUD bar so it is never clipped.
  const mg = ctx.createRadialGradient(1140, 120, 8, 1140, 120, 95);
  mg.addColorStop(0, 'rgba(230,235,255,0.35)');
  mg.addColorStop(1, 'rgba(230,235,255,0)');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.arc(1140, 120, 95, 0, Math.PI * 2);
  ctx.fill();
  // Stars, twinkling.
  ctx.save();
  for (let i = 0; i < 90; i += 1) {
    const sx = (i * 173.3) % FIELD.width;
    const sy = (i * 97.7) % 320;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * 1.5 + i));
    ctx.globalAlpha = tw * 0.9;
    ctx.fillStyle = '#fffde7';
    const sz = i % 9 === 0 ? 3 : 2;
    ctx.fillRect(sx, sy, sz, sz);
  }
  ctx.restore();
  // Darkness with holes of light around fires, the player, and torches.
  ctx.save();
  ctx.fillStyle = 'rgba(8,12,38,0.60)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  ctx.globalCompositeOperation = 'destination-out';
  const hole = (x, y, r) => {
    const g = ctx.createRadialGradient(x, y, 8, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.85)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const fire of state.campfires) {
    if (fire.lit) hole(fire.x, fire.y - 10, CAMPFIRE_GLOW_RADIUS + Math.sin(fire.flame * 7) * 8);
  }
  // v4.5: the golden obelisk lights its own patch of night.
  for (const lm of state.landmarks || []) {
    if (lm.kind === 'monolith') hole(lm.x, lm.y - 55, 150);
  }
  hole(state.player.x, state.player.y - 10, state.inv.torch > 0 ? TORCH_LIGHT_RADIUS : PLAYER_LIGHT_RADIUS);
  ctx.restore();
  // Moon disc on top of the dark.
  const moon = ctx.createRadialGradient(1132, 112, 4, 1140, 120, 28);
  moon.addColorStop(0, '#ffffff');
  moon.addColorStop(0.7, '#f5f3ce');
  moon.addColorStop(1, '#d8d5a8');
  ctx.fillStyle = moon;
  ctx.beginPath();
  ctx.arc(1140, 120, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(180,175,140,0.5)';
  circle(ctx, 1132, 114, 4, 'rgba(180,175,140,0.5)');
  circle(ctx, 1148, 128, 3, 'rgba(180,175,140,0.5)');
  circle(ctx, 1144, 110, 2, 'rgba(180,175,140,0.5)');
  // Fireflies drifting in the dark.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 22; i += 1) {
    const fx = hash(i * 3.7 + 2) * FIELD.width + Math.sin(time * 0.5 + i * 1.7) * 24;
    const fy = 80 + hash(i * 9.1 + 5) * 480 + Math.cos(time * 0.4 + i) * 14;
    const a = 0.35 + 0.55 * Math.abs(Math.sin(time * 1.8 + i * 2.3));
    const fg = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, 7);
    fg.addColorStop(0, `rgba(190,255,130,${a})`);
    fg.addColorStop(1, 'rgba(190,255,130,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(fx, fy, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Warm tint over the lit ground.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const fire of state.campfires) {
    if (!fire.lit) continue;
    const g = ctx.createRadialGradient(fire.x, fire.y - 10, 10, fire.x, fire.y - 10, 200);
    g.addColorStop(0, 'rgba(255,150,40,0.30)');
    g.addColorStop(1, 'rgba(255,150,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fire.x, fire.y - 10, 200, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Re-draw the flames on top of the dark so the fire itself stays bright.
  for (const fire of state.campfires) {
    if (fire.lit) drawCampfire(ctx, fire);
  }
  ctx.restore();
}

/** v4.5 fog of war (visual only): the ground far from the player fades into
 * dusk, so the lit clearing around the hero reads as the safe zone. The
 * landmark glows are painted AFTER this pass, so the golden obelisk and the
 * glowing log still shine through the dark. */
function drawFog(ctx, state) {
  const px = state.player.x;
  const py = state.player.y - 10;
  // v4.6: day stays bright like v4.4 (max 0.05 — nearly invisible); night
  // keeps the thin v4.5 dusk (max 0.26). v4.5's flat 0.26 made daylight murky.
  const night = state.nightAlpha || 0;
  const maxA = 0.05 + night * 0.21;
  const g = ctx.createRadialGradient(px, py, 300, px, py, 720);
  g.addColorStop(0, 'rgba(6,10,26,0)');
  g.addColorStop(0.55, `rgba(6,10,26,${(maxA * 0.38).toFixed(3)})`);
  g.addColorStop(1, `rgba(6,10,26,${maxA.toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
}

/** v4.5 post-night glows: painted after the night overlay (and the fog), so
 * they stay bright in the dark. Pure function of state + time. */
function drawNightGlows(ctx, state, time) {
  const night = state.nightAlpha || 0;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const lm of state.landmarks || []) {
    if (lm.kind === 'monolith') {
      // Warm halo around the obelisk, small and soft (v4.6: was a giant glow).
      const ha = 0.10 + night * 0.18;
      const hg = ctx.createRadialGradient(lm.x, lm.y - 55, 8, lm.x, lm.y - 55, 100);
      hg.addColorStop(0, `rgba(255,190,60,${ha})`);
      hg.addColorStop(1, 'rgba(255,190,60,0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(lm.x, lm.y - 55, 100, 0, Math.PI * 2);
      ctx.fill();
      // Soft light shaft at night (v4.6): a tapered cone, wide at the base
      // and narrowing upward, layered so its edges fade — NOT the v4.5
      // solid yellow bar, which read as a UI glitch.
      if (night > 0.25) {
        for (const [wb, a] of [[52, 0.05], [34, 0.07], [18, 0.09]]) {
          const wt = wb * 0.25;
          const bg = ctx.createLinearGradient(0, lm.y - 110, 0, 0);
          bg.addColorStop(0, `rgba(255,205,90,${(a * night).toFixed(3)})`);
          bg.addColorStop(1, 'rgba(255,205,90,0)');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.moveTo(lm.x - wb / 2, lm.y - 110);
          ctx.lineTo(lm.x + wb / 2, lm.y - 110);
          ctx.lineTo(lm.x + wt / 2, 0);
          ctx.lineTo(lm.x - wt / 2, 0);
          ctx.closePath();
          ctx.fill();
        }
      }
      // Drifting gold sparkles around the obelisk, day and night.
      for (let i = 0; i < 7; i += 1) {
        const sx = lm.x + Math.sin(time * 0.6 + i * 2.1) * 34;
        const sy = lm.y - 20 - ((time * 14 + i * 37) % 115);
        const sa = 0.35 + 0.5 * Math.abs(Math.sin(time * 2 + i * 1.3));
        const sg = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, 6);
        sg.addColorStop(0, `rgba(255,225,130,${sa})`);
        sg.addColorStop(1, 'rgba(255,225,130,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sx, sy, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (lm.kind === 'giantlog') {
      // Fireflies orbiting the fallen trunk at night.
      if (night > 0.25) {
        for (let i = 0; i < 4; i += 1) {
          const fx = lm.x + Math.sin(time * 0.5 + i * 1.9) * 70;
          const fy = lm.y - 8 + Math.cos(time * 0.7 + i * 2.4) * 16;
          const fa = 0.3 + 0.5 * Math.abs(Math.sin(time * 1.6 + i * 2.2));
          const fg = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, 6);
          fg.addColorStop(0, `rgba(190,255,130,${fa})`);
          fg.addColorStop(1, 'rgba(190,255,130,0)');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(fx, fy, 6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  // Glow-mushroom halos at night.
  if (night > 0.2) {
    for (const d of state.groundDecor || []) {
      if (d.kind !== 'glowshroom') continue;
      const gg = ctx.createRadialGradient(d.x, d.y - 2, 0.5, d.x, d.y - 2, 12);
      gg.addColorStop(0, `rgba(90,230,210,${0.5 * night})`);
      gg.addColorStop(1, 'rgba(90,230,210,0)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(d.x, d.y - 2, 12, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawHUD(ctx, state, screen) {
  const info = phaseInfo(state);
  const topY = 10;
  const barCY = topY + 28; // vertical centre of the top bar
  // --- top glass bar, three zones split by hairlines: vitals | cycle | goal+pack ---
  glassPanel(ctx, 10, topY, 1260, 56, 12);
  // Zone A — vitals: hearts (100 HP = 5 hearts, 20 HP each) + HP number + hunger.
  const hp = state.hp ?? HP_MAX;
  for (let i = 0; i < HEARTS_MAX; i += 1) {
    const full = hp >= (i + 1) * HP_PER_HEART;
    const partial = !full && hp > i * HP_PER_HEART;
    if (partial) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      drawHeart(ctx, 40 + i * 28, barCY, 24, true);
      ctx.restore();
    } else {
      drawHeart(ctx, 40 + i * 28, barCY, 24, full);
    }
  }
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 12px ' + FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(hp)}`, 170, barCY);
  // Hunger: small-caps label above the bar, number at its right end.
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 9px ' + FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('HUNGER', 196, topY + 11);
  ctx.fillStyle = '#2a1c10';
  panel(ctx, 196, topY + 17, 180, 16, 8);
  ctx.fill();
  const hw = 180 * (state.hunger / HUNGER_MAX);
  if (hw > 2) {
    const hg = ctx.createLinearGradient(196, 0, 376, 0);
    hg.addColorStop(0, '#ffb300');
    hg.addColorStop(1, '#ff7043');
    ctx.fillStyle = hg;
    panel(ctx, 196, topY + 17, hw, 16, 8);
    ctx.fill();
    // Shine stripe on the fill.
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(200, topY + 20, Math.max(0, hw - 8), 3);
  }
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 13px ' + FONT;
  ctx.fillText(`${Math.round(state.hunger)}`, 384, barCY);
  // Status effects, tucked under the hunger bar: Cold at night far from fire,
  // Well-fed while hunger stays above 80%.
  if (state.cold || state.wellFed) {
    ctx.font = 'bold 9px ' + FONT;
    ctx.textAlign = 'left';
    if (state.cold) {
      ctx.fillStyle = '#90caf9';
      ctx.fillText('❄ COLD −1 HP/s — get to a fire!', 196, topY + 44);
    } else {
      ctx.fillStyle = '#a5d6a7';
      ctx.fillText('🍖 WELL-FED +1 HP/s', 196, topY + 44);
    }
  }
  hairlineV(ctx, 448, topY + 10, topY + 46);
  // Zone B — cycle: night pips | day dial | day + countdown.
  // Night pips: one small moon per night, filled gold for each night survived.
  const nightsDone = state.won ? NIGHTS_TO_WIN : state.day - 1;
  ctx.fillStyle = GOLD_DIM;
  ctx.font = 'bold 9px ' + FONT;
  ctx.textAlign = 'center';
  ctx.fillText('NIGHTS', 526, topY + 11);
  for (let i = 0; i < NIGHTS_TO_WIN; i += 1) {
    moonPip(ctx, 492 + i * 17, barCY + 2, 5.5, i < nightsDone);
  }
  // Day / night dial: dark face, gold ring, sun or moon, orbiting dot.
  const cx = 640;
  ctx.fillStyle = '#241a10';
  ctx.beginPath();
  ctx.arc(cx, barCY, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = GOLD_DIM;
  ctx.lineWidth = 2;
  ctx.stroke();
  if (state.isNight) {
    const mg = ctx.createRadialGradient(cx - 2, barCY - 2, 1, cx, barCY, 8);
    mg.addColorStop(0, '#ffffff');
    mg.addColorStop(1, '#d8d5a8');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.arc(cx, barCY, 7, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#ffeb3b';
    ctx.beginPath();
    ctx.arc(cx, barCY, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffeb3b';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 10, barCY + Math.sin(a) * 10);
      ctx.lineTo(cx + Math.cos(a) * 12.5, barCY + Math.sin(a) * 12.5);
      ctx.stroke();
    }
  }
  const frac = state.timeInPhase / info.total;
  const angle = -Math.PI / 2 + frac * Math.PI * 2;
  const dotX = cx + Math.cos(angle) * 11;
  const dotY = barCY + Math.sin(angle) * 11;
  circle(ctx, dotX, dotY, 4, state.isNight ? '#eceff1' : '#ff9800');
  const next = state.isNight ? `dawn in ${Math.ceil(info.left)}s` : `night in ${Math.ceil(info.left)}s`;
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 13px ' + FONT;
  ctx.fillText(`${state.isNight ? 'NIGHT' : 'DAY'} ${state.day}`, 664, barCY - 8);
  ctx.font = '11px ' + FONT;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText(next, 664, barCY + 9);
  hairlineV(ctx, 816, topY + 10, topY + 46);
  // Zone C — named objective (one line) + pack (stacked icon-over-count chips).
  const aliveWolves = state.wolves.filter((w) => w.hp > 0 && w.kind === 'wolf').length;
  const aliveBears = state.wolves.filter((w) => w.hp > 0 && w.kind === 'bear').length;
  const bossAlive = state.wolves.some((w) => w.hp > 0 && w.kind === 'boss');
  ctx.fillStyle = GOLD_DIM;
  ctx.font = 'bold 9px ' + FONT;
  ctx.textAlign = 'left';
  ctx.fillText('OBJECTIVE', 832, topY + 11);
  ctx.font = 'bold 12px ' + FONT;
  ctx.fillStyle = PALETTE.parchment;
  const objective = state.won
    ? 'You survived all 5 nights!'
    : state.isNight
      ? bossAlive
        ? 'Slay THE ALPHA — the Pack Leader!'
        : `Survive the night — ${aliveWolves} wolves${aliveBears > 0 ? ` + ${aliveBears} bear${aliveBears > 1 ? 's' : ''}` : ''} out`
      : `Gather by day — survive ${NIGHTS_TO_WIN} nights`;
  ctx.fillText(objective, 832, barCY + 4);
  const chips = [
    ['🪵', state.inv.wood],
    ['🪨', state.inv.stone],
    ['🫐', state.inv.berries],
    ['🌾', state.inv.fiber],
    ['🔥', state.inv.torch],
    ['🍲', state.inv.meal],
    ['golden_apple', state.inv.golden_apple || 0],
  ];
  let chipX = 1052;
  for (const [icon, count] of chips) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    panel(ctx, chipX, topY + 12, 28, 32, 6);
    ctx.fill();
    ctx.strokeStyle = icon === 'golden_apple' ? 'rgba(255,213,79,0.8)' : 'rgba(255,214,122,0.3)';
    ctx.lineWidth = 1;
    panel(ctx, chipX, topY + 12, 28, 32, 6);
    ctx.stroke();
    ctx.textAlign = 'center';
    if (icon === 'golden_apple') {
      drawMiniApple(ctx, chipX + 14, topY + 23);
    } else {
      ctx.font = '13px ' + FONT;
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(icon, chipX + 14, topY + 23);
    }
    ctx.font = 'bold 11px ' + FONT;
    ctx.fillStyle = icon === 'golden_apple' ? '#ffd54f' : PALETTE.text;
    ctx.fillText(String(count), chipX + 14, topY + 37);
    chipX += 31;
  }

  // --- day progress bar under the top bar: fills toward nightfall / dawn ---
  const progX = 10;
  const progW = 1260;
  const progY = topY + 60;
  const progH = 4;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  panel(ctx, progX, progY, progW, progH, 2);
  ctx.fill();
  const progFrac = info.total > 0 ? Math.min(1, state.timeInPhase / info.total) : 0;
  const urgent = !state.isNight && info.left <= 10;
  ctx.fillStyle = urgent ? '#ef5350' : state.isNight ? '#90caf9' : '#ffd54f';
  if (progFrac > 0.01) {
    panel(ctx, progX, progY, progW * progFrac, progH, 2);
    ctx.fill();
  }
  // Dusk countdown banner (replaces the message line while it is up).
  if (urgent) {
    const blink = 0.6 + 0.4 * Math.sin(state.time * 6);
    ctx.save();
    ctx.globalAlpha = blink;
    ctx.font = 'bold 14px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff8a80';
    ctx.fillText(`Night falls in ${Math.ceil(info.left)}s — get to your fire!`, FIELD.width / 2, progY + 22);
    ctx.restore();
  }

  // --- minimap, bottom left: pond, fires, walls, enemies, player ---
  const mapX = 10;
  const mapY = FIELD.height - 100;
  const mapW = 150;
  const mapH = 84;
  glassPanel(ctx, mapX, mapY, mapW, mapH, 8);
  const mx = (x) => mapX + (x / FIELD.width) * mapW;
  const my = (y) => mapY + (y / FIELD.height) * mapH;
  if (state.pond) {
    ctx.fillStyle = 'rgba(74,144,184,0.8)';
    ctx.beginPath();
    ctx.ellipse(mx(state.pond.x), my(state.pond.y), (state.pond.rx / FIELD.width) * mapW, (state.pond.ry / FIELD.height) * mapH, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (state.biomes) {
    ctx.fillStyle = 'rgba(150,148,140,0.8)';
    ctx.beginPath();
    ctx.ellipse(mx(state.biomes.rocky.x), my(state.biomes.rocky.y), (state.biomes.rocky.rx / FIELD.width) * mapW, (state.biomes.rocky.ry / FIELD.height) * mapH, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(190,200,90,0.7)';
    ctx.beginPath();
    ctx.ellipse(mx(state.biomes.berryField.x), my(state.biomes.berryField.y), (state.biomes.berryField.rx / FIELD.width) * mapW, (state.biomes.berryField.ry / FIELD.height) * mapH, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const wall of state.walls) {
    ctx.fillStyle = '#a1887f';
    ctx.fillRect(mx(wall.x) - 1, my(wall.y) - 1, 2, 2);
  }
  for (const lm of state.landmarks || []) {
    ctx.fillStyle = lm.kind === 'monolith' ? '#d9ab45' : '#8d6e63';
    ctx.fillRect(mx(lm.x) - 2, my(lm.y) - 2, 4, 4);
  }
  for (const fire of state.campfires) {
    if (!fire.lit) continue;
    ctx.fillStyle = '#ff9800';
    ctx.beginPath();
    ctx.arc(mx(fire.x), my(fire.y), 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Storage chests read as brown squares on the map.
  for (const chest of state.chests || []) {
    ctx.fillStyle = '#a1887f';
    ctx.fillRect(mx(chest.x) - 2, my(chest.y) - 2, 4, 4);
  }
  for (const w of state.wolves) {
    if (w.hp <= 0) continue;
    ctx.fillStyle = w.kind === 'boss' ? '#ff3d00' : w.kind === 'bear' ? '#ff7043' : '#ef5350';
    ctx.beginPath();
    ctx.arc(mx(w.x), my(w.y), w.kind === 'boss' ? 5 : w.kind === 'bear' ? 4 : 2.5, 0, Math.PI * 2);
    ctx.fill();
    if (w.kind === 'boss') {
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mx(w.x), my(w.y), 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(mx(state.player.x), my(state.player.y), 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(mx(state.player.x), my(state.player.y), 4.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = GOLD_DIM;
  ctx.font = 'bold 8px ' + FONT;
  ctx.textAlign = 'left';
  ctx.fillText('MAP', mapX + 6, mapY + 10);

  // --- hotbar, bottom centre ---
  const slotW = 56;
  const barW = slotW * 5 + 12;
  const barX = (FIELD.width - barW) / 2;
  const barY = FIELD.height - 66;
  glassPanel(ctx, barX, barY, barW, 56, 12);
  const counts = [null, state.inv.wood, state.inv.stone, state.inv.berries, state.inv.fiber];
  const weapon = WEAPONS[state.player.weapon] || WEAPONS.axe;
  const icons = [weapon.icon, '🪵', '🪨', '🫐', '🌾'];
  const labels = [weapon.name, 'Wood', 'Stone', 'Berry', 'Fiber'];
  for (let i = 0; i < 5; i += 1) {
    const sx = barX + 6 + i * slotW;
    const selected = state.selectedSlot === i;
    ctx.fillStyle = selected ? 'rgba(255,214,122,0.22)' : 'rgba(0,0,0,0.4)';
    panel(ctx, sx, barY + 6, 50, 44, 6);
    ctx.fill();
    if (selected) {
      ctx.save();
      ctx.shadowColor = 'rgba(255,200,80,0.8)';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      panel(ctx, sx, barY + 6, 50, 44, 6);
      ctx.stroke();
      ctx.restore();
    }
    ctx.textAlign = 'center';
    ctx.font = '18px ' + FONT;
    ctx.fillText(icons[i], sx + 25, barY + 23);
    ctx.font = 'bold 10px ' + FONT;
    ctx.fillStyle = PALETTE.parchment;
    ctx.fillText(labels[i], sx + 25, barY + 41);
    if (counts[i] !== null) {
      ctx.font = 'bold 11px ' + FONT;
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'right';
      ctx.fillText(String(counts[i]), sx + 46, barY + 15);
    }
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '9px ' + FONT;
    ctx.textAlign = 'left';
    ctx.fillText(String(i + 1), sx + 4, barY + 15);
  }

  // --- boss bar: THE ALPHA's health, bottom centre above the hotbar ---
  const boss = state.wolves.find((w) => w.kind === 'boss' && w.hp > 0);
  if (boss) {
    const bw = 420;
    const bx = (FIELD.width - bw) / 2;
    const by = FIELD.height - 98;
    ctx.textAlign = 'center';
    ctx.font = 'bold 12px ' + FONT;
    ctx.fillStyle = '#ffd54f';
    ctx.fillText('— PACK LEADER —', FIELD.width / 2, by + 10);
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    panel(ctx, bx, by + 16, bw, 12, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,213,79,0.8)';
    ctx.lineWidth = 1.5;
    panel(ctx, bx, by + 16, bw, 12, 6);
    ctx.stroke();
    const bfrac = Math.max(0, boss.hp / boss.maxHp);
    ctx.fillStyle = bfrac > 0.5 ? '#ff7043' : '#e53935';
    if (bfrac > 0.01) {
      panel(ctx, bx + 2, by + 18, (bw - 4) * bfrac, 8, 4);
      ctx.fill();
    }
    ctx.font = 'bold 10px ' + FONT;
    ctx.fillStyle = '#fff8e7';
    ctx.fillText(`${boss.hp} / ${boss.maxHp}`, FIELD.width / 2, by + 25);
  }

  // --- transient message line (hidden while the dusk countdown is up) ---
  const duskCountdown = !state.isNight && info.left <= 10;
  if (state.messageTimer > 0 && !duskCountdown) {
    ctx.font = 'bold 15px ' + FONT;
    ctx.textAlign = 'center';
    const w = ctx.measureText(state.message).width + 32;
    // v4.9: during the boss moment the banner glows gold for a second.
    if (state.bossMoment > 0) {
      ctx.save();
      ctx.shadowColor = 'rgba(255,170,40,0.9)';
      ctx.shadowBlur = 24;
      glassPanel(ctx, (FIELD.width - w) / 2, 82, w, 30, 8);
      ctx.restore();
    } else {
      glassPanel(ctx, (FIELD.width - w) / 2, 82, w, 30, 8);
    }
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(state.message, FIELD.width / 2, 97);
  }

  // --- controls hint, tucked into a quiet pill at the bottom right ---
  const hint = `${state.muted ? '🔇 ' : ''}WASD move  •  Click attack  •  Q weapon  •  E eat  •  B build  •  I bag  •  P pause`;
  ctx.font = '11px ' + FONT;
  ctx.textAlign = 'left';
  const hintW = ctx.measureText(hint).width + 24;
  const hintX = FIELD.width - 14 - hintW;
  const hintY = FIELD.height - 40;
  LAST_HINT_RECT = { x: hintX, y: hintY, w: hintW, h: 26 };
  ctx.fillStyle = 'rgba(10,14,8,0.45)';
  panel(ctx, hintX, hintY, hintW, 26, 13);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,122,0.25)';
  ctx.lineWidth = 1;
  panel(ctx, hintX, hintY, hintW, 26, 13);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,248,231,0.75)';
  ctx.fillText(hint, hintX + 12, hintY + 13);
}

function drawBuildMenu(ctx, state) {
  ctx.fillStyle = 'rgba(5,8,5,0.55)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  const { x, y, w, h } = buildMenuRect();
  glassPanel(ctx, x, y, w, h, 14);
  ctx.textAlign = 'center';
  ctx.save();
  ctx.shadowColor = 'rgba(255,180,0,0.7)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 26px ' + FONT;
  ctx.fillText('Build & Craft', FIELD.width / 2, y + 38);
  ctx.restore();
  ctx.font = '13px ' + FONT;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText(`Click a recipe or press 1-${RECIPES.length} to craft it  •  B to close`, FIELD.width / 2, y + 62);
  hairlineH(ctx, x + 24, x + w - 24, y + 72);
  RECIPES.forEach((recipe, i) => {
    const ry = buildMenuRowRect(y, i).y;
    const blocked = craftBlockedReason(state, recipe);
    const selected = state.buildSelected === i;
    ctx.fillStyle = selected ? 'rgba(255,214,122,0.16)' : 'rgba(255,255,255,0.05)';
    panel(ctx, x + 18, ry, w - 36, BUILD_ROW_H, 8);
    ctx.fill();
    ctx.strokeStyle = selected ? GOLD : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = selected ? 2 : 1;
    panel(ctx, x + 18, ry, w - 36, BUILD_ROW_H, 8);
    ctx.stroke();
    // Number badge: gold ring + numeral, so the row reads at a glance.
    ctx.beginPath();
    ctx.arc(x + 36, ry + 23, 10, 0, Math.PI * 2);
    ctx.strokeStyle = selected ? GOLD : 'rgba(255,214,122,0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = selected ? GOLD : GOLD_DIM;
    ctx.font = 'bold 12px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), x + 36, ry + 23);
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.text;
    ctx.font = 'bold 16px ' + FONT;
    ctx.fillText(recipe.name, x + 56, ry + 18);
    ctx.font = '12px ' + FONT;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(recipe.desc, x + 56, ry + 34);
    const cost = Object.entries(recipe.cost).map(([k, v]) => `${v} ${k}`).join(' + ');
    ctx.textAlign = 'right';
    ctx.font = 'bold 13px ' + FONT;
    ctx.fillStyle = blocked ? '#ef9a9a' : '#a5d6a7';
    ctx.fillText(blocked || cost, x + w - 34, ry + 18);
    ctx.font = '12px ' + FONT;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(blocked ? cost : 'ready', x + w - 34, ry + 34);
  });
}

function drawTitle(ctx, state, time) {
  // Dusk gradient so the forest shows through at the top, dark at the feet.
  const dg = ctx.createLinearGradient(0, 0, 0, FIELD.height);
  dg.addColorStop(0, 'rgba(8,16,8,0.18)');
  dg.addColorStop(0.6, 'rgba(8,16,8,0.45)');
  dg.addColorStop(1, 'rgba(6,12,6,0.78)');
  ctx.fillStyle = dg;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  // Rising embers.
  for (let i = 0; i < 26; i += 1) {
    const p = ((time * 0.12 + i * 0.37) % 1);
    const ex = hash(i * 7.3 + 1) * FIELD.width + Math.sin(time + i) * 12;
    const ey = FIELD.height - p * (FIELD.height + 60) + 30;
    ctx.globalAlpha = (1 - p) * 0.75;
    circle(ctx, ex, ey, 1.5 + hash(i) * 1.5, i % 3 === 0 ? '#ffca28' : '#ff7043');
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  // Big glowing gold title (v4.5: stronger glow + drifting gold sparkles).
  ctx.save();
  ctx.shadowColor = 'rgba(255,140,0,0.95)';
  ctx.shadowBlur = 48;
  const tg = ctx.createLinearGradient(0, 150, 0, 225);
  tg.addColorStop(0, '#fff3c4');
  tg.addColorStop(0.55, '#ffc233');
  tg.addColorStop(1, '#ff8f00');
  ctx.fillStyle = tg;
  ctx.font = 'bold 76px ' + FONT;
  ctx.fillText('EMBERWOOD', FIELD.width / 2, 215);
  ctx.restore();
  for (let i = 0; i < 12; i += 1) {
    const sx = FIELD.width / 2 + Math.sin(time * 0.7 + i * 2.4) * (180 + (i % 3) * 90);
    const sy = 130 + ((time * 22 + i * 53) % 130);
    const sa = 0.3 + 0.55 * Math.abs(Math.sin(time * 2.2 + i * 1.7));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sg = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, 6);
    sg.addColorStop(0, `rgba(255,220,120,${sa})`);
    sg.addColorStop(1, 'rgba(255,220,120,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#fff8e7';
  ctx.font = 'bold 26px ' + FONT;
  ctx.fillText('Survive 5 Nights', FIELD.width / 2, 256);
  hairlineH(ctx, FIELD.width / 2 - 70, FIELD.width / 2 + 70, 278);
  ctx.font = '16px ' + FONT;
  ctx.fillStyle = 'rgba(215,201,168,0.95)';
  ctx.fillText('Gather wood, stone, berries and fiber by day.', FIELD.width / 2, 306);
  ctx.fillText('Build a campfire, raise walls, and hold out at night.', FIELD.width / 2, 330);
  // Golden play pill, gently pulsing.
  const blink = 0.85 + 0.15 * Math.sin(time * 3);
  ctx.save();
  ctx.globalAlpha = blink;
  ctx.fillStyle = 'rgba(255,176,0,0.95)';
  panel(ctx, FIELD.width / 2 - 175, 378, 350, 48, 24);
  ctx.fill();
  ctx.shadowColor = 'rgba(255,180,0,0.8)';
  ctx.shadowBlur = 18;
  panel(ctx, FIELD.width / 2 - 175, 378, 350, 48, 24);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#2b1d10';
  ctx.font = 'bold 18px ' + FONT;
  ctx.fillText('▶  Click or press Enter to play', FIELD.width / 2, 408);
  // Controls, tucked into a quiet pill so the line reads as one unit.
  const keys = 'WASD move  •  Click / Space attack  •  Q weapon  •  1-5 hotbar  •  E eat  •  B build  •  M mute  •  P pause';
  ctx.font = '14px ' + FONT;
  const keysW = ctx.measureText(keys).width + 36;
  ctx.fillStyle = 'rgba(10,14,8,0.4)';
  panel(ctx, FIELD.width / 2 - keysW / 2, 444, keysW, 32, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,122,0.25)';
  ctx.lineWidth = 1;
  panel(ctx, FIELD.width / 2 - keysW / 2, 444, keysW, 32, 16);
  ctx.stroke();
  ctx.fillStyle = 'rgba(215,201,168,0.9)';
  ctx.fillText(keys, FIELD.width / 2, 466);
  if (state.bestNights > 0) {
    ctx.fillStyle = '#a5d6a7';
    ctx.fillText(`Best run: survived ${state.bestNights} night${state.bestNights === 1 ? '' : 's'}`, FIELD.width / 2, 502);
  }
}

function drawEndScreen(ctx, state, won) {
  const og = ctx.createLinearGradient(0, 0, 0, FIELD.height);
  if (won) {
    og.addColorStop(0, 'rgba(16,40,14,0.55)');
    og.addColorStop(1, 'rgba(8,24,8,0.75)');
  } else {
    og.addColorStop(0, 'rgba(40,8,8,0.55)');
    og.addColorStop(1, 'rgba(20,4,4,0.78)');
  }
  ctx.fillStyle = og;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  if (won) {
    // Dawn sun rising over the win screen.
    const sg = ctx.createRadialGradient(FIELD.width / 2, 150, 6, FIELD.width / 2, 150, 130);
    sg.addColorStop(0, 'rgba(255,220,120,0.55)');
    sg.addColorStop(1, 'rgba(255,220,120,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(FIELD.width / 2, 150, 130, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffeb3b';
    ctx.beginPath();
    ctx.arc(FIELD.width / 2, 150, 30, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.save();
  ctx.shadowColor = won ? 'rgba(120,255,140,0.8)' : 'rgba(255,80,80,0.8)';
  ctx.shadowBlur = 26;
  ctx.fillStyle = won ? '#a5d6a7' : '#ef9a9a';
  ctx.font = 'bold 52px ' + FONT;
  ctx.fillText(won ? 'YOU SURVIVED!' : 'THE LIGHT WENT OUT', FIELD.width / 2, 240);
  ctx.restore();
  hairlineH(ctx, FIELD.width / 2 - 90, FIELD.width / 2 + 90, 266, won ? 'rgba(165,214,167,0.6)' : 'rgba(239,154,154,0.6)');
  ctx.fillStyle = PALETTE.text;
  ctx.font = '20px ' + FONT;
  ctx.fillText(
    won
      ? 'Five nights under the ember light — dawn is yours.'
      : `You fell on ${state.isNight ? 'night' : 'day'} ${state.day}. The wolves keep the wood.`,
    FIELD.width / 2, 298,
  );
  // Nights survived, as the same moon pips the HUD uses.
  const survived = won ? NIGHTS_TO_WIN : state.day - 1;
  ctx.fillStyle = PALETTE.muted;
  ctx.font = 'bold 10px ' + FONT;
  ctx.fillText('NIGHTS SURVIVED', FIELD.width / 2, 332);
  for (let i = 0; i < NIGHTS_TO_WIN; i += 1) {
    moonPip(ctx, FIELD.width / 2 + (i - 2) * 20, 352, 6, i < survived);
  }
  ctx.font = '16px ' + FONT;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText(
    `Gathered ${state.gathered} resources  •  Crafted ${state.crafted} things  •  Wolves slain ${state.wolvesSlain}`,
    FIELD.width / 2, 392,
  );
  const bossLine = won
    ? (state.bossSlain ? 'The Pack Leader has fallen.' : 'You outlasted the Alpha’s hunt.')
    : (state.bossSlain ? 'The Pack Leader fell before you did.' : '');
  if (bossLine) {
    ctx.font = 'bold 15px ' + FONT;
    ctx.fillStyle = '#ffd54f';
    ctx.fillText(bossLine, FIELD.width / 2, 414);
  }
  const blink = 0.7 + 0.3 * Math.sin(state.time * 3);
  ctx.save();
  ctx.globalAlpha = blink;
  ctx.fillStyle = 'rgba(255,176,0,0.95)';
  panel(ctx, FIELD.width / 2 - 150, 424, 300, 44, 22);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#2b1d10';
  ctx.font = 'bold 17px ' + FONT;
  ctx.fillText('Press R or click to try again', FIELD.width / 2, 452);
}

/** Daytime butterflies: three of them wander the clearing on slow looping
 * paths, wings flapping. Day only — at night the wood belongs to the
 * fireflies. Pure function of time, so staged screenshots stay stable. */
function drawButterflies(ctx, state, time) {
  if (state.isNight) return;
  const colors = ['#fff8e7', '#ffe082', '#ffb74d'];
  for (let i = 0; i < 3; i += 1) {
    const hx = 320 + hash(i * 3 + 1) * 640;
    const hy = 180 + hash(i * 3 + 2) * 320;
    const x = hx + Math.sin(time * 0.35 + i * 2.1) * 130 + Math.sin(time * 0.9 + i) * 24;
    const y = hy + Math.cos(time * 0.28 + i * 1.7) * 70 + Math.sin(time * 1.7 + i * 3) * 10;
    const flap = Math.abs(Math.sin(time * 11 + i * 2));
    const w = 3 + flap * 5;
    const dir = Math.cos(time * 0.35 + i * 2.1) >= 0 ? 1 : -1;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(dir * 0.2);
    ctx.fillStyle = colors[i];
    ctx.beginPath();
    ctx.ellipse(-w * 0.6, -2, w, 3.4, -0.5, 0, Math.PI * 2);
    ctx.ellipse(w * 0.6, -2, w, 3.4, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3e2723';
    ctx.fillRect(-0.8, -4, 1.6, 7);
    ctx.restore();
  }
}

/** Create a renderer bound to a canvas; scales the 1280x720 field to fit. */
export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false; // keep pixel-art sprites crisp
  let viewW = FIELD.width;
  let viewH = FIELD.height;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    viewW = Math.max(1, rect.width);
    viewH = Math.max(1, rect.height);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(canvas.width / FIELD.width, 0, 0, canvas.height / FIELD.height, 0, 0);
  }

  window.addEventListener('resize', resize);
  resize();

  return {
    resize,

    /** Paint one frame of the given screen over the world state. */
    draw(state, screen, time) {
      ctx.clearRect(0, 0, FIELD.width, FIELD.height);
      // Screen shake on damage: the world (not the HUD) jolts briefly.
      ctx.save();
      if (state.shake > 0) {
        ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
      }
      drawGround(ctx, state, time);
      for (const tuft of state.tufts) drawFiberTuft(ctx, tuft, time);
      for (const bush of state.bushes) drawBush(ctx, bush, time);
      for (const rock of state.rocks) drawRock(ctx, rock);
      for (const fire of state.campfires) {
        // Glow halo under the fire, before the flame itself (v4.5: stronger).
        const g = ctx.createRadialGradient(fire.x, fire.y - 8, 6, fire.x, fire.y - 8, 130);
        g.addColorStop(0, 'rgba(255,170,60,0.5)');
        g.addColorStop(1, 'rgba(255,170,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(fire.x, fire.y - 8, 130, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const wall of state.walls) drawWall(ctx, wall);
      for (const trap of state.traps) drawTrap(ctx, trap);
      for (let i = 0; i < state.chests.length; i += 1) drawChest(ctx, state.chests[i], state, i);
      for (const tree of state.trees) drawTree(ctx, tree, time);
      for (const lm of state.landmarks || []) drawLandmark(ctx, lm);
      for (const fire of state.campfires) drawCampfire(ctx, fire);
      // Player and wolves, sorted by y so nearer figures overlap.
      const actors = [
        ...state.wolves.map((w) => ({ y: w.y, draw: () => drawWolf(ctx, w, time, state.player.x) })),
        { y: state.player.y, draw: () => drawPlayer(ctx, state.player, time, state.inv.torch > 0) },
      ];
      actors.sort((a, b) => a.y - b.y);
      for (const actor of actors) actor.draw();
      // Butterflies drift over the clearing in daylight.
      drawButterflies(ctx, state, time);
      drawNight(ctx, state, time);
      // v4.5 fog of war (gameplay screens only — the title keeps the full
      // bright map), then the landmark glows on top so the obelisk beam,
      // sparkles and glow-mushrooms shine through the dark.
      if (screen !== SCREEN_TITLE) drawFog(ctx, state);
      drawNightGlows(ctx, state, time);
      // Characters stay readable at night: paint the player and wolves once
      // more on top of the dark, so the threat and the hero never vanish.
      for (const actor of actors) actor.draw();
      // Particles and floating gains, AFTER the night overlay so damage
      // numbers and hit sparks stay crisp and readable in the dark.
      for (const pt of state.particles) {
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        circle(ctx, pt.x, pt.y, pt.size, pt.color);
      }
      ctx.globalAlpha = 1;
      ctx.textAlign = 'center';
      ctx.font = 'bold 14px ' + FONT;
      for (const f of state.floats) {
        ctx.globalAlpha = Math.min(1, f.life);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
      }
      // Arrows in flight, after the night overlay so they stay visible.
      for (const arrow of state.arrows) {
        const ang = Math.atan2(arrow.vy, arrow.vx);
        ctx.save();
        ctx.translate(arrow.x, arrow.y);
        ctx.rotate(ang);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#8d6e63';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-10, 0);
        ctx.lineTo(6, 0);
        ctx.stroke();
        ctx.fillStyle = '#eceff1';
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(4, -3);
        ctx.lineTo(4, 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      // Chest prompt, last in the world layer so the player sprite and the
      // night fog never cover it.
      for (let i = 0; i < state.chests.length; i += 1) {
        if (state.chestOpen !== i) drawChestPrompt(ctx, state.chests[i], state);
      }
      // v4.9 boss moment vignette, over the world but under the HUD.
      drawBossMoment(ctx, state);
      ctx.restore();

      if (screen === SCREEN_TITLE) {
        drawTitle(ctx, state, time);
        return;
      }
      drawHUD(ctx, state, screen);
      if (state.buildOpen) drawBuildMenu(ctx, state);
      if (state.inventoryOpen) drawInventoryPanel(ctx, state);
      if (screen === SCREEN_PAUSED) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(0, 0, FIELD.width, FIELD.height);
        glassPanel(ctx, FIELD.width / 2 - 220, 285, 440, 150, 14);
        ctx.textAlign = 'center';
        ctx.save();
        ctx.shadowColor = 'rgba(255,214,122,0.7)';
        ctx.shadowBlur = 18;
        ctx.fillStyle = PALETTE.text;
        ctx.font = 'bold 44px ' + FONT;
        ctx.fillText('PAUSED', FIELD.width / 2, 350);
        ctx.restore();
        ctx.font = '16px ' + FONT;
        ctx.fillStyle = PALETTE.muted;
        ctx.fillText('Press P or Escape to keep surviving', FIELD.width / 2, 392);
      }
      if (screen === SCREEN_OVER) drawEndScreen(ctx, state, false);
      if (screen === SCREEN_WIN) drawEndScreen(ctx, state, true);
    },
  };
}
