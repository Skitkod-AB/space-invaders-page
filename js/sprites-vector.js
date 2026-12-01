// Smooth vector versions of the sprites, drawn with canvas paths and gradients.
// They are rendered once into offscreen canvases at the screen's real resolution
// (`res` device pixels per game unit) and rebuilt when the window size changes.
// Sizes match the pixel sprites, so hitboxes and gameplay are identical.

const GLORP_COLORS = ['#5dff8a', '#ffb347', '#ff5ad8'];

// Mix a hex colour towards white (amt > 0) or black (amt < 0).
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const t = amt < 0 ? 0 : 255;
  const a = Math.abs(amt);
  const mix = (c) => Math.round(c + (t - c) * a);
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}

function make(w, h, res, draw) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w * res));
  c.height = Math.max(1, Math.ceil(h * res));
  const g = c.getContext('2d');
  g.scale(res, res);
  draw(g, w, h);
  return c;
}

// Same image, every visible pixel turned white (used for the boss hit flash).
function whiteCopy(src) {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(255, 255, 255, 0.92)';
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

function poly(g, pts) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ---------------------------------------------------------------------------
// Player fighter (39 x 27). Wing cannons sit at x = 4.5 and 34.5, where shots start.
// ---------------------------------------------------------------------------
// Colour sets: player 1 is ice blue, player 2 (co-op) is amber.
const PLAYER_PALETTES = [
  { gun: ['#1d5f86', '#bfefff'], hull: ['#eafaff', '#8fe3ff', '#2f86b8'], edge: '#1d5f86', stripe: '#2f6fd6' },
  { gun: ['#86471d', '#ffe3bf'], hull: ['#fff6ea', '#ffc56b', '#c0702a'], edge: '#7a3a12', stripe: '#d8572a' },
];

function drawPlayer(g, w, h, pal = PLAYER_PALETTES[0]) {
  const cx = w / 2;

  // Wing cannons
  for (const x of [4.5, w - 4.5]) {
    const grad = g.createLinearGradient(x - 2, 0, x + 2, 0);
    grad.addColorStop(0, pal.gun[0]);
    grad.addColorStop(0.5, pal.gun[1]);
    grad.addColorStop(1, pal.gun[0]);
    g.fillStyle = grad;
    roundRect(g, x - 1.8, 12, 3.6, 11, 1.6);
    g.fill();
  }

  // Hull
  poly(g, [
    [cx, 0.5], [cx + 4, 9], [cx + 5.5, 15], [w - 3, 20], [w - 3, 24.5],
    [cx + 6, 23.5], [cx + 3, 26.5], [cx - 3, 26.5], [cx - 6, 23.5],
    [3, 24.5], [3, 20], [cx - 5.5, 15], [cx - 4, 9],
  ]);
  const hull = g.createLinearGradient(0, 0, 0, h);
  hull.addColorStop(0, pal.hull[0]);
  hull.addColorStop(0.55, pal.hull[1]);
  hull.addColorStop(1, pal.hull[2]);
  g.fillStyle = hull;
  g.fill();
  g.lineWidth = 0.9;
  g.strokeStyle = pal.edge;
  g.lineJoin = 'round';
  g.stroke();

  // Wing stripes
  g.strokeStyle = pal.stripe;
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(cx - 7, 18.5);
  g.lineTo(6, 22);
  g.moveTo(cx + 7, 18.5);
  g.lineTo(w - 6, 22);
  g.stroke();

  // Cockpit canopy
  const glass = g.createLinearGradient(0, 6, 0, 17);
  glass.addColorStop(0, '#ffffff');
  glass.addColorStop(0.4, '#8ec9ff');
  glass.addColorStop(1, '#1f4fae');
  g.fillStyle = glass;
  g.beginPath();
  g.ellipse(cx, 12, 2.7, 5.2, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.8)';
  g.beginPath();
  g.ellipse(cx - 0.9, 10, 0.8, 1.8, 0, 0, Math.PI * 2);
  g.fill();
}

// ---------------------------------------------------------------------------
// Glorp alien (33 x 27): a one-eyed jelly with a scalloped skirt and tentacles.
// ---------------------------------------------------------------------------
// `phase` (0..1) is the point in the swimming cycle: a wave runs down each tentacle,
// each one a little out of step with its neighbours, and the skirt breathes along.
const GLORP_FRAMES = 12;

function drawGlorp(g, w, h, color, phase) {
  const cx = w / 2;
  const TAU = Math.PI * 2;

  // Tentacles (behind the body): tapered strokes that wave from root to tip
  g.lineCap = 'round';
  g.strokeStyle = shade(color, -0.25);
  const roots = [7, 13, 20, 26];
  roots.forEach((x0, i) => {
    const dir = x0 < cx ? -1 : 1;
    const off = [0.0, 0.55, 0.3, 0.85][i] * TAU;
    const len = (h - 17.5) * (1 - 0.07 * Math.sin(TAU * phase + off)); // stretch and curl
    const pts = [];
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      const wave = Math.sin(TAU * phase + off - t * 4.2) * (0.6 + 2.6 * t); // tip moves the most
      pts.push([x0 + dir * 2.2 * t + wave, 16 + len * t]);
    }
    for (let k = 1; k < pts.length; k++) {
      g.lineWidth = 2.8 - 1.6 * (k / pts.length);
      g.beginPath();
      g.moveTo(pts[k - 1][0], pts[k - 1][1]);
      g.lineTo(pts[k][0], pts[k][1]);
      g.stroke();
    }
  });

  // The body squashes and stretches a touch as it swims
  const breathe = Math.sin(TAU * phase);
  g.save();
  g.translate(cx, 14);
  g.scale(1 + 0.025 * breathe, 1 - 0.035 * breathe);
  g.translate(-cx, -14);

  // Body: dome with a wavy lower edge
  g.beginPath();
  g.moveTo(1.5, 14);
  g.bezierCurveTo(1.5, 1, w - 1.5, 1, w - 1.5, 14);
  const lobes = 5;
  const lw = (w - 3) / lobes;
  for (let i = 0; i < lobes; i++) {
    const x1 = w - 1.5 - i * lw;
    g.quadraticCurveTo(x1 - lw / 2, 20.5, x1 - lw, 14);
  }
  g.closePath();
  const body = g.createRadialGradient(cx - 5, 5, 1, cx, 10, 17);
  body.addColorStop(0, shade(color, 0.55));
  body.addColorStop(0.5, color);
  body.addColorStop(1, shade(color, -0.4));
  g.fillStyle = body;
  g.fill();
  g.lineWidth = 0.8;
  g.strokeStyle = shade(color, -0.55);
  g.stroke();

  // Eye
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(cx, 9.5, 5.4, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = shade(color, -0.35);
  g.beginPath();
  g.arc(cx, 10, 3.3, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#14131f';
  g.beginPath();
  g.arc(cx, 10.3, 1.9, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.95)';
  g.beginPath();
  g.arc(cx - 1.6, 8, 1.1, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

// ---------------------------------------------------------------------------
// Hive Warden boss (124 x 52). Side cannons at x = 14 and 110, centre one at 62.
// ---------------------------------------------------------------------------
function drawBoss(g, w, h) {
  const cx = w / 2;

  // Claws (behind the hull), drawn on the left and mirrored to the right
  for (const side of [1, -1]) {
    g.save();
    if (side < 0) {
      g.translate(w, 0);
      g.scale(-1, 1);
    }
    poly(g, [[22, 26], [6, 36], [3, 47], [10, 41], [19, 36], [34, 33]]);
    const claw = g.createLinearGradient(0, 26, 0, 47);
    claw.addColorStop(0, '#9a3df0');
    claw.addColorStop(1, '#4a1580');
    g.fillStyle = claw;
    g.fill();
    g.strokeStyle = '#2d0b52';
    g.lineWidth = 0.8;
    g.stroke();
    g.restore();
  }

  // Cannons
  for (const [x, y0, len] of [[14, 30, 18], [w - 14, 30, 18], [cx, 34, 14]]) {
    const metal = g.createLinearGradient(x - 3, 0, x + 3, 0);
    metal.addColorStop(0, '#3b1468');
    metal.addColorStop(0.5, '#c58cff');
    metal.addColorStop(1, '#3b1468');
    g.fillStyle = metal;
    roundRect(g, x - 3, y0, 6, len, 2);
    g.fill();
    const glow = g.createRadialGradient(x, y0 + len, 0, x, y0 + len, 4.5);
    glow.addColorStop(0, '#fff7c2');
    glow.addColorStop(0.5, '#ffd23c');
    glow.addColorStop(1, 'rgba(255, 210, 60, 0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(x, y0 + len, 4.5, 0, Math.PI * 2);
    g.fill();
  }

  // Main saucer hull
  g.beginPath();
  g.ellipse(cx, 27, 58, 11.5, 0, 0, Math.PI * 2);
  const hull = g.createLinearGradient(0, 15, 0, 39);
  hull.addColorStop(0, '#d9a6ff');
  hull.addColorStop(0.35, '#b04cff');
  hull.addColorStop(1, '#4a1580');
  g.fillStyle = hull;
  g.fill();
  g.strokeStyle = '#2d0b52';
  g.lineWidth = 1;
  g.stroke();

  // Orange armour bands
  g.strokeStyle = '#ff9a3c';
  g.lineWidth = 1.6;
  g.beginPath();
  g.ellipse(cx, 27.5, 46, 7.5, 0, 0.15 * Math.PI, 0.85 * Math.PI);
  g.stroke();

  // Red running lights
  for (const x of [22, 38, w - 38, w - 22]) {
    const light = g.createRadialGradient(x, 27, 0, x, 27, 3.2);
    light.addColorStop(0, '#ffd0d0');
    light.addColorStop(0.45, '#ff4d4d');
    light.addColorStop(1, 'rgba(255, 77, 77, 0)');
    g.fillStyle = light;
    g.beginPath();
    g.arc(x, 27, 3.2, 0, Math.PI * 2);
    g.fill();
  }

  // Dome
  g.beginPath();
  g.ellipse(cx, 21, 22, 18, 0, Math.PI, 2 * Math.PI);
  g.closePath();
  const dome = g.createLinearGradient(0, 3, 0, 21);
  dome.addColorStop(0, '#8b3fd9');
  dome.addColorStop(1, '#3b1468');
  g.fillStyle = dome;
  g.fill();
  g.strokeStyle = '#2d0b52';
  g.lineWidth = 0.9;
  g.stroke();

  // Glowing core
  const core = g.createRadialGradient(cx, 13, 0, cx, 13, 9);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.3, '#fff3a6');
  core.addColorStop(0.65, '#ffd23c');
  core.addColorStop(1, 'rgba(255, 210, 60, 0)');
  g.fillStyle = core;
  g.beginPath();
  g.arc(cx, 13, 9, 0, Math.PI * 2);
  g.fill();

  // Dome shine
  g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.ellipse(cx, 21, 18, 14, 0, 1.15 * Math.PI, 1.45 * Math.PI);
  g.stroke();
}

export function buildVectorSprites(sizes, res) {
  const { player, alien, boss } = sizes;
  // Each type is rendered at its own (bigger) size so it stays sharp.
  const alienFrames = GLORP_COLORS.map((color, t) => {
    const k = sizes.alienScale ? sizes.alienScale[t] : 1;
    return Array.from({ length: GLORP_FRAMES }, (_, f) => make(alien.w * k, alien.h * k, res, (g) => {
      g.scale(k, k);
      drawGlorp(g, alien.w, alien.h, color, f / GLORP_FRAMES);
    }));
  });
  const bossImg = make(boss.w, boss.h, res, drawBoss);
  return {
    player: make(player.w, player.h, res, drawPlayer),
    player2: make(player.w, player.h, res, (g, w, h) => drawPlayer(g, w, h, PLAYER_PALETTES[1])),
    alien: alienFrames,
    alienColors: GLORP_COLORS,
    boss: bossImg,
    bossFlash: whiteCopy(bossImg),
    smooth: true,
  };
}
