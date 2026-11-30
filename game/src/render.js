// Emberwood — all drawing: the forest, the character, wolves, firelight, night,
// and the wooden HUD. Canvas only, no images; every sprite is drawn fresh.

import {
  CAMPFIRE_GLOW_RADIUS, CYCLE_SECONDS, DAY_SECONDS, FIELD, FONT, HEARTS_MAX,
  HOTBAR, HUNGER_MAX, NIGHTS_TO_WIN, PALETTE, PLAYER_LIGHT_RADIUS, RECIPES,
  TORCH_LIGHT_RADIUS,
} from './config.js';
import { craftBlockedReason, phaseInfo } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';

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

function woodPanel(ctx, x, y, w, h) {
  panel(ctx, x, y, w, h, 10);
  ctx.fillStyle = PALETTE.woodPanel;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.woodEdge;
  ctx.stroke();
  panel(ctx, x + 4, y + 4, w - 8, h - 8, 7);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,235,190,0.25)';
  ctx.stroke();
}

function circle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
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
  ctx.fillStyle = filled ? PALETTE.heart : PALETTE.heartEmpty;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.stroke();
  ctx.restore();
}

function drawTree(ctx, tree, time) {
  const sway = Math.sin(time * 0.9 + tree.sway) * 2;
  const dead = tree.hits <= 0;
  ctx.fillStyle = PALETTE.trunk;
  ctx.fillRect(tree.x - 5, tree.y - 26, 10, 30);
  ctx.fillStyle = PALETTE.trunkDark;
  ctx.fillRect(tree.x + 2, tree.y - 26, 3, 30);
  if (dead) {
    ctx.fillStyle = '#a1887f';
    ctx.beginPath();
    ctx.ellipse(tree.x, tree.y + 2, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const cx = tree.x + sway;
  const cy = tree.y - 44;
  circle(ctx, cx - 16, cy + 6, 20, PALETTE.canopyDark);
  circle(ctx, cx + 16, cy + 6, 20, PALETTE.canopyDark);
  circle(ctx, cx, cy - 10, 24, PALETTE.canopy);
  circle(ctx, cx - 10, cy - 14, 14, PALETTE.canopyLight);
  circle(ctx, cx + 8, cy + 2, 12, PALETTE.canopyLight);
  // A few apples of light on the canopy.
  circle(ctx, cx - 14, cy - 2, 2.5, '#7cb342');
  circle(ctx, cx + 12, cy - 12, 2.5, '#7cb342');
}

function drawRock(ctx, rock) {
  if (rock.hits <= 0) {
    ctx.fillStyle = PALETTE.rockDark;
    ctx.beginPath();
    ctx.ellipse(rock.x, rock.y + 2, rock.size * 0.6, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.fillStyle = PALETTE.rockDark;
  ctx.beginPath();
  ctx.ellipse(rock.x, rock.y + 4, rock.size, rock.size * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PALETTE.rock;
  ctx.beginPath();
  ctx.moveTo(rock.x - rock.size, rock.y + 4);
  ctx.lineTo(rock.x - rock.size * 0.5, rock.y - rock.size * 0.9);
  ctx.lineTo(rock.x + rock.size * 0.4, rock.y - rock.size);
  ctx.lineTo(rock.x + rock.size, rock.y + 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(rock.x - rock.size * 0.3, rock.y - rock.size * 0.55, 6, 3, -0.4, 0, Math.PI * 2);
  ctx.fill();
  // Cracks show how much mining is left.
  if (rock.hits < rock.maxHits) {
    ctx.strokeStyle = '#546e7a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rock.x, rock.y - rock.size * 0.7);
    ctx.lineTo(rock.x + 4, rock.y - rock.size * 0.2);
    ctx.lineTo(rock.x - 2, rock.y + 2);
    ctx.stroke();
  }
}

function drawBush(ctx, bush, time) {
  const sway = Math.sin(time * 1.4 + bush.x) * 1.5;
  circle(ctx, bush.x - 12 + sway, bush.y - 6, 13, PALETTE.berryBush);
  circle(ctx, bush.x + 12 + sway, bush.y - 6, 13, PALETTE.berryBush);
  circle(ctx, bush.x + sway, bush.y - 12, 15, '#388e3c');
  if (bush.hits > 0) {
    circle(ctx, bush.x - 10 + sway, bush.y - 14, 4, PALETTE.berry);
    circle(ctx, bush.x + 6 + sway, bush.y - 18, 4, PALETTE.berry);
    circle(ctx, bush.x + 14 + sway, bush.y - 8, 4, PALETTE.berry);
    circle(ctx, bush.x - 2 + sway, bush.y - 6, 4, PALETTE.berry);
  }
}

function drawFiberTuft(ctx, tuft, time) {
  if (tuft.hits <= 0) return;
  const sway = Math.sin(time * 2 + tuft.x * 0.7) * 2;
  ctx.strokeStyle = PALETTE.fiber;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (let i = -2; i <= 2; i += 1) {
    ctx.beginPath();
    ctx.moveTo(tuft.x + i * 4, tuft.y);
    ctx.quadraticCurveTo(tuft.x + i * 4 + sway, tuft.y - 10, tuft.x + i * 5 + sway * 1.6, tuft.y - 16 - Math.abs(i));
    ctx.stroke();
  }
}

function drawCampfire(ctx, fire) {
  const flick = Math.sin(fire.flame * 9) * 3 + Math.sin(fire.flame * 23) * 1.5;
  // Stone ring.
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2;
    circle(ctx, fire.x + Math.cos(a) * 20, fire.y + Math.sin(a) * 9, 5, PALETTE.rockDark);
  }
  // Crossed logs.
  ctx.save();
  ctx.translate(fire.x, fire.y);
  ctx.rotate(0.5);
  ctx.fillStyle = PALETTE.trunkDark;
  ctx.fillRect(-14, -3, 28, 6);
  ctx.rotate(-1);
  ctx.fillRect(-14, -3, 28, 6);
  ctx.restore();
  // Flame: outer, mid, core.
  const h = 26 + flick;
  ctx.fillStyle = PALETTE.flame;
  ctx.beginPath();
  ctx.moveTo(fire.x - 10, fire.y);
  ctx.quadraticCurveTo(fire.x - 12, fire.y - h * 0.6, fire.x, fire.y - h);
  ctx.quadraticCurveTo(fire.x + 12, fire.y - h * 0.6, fire.x + 10, fire.y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PALETTE.flameCore;
  ctx.beginPath();
  ctx.moveTo(fire.x - 5, fire.y);
  ctx.quadraticCurveTo(fire.x - 6, fire.y - h * 0.4, fire.x, fire.y - h * 0.62);
  ctx.quadraticCurveTo(fire.x + 6, fire.y - h * 0.4, fire.x + 5, fire.y);
  ctx.closePath();
  ctx.fill();
}

function drawWall(ctx, wall) {
  ctx.fillStyle = PALETTE.trunkDark;
  ctx.fillRect(wall.x - 22, wall.y - 26, 44, 8);
  ctx.fillStyle = '#8d6e63';
  for (let i = -1; i <= 1; i += 1) {
    ctx.fillRect(wall.x + i * 15 - 5, wall.y - 22, 10, 26);
  }
  ctx.fillStyle = PALETTE.trunk;
  ctx.fillRect(wall.x - 22, wall.y - 26, 44, 5);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(wall.x - 22, wall.y - 2, 44, 4);
}

function drawWolf(ctx, wolf, time) {
  const bob = Math.sin(wolf.phase) * 2;
  const flash = wolf.flash > 0;
  ctx.save();
  ctx.translate(wolf.x, wolf.y + bob * 0.4);
  // Tail, body, head — a low shadow-grey shape with glowing eyes.
  ctx.fillStyle = flash ? '#eceff1' : PALETTE.wolfDark;
  ctx.beginPath();
  ctx.moveTo(-16, -6);
  ctx.lineTo(-30, -14 + bob);
  ctx.lineTo(-28, -2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = flash ? '#eceff1' : PALETTE.wolf;
  ctx.beginPath();
  ctx.ellipse(0, -8, 20, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  // Ears.
  ctx.fillStyle = flash ? '#eceff1' : PALETTE.wolfDark;
  ctx.beginPath();
  ctx.moveTo(12, -18);
  ctx.lineTo(16, -30);
  ctx.lineTo(20, -18);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(20, -18);
  ctx.lineTo(24, -30);
  ctx.lineTo(28, -18);
  ctx.closePath();
  ctx.fill();
  // Snout pointing toward the player (wolves always face left/right by travel).
  circle(ctx, 22, -12, 9, flash ? '#eceff1' : PALETTE.wolf);
  circle(ctx, 30, -10, 4, PALETTE.wolfDark);
  // Glowing eyes.
  circle(ctx, 20, -16, 2.4, PALETTE.wolfEye);
  circle(ctx, 26, -16, 2.4, PALETTE.wolfEye);
  // Legs, mid-stride.
  ctx.strokeStyle = flash ? '#eceff1' : PALETTE.wolfDark;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  const stride = Math.sin(wolf.phase) * 5;
  ctx.beginPath();
  ctx.moveTo(-12, 0); ctx.lineTo(-12 + stride, 10);
  ctx.moveTo(10, 0); ctx.lineTo(10 - stride, 10);
  ctx.stroke();
  ctx.restore();
}

function drawPlayer(ctx, player, time, hasTorch) {
  const bob = player.moving ? Math.abs(Math.sin(player.walkPhase)) * 3 : Math.sin(time * 2) * 0.8;
  const flash = player.hurtFlash > 0 && Math.floor(time * 14) % 2 === 0;
  const x = player.x;
  const y = player.y - bob;
  ctx.save();
  if (flash) ctx.globalAlpha = 0.45;
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(player.x, player.y + 12, 16, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Legs.
  const stride = player.moving ? Math.sin(player.walkPhase) * 6 : 0;
  ctx.strokeStyle = PALETTE.playerPants;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 5, y + 2); ctx.lineTo(x - 5 + stride, y + 12);
  ctx.moveTo(x + 5, y + 2); ctx.lineTo(x + 5 - stride, y + 12);
  ctx.stroke();
  // Body: green tunic.
  ctx.fillStyle = PALETTE.playerShirt;
  panel(ctx, x - 11, y - 12, 22, 18, 7);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(x - 11, y - 12, 22, 4);
  // Belt.
  ctx.fillStyle = '#3e2723';
  ctx.fillRect(x - 11, y + 2, 22, 3);
  // Head.
  circle(ctx, x, y - 20, 10, PALETTE.playerSkin);
  // Straw hat: wide brim + dome + band.
  ctx.fillStyle = PALETTE.hat;
  ctx.beginPath();
  ctx.ellipse(x, y - 26, 17, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y - 27, 9, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PALETTE.hatBand;
  ctx.fillRect(x - 9, y - 29, 18, 3);
  // Eyes.
  ctx.fillStyle = '#212121';
  circle(ctx, x - 3.5 + player.facing * 1.5, y - 20, 1.4, '#212121');
  circle(ctx, x + 3.5 + player.facing * 1.5, y - 20, 1.4, '#212121');
  // Axe in hand, angled by the swing.
  const armAngle = player.swingActive
    ? player.swingAngle - 1.6 + (1 - player.swingTimer / 0.34) * 2.4
    : -0.7;
  const hx = x + player.facing * 12;
  const hy = y - 4;
  const axeX = hx + Math.cos(armAngle) * 18;
  const axeY = hy + Math.sin(armAngle) * 18;
  ctx.strokeStyle = '#8d6e63';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(axeX, axeY);
  ctx.stroke();
  ctx.fillStyle = '#b0bec5';
  ctx.beginPath();
  ctx.moveTo(axeX, axeY);
  ctx.lineTo(axeX + 10, axeY - 4);
  ctx.lineTo(axeX + 10, axeY + 6);
  ctx.closePath();
  ctx.fill();
  // Held torch glow dot.
  if (hasTorch) {
    circle(ctx, x - player.facing * 13, y - 8, 4, PALETTE.flameCore);
  }
  ctx.restore();
  // Swing arc swoosh.
  if (player.swingActive) {
    const progress = 1 - player.swingTimer / 0.34;
    ctx.save();
    ctx.globalAlpha = 0.7 * (1 - progress);
    ctx.strokeStyle = '#fffde7';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y - 6, 44, player.swingAngle - 1.1 + progress * 1.4, player.swingAngle + 0.4 + progress * 1.4);
    ctx.stroke();
    ctx.restore();
  }
}

function drawGround(ctx, state, time) {
  ctx.fillStyle = PALETTE.grass;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  // Soft mottling.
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
  // Dirt clearing where the player starts, and a worn path.
  ctx.fillStyle = 'rgba(138,107,69,0.5)';
  ctx.beginPath();
  ctx.ellipse(640, 360, 90, 46, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawNight(ctx, state, time) {
  if (!state.isNight) return;
  // Stars.
  ctx.save();
  for (let i = 0; i < 70; i += 1) {
    const sx = (i * 173.3) % FIELD.width;
    const sy = (i * 97.7) % 300;
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(time * 1.5 + i));
    ctx.globalAlpha = tw * 0.9;
    ctx.fillStyle = '#fffde7';
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.restore();
  // Darkness with holes of light around fires, the player, and torches.
  ctx.save();
  ctx.fillStyle = 'rgba(8,12,38,0.58)';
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
  hole(state.player.x, state.player.y - 10, state.inv.torch > 0 ? TORCH_LIGHT_RADIUS : PLAYER_LIGHT_RADIUS);
  ctx.restore();
  // Warm tint over the lit ground.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const fire of state.campfires) {
    if (!fire.lit) continue;
    const g = ctx.createRadialGradient(fire.x, fire.y - 10, 10, fire.x, fire.y - 10, 150);
    g.addColorStop(0, 'rgba(255,150,40,0.20)');
    g.addColorStop(1, 'rgba(255,150,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fire.x, fire.y - 10, 150, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Re-draw the flames on top of the dark so the fire itself stays bright.
  for (const fire of state.campfires) {
    if (fire.lit) drawCampfire(ctx, fire);
  }
}

function drawHUD(ctx, state, screen) {
  const info = phaseInfo(state);
  const topY = 10;
  // --- top wooden bar: hearts + hunger | day dial | inventory ---
  woodPanel(ctx, 10, topY, 1260, 56);
  // Hearts.
  for (let i = 0; i < HEARTS_MAX; i += 1) {
    drawHeart(ctx, 44 + i * 30, topY + 28, 26, i < state.hearts);
  }
  // Hunger bar.
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 11px ' + FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('HUNGER', 200, topY + 11);
  ctx.fillStyle = PALETTE.hungerEmpty;
  panel(ctx, 200, topY + 20, 190, 20, 8);
  ctx.fill();
  ctx.fillStyle = PALETTE.hunger;
  const hw = 190 * (state.hunger / HUNGER_MAX);
  if (hw > 2) {
    panel(ctx, 200, topY + 20, hw, 20, 8);
    ctx.fill();
  }
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 13px ' + FONT;
  ctx.fillText(`${Math.round(state.hunger)}`, 398, topY + 30);
  // Day / night dial, centre: a small clock face with one orbiting dot,
  // and a single label line underneath it so nothing overlaps.
  const cx = 640;
  ctx.fillStyle = '#3e2723';
  ctx.beginPath();
  ctx.arc(cx, topY + 20, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PALETTE.parchment;
  ctx.lineWidth = 2;
  ctx.stroke();
  const frac = state.timeInPhase / info.total;
  const angle = -Math.PI / 2 + frac * Math.PI * 2;
  const dotX = cx + Math.cos(angle) * 11;
  const dotY = topY + 20 + Math.sin(angle) * 11;
  circle(ctx, dotX, dotY, 5, state.isNight ? '#eceff1' : '#ffeb3b');
  const next = state.isNight ? `dawn in ${Math.ceil(info.left)}s` : `night in ${Math.ceil(info.left)}s`;
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 11px ' + FONT;
  ctx.textAlign = 'center';
  ctx.fillText(`${state.isNight ? 'NIGHT' : 'DAY'} ${state.day} — ${next}`, cx, topY + 50);
  // Objective, right of centre.
  ctx.textAlign = 'left';
  ctx.font = 'bold 13px ' + FONT;
  ctx.fillStyle = PALETTE.parchment;
  const objective = state.won
    ? 'You survived all 5 nights!'
    : state.isNight
      ? `Survive the night — ${state.wolves.filter((w) => w.hp > 0).length} wolves out`
      : `Gather by day — survive ${NIGHTS_TO_WIN} nights`;
  ctx.fillText(objective, 760, topY + 20);
  ctx.font = '12px ' + FONT;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText(`Night ${state.day} of ${NIGHTS_TO_WIN}  •  Wolves slain ${state.wolvesSlain}`, 760, topY + 40);
  // Inventory chips, far right.
  const chips = [
    ['🪵', state.inv.wood, 'wood'],
    ['🪨', state.inv.stone, 'stone'],
    ['🫐', state.inv.berries, 'berries'],
    ['🌾', state.inv.fiber, 'fiber'],
    ['🔥', state.inv.torch, 'torch'],
    ['🍲', state.inv.meal, 'meal'],
  ];
  let chipX = 1000;
  ctx.font = '13px ' + FONT;
  for (const [icon, count] of chips) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    panel(ctx, chipX, topY + 12, 40, 32, 6);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(icon, chipX + 12, topY + 28);
    ctx.fillText(String(count), chipX + 29, topY + 28);
    chipX += 42;
  }

  // --- hotbar, bottom centre ---
  const slotW = 56;
  const barW = slotW * 5 + 12;
  const barX = (FIELD.width - barW) / 2;
  const barY = FIELD.height - 66;
  woodPanel(ctx, barX, barY, barW, 56);
  const counts = [null, state.inv.wood, state.inv.stone, state.inv.berries, state.inv.fiber];
  const icons = ['🪓', '🪵', '🪨', '🫐', '🌾'];
  const labels = ['Axe', 'Wood', 'Stone', 'Berry', 'Fiber'];
  for (let i = 0; i < 5; i += 1) {
    const sx = barX + 6 + i * slotW;
    ctx.fillStyle = state.selectedSlot === i ? 'rgba(255,235,160,0.35)' : 'rgba(0,0,0,0.3)';
    panel(ctx, sx, barY + 6, 50, 44, 6);
    ctx.fill();
    if (state.selectedSlot === i) {
      ctx.strokeStyle = '#ffe082';
      ctx.lineWidth = 2;
      panel(ctx, sx, barY + 6, 50, 44, 6);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.font = '18px ' + FONT;
    ctx.fillText(icons[i], sx + 25, barY + 24);
    ctx.font = 'bold 11px ' + FONT;
    ctx.fillStyle = PALETTE.parchment;
    ctx.fillText(labels[i], sx + 25, barY + 42);
    if (counts[i] !== null) {
      ctx.font = 'bold 12px ' + FONT;
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'right';
      ctx.fillText(String(counts[i]), sx + 46, barY + 16);
    }
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '10px ' + FONT;
    ctx.textAlign = 'left';
    ctx.fillText(String(i + 1), sx + 4, barY + 16);
  }

  // --- transient message line ---
  if (state.messageTimer > 0) {
    ctx.font = 'bold 16px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    const w = ctx.measureText(state.message).width + 28;
    panel(ctx, (FIELD.width - w) / 2, 84, w, 32, 8);
    ctx.fill();
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(state.message, FIELD.width / 2, 101);
  }

  // --- controls hint ---
  ctx.font = '12px ' + FONT;
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,248,231,0.75)';
  ctx.fillText('WASD move • Click / Space chop • E eat • B build • P pause', FIELD.width - 14, FIELD.height - 76);
}

function drawBuildMenu(ctx, state) {
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  const w = 560;
  const h = 330;
  const x = (FIELD.width - w) / 2;
  const y = (FIELD.height - h) / 2;
  woodPanel(ctx, x, y, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.parchment;
  ctx.font = 'bold 24px ' + FONT;
  ctx.fillText('Build & Craft  (B to close)', FIELD.width / 2, y + 38);
  ctx.font = '13px ' + FONT;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText('Click a recipe or press 1-4 to craft it', FIELD.width / 2, y + 60);
  RECIPES.forEach((recipe, i) => {
    const ry = y + 78 + i * 58;
    const blocked = craftBlockedReason(state, recipe);
    const selected = state.buildSelected === i;
    ctx.fillStyle = selected ? 'rgba(255,235,160,0.25)' : 'rgba(0,0,0,0.25)';
    panel(ctx, x + 18, ry, w - 36, 50, 8);
    ctx.fill();
    if (selected) {
      ctx.strokeStyle = '#ffe082';
      ctx.lineWidth = 2;
      panel(ctx, x + 18, ry, w - 36, 50, 8);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.text;
    ctx.font = 'bold 16px ' + FONT;
    ctx.fillText(`${i + 1}. ${recipe.name}`, x + 34, ry + 20);
    ctx.font = '12px ' + FONT;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(recipe.desc, x + 34, ry + 38);
    const cost = Object.entries(recipe.cost).map(([k, v]) => `${v} ${k}`).join(' + ');
    ctx.textAlign = 'right';
    ctx.font = 'bold 13px ' + FONT;
    ctx.fillStyle = blocked ? '#ef9a9a' : '#a5d6a7';
    ctx.fillText(blocked || cost, x + w - 34, ry + 20);
    ctx.font = '12px ' + FONT;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(blocked ? cost : 'ready', x + w - 34, ry + 38);
  });
}

function drawTitle(ctx, state) {
  ctx.fillStyle = 'rgba(8,14,8,0.55)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe082';
  ctx.font = 'bold 64px ' + FONT;
  ctx.fillText('EMBERWOOD', FIELD.width / 2, 210);
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 24px ' + FONT;
  ctx.fillText('Survive 5 Nights', FIELD.width / 2, 252);
  ctx.font = '16px ' + FONT;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText('Gather wood, stone, berries and fiber by day. Build a campfire,', FIELD.width / 2, 300);
  ctx.fillText('raise walls, and hold out when the shadow wolves come at night.', FIELD.width / 2, 324);
  ctx.fillStyle = PALETTE.parchment;
  ctx.font = 'bold 18px ' + FONT;
  const blink = 0.82 + 0.18 * Math.sin(state.time * 3);
  ctx.globalAlpha = blink;
  ctx.fillText('Click or press Enter to play', FIELD.width / 2, 400);
  ctx.globalAlpha = 1;
  ctx.font = '14px ' + FONT;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText('WASD move  •  Click / Space chop  •  1-5 hotbar  •  E eat  •  B build  •  P pause', FIELD.width / 2, 446);
  if (state.bestNights > 0) {
    ctx.fillStyle = '#a5d6a7';
    ctx.fillText(`Best run: survived ${state.bestNights} night${state.bestNights === 1 ? '' : 's'}`, FIELD.width / 2, 478);
  }
}

function drawEndScreen(ctx, state, won) {
  ctx.fillStyle = won ? 'rgba(20,40,16,0.6)' : 'rgba(30,8,8,0.6)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = won ? '#a5d6a7' : '#ef9a9a';
  ctx.font = 'bold 52px ' + FONT;
  ctx.fillText(won ? 'YOU SURVIVED!' : 'THE FOREST CLAIMS YOU', FIELD.width / 2, 250);
  ctx.fillStyle = PALETTE.text;
  ctx.font = '20px ' + FONT;
  ctx.fillText(
    won
      ? 'Five nights under the ember light — dawn is yours.'
      : `You fell on ${state.isNight ? 'night' : 'day'} ${state.day}. The wolves keep the wood.`,
    FIELD.width / 2, 300,
  );
  ctx.font = '16px ' + FONT;
  ctx.fillStyle = PALETTE.muted;
  ctx.fillText(
    `Gathered ${state.gathered} resources  •  Crafted ${state.crafted} things  •  Wolves slain ${state.wolvesSlain}`,
    FIELD.width / 2, 340,
  );
  const blink = 0.65 + 0.35 * Math.sin(state.time * 3);
  ctx.globalAlpha = blink;
  ctx.fillStyle = PALETTE.parchment;
  ctx.font = 'bold 18px ' + FONT;
  ctx.fillText('Press R or click to try again', FIELD.width / 2, 410);
  ctx.globalAlpha = 1;
}

/** Create a renderer bound to a canvas; scales the 1280x720 field to fit. */
export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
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
      drawGround(ctx, state, time);
      for (const tuft of state.tufts) drawFiberTuft(ctx, tuft, time);
      for (const bush of state.bushes) drawBush(ctx, bush, time);
      for (const rock of state.rocks) drawRock(ctx, rock);
      for (const fire of state.campfires) {
        // Glow halo under the fire, before the flame itself.
        const g = ctx.createRadialGradient(fire.x, fire.y - 8, 6, fire.x, fire.y - 8, 90);
        g.addColorStop(0, 'rgba(255,170,60,0.35)');
        g.addColorStop(1, 'rgba(255,170,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(fire.x, fire.y - 8, 90, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const wall of state.walls) drawWall(ctx, wall);
      for (const tree of state.trees) drawTree(ctx, tree, time);
      for (const fire of state.campfires) drawCampfire(ctx, fire);
      // Player and wolves, sorted by y so nearer figures overlap.
      const actors = [
        ...state.wolves.map((w) => ({ y: w.y, draw: () => drawWolf(ctx, w, time) })),
        { y: state.player.y, draw: () => drawPlayer(ctx, state.player, time, state.inv.torch > 0) },
      ];
      actors.sort((a, b) => a.y - b.y);
      for (const actor of actors) actor.draw();
      // Particles and floating gains.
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
      ctx.globalAlpha = 1;
      drawNight(ctx, state, time);
      // Characters stay readable at night: paint the player and wolves once
      // more on top of the dark, so the threat and the hero never vanish.
      for (const actor of actors) actor.draw();

      if (screen === SCREEN_TITLE) {
        drawTitle(ctx, state);
        return;
      }
      drawHUD(ctx, state, screen);
      if (state.buildOpen) drawBuildMenu(ctx, state);
      if (screen === SCREEN_PAUSED) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(0, 0, FIELD.width, FIELD.height);
        ctx.textAlign = 'center';
        ctx.fillStyle = PALETTE.text;
        ctx.font = 'bold 44px ' + FONT;
        ctx.fillText('PAUSED', FIELD.width / 2, 330);
        ctx.font = '16px ' + FONT;
        ctx.fillStyle = PALETTE.muted;
        ctx.fillText('Press P or Escape to keep surviving', FIELD.width / 2, 372);
      }
      if (screen === SCREEN_OVER) drawEndScreen(ctx, state, false);
      if (screen === SCREEN_WIN) drawEndScreen(ctx, state, true);
    },
  };
}
