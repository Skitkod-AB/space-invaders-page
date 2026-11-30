# AI notes: space-invaders-page

## State
- 2026-11-30: project created (public repo, `master` + `dev`).
- 2026-11-30: first playable version "Star Siege" on `dev`, live at
  https://skitkod-ab.github.io/space-invaders-page/. Released to `master` via MR #1 (2026-11-30); Pages serves `master`.
  Levels 1-5 alien waves (3x6 up to 5x9, faster and more shots each level), level 6 boss "Hive Warden"
  (60 HP, agile, aimed/fan/cannon shots, faster in phase 2 below half HP). 3 lives, +1 before the boss.
  Desktop: arrows + Space, P pause. Phone: floating joystick left half, fire right half, landscape only.
  No sound (user said not needed). User feedback: "great, more than I expected". Phone test not confirmed yet.

## Decisions
- Stack: plain HTML + ES modules + Canvas 2D, no build step (simplest to publish; the earlier Vite/TS
  proposal was dropped for this). Files: `index.html`, `style.css`, `js/main.js` (game), `js/input.js`
  (keyboard/touch), `js/sprites.js` (mirrored pixel-art).
- Original game in the fixed-shooter genre (own name, art, levels), not a copy of Space Invaders.
- GitHub Pages serves the `master` branch root, so the site changes only when an MR is merged.
- Test flags: `?level=N`, `?god`. Headless bot smoke test was run with bun (DOM stubs, not in repo).

## TODO
- Feedback from the user's phone test (joystick feel, difficulty).
