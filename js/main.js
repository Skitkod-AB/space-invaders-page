import { input, initInput, pollInput, keyInput, showBeamButton } from './input.js';
import { buildSprites, SIZE } from './sprites.js';
import { buildVectorSprites } from './sprites-vector.js';
import { VERSION } from './version.js';
import { connect } from './net.js';
import { initSound, play, toggleMute, isMuted } from './sound.js';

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
const PY_MIN = H / 2; // alone, the fighter can move anywhere in the bottom half
const PY_MIN_COOP = 40; // in co-op the fighters can fly over the whole screen
const GROUND = H - 4; // a Glorp touching this line means game over
const PY_MAX = H - 12 - PH;
const PLAYER_SPEED = 290;
// Classic shot "slots": only `slots` of a fighter's shots exist at once (2 at the start, bonus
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
// Co-op: both fighters share one stock of ships (the two in play count as part of it).
const COOP_START_LIVES = 5;
const COOP_MAX_LIVES = 8;
const PLAYER_COLORS = ['#8fe3ff', '#ffc56b'];

// Bonus items. A Glorp sometimes drops one when it dies; each hit on the boss may drop one.
// shot = one more shot slot (up to 8), shield = timed projectile defense, life = 1UP.
const ITEM_R = 10;
const ITEM_FALL = 75; // px per second
const ALIEN_DROP_CHANCE = 0.084;
const ALIEN_DROPS = { shot: 0.46, shield: 0.28, beam: 0.20, life: 0.06 };
const BOSS_DROP_CHANCE = 0.07; // per hit: about 4 items over the whole fight
const BOSS_DROPS = { shot: 0.44, shield: 0.3, beam: 0.24, life: 0.02 };
// Beam cannon: a bonus that arms a cannon in the fighter's nose (B / X key, BEAM button
// on phones). It charges, fires a beam to the top of the screen that wipes out every
// Glorp and enemy shot in its path and takes a third off the boss, then fades into
// vertical sine waves that relax, thin out and fade (the same waves, reversed, build up
// while it charges).
const MAX_BEAMS = 3;
const RAIL_TIP = -12;
const RAIL_PIVOT = 5;
const BEAM_COOLDOWN = 3;
const BEAM_CHARGE = 0.2; // thin targeting line and rising shake
const BEAM_HOLD = 0.6; // full blast
const BEAM_FADE = 0.3;
const BEAM_AFTER = 1.0; // the waves left behind after the full blast
const BEAM_LOCK = BEAM_CHARGE + BEAM_HOLD; // free to move during the fade and waves
const beamLocked = (p) => !!p.beamFx && p.beamFx.t < BEAM_LOCK;
const BEAM_W = 46;
const BEAM_BOSS_DMG = 20; // a third of the boss (BOSS_HP = 60)
const BEAM_COLORS = ['#8fe9ff', '#ffc56b'];
const SHIELD_R = 27;
const SHIELD_GREEN = '#39ff57';
const SHIELD_ACTIVE = 1.5;
const SHIELD_FADE = 0.38; // visual only, after protection ends
const defending = (p) => !!p.shieldFx && p.shieldFx.t < SHIELD_ACTIVE;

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
// ?local2: co-op for two people on one keyboard (WASD + Space, arrows + Enter). Used to
// test the co-op rules before the network game.
const LOCAL2 = params.has('local2');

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
  coop: false,
};

let players = []; // one fighter, or two in co-op
let aliens = [];
let form;
let boss = null;
let pShots = [];
let eShots = [];
let particles = [];
let casings = [];
let alienFireT = 0;
let flashes = []; // muzzle flashes that stick to the fighter or the boss
let blasts = []; // fire-ball explosions and shock rings
let items = []; // falling bonus items
let nextId = 1; // ids for shots and items, so the online guest can match them up
let popups = []; // floating "+1 SHOT" style texts

const stars = Array.from({ length: 110 }, () => ({
  x: Math.random() * W,
  y: Math.random() * H,
  v: rand(8, 55),
  b: rand(0.25, 1),
}));

function makePlayer(idx, name) {
  const p = {
    idx,
    name,
    score: 0,
    slots: START_SHOT_SLOTS, // shot slots, raised by bonus items
    shield: false,
    shieldFx: null, // timed field and its outward fade
    beamCool: 0,
    beams: 0, // beam cannon shots in stock
    beamFx: null, // { t, x, y } while the beam cannon is firing (y = barrel tip)
    out: false, // dead with no ship left in the shared stock to come back with
    in: { x: 0, y: 0, fire: false },
    spawn: 0, // counts placements, so the online guest knows when its ship was reset
    remote: null, // online guest's own report of where its fighter is
    w: PW,
    h: PH,
  };
  placePlayer(p);
  return p;
}

// Put a fighter back at its start spot, ready to fly. Score, slots and shield stay.
function placePlayer(p) {
  const off = G.coop ? (p.idx ? 90 : -90) : 0;
  p.spawn += 1;
  Object.assign(p, {
    x: W / 2 - PW / 2 + off,
    y: PY_MAX,
    cool: 0,
    wing: 0, // 0 = left wing fires next, 1 = right
    inv: 0,
    dead: 0,
    boom: 0, // > 0 while the fighter is blowing up
    boomT: 0,
    glint: 0,
    beamFx: null,
  });
}

const maxLives = () => (G.coop ? COOP_MAX_LIVES : MAX_LIVES);
const isAlive = (p) => p.dead <= 0;
const alivePlayers = () => players.filter(isAlive);
const totalScore = () => players.reduce((n, p) => n + p.score, 0);
// Ships in the stock that nobody is using: fighters in play (or about to respawn) hold one each.
const spareShips = (except) => G.lives - players.filter((q) => q !== except && !q.out).length;
// Enemies aim at a random fighter that is still flying.
function targetPlayer() {
  const alive = alivePlayers();
  return alive.length ? alive[Math.floor(Math.random() * alive.length)] : players[0];
}

function newGame() {
  G.coop = LOCAL2 || !!NET;
  G.lives = G.coop ? COOP_START_LIVES : START_LIVES;
  G.overrun = false;
  G.paused = false;
  const names = NET ? [NET.myName, NET.peer] : ['P1', 'P2'];
  players = G.coop ? [makePlayer(0, names[0]), makePlayer(1, names[1])] : [makePlayer(0, '')];
  particles = [];
  casings = [];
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
  G.shake = 0;
  G.screenFlash = 0;
  // A fighter that was out of ships comes back for the new level if the stock allows.
  for (const p of players) {
    if (p.out && spareShips(p) > 0) p.out = false;
    p.shieldFx = null;
    if (!p.out) placePlayer(p);
  }

  sfx(n === BOSS_LEVEL ? 'bossIntro' : 'levelStart');
  if (n === BOSS_LEVEL) {
    G.banner = 'FINAL LEVEL';
    G.subBanner = 'The Hive Warden approaches';
    if (G.lives < maxLives()) {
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
  form = { x: (W - gridW) / 2, y: 52, dir: 1, anim: 0, turn: null, rate: 0.55 + L.speed / 110 };
  alienFireT = 1.5;
}

function saveHi() {
  if (G.coop) return; // the best score is a single-player record
  const score = totalScore();
  if (score > G.hi) {
    G.hi = score;
    localStorage.setItem(HI_KEY, String(G.hi));
  }
}

function toMenu(state) {
  saveHi();
  G.state = state;
  if (state === 'gameover') sfx('gameOver');
  if (state === 'victory') sfx('victory');
  G.menuLock = 1.2;
  eShots = [];
  pShots = [];
}

const isMenu = () => ['title', 'gameover', 'victory', 'netlost', 'lobby'].includes(G.state);

initInput({
  isMenu,
  onStart() {
    if (G.state === 'lobby' || !isMenu() || G.menuLock > 0) return;
    if (G.state === 'netlost') {
      G.state = 'title';
      G.menuLock = 0.4;
    } else if (NET?.role === 'guest') {
      NET.session.send({ k: 'restart' }, true);
    } else {
      newGame();
    }
  },
  onPause() {
    if (isMenu()) return;
    if (NET?.role === 'guest') NET.session.send({ k: 'pause' }, true);
    else G.paused = !G.paused;
  },
});

initSound();
const muteBtn = document.getElementById('mute-btn');
function syncMuteButton() {
  if (muteBtn) muteBtn.textContent = isMuted() ? '\u{1F507}' : '\u{1F50A}';
}
syncMuteButton();
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && e.target?.tagName !== 'INPUT' && !e.repeat) {
    toggleMute();
    syncMuteButton();
  }
});
muteBtn?.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  toggleMute();
  syncMuteButton();
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden || isMenu()) return;
  if (NET?.role === 'guest') NET.session.send({ k: 'pause', on: 1 }, true);
  else G.paused = true;
});

// ---------------------------------------------------------------------------
// Online co-op (see js/net.js for the connection itself)
// ---------------------------------------------------------------------------
// The first player of a pair is the host: their browser runs the game. The guest's
// browser flies its own fighter, sends its controls and position, and draws the
// snapshots the host sends ~30 times a second, a little delayed and smoothed.
let NET = null; // { role: 'host' | 'guest', session, peer, myName, me }
const SNAP_EVERY = 1 / 30;
const INTERP_DELAY = 0.08; // the guest shows the world this many seconds behind the host
let snapT = 0;
let snaps = []; // guest: recent snapshots, oldest first
let fxQueue = []; // guest: effects waiting for their moment
let renderT = 0; // guest: the host time being shown
let guestPos = null; // guest: { x, y, spawn } of its own fighter
let netMsg = ''; // why the online game ended

const el = (id) => document.getElementById(id);
const ui = {
  btn: el('online-btn'),
  lobby: el('lobby'),
  text: el('lobby-text'),
  back: el('lobby-back'),
};
let lobbySession = null;
const mascot = document.createElement('canvas');
mascot.id = 'qr-alien';
mascot.width = 160;
mascot.height = 160;
const mascotCtx = mascot.getContext('2d');

// Match the ten-minute room timeout in server/signal.js. Recompute from
// the deadline so backgrounded tabs catch up on the next visible frame.
let inviteDeadline = 0;
let displayedMinutes = 0;
const countdown = document.createElement('span');

function updateCountdown() {
  const minutes = Math.max(0, Math.ceil((inviteDeadline - Date.now()) / 60000));
  if (minutes === displayedMinutes) return;
  displayedMinutes = minutes;
  countdown.textContent = minutes
    ? `Link expires in ${minutes} minute${minutes === 1 ? '' : 's'}`
    : 'Link expired';
}

function drawInviteAlien() {
  const frames = SPR.alien[0];
  const sprite = frames[Math.floor(G.time * 0.9 * frames.length) % frames.length];
  const height = 140 * AH / AW;
  mascotCtx.clearRect(0, 0, 160, 160);
  mascotCtx.drawImage(sprite, 10, (160 - height) / 2, 140, height);
}

function lobbyText(str) {
  el('invite').hidden = true;
  ui.text.textContent = str;
}

function openLobby() {
  if (G.state !== 'title') return;
  G.state = 'lobby';
  ui.lobby.hidden = false;
  connectRoom();
}

function closeLobby() {
  lobbySession?.close();
  lobbySession = null;
  ui.lobby.hidden = true;
  if (G.state === 'lobby') {
    G.state = 'title';
    G.menuLock = 0.4;
  }
}

const netReason = (reason, peer) => ({
  left: `${peer || 'The other player'} left the game.`,
  lost: `The connection to ${peer} was lost.`,
  failed: `Could not connect to ${peer}. A network on one side may block direct connections.`,
  expired: 'Invitation expired, cancelled or already used.',
  server: 'Could not reach the game server. Please try again later.',
}[reason] || 'The online game ended.');

function connectRoom(room) {
  const name = room ? 'Player 2' : 'Player 1';
  lobbyText(room ? 'Joining private game...' : 'Connecting...');
  let peer = '';
  lobbySession = connect(name, {
    onMessage: (msg) => onNetMessage(msg),
    onInvite: (room) => {
      inviteDeadline = Date.now() + 10 * 60000;
      const heading = document.createElement('strong');
      heading.textContent = 'Scan to join';
      ui.text.replaceChildren(heading, countdown);
      updateCountdown();
      const url = new URL(location.pathname, location.origin);
      url.hash = 'room=' + room;
      el('invite-link').value = url.href;
      el('invite-link').hidden = true;
      el('copy-label').textContent = 'COPY LINK';
      el('invite').hidden = false;
      const qr = el('qr');
      qr.replaceChildren();
      const code = new QRCode(qr, { text: url.href, width: 768, height: 768, correctLevel: QRCode.CorrectLevel.H });
      // Keep 37.5% of the previous four-module border at the same outer size.
      const modules = code._oQRCode.getModuleCount();
      qr.style.setProperty('--quiet-zone', `${150 / (modules + 8)}%`);
      qr.append(mascot);
    },
    onPaired: (info) => {
      peer = info.peer;
      lobbyText(`Found ${peer}! Connecting...`);
    },
    onOpen: () => {
      const session = lobbySession;
      lobbySession = null;
      ui.lobby.hidden = true;
      startOnline(session, name);
    },
    onClose: (reason) => {
      if (NET) {
        endOnline(reason);
      } else if (G.state === 'lobby') {
        lobbySession = null;
        lobbyText(netReason(reason, peer));
      }
    },
  }, { room });
}

if (ui.btn) {
  el('copy').addEventListener('click', async () => {
    const link = el('invite-link');
    try {
      await navigator.clipboard.writeText(link.value);
      el('copy-label').textContent = 'COPIED';
    } catch {
      link.hidden = false;
      link.select();
    }
  });
  ui.btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  ui.btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openLobby();
  });
  ui.back.addEventListener('click', closeLobby);
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyO' && G.state === 'title' && e.target?.tagName !== 'INPUT') openLobby();
    if (e.code === 'Escape' && G.state === 'lobby') closeLobby();
  });
}

function startOnline(session, myName) {
  NET = { role: session.role, session, peer: session.peer, myName, me: session.role === 'host' ? 0 : 1 };
  netMsg = '';
  if (NET.role === 'host') {
    fxOut = [];
    snapT = 0;
    newGame();
  } else {
    G.coop = true;
    G.paused = false;
    players = [makePlayer(0, NET.peer), makePlayer(1, myName)];
    aliens = [];
    boss = null;
    pShots = [];
    eShots = [];
    items = [];
    particles = [];
    casings = [];
    snaps = [];
    fxQueue = [];
    guestPos = null;
    G.state = 'intro';
    G.banner = 'CONNECTED';
    G.subBanner = `Playing with ${NET.peer}`;
  }
}

function endOnline(reason) {
  if (!NET) return;
  netMsg = netReason(reason, NET.peer);
  NET.session.close();
  NET = null;
  fxOut = null;
  G.state = 'netlost';
  G.paused = false;
  G.menuLock = 1;
  pShots = [];
  eShots = [];
}

// Messages from the other browser
function onNetMessage(msg) {
  if (!NET) return;
  if (NET.role === 'host') {
    const p = players[1];
    if (msg.k === 'i' && p) {
      p.in = { x: clamp(+msg.x || 0, -1, 1), y: clamp(+msg.y || 0, -1, 1), fire: !!msg.f, beam: !!msg.b };
      p.remote = { x: +msg.px || 0, y: +msg.py || 0, spawn: msg.sp };
    } else if (msg.k === 'pause' && !isMenu()) {
      G.paused = msg.on ? true : !G.paused;
    } else if (msg.k === 'restart' && isMenu() && G.menuLock <= 0) {
      newGame();
    }
  } else if (msg.k === 's') {
    if (!snaps.length || msg.t > snaps[snaps.length - 1].t) snaps.push(msg);
    if (snaps.length > 30) snaps.shift();
  } else if (msg.k === 'fx') {
    for (const e of msg.e) fxQueue.push({ t: msg.t, e });
  }
}

const r3 = (v) => Math.round(v * 1000) / 1000;
const ITEM_CODES = { shot: 's', shield: 'h', life: 'l', beam: 'v' };
const ITEM_KINDS = { s: 'shot', h: 'shield', l: 'life', v: 'beam' };

// Host: everything the guest needs to draw the game
function snapshot() {
  return {
    k: 's',
    t: r3(G.time),
    g: [G.state, G.level, G.lives, G.overrun ? 1 : 0, G.paused ? 1 : 0, r1(G.shake), r3(G.screenFlash),
      G.banner, G.subBanner, G.menuLock > 0 ? 1 : 0],
    p: players.map((p) => [r1(p.x), r1(p.y), p.dead > 0 ? 1 : 0, r3(Math.max(0, p.boom)), r3(p.inv),
      r3(p.glint), p.shield ? 1 : 0, p.shieldFx ? [r3(p.shieldFx.t), r1(p.shieldFx.hx), r1(p.shieldFx.hy)] : 0,
      p.slots, p.score, p.out ? 1 : 0, p.spawn, p.beams, p.beamFx ? [r3(p.beamFx.t), r1(p.beamFx.x), r1(p.beamFx.y)] : 0, r3(p.beamCool)]),
    a: aliens.map((a) => (a.alive ? (a.hit > 0 ? 'abc' : '012')[a.type] : '.')).join(''),
    f: aliens.length ? [r1(form.x), r1(form.y), r3(form.anim)] : 0,
    b: boss ? [r1(boss.x), r1(boss.y), boss.hp, r3(boss.flash), r3(boss.glint), r1(boss.jx), r3(boss.t)] : 0,
    s: pShots.map((x) => [x.id, r1(x.x), r1(x.y), x.owner]),
    e: eShots.map((x) => [x.id, r1(x.x), r1(x.y), x.w, x.h, x.kind === 'orb' ? 1 : 0]),
    i: items.map((x) => [x.id, ITEM_CODES[x.kind], r1(x.x), r1(x.y), r3(x.t)]),
  };
}

function hostSend(dt) {
  if (fxOut.length) {
    NET.session.send({ k: 'fx', t: r3(G.time), e: fxOut }, true);
    fxOut = [];
  }
  snapT += dt;
  if (snapT >= SNAP_EVERY) {
    snapT = 0;
    NET.session.send(snapshot());
  }
}

// Guest: show the world as the host saw it INTERP_DELAY seconds ago, blending between
// the two snapshots around that moment.
function guestUpdate(dt) {
  G.time += dt;
  for (const st of stars) {
    st.y += st.v * dt;
    if (st.y > H) {
      st.y = 0;
      st.x = Math.random() * W;
    }
  }
  updateParticles(dt);
  updateEffects(dt);
  if (!snaps.length) return;
  const latest = snaps[snaps.length - 1];
  const target = latest.t - INTERP_DELAY;
  renderT += dt;
  if (Math.abs(renderT - target) > 0.4) renderT = target;
  else renderT += (target - renderT) * 0.08;
  while (snaps.length > 2 && snaps[1].t <= renderT) snaps.shift();
  const s0 = snaps[0];
  const s1 = snaps.length > 1 ? snaps[1] : s0;
  const a = s1.t > s0.t ? clamp((renderT - s0.t) / (s1.t - s0.t), 0, 1) : 1;
  applySnapshot(s0, s1, a);
  while (fxQueue.length && fxQueue[0].t <= renderT) {
    const ev = fxQueue.shift().e;
    FX[ev[0]]?.(...ev.slice(1));
  }
  flyGuest(dt, latest);
}

function applySnapshot(s0, s1, a) {
  const L = (u, v) => u + (v - u) * a;
  const g = s1.g;
  [G.state, G.level, G.lives] = g;
  G.overrun = !!g[3];
  G.paused = !!g[4];
  G.shake = g[5];
  G.screenFlash = g[6];
  G.banner = g[7];
  G.subBanner = g[8];
  G.menuLock = g[9];

  s1.p.forEach((q1, i) => {
    const p = players[i];
    if (!p) return;
    const q0 = s0.p[i] && s0.p[i][11] === q1[11] ? s0.p[i] : q1;
    p.x = L(q0[0], q1[0]);
    p.y = L(q0[1], q1[1]);
    p.dead = q1[2];
    p.boom = q1[3];
    p.inv = q1[4];
    p.glint = q1[5];
    p.shield = !!q1[6];
    p.shieldFx = q1[7] ? { t: q1[7][0], hx: q1[7][1], hy: q1[7][2] } : null;
    p.slots = q1[8];
    p.score = q1[9];
    p.out = !!q1[10];
    p.beams = q1[12];
    p.beamCool = q1[14] ?? 0;
    p.beamFx = q1[13] ? { t: q1[13][0], x: q1[13][1], y: q1[13][2] } : null;
  });

  if (!s1.f) {
    aliens = [];
  } else {
    const L5 = LEVELS[G.level - 1];
    if (L5 && (aliens.length !== s1.a.length || aliens.level !== G.level)) {
      aliens = [];
      for (let row = 0; row < L5.rows; row++) {
        for (let col = 0; col < L5.cols; col++) aliens.push({ row, col, type: 0, alive: false, hit: 0 });
      }
      aliens.level = G.level;
      form = { x: s1.f[0], y: s1.f[1], anim: 0 };
    }
    [...s1.a].forEach((c, i) => {
      const al = aliens[i];
      if (!al) return;
      al.alive = c !== '.';
      if (al.alive) {
        const k = '012abc'.indexOf(c);
        al.type = k % 3;
        al.hit = k > 2 ? 0.1 : 0;
      }
    });
    const f0 = s0.f && s0.g[1] === G.level ? s0.f : s1.f;
    form.x = L(f0[0], s1.f[0]);
    form.y = L(f0[1], s1.f[1]);
    form.anim = s1.f[2] >= f0[2] ? L(f0[2], s1.f[2]) : s1.f[2];
  }

  if (s1.b) {
    const b0 = s0.b || s1.b;
    boss = boss || { w: BW, h: BH };
    [, , boss.hp, boss.flash, boss.glint, , boss.t] = s1.b;
    boss.x = L(b0[0], s1.b[0]);
    boss.y = L(b0[1], s1.b[1]);
    boss.jx = s1.b[5];
  } else {
    boss = null;
  }

  const byId = (list) => new Map(list.map((x) => [x[0], x]));
  const ps0 = byId(s0.s);
  pShots = s1.s.map((x) => {
    const o = ps0.get(x[0]) || x;
    return { id: x[0], x: L(o[1], x[1]), y: L(o[2], x[2]), w: 3, h: 11, owner: x[3] };
  });
  const es0 = byId(s0.e);
  eShots = s1.e.map((x) => {
    const o = es0.get(x[0]) || x;
    return { id: x[0], x: L(o[1], x[1]), y: L(o[2], x[2]), w: x[3], h: x[4], kind: x[5] ? 'orb' : 'zig' };
  });
  const it0 = byId(s0.i);
  items = s1.i.map((x) => {
    const o = it0.get(x[0]) || x;
    return { id: x[0], kind: ITEM_KINDS[x[1]], x: L(o[2], x[2]), y: L(o[3], x[3]), t: x[4] };
  });
}

// The guest moves its own fighter at once (no waiting for the host) and reports where it is.
const FLYING_STATES = ['intro', 'play', 'clear', 'dying', 'bossdown'];
function flyGuest(dt, latest) {
  const me = players[NET.me];
  const q = latest.p[NET.me];
  if (!me || !q) return;
  if (!guestPos || guestPos.spawn !== q[11]) guestPos = { x: q[0], y: q[1], spawn: q[11] };
  const alive = !q[2];
  if (alive && !(q[13] && q[13][0] < BEAM_LOCK) && FLYING_STATES.includes(G.state) && !G.paused) {
    guestPos.x = clamp(guestPos.x + input.x * PLAYER_SPEED * dt, 8, W - 8 - PW);
    guestPos.y = clamp(guestPos.y + input.y * PLAYER_SPEED * 0.7 * dt, PY_MIN_COOP, PY_MAX);
  }
  if (alive) {
    me.x = guestPos.x;
    me.y = guestPos.y;
  }
  NET.session.send({
    k: 'i', x: r3(input.x), y: r3(input.y), f: input.fire ? 1 : 0, b: input.beam ? 1 : 0,
    px: r1(guestPos.x), py: r1(guestPos.y), sp: guestPos.spawn,
  });
}

let onlineBtnShown = null;
function syncOnlineButton() {
  const show = G.state === 'title' && !NET;
  if (ui.btn && show !== onlineBtnShown) {
    ui.btn.hidden = !show;
    onlineBtnShown = show;
  }
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------
// Online: the host records every effect it starts and sends them to the guest, which
// plays them itself (the effects use random numbers, so they are not sent frame by frame).
let fxOut = null;
const r1 = (v) => Math.round(v * 10) / 10;
function emit(name, args) {
  if (fxOut) fxOut.push([name, ...args.map((v) => (typeof v === 'number' ? r1(v) : v))]);
}

function explode(x, y, color, n = 16, speed = 150, life = 0.7) {
  emit('x', [x, y, color, n, speed, life]);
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
  emit('m', [owner, ox, oy, r, color]);
  flashes.push({ owner, ox, oy, r, color, t: 0, max: 0.11 });
}

// A fire ball: expands and fades. `delay` lets a chain of them go off one after another.
function addBlast(x, y, r, delay = 0) {
  emit('b', [x, y, r, delay]);
  blasts.push({ x, y, r, t: -delay, dur: rand(0.35, 0.55) });
}

function addShockRing(x, y, r) {
  emit('r', [x, y, r]);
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

function ejectCannon(x, y, idx, direction) {
  emit('e', [x, y, idx, direction]);
  casings.push({ x, y, idx, direction, t: 0 });
}

function updateEffects(dt) {
  for (const c of casings) {
    c.t += dt;
    // Kick sideways and up, then tumble down through the star field.
    c.x += c.direction * 145 * Math.exp(-3 * c.t) * dt;
    c.y += Math.min(140, -90 + 320 * c.t) * dt;
  }
  casings = casings.filter(c => c.y < H + 22);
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
  for (const p of players) {
    if (p.shieldFx) {
      p.shieldFx.t += dt;
      if (p.shieldFx.t >= SHIELD_ACTIVE + SHIELD_FADE) p.shieldFx = null;
    }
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
  // The Glorps keep swimming all the time, also during the level intro and the pause.
  if (form && aliens.length) form.anim += dt * (form.rate || 0.85);

  if (isMenu()) {
    G.menuLock -= dt;
    return;
  }
  if (G.paused) return;

  switch (G.state) {
    case 'intro':
      G.timer -= dt;
      updatePlayers(dt, false);
      if (G.timer <= 0) G.state = 'play';
      break;
    case 'play':
      updatePlayers(dt, true);
      updateShots(dt);
      updateItems(dt);
      if (boss) updateBoss(dt);
      else updateAliens(dt);
      collide();
      if (G.state === 'play' && !boss && aliens.every((a) => !a.alive)) levelClear();
      break;
    case 'clear':
      G.timer -= dt;
      updatePlayers(dt, false);
      updateShots(dt);
      updateItems(dt);
      if (G.timer <= 0) startLevel(G.level + 1);
      break;
    case 'dying':
      G.timer -= dt;
      updatePlayers(dt, false);
      updateShots(dt);
      if (boss) updateBoss(dt); // it stops firing once the fighter is gone
      else updateAliens(dt, false);
      if (G.timer <= 0) toMenu('gameover');
      break;
    case 'bossdown':
      updateBossDown(dt);
      updatePlayers(dt, false);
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

function updatePlayers(dt, canFire) {
  for (const p of players) updatePlayer(p, dt, canFire);
}

function updatePlayer(p, dt, canFire) {
  p.beamCool = Math.max(0, p.beamCool - dt);
  p.glint = Math.max(0, p.glint - dt);
  if (p.boom > 0) {
    p.boom -= dt;
    p.boomT -= dt;
    if (p.boomT <= 0) {
      const [bx, by] = shapePoint(SPR.player, p.x, p.y, PW, PH);
      addBlast(bx, by, rand(11, 17));
      if (Math.random() < 0.4) sfx('blast');
      p.boomT = rand(0.05, 0.09);
    }
    if (p.boom <= 0) {
      const cx = p.x + PW / 2;
      const cy = p.y + PH / 2;
      addBlast(cx, cy, 34);
      addBlast(cx - 10, cy + 3, 18, 0.08);
      addBlast(cx + 10, cy + 2, 18, 0.14);
      explode(cx, cy, PLAYER_COLORS[p.idx], 34, 220, 1.1);
      explode(cx, cy, '#ffb347', 18, 160, 0.9);
      explode(cx, cy, '#ffffff', 14, 120, 0.8);
      shake(5);
      sfx('bigBoom');
    }
  }
  if (p.dead > 0) {
    p.dead -= dt;
    if (p.dead <= 0) {
      placePlayer(p);
      p.inv = 2;
    }
    return;
  }
  const yMin = G.coop ? PY_MIN_COOP : PY_MIN;
  if (p.beamFx) updateBeam(p, dt);
  if (beamLocked(p)) {
    // Firing the beam cannon: the fighter holds still until the blast is over.
  } else if (p.remote) {
    // The online guest flies its own fighter and reports where it is.
    if (p.remote.spawn === p.spawn) {
      p.x = clamp(p.remote.x, 8, W - 8 - PW);
      p.y = clamp(p.remote.y, yMin, PY_MAX);
    }
  } else {
    p.x = clamp(p.x + p.in.x * PLAYER_SPEED * dt, 8, W - 8 - PW);
    p.y = clamp(p.y + p.in.y * PLAYER_SPEED * 0.7 * dt, yMin, PY_MAX);
  }
  p.inv = Math.max(0, p.inv - dt);
  p.cool -= dt;

  if (canFire && p.in.beam && p.beams > 0 && p.beamCool <= 0 && !p.beamFx) {
    p.beams -= 1;
    p.beamCool = BEAM_COOLDOWN;
    p.beamFx = { t: 0, x: p.x + PW / 2, y: p.y + RAIL_TIP };
    sfx('beamCharge', BEAM_CHARGE);
    return;
  }
  const inFlight = pShots.filter((s) => s.owner === p.idx).length;
  if (canFire && !beamLocked(p) && p.in.fire && p.cool <= 0 && inFlight < p.slots) {
    const tipX = p.x + WING_TIPS[p.wing];
    pShots.push({ x: tipX - 1.5, y: p.y + WING_TOP - 10, w: 3, h: 11, vy: -SHOT_SPEED, owner: p.idx, id: nextId++ });
    addMuzzle(p.idx, WING_TIPS[p.wing], WING_TOP - 1, 10, PLAYER_COLORS[p.idx]);
    sfx('shot', p.idx);
    p.glint = 0.09;
    p.wing = 1 - p.wing;
    p.cool = FIRE_COOLDOWN;
  }
}

function beamRect(p) {
  return { x: p.beamFx.x - BEAM_W / 2, y: 0, w: BEAM_W, h: p.y + 4 };
}

function updateBeam(p, dt) {
  const b = p.beamFx;
  const t0 = b.t;
  b.t += dt;
  const color = BEAM_COLORS[p.idx];
  if (b.t < BEAM_CHARGE) {
    shake(1 + 3.5 * (b.t / BEAM_CHARGE)); // the screen starts to shake as it charges
    return;
  }
  if (t0 < BEAM_CHARGE) {
    // Kaboom: the beam opens up to full width
    G.screenFlash = Math.max(G.screenFlash, 0.22);
    shake(9);
    sfx('beamFire');
    for (let y = p.y - 10; y > 0; y -= 34) addBlast(b.x + rand(-10, 10), y, rand(14, 24), rand(0, 0.15));
    explode(b.x, p.y - 4, color, 20, 200, 0.6);
    if (boss && boss.hp > 0 && overlap(beamRect(p), bossBox())) {
      const dmg = Math.min(boss.hp, BEAM_BOSS_DMG);
      boss.hp -= dmg;
      boss.flash = 0.3;
      p.score += 10 * dmg;
      for (let i = 0; i < 6; i++) {
        addBlast(b.x + rand(-20, 20), boss.y + rand(10, boss.h - 10), rand(18, 30), i * 0.05);
      }
      if (boss.hp <= 0) bossDefeated();
    }
  }
  if (b.t < BEAM_CHARGE + BEAM_HOLD) {
    // Everything in the beam's path is destroyed while it blazes
    const r = beamRect(p);
    G.shake = Math.max(G.shake, 3);
    for (const a of aliens) {
      if (!a.alive) continue;
      const ar = alienRect(a);
      if (!overlap(r, ar)) continue;
      p.score += POINTS.slice(0, a.type + 1).reduce((n, v) => n + v, 0);
      a.alive = false;
      const cx = ar.x + ar.w / 2;
      const cy = ar.y + ar.h / 2;
      explode(cx, cy, SPR.alienColors[a.type], 20, 180);
      addBlast(cx, cy, rand(14, 22));
      if (Math.random() < ALIEN_DROP_CHANCE) dropItem(cx, cy, ALIEN_DROPS);
    }
    for (const s of eShots) if (overlap(r, s)) s.dead = true;
    eShots = eShots.filter((s) => !s.dead);
    return;
  }
  if (t0 < BEAM_CHARGE + BEAM_HOLD) {
    // the beam dissolves into relaxing waves (drawn in drawBeam)
    if (!p.beams) ejectCannon(b.x, b.y - RAIL_TIP + RAIL_PIVOT, p.idx, b.x < W / 2 ? 1 : -1);
    sfx('shimmer');
  }
  if (b.t >= BEAM_CHARGE + BEAM_HOLD + BEAM_AFTER) p.beamFx = null;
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
  form.rate = 0.55 + speed / 110; // swimming strokes per second, faster as the swarm speeds up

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
    if (eShots.length >= L.maxShots || !alivePlayers().length) return;

    // Only the lowest alien of a column can shoot.
    const bottom = new Map();
    for (const a of alive) {
      const cur = bottom.get(a.col);
      if (!cur || a.row > cur.row) bottom.set(a.col, a);
    }
    const shooters = [...bottom.values()];
    let shooter;
    if (Math.random() < 0.4) {
      const target = targetPlayer();
      const px = target.x + PW / 2;
      shooter = shooters.reduce((best, a) => {
        const ar = alienRect(a);
        const d = Math.abs(ar.x + ar.w / 2 - px);
        return !best || d < best.d ? { a, d } : best;
      }, null).a;
    } else {
      shooter = shooters[Math.floor(Math.random() * shooters.length)];
    }
    const r = alienRect(shooter);
    eShots.push({ x: r.x + r.w / 2 - 2, y: r.y + r.h - 4, w: 4, h: 12, vx: 0, vy: L.shotSpeed, kind: 'zig', id: nextId++ });
    sfx('zap');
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
    if (Math.random() < 0.35) b.tx = targetPlayer().x + PW / 2 - b.w / 2;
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
  if (b.fireT <= 0 && alivePlayers().length) {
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
      id: nextId++,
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
  sfx('orb');
  const r = Math.random();
  if (r < 0.4) {
    // Aimed shot(s)
    const target = targetPlayer();
    const aim = Math.atan2(target.x + PW / 2 - cx, target.y + PH / 2 - by);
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
      sfx('blast');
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
      sfx('hugeBoom');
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

const bossBox = () => ({ x: boss.x + 8, y: boss.y + 8, w: boss.w - 16, h: boss.h - 12 });
// Can this fighter be hit right now?
const hittable = (p) => p.dead <= 0 && p.inv <= 0;

function collide() {
  // Player shots vs aliens / boss, and vs the other fighter (friendly fire hurts)
  for (const s of pShots) {
    const shooter = players[s.owner];
    if (boss) {
      if (boss.hp > 0 && overlap(s, bossBox())) {
        s.dead = true;
        boss.hp -= 1;
        boss.flash = 0.07;
        shooter.score += 10;
        explode(s.x, s.y, '#ffe66b', 6, 90, 0.35);
        sfx('bossHit');
        if (boss.hp <= 0) bossDefeated();
        else if (Math.random() < BOSS_DROP_CHANCE) dropItem(s.x + s.w / 2, s.y, BOSS_DROPS);
      }
    } else {
      for (const a of aliens) {
        if (!a.alive) continue;
        const r = alienRect(a);
        if (overlap(s, r)) {
          s.dead = true;
          hitAlien(a, r, shooter);
          break;
        }
      }
    }
    if (s.dead || G.state !== 'play') continue;
    for (const q of players) {
      if (q.idx === s.owner || !hittable(q)) continue;
      if (shotHits(q, s)) break;
    }
  }
  pShots = pShots.filter((s) => !s.dead);

  if (G.state !== 'play') return;
  for (const p of players) {
    if (!hittable(p)) continue;
    for (const s of eShots) {
      if (!s.dead && shotHits(p, s) && !hittable(p)) break;
    }
  }
  eShots = eShots.filter((s) => !s.dead);

  for (const p of players) {
    if (!hittable(p)) continue;
    const hb = hitbox(p);
    if (boss && boss.hp > 0 && overlap(hb, bossBox())) {
      killPlayer(p);
      continue;
    }
    for (const a of aliens) {
      if (!a.alive) continue;
      const r = alienRect(a);
      if (overlap(hb, r)) {
        // Ramming: the Glorp dies too, whatever shell it had left.
        a.alive = false;
        explode(r.x + r.w / 2, r.y + r.h / 2, SPR.alienColors[a.type], 22);
        sfx('pop');
        killPlayer(p);
        break;
      }
    }
  }

  // Two fighters crashing into each other: both are lost (2 ships from the stock).
  if (players.length === 2) {
    const [a, b] = players;
    if (hittable(a) && hittable(b) && overlap(hitbox(a), hitbox(b))) {
      killPlayer(a);
      killPlayer(b);
    }
  }
}

// A projectile meets fighter p: the shield takes it if there is one, else the fighter is
// lost. Only that shot is used up; the others keep flying. Returns true if it hit.
function shotHits(p, s) {
  if ((p.shield || defending(p)) && shieldHit(p, s)) {
    s.dead = true;
    absorbShot(p, s.x + s.w / 2, s.y + s.h / 2);
    return true;
  }
  if (overlap(s, hitbox(p))) {
    s.dead = true;
    killPlayer(p);
    return true;
  }
  return false;
}

function hitAlien(a, r, shooter) {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const color = SPR.alienColors[a.type];
  shooter.score += POINTS[a.type];
  if (a.type > 0) {
    // The outer shell cracks off in big shards; a smaller Glorp is left inside.
    explode(cx, cy, color, 12, 110, 0.5);
    shellShards(cx, cy, r.w, r.h, color);
    sfx('crack');
    a.type -= 1;
    a.hit = 0.1;
  } else {
    a.alive = false;
    explode(cx, cy, color, 18);
    sfx('pop');
    if (Math.random() < ALIEN_DROP_CHANCE) dropItem(cx, cy, ALIEN_DROPS);
  }
}

function shellShards(cx, cy, w, h, color) {
  emit('s', [cx, cy, w, h, color]);
  for (let i = 0; i < 9; i++) {
    const ang = Math.random() * Math.PI * 2;
    const v = rand(60, 150);
    particles.push({
      x: cx + Math.cos(ang) * w * 0.35,
      y: cy + Math.sin(ang) * h * 0.35,
      vx: Math.cos(ang) * v,
      vy: Math.sin(ang) * v,
      life: rand(0.4, 0.75),
      max: 0.75,
      color,
      size: 4,
    });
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
  items.push({ kind, x: clamp(x, ITEM_R + 4, W - ITEM_R - 4), y, t: Math.random() * 6, id: nextId++ });
}

function updateItems(dt) {
  for (const it of items) {
    it.t += dt;
    it.y += ITEM_FALL * dt;
    const box = { x: it.x - ITEM_R, y: it.y - ITEM_R, w: ITEM_R * 2, h: ITEM_R * 2 };
    // Whoever touches it first gets it.
    for (const p of players) {
      if (p.dead > 0 || p.boom > 0) continue;
      if (overlap(box, { x: p.x - 2, y: p.y - 2, w: PW + 4, h: PH + 4 })) {
        it.dead = true;
        collect(p, it);
        break;
      }
    }
  }
  items = items.filter((it) => !it.dead && it.y - ITEM_R < H);
}

function popup(p, str, color) {
  popupAt(p.x + PW / 2, p.y - 8, str, color);
}

function popupAt(x, y, str, color) {
  emit('u', [x, y, str, color]);
  popups.push({ str, color, x, y, t: 0 });
}

// Sounds go through the same channel as effects, so the online guest hears them too.
function sfx(name, arg = 0) {
  emit('a', [name, arg]);
  play(name, arg);
}

const FX = { e: ejectCannon, x: explode, m: addMuzzle, b: addBlast, r: addShockRing, s: shellShards, u: popupAt, a: play };

function collect(p, it) {
  const color = ITEM_COLORS[it.kind];
  explode(it.x, it.y, color, 10, 90, 0.4);
  sfx('pickup', it.kind);
  if (it.kind === 'shot') {
    if (p.slots < MAX_SHOT_SLOTS) {
      p.slots += 1;
      popup(p, `+1 SHOT (${p.slots})`, color);
    } else {
      p.score += 50;
      popup(p, 'SHOTS MAX +50', color);
    }
  } else if (it.kind === 'shield') {
    if (!p.shield) {
      p.shield = true;
      // A pickup during defense arms the next shield without resetting this one.
      popup(p, 'SHIELD', color);
    } else {
      p.score += 50;
      popup(p, '+50', color);
    }
  } else if (it.kind === 'beam') {
    if (p.beams < MAX_BEAMS) {
      p.beams += 1;
      popup(p, `BEAM CANNON${p.beams > 1 ? ` x${p.beams}` : ''}`, color);
    } else {
      p.score += 100;
      popup(p, 'BEAMS MAX +100', color);
    }
  } else if (G.lives < maxLives()) {
    G.lives += 1;
    popup(p, '1UP', color);
    // A partner who was out of ships can come back with it.
    for (const q of players) {
      if (q.out && spareShips(q) > 0) {
        q.out = false;
        q.dead = 0.8;
      }
    }
  } else {
    p.score += 200;
    popup(p, '+200', color);
  }
}

function shieldCenter(p) {
  return [p.x + PW / 2, p.y + PH / 2 + 1];
}

function shieldHit(p, s) {
  const [cx, cy] = shieldCenter(p);
  const nx = clamp(cx, s.x, s.x + s.w);
  const ny = clamp(cy, s.y, s.y + s.h);
  return Math.hypot(nx - cx, ny - cy) < SHIELD_R;
}

// Later impacts spark at the surface without extending the defense window.
function absorbShot(p, hx, hy) {
  const [cx, cy] = shieldCenter(p);
  const d = Math.hypot(hx - cx, hy - cy) || 1;
  const k = Math.min(1, SHIELD_R / d);
  if (defending(p)) {
    explode(cx + (hx - cx) * k, cy + (hy - cy) * k, SHIELD_GREEN, 7, 100, 0.22);
    return;
  }
  p.shield = false;
  p.shieldFx = { t: 0, hx: cx + (hx - cx) * k - p.x, hy: cy + (hy - cy) * k - p.y };
  explode(cx + (hx - cx) * k, cy + (hy - cy) * k, '#adffae', 16, 150, 0.5);
  shake(3);
  sfx('shieldBreak');
}

// A Glorp touched the ground: game over straight away.
function overrun() {
  if (GOD_MODE) return;
  G.overrun = true;
  G.lives = 0;
  sfx('playerBoom');
  for (const p of players) {
    if (p.dead <= 0) {
      p.boom = PLAYER_BOOM;
      p.boomT = 0;
      addBlast(p.x + PW / 2, p.y + PH / 2, 18);
    }
    p.dead = Infinity;
    p.out = true;
  }
  shake(6);
  G.state = 'dying';
  G.timer = PLAYER_BOOM + 2.2;
}

function killPlayer(p) {
  if (GOD_MODE) return;
  // First a quick chain of fire balls over the fighter, then it breaks apart (see updatePlayer).
  p.boom = PLAYER_BOOM;
  p.boomT = 0;
  addBlast(p.x + PW / 2, p.y + PH / 2, 18);
  shake(3);
  sfx('playerBoom');
  G.lives = Math.max(0, G.lives - 1);
  // Losing the fighter costs the shield and two of the bonus shot slots.
  p.shield = false;
  p.shieldFx = null;
  p.beamFx = null; // a beam that was charging fizzles out; stored beams are kept
  p.slots = Math.max(START_SHOT_SLOTS, p.slots - 2);
  if (spareShips(p) > 0) {
    p.dead = PLAYER_BOOM + 1.1;
  } else {
    // No ship left for this fighter (in co-op the partner may still be flying).
    p.dead = Infinity;
    p.out = true;
  }
  if (players.every((q) => q.out)) {
    G.state = 'dying';
    G.timer = PLAYER_BOOM + 2;
  }
}

function levelClear() {
  const bonus = 100 * G.level;
  for (const p of players) p.score += bonus;
  G.state = 'clear';
  G.timer = 2;
  sfx('clear');
  G.banner = `LEVEL ${G.level} CLEAR`;
  G.subBanner = `Bonus +${bonus}`;
  eShots = [];
}

function bossDefeated() {
  for (const p of players) p.score += 2000;
  G.state = 'bossdown';
  G.timer = 0;
  eShots = [];
  pShots = [];
  // Mild white flash and a shake: something big just happened.
  G.screenFlash = 0.25;
  shake(7);
  sfx('bigBoom');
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

  if (G.state === 'lobby') {
    if (!el('invite').hidden) {
      updateCountdown();
      drawInviteAlien();
    }
    return;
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
  for (const c of casings) {
    drawCannon(c.x, c.y, c.idx, 0, 0, c.direction * c.t * 7);
  }
  drawPlayers();
  drawShots();
  drawBeams();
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
    const o = f.owner === 'boss' ? boss : players[f.owner];
    if (!o || (f.owner !== 'boss' && o.dead > 0)) continue;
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
  // form.anim counts swimming strokes; each Glorp is a little out of step with the others.
  const frames = SPR.alien[0].length;
  const base = form.anim * frames;
  for (const a of aliens) {
    if (!a.alive) continue;
    const r = alienRect(a);
    const frame = Math.floor(Math.abs(base) + ((a.col * 5 + a.row * 3) * frames) / 24) % frames;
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

function drawPlayers() {
  for (const p of players) drawPlayer(p);
}

function drawPlayer(p) {
  const img = p.idx ? SPR.player2 : SPR.player;
  if (p.boom > 0) {
    // Burning and flickering while the blasts go off
    ctx.drawImage(img, p.x, p.y, PW, PH);
    drawGlint(img, p.x, p.y, PW, PH, Math.floor(G.time * 30) % 2 ? 0.45 : 0.1);
    return;
  }
  if (p.dead > 0) return;
  if (p.inv > 0 && Math.floor(p.inv * 12) % 2 === 0) {
    // Blinking after a respawn: the ship flickers, the shield stays steady.
    if (p.shield && !defending(p)) drawShield(p);
    return;
  }
  // Engine flame
  const fl = 4 + Math.random() * 5;
  ctx.fillStyle = '#ffb347';
  ctx.fillRect(p.x + PW / 2 - 3, p.y + PH - 1, 6, fl);
  ctx.fillStyle = '#fff3c4';
  ctx.fillRect(p.x + PW / 2 - 1, p.y + PH - 1, 2, fl * 0.6);
  ctx.drawImage(img, p.x, p.y, PW, PH);
  drawGlint(img, p.x, p.y, PW, PH, (p.glint / 0.09) * 0.55);
  if (p.shield && !defending(p)) drawShield(p);
  if (p.shieldFx) drawShieldField(p);
  if (p.beams > 0 || beamLocked(p)) {
    const charge = beamLocked(p) ? Math.min(1, p.beamFx.t / BEAM_CHARGE) : 0;
    drawCannon(p.x + PW / 2, p.y + RAIL_PIVOT, p.idx, p.beams, charge);
  }
}

// Twin Rail sits over the fighter's spine. Both rails share a rotating
// mount so the empty cannon tumbles away as one piece.
const railBase = new Path2D('M0 -6 L5 -2 6 14 2 21 0 22 -2 21 -6 14 -5 -2 Z');
const railFin = new Path2D('M2.9 8 L4 -12 5.5 -9 6 9 10 17 5 15 Z');
const railEdge = new Path2D('M4 -11 L4.9 -8 4.4 10 3.3 12 Z');
const railVent = new Path2D('M5 4 L5.9 10 8.5 15.7 6 14 Z');

function drawCannon(x, y, idx, stock, charge, angle = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.translate(0, -RAIL_PIVOT);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = idx ? '#582c14' : '#102e54';
  ctx.fillStyle = idx ? '#c0702a' : '#469bc8';
  ctx.fill(railBase);
  ctx.stroke(railBase);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.fillStyle = PLAYER_COLORS[idx];
    ctx.fill(railFin);
    ctx.stroke(railFin);
    ctx.fillStyle = idx ? '#fff6ea' : '#dbfaff';
    ctx.fill(railEdge);
    ctx.fillStyle = idx ? '#a64b18' : '#185497';
    ctx.fill(railVent);
    ctx.restore();
  }

  ctx.fillStyle = '#030e26';
  ctx.beginPath();
  ctx.roundRect(-3.55, -3.75, 7.1, 21.8, 3.55);
  ctx.fill();
  ctx.stroke();
  // Fixed sockets drain from the top. Separate halos keep the count readable.
  for (let i = 0; i < MAX_BEAMS; i++) {
    const cy = (MAX_BEAMS - 1 - i) * 7.1;
    if (i < stock) {
      drawChargeLight(0, cy, 3.55);
    } else {
      ctx.fillStyle = '#172a41';
      ctx.beginPath();
      ctx.arc(0, cy, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (charge) {
    const r = 3 + charge * 9;
    const glow = ctx.createRadialGradient(0, RAIL_TIP, 0, 0, RAIL_TIP, r);
    glow.addColorStop(0, '#fff');
    glow.addColorStop(0.4, BEAM_COLORS[idx]);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(-r, RAIL_TIP - r, 2 * r, 2 * r);
  }
  ctx.restore();
}

function drawBeams() {
  for (const p of players) if (p.beamFx && p.dead <= 0) drawBeam(p);
}

function drawBeam(p) {
  const { t, x } = p.beamFx;
  const yb = p.beamFx.y ?? p.y + RAIL_TIP; // barrel tip when it fired
  const color = BEAM_COLORS[p.idx];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  if (t < BEAM_CHARGE) {
    // Charging: a faint core line, and the waves gather and tighten up (the
    // after-effect played backwards)
    const k = t / BEAM_CHARGE;
    ctx.globalAlpha = 0.2 + 0.5 * k * (Math.random() < 0.3 ? 0.5 : 1);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 0.5, 0, 1, yb);
    beamWaves(x, yb, 1 - k, t);
    ctx.restore();
    return;
  }
  const tb = t - BEAM_CHARGE;
  if (tb >= BEAM_HOLD) beamWaves(x, yb, clamp((tb - BEAM_HOLD) / BEAM_AFTER, 0, 1), t);
  if (tb < BEAM_HOLD + BEAM_FADE) {
    // Full blast: opens up fast, pulses, then narrows and fades
    let w;
    let alpha = 1;
    if (tb < 0.08) w = BEAM_W * (tb / 0.08);
    else if (tb < BEAM_HOLD) w = BEAM_W * (1 + 0.08 * Math.sin(tb * 45));
    else {
      const f = clamp((tb - BEAM_HOLD) / BEAM_FADE, 0, 1);
      w = BEAM_W * (1 - f);
      alpha = 1 - f;
    }
    ctx.globalAlpha = alpha;
    const g = ctx.createLinearGradient(x - w, 0, x + w, 0);
    g.addColorStop(0, 'rgba(0, 0, 0, 0)');
    g.addColorStop(0.3, color);
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(0.7, color);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - w, 0, w * 2, yb);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - w * 0.18, 0, w * 0.36, yb);
    // Glow where it leaves the barrel and where it hits the top of the screen
    for (const [gy, gr] of [[yb, w * 0.9], [0, w * 1.4]]) {
      const rg = ctx.createRadialGradient(x, gy, 0, x, gy, gr + 1);
      rg.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
      rg.addColorStop(0.5, color);
      rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(x, gy, gr + 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Vertical sine waves inside the beam's width, in white, yellow and blue.
const WAVE_LINES = [
  { color: '#ffffff', amp: 0.42, k: 0.2, ph: 0, sp: 11 },
  { color: '#fff2a8', amp: 0.36, k: 0.27, ph: 1.7, sp: -14 },
  { color: '#9fdcff', amp: 0.3, k: 0.16, ph: 3.1, sp: 9 },
  { color: '#ffd27a', amp: 0.24, k: 0.33, ph: 4.4, sp: -17 },
];

// p = 0: tight, bright, thick waves right where the beam was; as p goes to 1 they spring
// loose (lower and lower frequency, anchored at the barrel), thin out and fade away.
function beamWaves(x, yb, p, t) {
  if (p >= 1) return;
  const e = 1 - (1 - p) * (1 - p);
  const alpha = (1 - p) ** 1.2;
  for (const L of WAVE_LINES) {
    const k = L.k * (1 - 0.85 * e);
    const amp = BEAM_W * L.amp * (1 - 0.3 * e);
    const lw = 0.4 + 2.4 * (1 - e);
    ctx.strokeStyle = L.color;
    for (const [w, a] of [[lw * 3.5, alpha * 0.16], [lw, alpha * 0.9]]) {
      ctx.lineWidth = w;
      ctx.globalAlpha = a;
      ctx.beginPath();
      for (let d = 0; d <= yb; d += 3) {
        const pin = Math.min(1, d / 18 + 0.15); // the waves are pinned at the barrel
        const wx = x + Math.sin(k * d + L.sp * t + L.ph) * amp * pin;
        if (d === 0) ctx.moveTo(wx, yb - d);
        else ctx.lineTo(wx, yb - d);
      }
      ctx.stroke();
    }
  }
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
// the arc) sets the brightness of each piece.
function waveLine(cx, cy, r, a0, a1, amp, k, phase, alphaAt, width, color) {
  const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 0.035));
  let px = 0;
  let py = 0;
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const a = a0 + (a1 - a0) * s;
    const rr = r + amp * Math.sin(k * a + phase);
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i > 0) {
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

function drawShield(p) {
  const [cx, cy] = shieldCenter(p);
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
  waveLine(cx, cy, SHIELD_R, a0, a1, 1.6, 9, t * 7, (s) => env(s) * 0.22, 1.4, SHIELD_GREEN);
  ctx.lineCap = 'round';
  waveLine(cx, cy, SHIELD_R, a0, a1, 2.2, 14, t * 11, (s) => env(s) * 1, 0.75, SHIELD_GREEN);
  waveLine(cx, cy, SHIELD_R, a0, a1, 1.3, 23, -t * 15, (s) => env(s) * 0.8, 0.55, '#afffb0');
  ctx.restore();
}

// Two counter-rotating waves ripple over a luminous shell. At expiry they
// separate radially by a few pixels and thin out, leaving the ship exposed.
function drawShieldField(pl) {
  const [cx, cy] = shieldCenter(pl);
  const { t, hx, hy } = pl.shieldFx;
  const impact = Math.atan2(pl.y + hy - cy, pl.x + hx - cx);
  const release = clamp((t - SHIELD_ACTIVE) / SHIELD_FADE, 0, 1);
  const outward = 1 - (1 - release) ** 2;
  const fade = 1 - release;
  const pulse = 0.5 + 0.5 * Math.sin(t * 19);
  const radius = SHIELD_R + outward * 10;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = (0.16 + pulse * 0.09) * (1 - outward);
  const rim = ctx.createRadialGradient(0, 0, radius * 0.58, 0, 0, radius + 4);
  rim.addColorStop(0, 'rgba(0,255,60,0)');
  rim.addColorStop(0.75, SHIELD_GREEN);
  rim.addColorStop(1, 'rgba(0,255,60,0)');
  ctx.fillStyle = rim;
  ctx.fillRect(-radius - 4, -radius - 4, 2 * radius + 8, 2 * radius + 8);

  // Stroke each complete wave in one path, including the soft outer glow.
  for (const dir of [-1, 1]) {
    const r = radius + dir * (0.6 + outward * 3);
    const amplitude = (1.7 + pulse) * (1 - outward * 0.75);
    ctx.beginPath();
    for (let i = 0; i < 256; i++) {
      const a = i * Math.PI / 128;
      const d = r + amplitude * Math.sin(a * (dir > 0 ? 17 : 23) + dir * t * 41);
      ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.strokeStyle = SHIELD_GREEN;
    ctx.globalAlpha = 0.18 * fade;
    ctx.lineWidth = 1.55 * fade;
    ctx.stroke();
    ctx.strokeStyle = dir > 0 ? SHIELD_GREEN : '#86ff83';
    ctx.globalAlpha = fade * (0.92 + 0.08 * pulse);
    ctx.lineWidth = (dir > 0 ? 0.72 : 0.55) * fade;
    ctx.stroke();
  }
  // Opposing highlights race away from the first point of contact.
  ctx.strokeStyle = '#caffbc';
  ctx.globalAlpha = fade * (1 - outward);
  ctx.lineWidth = 0.8;
  ctx.lineCap = 'round';
  for (const dir of [-1, 1]) {
    const a = impact + dir * t * 5;
    ctx.beginPath();
    ctx.arc(0, 0, radius, a - 0.23, a + 0.23);
    ctx.stroke();
  }
  ctx.restore();
}

const CHARGE_BLUE = '#099fff';

function drawChargeLight(x, y, radius) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, '#fff');
  light.addColorStop(0.3, '#efffff');
  light.addColorStop(0.44, '#49efff');
  light.addColorStop(0.62, CHARGE_BLUE);
  light.addColorStop(0.75, '#006aff');
  light.addColorStop(1, '#005aff00');
  ctx.fillStyle = light;
  ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
}

const ITEM_COLORS = { shot: '#7fd8ff', shield: SHIELD_GREEN, beam: CHARGE_BLUE, life: '#ffd23c' };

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
    } else if (it.kind === 'beam') {
      // One pickup gives one charge, shown in the same socket as on the ship.
      ctx.beginPath();
      ctx.arc(x, y, ITEM_R - 1.5, 0, Math.PI * 2);
      ctx.fill();
      drawChargeLight(x, y, ITEM_R - 1.5);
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

// Glows are drawn as a wider faint shape behind each shot: much cheaper than canvas
// shadows, which are slow on phones.
function drawShots() {
  for (const s of pShots) {
    ctx.fillStyle = s.owner ? 'rgba(255, 179, 71, 0.28)' : 'rgba(127, 216, 255, 0.28)';
    ctx.fillRect(s.x - 2, s.y - 2, s.w + 4, s.h + 4);
    ctx.fillStyle = s.owner ? '#fff1dc' : '#e8fbff';
    ctx.fillRect(s.x, s.y, s.w, s.h);
  }

  for (const s of eShots) {
    if (s.kind === 'orb') {
      ctx.fillStyle = 'rgba(255, 90, 216, 0.3)';
      ctx.beginPath();
      ctx.arc(s.x + 4, s.y + 4, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffb3f0';
      ctx.beginPath();
      ctx.arc(s.x + 4, s.y + 4, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Little zig-zag bolt
      ctx.fillStyle = 'rgba(255, 179, 71, 0.25)';
      ctx.fillRect(s.x - 1, s.y - 1, 6, 14);
      ctx.fillStyle = '#ffd27a';
      const wig = Math.floor(G.time * 12 + s.x) % 2 ? 1 : -1;
      ctx.fillRect(s.x + 1 + wig, s.y, 2, 4);
      ctx.fillRect(s.x + 1 - wig, s.y + 4, 2, 4);
      ctx.fillRect(s.x + 1 + wig, s.y + 8, 2, 4);
    }
  }
}

function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

const pad5 = (n) => String(n).padStart(5, '0');

function drawHud() {
  const top = input.touch ? 88 : 44; // room for the mute (and pause) buttons
  text(G.level === BOSS_LEVEL ? 'BOSS' : `LEVEL ${G.level}`, W / 2, 16, 16, '#8fe3ff');
  if (G.coop) {
    // Each player's score on their own side, in their fighter's colour
    const [a, b] = players;
    text(`${a.name} ${pad5(a.score)}`, 14, 16, 16, PLAYER_COLORS[0], 'left');
    text(`${b.name} ${pad5(b.score)}`, W - 14 - top, 16, 16, PLAYER_COLORS[1], 'right');
    // Shared ships in the middle at the bottom, each player's shot slots at their side
    const lw = G.lives * 24;
    for (let i = 0; i < G.lives; i++) {
      ctx.drawImage(SPR.player, W / 2 - lw / 2 + i * 24 + 2, H - 18, 20, 14);
    }
    drawSlots(a, 14, 'left');
    drawSlots(b, W - 14, 'right');
  } else {
    const me = players[0];
    text(`SCORE ${pad5(me.score)}`, 14, 16, 16, '#ffffff', 'left');
    text(`HI ${pad5(Math.max(G.hi, me.score))}`, W - 14 - top, 16, 16, '#ffe66b', 'right');
    // Lives as little ships, bottom-left
    for (let i = 0; i < G.lives; i++) {
      ctx.drawImage(SPR.player, 12 + i * 24, H - 18, 20, 14);
    }
    drawSlots(me, W - 14, 'right');
  }
  if (IS_DEV) drawDevTag();
}

// Shot slots: lit = ready to fire, dim = shot still in flight
function drawSlots(p, edge, side) {
  const inFlight = pShots.filter((s) => s.owner === p.idx).length;
  const width = p.slots * 10;
  const x0 = side === 'right' ? edge - width : edge + 52;
  if (side === 'right') text('SHOTS', x0 - 8, H - 12, 12, '#9aa4c8', 'right');
  else text('SHOTS', edge, H - 12, 12, '#9aa4c8', 'left');
  if (p.beams > 0) {
    const hint = p.beamCool > 0 ? `  ${p.beamCool.toFixed(1)}s` : ' (B)';
    const label = `BEAM x${p.beams}${input.touch ? '' : hint}`;
    text(label, edge, H - 32, 12, PLAYER_COLORS[p.idx], side, 6);
  }
  const glow = PLAYER_COLORS[p.idx];
  for (let i = 0; i < p.slots; i++) {
    const ready = i < p.slots - inFlight;
    if (ready) {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = glow;
      ctx.fillRect(x0 + i * 10 - 2, H - 22, 8, 18);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = ready ? '#e8fbff' : 'rgba(232, 251, 255, 0.18)';
    ctx.fillRect(x0 + i * 10, H - 20, 4, 14);
  }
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
    const down = G.coop ? 'BOTH FIGHTERS ARE DOWN' : 'YOUR FIGHTER IS DOWN';
    text(G.overrun ? 'THE GLORPS HAVE LANDED' : down, W / 2, H / 2, 26, '#ff4d4d', 'center', 12);
  } else if (G.state === 'gameover') {
    dim(0.55);
    text('GAME OVER', W / 2, H / 2 - 50, 48, '#ff4d4d', 'center', 18);
    text(scoreLine(), W / 2, H / 2 + 6, 18, '#ffffff');
    if (G.menuLock <= 0 && Math.floor(G.time * 2) % 2 === 0) {
      text(input.touch ? 'TAP TO PLAY AGAIN' : 'PRESS ENTER TO PLAY AGAIN', W / 2, H / 2 + 56, 18, '#ffe66b');
    }
  } else if (G.state === 'netlost') {
    dim(0.6);
    text('ONLINE GAME OVER', W / 2, H / 2 - 60, 40, '#ffc56b', 'center', 16);
    text(netMsg, W / 2, H / 2 - 12, 16, '#ffffff');
    text(scoreLine(), W / 2, H / 2 + 20, 16, '#8fe3ff');
    if (G.menuLock <= 0 && Math.floor(G.time * 2) % 2 === 0) {
      text(input.touch ? 'TAP TO CONTINUE' : 'PRESS ENTER TO CONTINUE', W / 2, H / 2 + 66, 18, '#ffe66b');
    }
  } else if (G.state === 'victory') {
    dim(0.45);
    text('VICTORY!', W / 2, H / 2 - 60, 52, '#ffe66b', 'center', 20);
    text('The Hive Warden is gone. The outpost is safe.', W / 2, H / 2 - 8, 16, '#ffffff');
    text(scoreLine('Final score'), W / 2, H / 2 + 22, 18, '#8fe3ff');
    if (G.menuLock <= 0 && Math.floor(G.time * 2) % 2 === 0) {
      text(input.touch ? 'TAP TO PLAY AGAIN' : 'PRESS ENTER TO PLAY AGAIN', W / 2, H / 2 + 70, 18, '#ffe66b');
    }
  }
}

function scoreLine(label = 'Score') {
  if (G.coop) return players.map((p) => `${p.name} ${p.score}`).join('    ');
  return `${label} ${players[0].score}   Best ${G.hi}`;
}

function drawTitle() {
  const bob = Math.sin(G.time * 2) * 4;
  text('STAR SIEGE', W / 2, 86 + bob, 64, '#8fe3ff', 'center', 22);
  text('Hold the outpost against the Glorp swarm', W / 2, 140, 16, '#ffffff');

  // Points table
  const frames = SPR.alien[0].length;
  const frame = Math.floor(Math.abs(G.time) * 0.9 * frames) % frames;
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
  text(controls, W / 2, 300, 15, '#9aa4c8');

  if (Math.floor(G.time * 2) % 2 === 0) {
    text(input.touch ? 'TAP TO START' : 'PRESS ENTER TO START', W / 2, 330, 22, '#ffe66b', 'center', 10);
  }
  if (G.hi > 0) text(`BEST ${G.hi}`, W / 2, 360, 15, '#ffe66b');
  text(VERSION === 'local' ? 'local build' : `v${VERSION}`, W - 12, H - 12, 12, '#6c7598', 'right');
  if (IS_DEV) drawDevTag();
  if (input.touch && !document.documentElement.requestFullscreen) {
    text('Tip: "Add to Home Screen" plays it fullscreen', 12, H - 12, 12, '#6c7598', 'left');
  }
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
players = [makePlayer(0, '')];
let last = performance.now();
function frame(now) {
  // Ask for the next frame first, so one bad frame can never stop the game.
  requestAnimationFrame(frame);
  // The first timestamp can be a little earlier than the clock read at start-up, so
  // never let the time step go negative.
  const dt = clamp((now - last) / 1000, 0, 1 / 30) || 0;
  last = now;
  pollInput();
  if (G.coop && LOCAL2) {
    players[0].in = keyInput('wasd');
    players[1].in = keyInput('arrows');
  } else if (players[0]) {
    players[0].in = input;
  }
  // On phones the game waits while the screen is held upright (offline only: online the
  // game goes on).
  const portrait = input.touch && innerHeight > innerWidth;
  if (NET?.role === 'guest') guestUpdate(dt);
  else if (!portrait || NET) update(dt);
  if (NET?.role === 'host') hostSend(dt);
  syncOnlineButton();
  const mine = players[NET ? NET.me : 0];
  showBeamButton(!!mine && mine.beams > 0 && !isMenu() && mine.dead <= 0, (mine?.beamCool || 0) / BEAM_COOLDOWN);
  draw();
}
requestAnimationFrame(frame);

// Service worker: makes the browser re-check index.html on every visit, so a new
// deploy shows up right away (see sw.js). Only on the real site, not locally.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Keep the single-use token out of HTTP requests and clear it before reload.
if (location.hash.startsWith('#room=')) {
  const room = location.hash.slice(6);
  history.replaceState(null, '', location.pathname + location.search);
  G.state = 'lobby';
  ui.lobby.hidden = false;
  if (/^[a-f0-9-]{36}$/.test(room)) connectRoom(room);
  else lobbyText('Invalid invitation.');
}
