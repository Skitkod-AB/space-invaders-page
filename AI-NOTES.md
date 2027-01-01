# AI notes: space-invaders-page

## State
- 2026-11-30: project created (public repo, `master` + `dev`).
- 2026-12-01: v0.23 released to `master` via MR #2 (2 shot slots, multi-hit Glorps, vector art, effects,
  smooth turns, /dev/ preview, cache busting).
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
- GitHub Pages (since 2026-12-01) is built by `.github/workflows/pages.yml` on every push to `master`
  or `dev`: `/` = master (release), `/dev/` = dev preview (orange DEV tag, separate best score).
  The `github-pages` environment allows deploys from `master` and `dev`.
- Test flags: `?level=N`, `?god`. Headless bot smoke test was run with bun (DOM stubs, not in repo).

- 2026-12-01: classic shot slots (user's idea): max 2 player shots on screen (was 4 until 2026-12-01 evening), fired alternately from the
  left and right wing tips; a slot frees when the shot hits or leaves the screen (cooldown 0.12s).
  Slots shown bottom-right as SHOTS pips. User is fine with this making the game easier.
  Player shot speed lowered 540 -> 420 -> 340 px/s, boss shots x0.85 (user, to rebalance difficulty).

- Versioning (user's scheme, 2026-12-01): `<major>.<minor>`. Major = number in `VERSION` (now 0); the
  user decides when it changes. Minor = non-merge commits since the last commit that changed `VERSION`
  (or since repo start while it was never changed). The Pages workflow writes it into `js/version.js`
  at deploy; the committed file says 'local'. Shown bottom-right on the title screen.

- Art (2026-12-01, user asked to modernise): smooth vector sprites in `js/sprites-vector.js` (canvas paths
  and gradients, rendered at screen resolution, rebuilt on resize). Same sizes/hitboxes as the pixel art,
  which stays available with `?retro` (`js/sprites.js`). Preview screenshots can be rendered headlessly
  with bun + @napi-rs/canvas (installed in the session scratchpad only).

- Effects (2026-12-01, user's request): muzzle flash + sprite "glint" (additive redraw) when the fighter or
  boss fires; fighter death = 0.9s chain of fire balls over its shape, then debris; boss death = ~4.6s
  chain of fire balls, trembling, then big blast + shock ring; mild white screen flash + shake on the fatal
  hit and at the end; victory screen at ~7.2s. Fire balls are placed on opaque sprite pixels (shapePoint).

- Aliens (2026-12-01, user's design): green = 1 hit, yellow = 2, purple = 3. A hit cracks off the outer
  shell (shard debris) and the Glorp drops one type (purple -> yellow -> green -> dead); points per layer
  10/20/30. Tougher types are drawn bigger (x1, x1.12, x1.24). Rows per level are in LEVELS[].types.
  Bigger drop steps (16-20) and slightly faster sideways speed. Fighter can move in the whole bottom half.
  A Glorp touching the ground = instant game over ("THE GLORPS HAVE LANDED"); ramming kills the Glorp too.

- Swarm turns (2026-12-01): smooth U-turn at the edges (cosine ease of sideways speed + eased drop),
  started early so the curve ends at the edge. No more sharp step down.
- Caching (2026-12-01): GitHub Pages sends max-age=600 and allows no custom headers; cache meta tags are
  ignored by browsers. So the Pages workflow appends `?v=<commit>` to the script/style URLs and module
  imports (all imports must get the same suffix), and `sw.js` (service worker) re-checks index.html on
  every navigation with `cache: 'no-cache'`. Registered only on https.
- Bonus items (2026-12-01, user's design): a Glorp drops one with 8.4% chance when it dies; each
  non-fatal boss hit drops one with 7% chance (about 4 per fight; user first said every hit, then
  "a chance on each hit", then "less often", then all items -30%). Kinds and weights
  (Glorp / boss): shot slot +1 up to 8 (54% / 50%), shield (42% / 49%), extra life (4% / 1%, max 5 lives; halved on user's request).
  Extra pickups at the cap give points. The shield is invisible except for a pulse every 1.7s: lightning-like sine waves wash
  along one side of the circle (random side each pulse) and fade (user rejected bubble/rim/motes looks).
  On a hit the waves tear round the whole circle from the impact point, flicker and fall apart (0.8s). It stops one enemy
  projectile (not collisions), then ripples away from the impact point (0.35s grace after).
  My choice (not the user's): losing a fighter costs the shield and 2 shot slots (min 2). Shot slots
  carry over between levels. 8 slots fit the 0.12s cooldown, so no fire-rate change was needed.
- Pages deploy (2026-12-01): deploy-pages sometimes says "No artifacts named github-pages" right after a
  successful upload (happened twice in a row). The workflow now retries the deploy after 30s and 60s.
- Getting hit (2026-12-01, user's bug report): only the shot that hit disappears; other enemy shots keep
  flying (they used to be wiped). The boss keeps moving (without firing) while the fighter explodes.
- Online co-op (issue #3, branch feature/3-coop, 2026-12-01, user's design): WebRTC peer to peer; the
  user chose WebRTC over a WebSocket relay. Rules: whole-screen flying in co-op; 5 shared ships (max 8);
  score per player (no best score in co-op); items to whoever touches them; friendly fire costs a life (my
  default); fighter-fighter crash = 2 ships; on disconnect the other player is told and the game ends.
  Boss level included (my default). Architecture: the first player in the queue is the host and runs the
  simulation; it sends snapshots at 30 Hz on an unreliable channel plus effect events on a reliable one.
  The guest flies its own fighter locally (sends input + position), renders host state 80 ms behind with
  interpolation, and plays effects when due. `?local2` = two players on one keyboard for testing rules.
  Server: `server/signal.js` (Bun, queue + SDP/ICE relay, TURN credentials), behind Caddy on
  89-22-233-7.sslip.io (Let's Encrypt via sslip.io, no domain needed), coturn as TURN. The agent has no
  sudo: `server/setup-vps.sh` is the user's one-time sudo setup; `server/deploy.sh` runs the server as a
  systemd user service. Headless E2E test: bun + node-datachannel polyfill (scratchpad only).

- Beam cannon (2026-12-01, user's design): new bonus item (red barrel), rarer than shot/shield, more common
  than 1UP. Drop weights now Glorp shot .56 / shield .28 / beam .10 / life .06, boss .56/.30/.12/.02 (user:
  more lives, fewer shields). Stock up to 3, kept when the fighter dies (my choice). Fired with B or X (P1 E,
  P2 / in ?local2), a BEAM button appears on phones while armed (user asked for a suggestion). Sequence:
  0.45s charge (thin line, rising shake, fighter held still), kaboom (flash, shake, fire balls), 0.6s full
  beam that destroys all Glorps (all layers, full points) and enemy shots it touches, 20 boss damage (a
  third), then it narrows. After-effect (user's design, replaced spirals): 4 vertical sine waves (white,
  yellow, blue) inside the beam's width that spring loose (frequency drops), thin out and fade over 1s;
  the same waves play reversed during the charge. The fighter can move again once the beam has faded.
  Online: beam state (t, x, y) is in the snapshots.
- Glorp animation (2026-12-01): 24 vector frames (travelling wave down tapered tentacles, body squash).
  form.anim counts swim strokes and runs all the time (also intro and pause, user's request) at
  0.55 + speed/110 strokes/s; each Glorp is out of step by its row/col. Canvas shadowBlur removed from
  shots and HUD pips (slow on phones; user saw stutter with many Glorps).
- Sound (2026-12-01, user chose option 1 of 3): all effects synthesized with Web Audio in `js/sound.js`
  (no files), started on the first key/tap; M key or the speaker button mutes (remembered). Sounds go
  through the fx event channel (`sfx()`), so the online guest hears them too. No music yet.

## TODO
- Feedback from the user's phone test (joystick feel, difficulty).

## 2026-12-30 persistent hosting
- User approved shared Caddy and independent systemd user services. Bun 1.5.0 installed for daemon-gpt and Star Siege staged outside Git. Local signaling smoke test passed.
- Public HTTPS health, Caddy, coturn and linger confirmed. Relay traffic and reboot still unverified. Future approved updates use server/deploy.sh.

## 2026-12-30 private invitations
- Keep Quick Play. Create Game renders an invitation with vendored MIT QRCode.js 1.0.0 and offers Copy Link. Scanning auto-joins as saved pilot or Pilot.
- Single-use random room IDs in URL fragments expire after 10 minutes or host departure. Separate protocol from public matchmaking. Deploy server/signal.js before using invitations.
- Local Chromium decoded the rendered QR, connected two WebRTC peers and rejected reuse. Bun tests cover room isolation, cancellation and public matching.

## 2026-12-31 invitation-only multiplayer
- Supersedes Quick Play and saved names. The online button creates a room directly. Host is Player 1, guest Player 2. Server rejects legacy public joins. Invitation messages remain compatible with v0.41.
- Landscape phones use a full-height QR with side controls. Desktop keeps stacked controls. Inline Google Material Icons are covered by MATERIAL-ICONS-LICENSE.txt.
- Tested room isolation, legacy rejection, cancellation, TURN credential issuance, QR decoding on desktop and phone layouts, and two-tab WebRTC.

## 2026-12-31 invitation layout
- Landscape uses equal inline icon buttons and safe-area-aware vertical gaps. Show moving game stars without touch controls. Reuse the one-hit Glorp frames over the high-error-correction QR.
- Tested rendered invitation decoding at five viewport sizes and two-tab WebRTC in Chromium. Physical iPhone Safari remains untested. Existing Home Screen web app mode avoids Safari toolbars.

## 2026-12-31 invitation refinement
- Stack Scan to join, remaining minutes, Copy Link and Back on the left. The QR on the right has rounded outer corners and a four-module quiet zone calculated from the vendored QRCode.js matrix.
- Countdown uses elapsed time since invite receipt so a background tab catches up. Server still enforces the ten-minute deadline. Chromium scans and simulated minute transitions passed.

## 2026-12-31 compact QR border
- Reduced white padding by 62.5% at fixed outer size. This leaves less than the usual four-module quiet zone. Chromium screenshots decoded at four sizes, physical camera performance remains unverified.
- Reduced the outer QR corner radius from 5% to 2% while keeping the compact padding.

## 2026-12-31 beam cannon
- Five charges with blue lights on the ship-colored cannon. Three seconds between triggers per player, tracked on the host and sent in snapshots. Touch shows a clockwise cooldown sweep and keyboard play shows remaining seconds.
- Charge and its sound take 0.2s. Movement resumes at 0.8s when the full blast ends. Fade and one-second waves continue at the firing position. Empty cannons eject then, using a reliable co-op effect.
- Chromium checks covered solo, local co-op and two WebRTC tabs including guest cooldown and ejection on both peers.

## 2026-12-31 Twin Rail
- Selected concept B replaces the five-charge cannon. Three bright vertical blue lights drain from the top. Ice and amber rails share the same firing point and ejection pivot. Cooldown and aftermath unchanged.
- Verified charge cap, firing origin, timing and ejection in Chromium solo and local co-op. Two WebRTC tabs confirmed guest cooldown and ejection on both peers.
- BEAM aligns to the safe right edge with Pause. It shrinks on short landscape screens to stay clear of Fire and Pause even at maximum pulse.
- Beam pickups reuse the glowing blue charge light. Doubled their share of drops to 20% for Glorps and 24% for the boss, reducing shot-slot drops only. Overall drop frequency is unchanged.

## 2027-01-01 shield defense
- First projectile contact starts 1.5 seconds of protection. Absorb all touching shots, including simultaneous hits, without extending the timer. Ramming still hurts. A pickup during defense arms the next shield.
- Counter-rotating sine waves stay bright during defense, then expand about 10 pixels and fade for 0.38 seconds without protection. Co-op snapshots carry the field age and impact point.
- Chromium solo and local co-op checks passed for clustered hits, pause, snapshot restore, expiry, damage during fade and rearming.
- Shield and pickup share bright green. Active currents use 17 and 23 oscillations per ring, faster phase motion and thinner strokes. Timing and collision rules unchanged.
- Twin Rail side tips now align with the center nose at y = -6. The beam origin and charge glow follow the shorter rails on both fighters.
