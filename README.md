# Emberwood: Survive 5 Nights

[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/bangfadli121-arch/best-survival-game-01-entry/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/bangfadli121-arch/best-survival-game-01-entry/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)

A top-down 2D canvas survival game for the [make.fun competition](https://make.fun/bounty/best-survival-game-20261130-2200)
**best-survival-game-20261130-2200** ($100, free entry).

Gather wood (chop trees), stone (mine rocks), berries (berry bushes) and
fiber (grass tufts) by day. Craft a campfire (5 wood + 3 stone), a torch
(2 wood + 1 fiber), wooden walls (4 wood) and cooked meals (2 berries at a
campfire). Shadow wolves spawn at night and chase you — stay in the
campfire light, hide behind walls, or fight back with your axe. Hunger
drains faster at night; eat berries or cooked meals. 5 hearts. Survive
all 5 nights to win.

- Day 75 s / night 45 s. Fixed 1280x720 arena, no scrolling.
- Controls: WASD / arrows move, mouse click or Space swings the axe,
  1-5 hotbar, E eat, B build menu, P pause, R restart after an ending.
- Art: 8 hand-made pixel sprites (oak, pine, player, wolf, rock, bush,
  fiber, campfire) in `game/assets/`, drawn on the canvas with a flickering
  campfire, rising embers, daytime butterflies and night fireflies.
- Sound is all WebAudio synthesis (no audio files).

## Play locally

```sh
node serve.ts
# open http://localhost:8080
```

## Hand in (what the grader runs)

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots are staged deterministically with `?shot=cover|night|build|title&seed=7`
(see `shots.json`); each sets `window.__shotReady` when the frame is final.

## Files

- `game/index.html` — the page (canvas + module script, nothing else)
- `game/src/config.js` — tuning numbers, recipes, palette
- `game/src/random.js` — seeded RNG (mulberry32)
- `game/src/input.js` — keyboard + mouse
- `game/src/world.js` — simulation: gathering, crafting, wolves, hunger, day/night
- `game/src/render.js` — all canvas drawing + HUD + menus
- `game/assets/` — 8 pixel sprites (oak, pine, player, wolf, rock, bush, fiber, campfire)
- `game/src/audio.js` — WebAudio synth effects
- `game/src/shots.js` — deterministic screenshot scenes
- `game/src/main.js` — boot + fixed-step loop + screens
- `main.ts` — copies `game/` + `screenshots/` to `/output`, writes `dossier.json`
- `serve.ts` — local static server
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

License: MIT (see `LICENSE`).
