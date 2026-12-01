import { input, initInput, pollInput } from './input.js';
import { buildSprites, SIZE } from './sprites.js';
import { buildVectorSprites } from './sprites-vector.js';
import { VERSION } from './version.js';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------
const W = 800; // logical playfield size (16:9), scaled to fit the screen
const H = 450;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let scale = 1;

function resize() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  const cssW = Math.floor(W * s);
  const cssH = Math.floor(H * s);
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  const dpr = Math.min(devicePixelRatio || 1, 3);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  scale = canvas.width / W;
  if (!RETRO) SPR = buildVectorSprites(SPRITE_SIZES, scale);
}

// Smooth vector art by default; ?retro switches back to the original pixel art.
const RETRO = new URLSearchParams(location.search).has('retro');
let SPR = RETRO ? buildSprites() : null;
canvas.style.imageRendering = RETRO ? 'pixelated' : 'auto';

const P_PX = 3; // screen pixels per sprite pixel
const A_PX = 3;
const B_PX = 4;
const PW = SIZE.player.w * P_PX;
const PH = SIZE.player.h * P_PX;
const AW = SIZE.alien.w * A_PX;
const AH = SIZE.alien.h * A_PX;
const BW = SIZE.boss.w * B_PX;
const BH = SIZE.boss.h * B_PX;

const SPRITE_SIZES = {
  player: { w: PW, h: PH },
  alien: { w: AW, h: AH },
  alienScale: [1, 1.12, 1.24],
  boss: { w: BW, h: BH },
};
addEventListener('resize', resize);
resize();

const SX = 50; // alien grid spacing
const SY = 38;
const PY_MIN = H / 2; // the fighter can move anywhere in the bottom half
const GROUND = H - 4; // a Glorp touching this line means game over
const PY_MAX = H - 12 - PH;
const PLAYER_SPEED = 290;
// Classic shot "slots": only G.slots of your shots exist at once (2 at the start, bonus
// items add more, up to 8). A slot frees up when its shot hits something or leaves the
// screen. Shots alternate between the left and right wing tips. The short cooldown keeps
// a held fire button from emptying all slots in the same instant.
const START_SHOT_SLOTS = 2; // bonus items raise this up to MAX_SHOT_SLOTS
const MAX_SHOT_SLOTS = 8;
const FIRE_COOLDOWN = 0.12;
const WING_TIPS = [1.5 * P_PX, (SIZE.player.w - 1.5) * P_PX]; // centre of the wing-tip columns
const WING_TOP = 5 * P_PX; // first row of the wing tips
const SHOT_SPEED = 340; // px per second
const START_LIVES = 3;
const MAX_LIVES = 5;

// Bonus items. A Glorp sometimes drops one when it dies; each hit on the boss may drop one.
// shot = one more shot slot (up to 8), shield = blocks one enemy projectile, life = 1UP.
const ITEM_R = 10;
const ITEM_FALL = 75; // px per second
const ALIEN_DROP_CHANCE = 0.084;
const ALIEN_DROPS = { shot: 0.54, shield: 0.42, life: 0.04 };
const BOSS_DROP_CHANCE = 0.07; // per hit: about 4 items over the whole fight
const BOSS_DROPS = { shot: 0.5, shield: 0.49, life: 0.01 };
const SHIELD_R = 27;
const SHIELD_POP = 0.8; // seconds the shield takes to tear apart when it is hit

// Levels 1-5: alien waves. Level 6 is the boss.
const LEVELS = [
  // types: one per row, top to bottom. 0 = green (1 hit), 1 = yellow (2 hits), 2 = purple (3 hits)
  { rows: 3, cols: 6, types: [1, 0, 0], speed: 33, fireEvery: 1.7, shotSpeed: 160, maxShots: 2, drop: 16 },
  { rows: 3, cols: 8, types: [2, 1, 0], speed: 39, fireEvery: 1.4, shotSpeed: 175, maxShots: 3, drop: 17 },
  { rows: 4, cols: 8, types: [2, 1, 0, 0], speed: 45, fireEvery: 1.2, shotSpeed: 190, maxShots: 3, drop: 18 },
  { rows: 4, cols: 9, types: [2, 1, 1, 0], speed: 51, fireEvery: 1.0, shotSpeed: 205, maxShots: 4, drop: 19 },
  { rows: 5, cols: 9, types: [2, 2, 1, 0, 0], speed: 57, fireEvery: 0.85, shotSpeed: 220, maxShots: 5, drop: 20 },
];
const BOSS_LEVEL = LEVELS.length + 1;
// Points for breaking each layer: a purple Glorp is worth 30 + 20 + 10 in total.
const POINTS = [10, 20, 30];
// Tougher Glorps are a bit bigger. A hit cracks off the outer shell and the Glorp
// shrinks to the next type down: purple -> yellow -> green -> gone.
const ALIEN_SCALE = SPRITE_SIZES.alienScale;
const BOSS_HP = 60;
const BOSS_SHOT_SCALE = 0.85; // boss shots are 15% slower than originally tuned, easier to dodge

// The dev preview lives under /dev/ on GitHub Pages; it gets a label and its own best score.
const IS_DEV = /\/dev\/?$/.test(location.pathname.replace(/index\.html$/, ''));
const HI_KEY = IS_DEV ? 'star-siege-hi-dev' : 'star-siege-hi';

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// Testing helpers: ?level=6 starts at that level, ?god makes the fighter invincible.
const params = new URLSearchParams(location.search);
const START_LEVEL = clamp(parseInt(params.get('level'), 10) || 1, 1, BOSS_LEVEL);
const GOD_MODE = params.has('god');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const G = {
  state: 'title', // title | intro | play | clear | dying | bossdown | gameover | victory
  level: 1,
  score: 0,
  hi: Number(localStorage.getItem(HI_KEY)) || 0,
  lives: START_LIVES,
  timer: 0,
  menuLock: 0, // short delay before a menu accepts "start" (avoids instant restarts)
  paused: false,
  shake: 0, // screen shake strength in game px
  screenFlash: 0, // white screen flash opacity
  banner: '',
  subBanner: '',
  time: 0,
  slots: START_SHOT_SLOTS, // shot slots, raised by bonus items
  shield: false,
};

let player;
let aliens = [];
let form;
let boss = null;
let pShots = [];
let eShots = [];
let particles = [];
let alienFireT = 0;
let flashes = []; // muzzle flashes that stick to the fighter or the boss
let blasts = []; // fire-ball explosions and shock rings
let items = []; // falling bonus items
let popups = []; // floating "+1 SHOT" style texts
let shieldPop = null; // the shield rippling away after a hit

const stars = Array.from({ length: 110 }, () => ({
  x: Math.random() * W,
  y: Math.random() * H,
  v: rand(8, 55),
  b: rand(0.25, 1),
}));

function resetPlayer() {
  player = {
    x: W / 2 - PW / 2,
    y: PY_MAX,
    w: PW,
    h: PH,
    cool: 0,
    wing: 0, // 0 = left wing fires next, 1 = right
    inv: 0,
    dead: 0,
    boom: 0, // > 0 while the fighter is blowing up
    boomT: 0,
    glint: 0,
    grace: 0, // short safety window right after the shield pops
  };
}

function newGame() {
  G.score = 0;
  G.lives = START_LIVES;
  G.overrun = false;
  G.paused = false;
  G.slots = START_SHOT_SLOTS;
  G.shield = false;
  particles = [];
  startLevel(START_LEVEL);
}

function startLevel(n) {
  G.level = n;
  G.state = 'intro';
  G.timer = 2.2;
  pShots = [];
  eShots = [];
  aliens = [];
  boss = null;
  flashes = [];
  blasts = [];
  items = [];
  popups = [];
  shieldPop = null;
  G.shake = 0;
  G.screenFlash = 0;
  resetPlayer();

  if (n === BOSS_LEVEL) {
    G.banner = 'FINAL LEVEL';
    G.subBanner = 'The Hive Warden approaches';
    if (G.lives < MAX_LIVES) {
      G.lives += 1;
      G.subBanner += '  -  EXTRA LIFE!';
    }
    boss = {
      x: W / 2 - BW / 2,
      y: 56,
      w: BW,
      h: BH,
      hp: BOSS_HP,
      vx: 0,
      tx: W / 2 - BW / 2,
      retarget: 1,
      fireT: 1.2,
      flash: 0,
      glint: 0,
      jx: 0,
      boomT: 0,
      t: 0,
    };
    return;
  }

  const L = LEVELS[n - 1];
  G.banner = `LEVEL ${n}`;
  G.subBanner = ['Easy does it', 'They brought friends', 'Getting crowded', 'Faster now', 'The last wave'][n - 1];
  for (let row = 0; row < L.rows; row++) {
    for (let col = 0; col < L.cols; col++) {
      const type = L.types[row];
      aliens.push({ row, col, type, alive: true, hit: 0 });
    }
  }
  const gridW = (L.cols - 1) * SX + AW;
  form = { x: (W - gridW) / 2, y: 52, dir: 1, anim: 0, turn: null };
  alienFireT = 1.5;
}

function saveHi() {
  if (G.score > G.hi) {
    G.hi = G.score;
    localStorage.setItem(HI_KEY, String(G.hi));
  }
}

function toMenu(state) {
  saveHi();
  G.state = state;
  G.menuLock = 1.2;
  eShots = [];
  pShots = [];
}

const isMenu = () => ['title', 'gameover', 'victory'].includes(G.state);

initInput({
  isMenu,
  onStart() {
    if (isMenu() && G.menuLock <= 0) newGame();
  },
  onPause() {
    if (!isMenu()) G.paused = !G.paused;
  },
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && !isMenu()) G.paused = true;
});

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------
function explode(x, y, color, n = 16, speed = 150, life = 0.7) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = rand(speed * 0.25, speed);
    particles.push({
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      life: rand(life * 0.5, life),
      max: life,
      color,
      size: Math.random() < 0.3 ? 3 : 2,
    });
  }
}

// A burst of light at a gun, attached to the fighter or the boss so it moves with it.
function addMuzzle(owner, ox, oy, r, color) {
  flashes.push({ owner, ox, oy, r, color, t: 0, max: 0.11 });
}

// A fire ball: expands and fades. `delay` lets a chain of them go off one after another.
function addBlast(x, y, r, delay = 0) {
  blasts.push({ x, y, r, t: -delay, dur: rand(0.35, 0.55) });
}

function addShockRing(x, y, r) {
  blasts.push({ x, y, r, t: 0, dur: 0.9, ring: true });
}

function shake(amount) {
  G.shake = Math.max(G.shake, amount);
}

// Random point that lies on the visible part of a sprite (so explosions follow its shape).
const shapeCache = new WeakMap();
function shapePoint(img, x, y, w, h) {
  let data = shapeCache.get(img);
  if (!data) {
    data = img.getContext('2d').getImageData(0, 0, img.width, img.height);
    shapeCache.set(img, data);
  }
  for (let i = 0; i < 30; i++) {
    const u = Math.random();
    const v = Math.random();
    const px = Math.floor(u * data.width);
    const py = Math.floor(v * data.height);
    if (data.data[(py * data.width + px) * 4 + 3] > 40) return [x + u * w, y + v * h];
  }
  return [x + rand(0.3, 0.7) * w, y + rand(0.3, 0.7) * h];
}

function updateEffects(dt) {
  for (const f of flashes) f.t += dt;
  flashes = flashes.filter((f) => f.t < f.max);
  for (const b of blasts) b.t += dt;
  blasts = blasts.filter((b) => b.t < b.dur);
  G.shake = Math.max(0, G.shake - dt * 9);
  G.screenFlash = Math.max(0, G.screenFlash - dt * 0.9);
  for (const p of popups) {
    p.t += dt;
    p.y -= 28 * dt;
  }
  popups = popups.filter((p) => p.t < 1.1);
  if (shieldPop) {
    shieldPop.t += dt;
    if (shieldPop.t >= SHIELD_POP) shieldPop = null;
  }
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------
function update(dt) {
  G.time += dt;
  for (const s of stars) {
    s.y += s.v * dt;
    if (s.y > H) {
      s.y = 0;
      s.x = Math.random() * W;
    }
  }
  updateParticles(dt);
  if (!G.paused) updateEffects(dt);

  if (isMenu()) {
    G.menuLock -= dt;
    return;
  }
  if (G.paused) return;

  switch (G.state) {
    case 'intro':
      G.timer -= dt;
      updatePlayer(dt, false);
      if (G.timer <= 0) G.state = 'play';
      break;
    case 'play':
      updatePlayer(dt, true);
      updateShots(dt);
      updateItems(dt);
      if (boss) updateBoss(dt);
      else updateAliens(dt);
      collide();
      if (G.state === 'play' && !boss && aliens.every((a) => !a.alive)) levelClear();
      break;
    case 'clear':
      G.timer -= dt;
      updatePlayer(dt, false);
      updateShots(dt);
      updateItems(dt);
      if (G.timer <= 0) startLevel(G.level + 1);
      break;
    case 'dying':
      G.timer -= dt;
      updatePlayer(dt, false);
      updateShots(dt);
      if (boss) updateBoss(dt); // it stops firing once the fighter is gone
      else updateAliens(dt, false);
      if (G.timer <= 0) toMenu('gameover');
      break;
    case 'bossdown':
      updateBossDown(dt);
      updatePlayer(dt, false);
      updateShots(dt);
      break;
    default:
      break;
  }
}

function updateParticles(dt) {
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 1 - 1.5 * dt;
    p.vy *= 1 - 1.5 * dt;
    p.life -= dt;
  }
  particles = particles.filter((p) => p.life > 0);
}

const PLAYER_BOOM = 0.9; // seconds of small blasts before the fighter breaks apart

function updatePlayer(dt, canFire) {
  player.glint = Math.max(0, player.glint - dt);
  if (player.boom > 0) {
    player.boom -= dt;
    player.boomT -= dt;
    if (player.boomT <= 0) {
      const [bx, by] = shapePoint(SPR.player, player.x, player.y, PW, PH);
      addBlast(bx, by, rand(11, 17));
      player.boomT = rand(0.05, 0.09);
    }
    if (player.boom <= 0) {
      const cx = player.x + PW / 2;
      const cy = player.y + PH / 2;
      addBlast(cx, cy, 34);
      addBlast(cx - 10, cy + 3, 18, 0.08);
      addBlast(cx + 10, cy + 2, 18, 0.14);
      explode(cx, cy, '#8fe3ff', 34, 220, 1.1);
      explode(cx, cy, '#ffb347', 18, 160, 0.9);
      explode(cx, cy, '#ffffff', 14, 120, 0.8);
      shake(5);
    }
  }
  if (player.dead > 0) {
    player.dead -= dt;
    if (player.dead <= 0) {
      resetPlayer();
      player.inv = 2;
    }
    return;
  }
  player.x = clamp(player.x + input.x * PLAYER_SPEED * dt, 8, W - 8 - PW);
  player.y = clamp(player.y + input.y * PLAYER_SPEED * 0.7 * dt, PY_MIN, PY_MAX);
  player.inv = Math.max(0, player.inv - dt);
  player.grace = Math.max(0, player.grace - dt);
  player.cool -= dt;

  if (canFire && input.fire && player.cool <= 0 && pShots.length < G.slots) {
    const tipX = player.x + WING_TIPS[player.wing];
    pShots.push({ x: tipX - 1.5, y: player.y + WING_TOP - 10, w: 3, h: 11, vy: -SHOT_SPEED });
    addMuzzle('player', WING_TIPS[player.wing], WING_TOP - 1, 10, '#7fd8ff');
    player.glint = 0.09;
    player.wing = 1 - player.wing;
    player.cool = FIRE_COOLDOWN;
  }
}

function updateShots(dt) {
  for (const s of pShots) s.y += s.vy * dt;
  for (const s of eShots) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
  }
  pShots = pShots.filter((s) => s.y + s.h > 0);
  eShots = eShots.filter((s) => s.y < H && s.x > -20 && s.x < W + 20);
}

function alienRect(a) {
  const k = ALIEN_SCALE[a.type];
  const w = AW * k;
  const h = AH * k;
  return { x: form.x + a.col * SX + (AW - w) / 2, y: form.y + a.row * SY + (AH - h) / 2, w, h };
}

function updateAliens(dt, canFire = true) {
  const L = LEVELS[G.level - 1];
  const alive = aliens.filter((a) => a.alive);
  if (!alive.length) return;

  // The swarm speeds up as it thins out.
  const frac = 1 - alive.length / aliens.length;
  const speed = L.speed * (1 + 1.3 * frac);
  // At the edges the swarm makes a smooth U-turn instead of a sharp step: its sideways
  // speed eases to zero and reverses (cosine) while it glides down by `drop` (eased),
  // so the path has rounded corners.
  if (form.turn) {
    const tr = form.turn;
    const p0 = tr.t / tr.dur;
    tr.t = Math.min(tr.dur, tr.t + dt);
    const p = tr.t / tr.dur;
    form.x += tr.dir * speed * Math.cos((Math.PI * (p0 + p)) / 2) * dt;
    form.y += (tr.drop * (Math.cos(Math.PI * p0) - Math.cos(Math.PI * p))) / 2;
    if (p >= 1) {
      form.dir = -tr.dir;
      form.turn = null;
    }
  } else {
    form.x += form.dir * speed * dt;
  }
  form.anim += dt * (1.2 + speed / 35);

  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const a of alive) {
    const r = alienRect(a);
    minX = Math.min(minX, r.x);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
    a.hit = Math.max(0, a.hit - dt);
  }
  if (!form.turn) {
    // Start turning early enough that the outward swing of the curve ends at the edge.
    const dur = 0.45 + L.drop / 40;
    const reach = (speed * dur) / Math.PI;
    if ((form.dir > 0 && maxX + reach >= W - 10) || (form.dir < 0 && minX - reach <= 10)) {
      form.turn = { t: 0, dur, dir: form.dir, drop: L.drop };
    }
  }
  // Safety net in case the swarm sped up mid-turn
  if (maxX > W - 4) form.x -= maxX - (W - 4);
  if (minX < 4) form.x += 4 - minX;

  if (!canFire) return;

  // A Glorp reaching the ground ends the game, no matter how many lives are left.
  if (maxY >= GROUND) {
    overrun();
    return;
  }

  alienFireT -= dt;
  if (alienFireT <= 0) {
    alienFireT = L.fireEvery * rand(0.6, 1.4);
    if (eShots.length >= L.maxShots || player.dead > 0) return;

    // Only the lowest alien of a column can shoot.
    const bottom = new Map();
    for (const a of alive) {
      const cur = bottom.get(a.col);
      if (!cur || a.row > cur.row) bottom.set(a.col, a);
    }
    const shooters = [...bottom.values()];
    let shooter;
    if (Math.random() < 0.4) {
      const px = player.x + PW / 2;
      shooter = shooters.reduce((best, a) => {
        const ar = alienRect(a);
        const d = Math.abs(ar.x + ar.w / 2 - px);
        return !best || d < best.d ? { a, d } : best;
      }, null).a;
    } else {
      shooter = shooters[Math.floor(Math.random() * shooters.length)];
    }
    const r = alienRect(shooter);
    eShots.push({ x: r.x + r.w / 2 - 2, y: r.y + r.h - 4, w: 4, h: 12, vx: 0, vy: L.shotSpeed, kind: 'zig' });
  }
}

function updateBoss(dt) {
  const b = boss;
  const phase2 = b.hp <= BOSS_HP / 2;
  b.t += dt;
  b.flash = Math.max(0, b.flash - dt);
  b.glint = Math.max(0, b.glint - dt);

  // Agile movement: pick a new target spot often, sometimes right above the player.
  b.retarget -= dt;
  if (b.retarget <= 0) {
    if (Math.random() < 0.35) b.tx = player.x + PW / 2 - b.w / 2;
    else b.tx = rand(16, W - 16 - b.w);
    b.tx = clamp(b.tx, 16, W - 16 - b.w);
    b.retarget = phase2 ? rand(0.35, 1.0) : rand(0.7, 1.6);
  }
  const maxV = phase2 ? 360 : 250;
  const accel = phase2 ? 1500 : 950;
  const want = clamp((b.tx - b.x) * 4, -maxV, maxV);
  b.vx += clamp(want - b.vx, -accel * dt, accel * dt);
  b.x = clamp(b.x + b.vx * dt, 8, W - 8 - b.w);
  b.y = 56 + Math.sin(b.t * 1.7) * 10;

  b.fireT -= dt;
  if (b.fireT <= 0 && player.dead <= 0) {
    bossAttack(phase2);
    b.fireT = phase2 ? rand(0.4, 0.7) : rand(0.65, 1.05);
  }
}

function bossAttack(phase2) {
  const b = boss;
  const cx = b.x + b.w / 2;
  const by = b.y + b.h - 6;
  const muzzles = new Set();
  const orb = (x, y, angle, speed) => {
    const key = `${x - b.x},${y - b.y}`;
    if (!muzzles.has(key)) {
      muzzles.add(key);
      addMuzzle('boss', x - b.x, y - b.y, 14, '#ff5ad8');
    }
    eShots.push({
      x: x - 4,
      y: y - 4,
      w: 8,
      h: 8,
      vx: Math.sin(angle) * speed * BOSS_SHOT_SCALE,
      vy: Math.cos(angle) * speed * BOSS_SHOT_SCALE,
      kind: 'orb',
    });
  };
  b.glint = 0.13;
  const r = Math.random();
  if (r < 0.4) {
    // Aimed shot(s)
    const aim = Math.atan2(player.x + PW / 2 - cx, player.y + PH / 2 - by);
    if (phase2) {
      orb(cx, by, aim - 0.12, 270);
      orb(cx, by, aim + 0.12, 270);
    } else {
      orb(cx, by, aim, 250);
    }
  } else if (r < 0.75) {
    // Fan
    const n = phase2 ? 5 : 3;
    for (let i = 0; i < n; i++) orb(cx, by, (i - (n - 1) / 2) * 0.24, 210);
  } else {
    // Twin cannons, straight down and fast
    const off = 3.5 * B_PX;
    orb(b.x + off, by, 0, 310);
    orb(b.x + b.w - off, by, 0, 310);
    if (phase2) orb(cx, by, 0, 310);
  }
}

// The finale: a long chain of fire balls over the boss, then one big explosion.
const BOSS_GONE_AT = 4.6; // seconds after the fatal hit
const VICTORY_AT = 7.2;

function updateBossDown(dt) {
  G.timer += dt; // counts up here
  if (boss) {
    boss.t += dt;
    boss.flash = Math.max(0, boss.flash - dt);
    boss.y += 7 * dt; // sinks a little while it breaks up
    boss.jx = rand(-1, 1) * (1 + G.timer * 0.6); // trembles harder and harder

    boss.boomT -= dt;
    if (boss.boomT <= 0) {
      const [bx, by] = shapePoint(SPR.boss, boss.x, boss.y, BW, BH);
      addBlast(bx, by, rand(16, 30));
      if (Math.random() < 0.4) {
        const [bx2, by2] = shapePoint(SPR.boss, boss.x, boss.y, BW, BH);
        addBlast(bx2, by2, rand(12, 22), 0.06);
      }
      if (Math.random() < 0.35) {
        const colors = ['#ffd23c', '#ff9a3c', '#ff4d4d', '#b04cff'];
        explode(bx, by, colors[Math.floor(Math.random() * colors.length)], 10, 120, 0.6);
      }
      if (Math.random() < 0.3) boss.flash = 0.05;
      if (Math.random() < 0.2) shake(2.5);
      // Blasts come faster as the end nears.
      boss.boomT = Math.max(0.04, 0.16 - G.timer * 0.028) * rand(0.7, 1.3);
    }

    if (G.timer >= BOSS_GONE_AT) {
      const cx = boss.x + boss.w / 2;
      const cy = boss.y + boss.h / 2;
      G.screenFlash = Math.max(G.screenFlash, 0.28);
      shake(11);
      addShockRing(cx, cy, 220);
      addBlast(cx, cy, 80);
      for (let i = 0; i < 14; i++) {
        addBlast(cx + rand(-80, 80), cy + rand(-35, 35), rand(24, 44), rand(0.05, 0.8));
      }
      explode(cx, cy, '#ffffff', 60, 340, 1.3);
      explode(cx, cy, '#ffd23c', 60, 280, 1.6);
      explode(cx, cy, '#ff9a3c', 40, 220, 1.8);
      explode(cx, cy, '#b04cff', 50, 200, 2);
      boss = null;
    }
  }
  if (G.timer >= VICTORY_AT) toMenu('victory');
}

function hitbox(p) {
  return { x: p.x + 7, y: p.y + 6, w: p.w - 14, h: p.h - 8 };
}

function collide() {
  // Player shots vs aliens / boss
  for (const s of pShots) {
    if (boss) {
      if (boss.hp <= 0) continue;
      const bb = { x: boss.x + 8, y: boss.y + 8, w: boss.w - 16, h: boss.h - 12 };
      if (overlap(s, bb)) {
        s.dead = true;
        boss.hp -= 1;
        boss.flash = 0.07;
        G.score += 10;
        explode(s.x, s.y, '#ffe66b', 6, 90, 0.35);
        if (boss.hp <= 0) bossDefeated();
        else if (Math.random() < BOSS_DROP_CHANCE) dropItem(s.x + s.w / 2, s.y, BOSS_DROPS);
      }
      continue;
    }
    for (const a of aliens) {
      if (!a.alive) continue;
      const r = alienRect(a);
      if (overlap(s, r)) {
        s.dead = true;
        hitAlien(a, r);
        break;
      }
    }
  }
  pShots = pShots.filter((s) => !s.dead);

  if (G.state !== 'play' || player.dead > 0 || player.inv > 0) return;
  const hb = hitbox(player);

  for (const s of eShots) {
    if (player.grace > 0) break;
    if (G.shield && shieldHit(s)) {
      s.dead = true;
      popShield(s.x + s.w / 2, s.y + s.h / 2);
      continue;
    }
    if (overlap(s, hb)) {
      // Only the shot that hit is used up; the others keep flying.
      s.dead = true;
      killPlayer();
      break;
    }
  }
  eShots = eShots.filter((s) => !s.dead);
  if (player.dead > 0) return;
  if (boss && overlap(hb, { x: boss.x + 8, y: boss.y + 8, w: boss.w - 16, h: boss.h - 12 })) {
    killPlayer();
    return;
  }
  for (const a of aliens) {
    if (!a.alive) continue;
    const r = alienRect(a);
    if (overlap(hb, r)) {
      // Ramming: the Glorp dies too, whatever shell it had left.
      a.alive = false;
      explode(r.x + r.w / 2, r.y + r.h / 2, SPR.alienColors[a.type], 22);
      killPlayer();
      return;
    }
  }
}

function hitAlien(a, r) {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const color = SPR.alienColors[a.type];
  G.score += POINTS[a.type];
  if (a.type > 0) {
    // The outer shell cracks off in big shards; a smaller Glorp is left inside.
    explode(cx, cy, color, 12, 110, 0.5);
    for (let i = 0; i < 9; i++) {
      const ang = Math.random() * Math.PI * 2;
      const v = rand(60, 150);
      particles.push({
        x: cx + Math.cos(ang) * r.w * 0.35,
        y: cy + Math.sin(ang) * r.h * 0.35,
        vx: Math.cos(ang) * v,
        vy: Math.sin(ang) * v,
        life: rand(0.4, 0.75),
        max: 0.75,
        color,
        size: 4,
      });
    }
    a.type -= 1;
    a.hit = 0.1;
  } else {
    a.alive = false;
    explode(cx, cy, color, 18);
    if (Math.random() < ALIEN_DROP_CHANCE) dropItem(cx, cy, ALIEN_DROPS);
  }
}

// ---------------------------------------------------------------------------
// Bonus items and the shield
// ---------------------------------------------------------------------------
function dropItem(x, y, table) {
  let r = Math.random();
  let kind = 'shot';
  for (const [k, p] of Object.entries(table)) {
    if (r < p) {
      kind = k;
      break;
    }
    r -= p;
  }
  items.push({ kind, x: clamp(x, ITEM_R + 4, W - ITEM_R - 4), y, t: Math.random() * 6 });
}

function updateItems(dt) {
  const alive = player.dead <= 0 && player.boom <= 0;
  const reach = { x: player.x - 2, y: player.y - 2, w: PW + 4, h: PH + 4 };
  for (const it of items) {
    it.t += dt;
    it.y += ITEM_FALL * dt;
    const box = { x: it.x - ITEM_R, y: it.y - ITEM_R, w: ITEM_R * 2, h: ITEM_R * 2 };
    if (alive && overlap(box, reach)) {
      it.dead = true;
      collect(it);
    }
  }
  items = items.filter((it) => !it.dead && it.y - ITEM_R < H);
}

function popup(str, color) {
  popups.push({ str, color, x: player.x + PW / 2, y: player.y - 8, t: 0 });
}

function collect(it) {
  const color = ITEM_COLORS[it.kind];
  explode(it.x, it.y, color, 10, 90, 0.4);
  if (it.kind === 'shot') {
    if (G.slots < MAX_SHOT_SLOTS) {
      G.slots += 1;
      popup(`+1 SHOT (${G.slots})`, color);
    } else {
      G.score += 50;
      popup('SHOTS MAX +50', color);
    }
  } else if (it.kind === 'shield') {
    if (!G.shield) {
      G.shield = true;
      shieldPop = null;
      popup('SHIELD', color);
    } else {
      G.score += 50;
      popup('+50', color);
    }
  } else if (G.lives < MAX_LIVES) {
    G.lives += 1;
    popup('1UP', color);
  } else {
    G.score += 200;
    popup('+200', color);
  }
}

function shieldCenter() {
  return [player.x + PW / 2, player.y + PH / 2 + 1];
}

function shieldHit(s) {
  const [cx, cy] = shieldCenter();
  const nx = clamp(cx, s.x, s.x + s.w);
  const ny = clamp(cy, s.y, s.y + s.h);
  return Math.hypot(nx - cx, ny - cy) < SHIELD_R;
}

// The shield takes the hit and ripples away from the point of impact.
function popShield(hx, hy) {
  const [cx, cy] = shieldCenter();
  const d = Math.hypot(hx - cx, hy - cy) || 1;
  const k = Math.min(1, SHIELD_R / d);
  G.shield = false;
  player.grace = 0.35;
  shieldPop = { t: 0, hx: cx + (hx - cx) * k - player.x, hy: cy + (hy - cy) * k - player.y };
  explode(cx + (hx - cx) * k, cy + (hy - cy) * k, '#bfe6ff', 16, 150, 0.5);
  shake(3);
}

// A Glorp touched the ground: game over straight away.
function overrun() {
  if (GOD_MODE) return;
  G.overrun = true;
  G.lives = 0;
  if (player.dead <= 0) {
    player.boom = PLAYER_BOOM;
    player.boomT = 0;
    addBlast(player.x + PW / 2, player.y + PH / 2, 18);
  }
  player.dead = Infinity;
  shake(6);
  G.state = 'dying';
  G.timer = PLAYER_BOOM + 2.2;
}

function killPlayer() {
  if (GOD_MODE) return;
  // First a quick chain of fire balls over the fighter, then it breaks apart (see updatePlayer).
  player.boom = PLAYER_BOOM;
  player.boomT = 0;
  addBlast(player.x + PW / 2, player.y + PH / 2, 18);
  shake(3);
  G.lives = Math.max(0, G.lives - 1);
  // Losing the fighter costs the shield and two of the bonus shot slots.
  G.shield = false;
  shieldPop = null;
  G.slots = Math.max(START_SHOT_SLOTS, G.slots - 2);
  if (G.lives <= 0) {
    player.dead = Infinity;
    G.state = 'dying';
    G.timer = PLAYER_BOOM + 2;
  } else {
    player.dead = PLAYER_BOOM + 1.1;
  }
}

function levelClear() {
  const bonus = 100 * G.level;
  G.score += bonus;
  G.state = 'clear';
  G.timer = 2;
  G.banner = `LEVEL ${G.level} CLEAR`;
  G.subBanner = `Bonus +${bonus}`;
  eShots = [];
}

function bossDefeated() {
  G.score += 2000;
  G.state = 'bossdown';
  G.timer = 0;
  eShots = [];
  pShots = [];
  // Mild white flash and a shake: something big just happened.
  G.screenFlash = 0.25;
  shake(7);
  boss.glint = 0;
  addBlast(boss.x + boss.w / 2, boss.y + boss.h / 2, 30);
}

// ---------------------------------------------------------------------------
// Draw
// ---------------------------------------------------------------------------
const FONT = 'ui-monospace, "Cascadia Mono", Menlo, Consolas, "Courier New", monospace';

function text(str, x, y, size, color, align = 'center', glow = 0) {
  ctx.font = `bold ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = glow;
  }
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
}

function draw() {
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = !RETRO;

  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  for (const s of stars) {
    ctx.fillStyle = `rgba(200, 220, 255, ${s.b})`;
    const sz = s.v > 40 ? 2 : 1;
    ctx.fillRect(s.x, s.y, sz, sz);
  }

  if (G.state === 'title') {
    drawTitle();
    drawParticles();
    return;
  }

  ctx.save();
  if (G.shake > 0) ctx.translate(rand(-G.shake, G.shake), rand(-G.shake, G.shake));
  drawAliens();
  drawBoss();
  drawItems();
  drawPlayer();
  drawShots();
  drawParticles();
  drawLights();
  drawPopups();
  ctx.restore();
  drawHud();
  if (G.screenFlash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${G.screenFlash})`;
    ctx.fillRect(0, 0, W, H);
  }
  drawOverlay();
}

// Draw a sprite again on top of itself with additive light: makes it "glisten".
function drawGlint(img, x, y, w, h, amount) {
  if (amount <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = clamp(amount, 0, 1);
  ctx.drawImage(img, x, y, w, h);
  ctx.restore();
}

function drawLights() {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Muzzle flashes: a soft glow with a small star-shaped glint
  for (const f of flashes) {
    const o = f.owner === 'boss' ? boss : player;
    if (!o || (f.owner === 'player' && player.dead > 0)) continue;
    const x = o.x + (o.jx || 0) + f.ox;
    const y = o.y + f.oy;
    const k = 1 - f.t / f.max;
    const r = f.r * (0.7 + 0.5 * (f.t / f.max));
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255, 255, 255, ${k})`);
    g.addColorStop(0.35, f.color);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = k;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - r * 1.3, y - 0.5, r * 2.6, 1);
    ctx.fillRect(x - 0.5, y - r * 1.3, 1, r * 2.6);
  }

  // Fire balls and shock rings
  for (const b of blasts) {
    if (b.t < 0) continue;
    const p = b.t / b.dur;
    const k = 1 - p;
    if (b.ring) {
      ctx.globalAlpha = k * 0.8;
      ctx.strokeStyle = '#ffe6a8';
      ctx.lineWidth = 3 * k + 1;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * (1 - (1 - p) * (1 - p)), 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }
    const r = b.r * (0.35 + 0.65 * (1 - (1 - p) * (1 - p)));
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.25, 'rgba(255, 243, 166, 0.95)');
    g.addColorStop(0.55, 'rgba(255, 154, 60, 0.75)');
    g.addColorStop(0.8, 'rgba(255, 77, 77, 0.35)');
    g.addColorStop(1, 'rgba(255, 77, 77, 0)');
    ctx.globalAlpha = k;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawAliens() {
  if (!aliens.length) return;
  const frame = Math.floor(form.anim) % 2;
  for (const a of aliens) {
    if (!a.alive) continue;
    const r = alienRect(a);
    const img = SPR.alien[a.type][frame];
    ctx.drawImage(img, r.x, r.y, r.w, r.h);
    if (a.hit > 0) drawGlint(img, r.x, r.y, r.w, r.h, (a.hit / 0.1) * 0.8);
  }
}

function drawBoss() {
  if (!boss) return;
  const bx = boss.x + boss.jx;
  ctx.drawImage(boss.flash > 0 ? SPR.bossFlash : SPR.boss, bx, boss.y, BW, BH);
  drawGlint(SPR.boss, bx, boss.y, BW, BH, (boss.glint / 0.13) * 0.45);

  if (G.state === 'play' || G.state === 'intro') {
    // Health bar
    const bw = 300;
    const x = W / 2 - bw / 2;
    const y = 34;
    const f = Math.max(0, boss.hp) / BOSS_HP;
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(x, y, bw, 7);
    ctx.fillStyle = f > 0.5 ? '#b04cff' : '#ff4d4d';
    ctx.fillRect(x, y, bw * f, 7);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 0.5, y - 0.5, bw + 1, 8);
  }
}

function drawPlayer() {
  if (player.boom > 0) {
    // Burning and flickering while the blasts go off
    ctx.drawImage(SPR.player, player.x, player.y, PW, PH);
    drawGlint(SPR.player, player.x, player.y, PW, PH, Math.floor(G.time * 30) % 2 ? 0.45 : 0.1);
    return;
  }
  if (player.dead > 0) return;
  if (player.inv > 0 && Math.floor(player.inv * 12) % 2 === 0) {
    // Blinking after a respawn: the ship flickers, the shield stays steady.
    if (G.shield) drawShield();
    return;
  }
  // Engine flame
  const fl = 4 + Math.random() * 5;
  ctx.fillStyle = '#ffb347';
  ctx.fillRect(player.x + PW / 2 - 3, player.y + PH - 1, 6, fl);
  ctx.fillStyle = '#fff3c4';
  ctx.fillRect(player.x + PW / 2 - 1, player.y + PH - 1, 2, fl * 0.6);
  ctx.drawImage(SPR.player, player.x, player.y, PW, PH);
  drawGlint(SPR.player, player.x, player.y, PW, PH, (player.glint / 0.09) * 0.55);
  if (G.shield) drawShield();
  if (shieldPop) drawShieldPop();
}

// The shield is invisible most of the time. Every SHIELD_CYCLE seconds a flicker of
// lightning-like sine waves washes along one side of it (a different side each time),
// glows up and fades out again.
const SHIELD_CYCLE = 1.7;
const SHIELD_SHOW = 0.75; // part of each cycle the waves are visible
const hash = (n) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

// One wavy line along the circle from angle a0 to a1. `alphaAt(s)` (s = 0..1 along
// the arc) sets the brightness of each piece; `wob` adds random jitter (for the rip).
function waveLine(cx, cy, r, a0, a1, amp, k, phase, alphaAt, width, color, wob = 0, gaps = 0) {
  const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 0.035));
  let px = 0;
  let py = 0;
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const a = a0 + (a1 - a0) * s;
    const rr = r + amp * Math.sin(k * a + phase) + (wob ? rand(-wob, wob) : 0);
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i > 0 && !(gaps && Math.random() < gaps)) {
      const al = alphaAt(s);
      if (al > 0.01) {
        ctx.globalAlpha = Math.min(1, al);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
    }
    px = x;
    py = y;
  }
}

function drawShield() {
  const [cx, cy] = shieldCenter();
  const cycle = Math.floor(G.time / SHIELD_CYCLE);
  const u = (G.time / SHIELD_CYCLE - cycle) / SHIELD_SHOW;
  if (u >= 1) return; // the invisible part of the pulse
  const vis = Math.sin(Math.PI * u) ** 2;
  const side = hash(cycle) * Math.PI * 2 + u * 0.7; // drifts a little while it shows
  const span = 0.9 + hash(cycle + 0.5) * 0.6;
  const a0 = side - span;
  const a1 = side + span;
  const env = (s) => Math.sin(Math.PI * s) ** 1.6 * vis;
  const t = G.time;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  // Soft glow underneath, then two thin crossing waves on top
  ctx.lineCap = 'butt';
  waveLine(cx, cy, SHIELD_R, a0, a1, 1.6, 9, t * 7, (s) => env(s) * 0.25, 3, '#3fa8ff');
  ctx.lineCap = 'round';
  waveLine(cx, cy, SHIELD_R, a0, a1, 2.2, 14, t * 11, (s) => env(s) * 0.9, 1, '#bfeaff');
  waveLine(cx, cy, SHIELD_R, a0, a1, 1.3, 23, -t * 15, (s) => env(s) * 0.6, 0.8, '#ffffff');
  ctx.restore();
}

// Hit: the waves tear right round the circle from the impact point, flicker violently,
// swell outwards and fall apart.
function drawShieldPop() {
  const [cx, cy] = shieldCenter();
  const p = shieldPop.t / SHIELD_POP;
  const hx = player.x + shieldPop.hx;
  const hy = player.y + shieldPop.hy;
  const ha = Math.atan2(hy - cy, hx - cx);
  const spread = Math.PI * Math.min(1, p * 4); // how far round the tear has run
  const r = SHIELD_R * (1 + 0.3 * p);
  const fade = (1 - p) ** 1.2;
  const flicker = () => (Math.random() < 0.4 ? 1 : 0.35);
  const t = G.time;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const dir of [1, -1]) {
    const a1 = ha + dir * spread;
    // brighter near the impact point, and where the tear front is
    const env = (s) => (1 - 0.5 * s) * fade * flicker();
    const amp = 1.5 + 3 * (1 - p);
    ctx.lineCap = 'butt';
    waveLine(cx, cy, r, ha, a1, amp, 8, t * 25, (s) => env(s) * 0.3, 3, '#3fa8ff', 1 * (1 - p), p * 0.7);
    ctx.lineCap = 'round';
    waveLine(cx, cy, r, ha, a1, amp * 1.2, 13, -t * 31, env, 1.2, '#e8f8ff', 1.5 * (1 - p), p * 0.8);
    waveLine(cx, cy, r, ha, a1, amp * 0.7, 21, t * 40, (s) => env(s) * 0.6, 0.8, '#ffffff', 1.2 * (1 - p), p * 0.85);
  }
  // Bright splash where the shot landed
  const fl = Math.max(0, 1 - p * 3);
  if (fl > 0) {
    const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, 14);
    g.addColorStop(0, `rgba(255, 255, 255, ${fl})`);
    g.addColorStop(1, 'rgba(120, 200, 255, 0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(hx, hy, 14, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const ITEM_COLORS = { shot: '#7fd8ff', shield: '#5dffc8', life: '#ffd23c' };

function drawItems() {
  for (const it of items) {
    const color = ITEM_COLORS[it.kind];
    const x = it.x;
    const y = it.y + Math.sin(it.t * 5) * 1.5;
    ctx.save();
    // Glow
    ctx.globalCompositeOperation = 'lighter';
    const glowR = ITEM_R * (1.9 + Math.sin(it.t * 8) * 0.25);
    const g = ctx.createRadialGradient(x, y, 0, x, y, glowR);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, glowR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Token
    ctx.save();
    const body = ctx.createRadialGradient(x - 3, y - 4, 1, x, y, ITEM_R);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.45, color);
    body.addColorStop(1, '#10183a');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x, y, ITEM_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Icon
    ctx.fillStyle = '#05060f';
    ctx.strokeStyle = '#05060f';
    if (it.kind === 'shot') {
      // Two little bolts pointing up
      for (const bx of [x - 3, x + 3]) {
        ctx.beginPath();
        ctx.moveTo(bx, y - 6);
        ctx.lineTo(bx + 2, y - 2.5);
        ctx.lineTo(bx + 1, y - 2.5);
        ctx.lineTo(bx + 1, y + 5);
        ctx.lineTo(bx - 1, y + 5);
        ctx.lineTo(bx - 1, y - 2.5);
        ctx.lineTo(bx - 2, y - 2.5);
        ctx.closePath();
        ctx.fill();
      }
    } else if (it.kind === 'shield') {
      // A small dome over a dot
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(x, y + 2.5, 5.5, Math.PI, 0);
      ctx.stroke();
      ctx.fillRect(x - 6.5, y + 2.5, 13, 1.6);
      ctx.beginPath();
      ctx.arc(x, y + 0.5, 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      text('1UP', x, y + 0.5, 8, '#05060f');
    }
    // Rotating sparkle
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, ITEM_R + 2.5, it.t * 3, it.t * 3 + 0.8);
    ctx.stroke();
    ctx.restore();
  }
}

function drawPopups() {
  for (const p of popups) {
    ctx.globalAlpha = clamp(1.4 - p.t * 1.3, 0, 1);
    text(p.str, p.x, p.y, 13, p.color, 'center', 8);
  }
  ctx.globalAlpha = 1;
}

function drawShots() {
  ctx.shadowBlur = 8;
  ctx.shadowColor = '#7fd8ff';
  ctx.fillStyle = '#e8fbff';
  for (const s of pShots) ctx.fillRect(s.x, s.y, s.w, s.h);

  for (const s of eShots) {
    if (s.kind === 'orb') {
      ctx.shadowColor = '#ff5ad8';
      ctx.fillStyle = '#ffb3f0';
      ctx.beginPath();
      ctx.arc(s.x + 4, s.y + 4, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Little zig-zag bolt
      ctx.shadowColor = '#ffb347';
      ctx.fillStyle = '#ffd27a';
      const wig = Math.floor(G.time * 12 + s.x) % 2 ? 1 : -1;
      ctx.fillRect(s.x + 1 + wig, s.y, 2, 4);
      ctx.fillRect(s.x + 1 - wig, s.y + 4, 2, 4);
      ctx.fillRect(s.x + 1 + wig, s.y + 8, 2, 4);
    }
  }
  ctx.shadowBlur = 0;
}

function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawHud() {
  text(`SCORE ${String(G.score).padStart(5, '0')}`, 14, 16, 16, '#ffffff', 'left');
  text(G.level === BOSS_LEVEL ? 'BOSS' : `LEVEL ${G.level}`, W / 2, 16, 16, '#8fe3ff');
  text(`HI ${String(Math.max(G.hi, G.score)).padStart(5, '0')}`, W - 14 - (input.touch ? 44 : 0), 16, 16, '#ffe66b', 'right');
  // Lives as little ships, bottom-left
  for (let i = 0; i < G.lives; i++) {
    ctx.drawImage(SPR.player, 12 + i * 24, H - 18, 20, 14);
  }
  // Shot slots, bottom-right: lit = ready to fire, dim = shot still in flight
  const slotsX = W - 14 - G.slots * 10;
  text('SHOTS', slotsX - 8, H - 12, 12, '#9aa4c8', 'right');
  for (let i = 0; i < G.slots; i++) {
    const ready = i < G.slots - pShots.length;
    ctx.fillStyle = ready ? '#e8fbff' : 'rgba(232, 251, 255, 0.18)';
    if (ready) {
      ctx.shadowColor = '#7fd8ff';
      ctx.shadowBlur = 6;
    }
    ctx.fillRect(slotsX + i * 10, H - 20, 4, 14);
    ctx.shadowBlur = 0;
  }
  if (IS_DEV) drawDevTag();
}

function drawDevTag() {
  ctx.fillStyle = '#ff9a3c';
  ctx.fillRect(14, 30, 44, 16);
  text('DEV', 36, 39, 12, '#05060f');
}

function drawOverlay() {
  const dim = (a) => {
    ctx.fillStyle = `rgba(5, 6, 15, ${a})`;
    ctx.fillRect(0, 0, W, H);
  };

  if (G.paused) {
    dim(0.6);
    text('PAUSED', W / 2, H / 2 - 10, 40, '#ffffff', 'center', 12);
    text(input.touch ? 'Tap II to resume' : 'Press P to resume', W / 2, H / 2 + 30, 16, '#8fe3ff');
    return;
  }

  if (G.state === 'intro' || G.state === 'clear') {
    const color = G.level === BOSS_LEVEL && G.state === 'intro' ? '#ff5ad8' : '#8fe3ff';
    text(G.banner, W / 2, H / 2 - 14, 40, color, 'center', 16);
    text(G.subBanner, W / 2, H / 2 + 26, 16, '#ffffff');
  } else if (G.state === 'dying') {
    text(G.overrun ? 'THE GLORPS HAVE LANDED' : 'YOUR FIGHTER IS DOWN', W / 2, H / 2, 26, '#ff4d4d', 'center', 12);
  } else if (G.state === 'gameover') {
    dim(0.55);
    text('GAME OVER', W / 2, H / 2 - 50, 48, '#ff4d4d', 'center', 18);
    text(`Score ${G.score}   Best ${G.hi}`, W / 2, H / 2 + 6, 18, '#ffffff');
    if (G.menuLock <= 0 && Math.floor(G.time * 2) % 2 === 0) {
      text(input.touch ? 'TAP TO PLAY AGAIN' : 'PRESS ENTER TO PLAY AGAIN', W / 2, H / 2 + 56, 18, '#ffe66b');
    }
  } else if (G.state === 'victory') {
    dim(0.45);
    text('VICTORY!', W / 2, H / 2 - 60, 52, '#ffe66b', 'center', 20);
    text('The Hive Warden is gone. The outpost is safe.', W / 2, H / 2 - 8, 16, '#ffffff');
    text(`Final score ${G.score}   Best ${G.hi}`, W / 2, H / 2 + 22, 18, '#8fe3ff');
    if (G.menuLock <= 0 && Math.floor(G.time * 2) % 2 === 0) {
      text(input.touch ? 'TAP TO PLAY AGAIN' : 'PRESS ENTER TO PLAY AGAIN', W / 2, H / 2 + 70, 18, '#ffe66b');
    }
  }
}

function drawTitle() {
  const bob = Math.sin(G.time * 2) * 4;
  text('STAR SIEGE', W / 2, 86 + bob, 64, '#8fe3ff', 'center', 22);
  text('Hold the outpost against the Glorp swarm', W / 2, 140, 16, '#ffffff');

  // Points table
  const frame = Math.floor(G.time * 2) % 2;
  for (let t = 2; t >= 0; t--) {
    const y = 172 + (2 - t) * 38;
    const k = ALIEN_SCALE[t];
    ctx.drawImage(SPR.alien[t][frame], W / 2 - 150 + (AW - AW * k) / 2, y + (AH - AH * k) / 2, AW * k, AH * k);
    const total = POINTS.slice(0, t + 1).reduce((x, y2) => x + y2, 0);
    const hits = `${t + 1} hit${t ? 's' : ' '}`;
    text(`${hits}  ${String(total).padStart(2)} pts`, W / 2 - 104, y + AH / 2, 16, SPR.alienColors[t], 'left');
  }
  ctx.drawImage(SPR.boss, W / 2 + 90, 184, BW * 0.6, BH * 0.6);
  text('boss: level 6', W / 2 + 90 + (BW * 0.6) / 2, 236, 13, '#b04cff');

  const controls = input.touch
    ? 'Left thumb: move   -   Right thumb: fire'
    : 'Arrow keys: move   -   Space: fire   -   P: pause';
  text(controls, W / 2, 312, 15, '#9aa4c8');

  if (Math.floor(G.time * 2) % 2 === 0) {
    text(input.touch ? 'TAP TO START' : 'PRESS ENTER TO START', W / 2, 360, 22, '#ffe66b', 'center', 10);
  }
  if (G.hi > 0) text(`BEST ${G.hi}`, W / 2, 400, 15, '#ffe66b');
  text(VERSION === 'local' ? 'local build' : `v${VERSION}`, W - 12, H - 12, 12, '#6c7598', 'right');
  if (IS_DEV) drawDevTag();
  if (input.touch && !document.documentElement.requestFullscreen) {
    text('Tip: "Add to Home Screen" plays it fullscreen', W / 2, 428, 13, '#6c7598');
  }
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
resetPlayer();
let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000);
  last = now;
  pollInput();
  // On phones the game waits while the screen is held upright.
  const portrait = input.touch && innerHeight > innerWidth;
  if (!portrait) update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Service worker: makes the browser re-check index.html on every visit, so a new
// deploy shows up right away (see sw.js). Only on the real site, not locally.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
