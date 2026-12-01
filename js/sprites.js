// Pixel-art sprites. Each sprite is described by its left half (including the
// centre column) and mirrored, so every shape is perfectly symmetric.

function mirror(half) {
  return half.map((row) => row + [...row.slice(0, -1)].reverse().join(''));
}

function render(rows, palette) {
  const h = rows.length;
  const w = rows[0].length;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const color = palette[ch];
      if (color) {
        g.fillStyle = color;
        g.fillRect(x, y, 1, 1);
      }
    });
  });
  return c;
}

function whiteOut(palette) {
  const p = {};
  for (const k of Object.keys(palette)) p[k] = '#ffffff';
  return p;
}

// ---------- player fighter (13 x 9) ----------
const PLAYER = mirror([
  '......X',
  '.....XW',
  '.....XW',
  '....XXB',
  '...XXXX',
  '.X.XXXX',
  'XX.XBBX',
  'XXXXXXX',
  'XXX.XX.',
]);
const PLAYER_PAL = { X: '#8fe3ff', W: '#ffffff', B: '#2f6fd6' };

// ---------- "Glorp" alien (11 x 9), two animation frames ----------
const GLORP_TOP = [
  '...XXX',
  '.XXXXX',
  'XXXXWW',
  'XXXWWP',
  'XXXXWW',
  '.XXXXX',
];
const GLORP_A = mirror([...GLORP_TOP, '..X.X.', '.X..X.', 'X...X.']);
const GLORP_B = mirror([...GLORP_TOP, '..X.X.', '..X.X.', '...X.X']);
const GLORP_COLORS = ['#5dff8a', '#ffb347', '#ff5ad8'];

// ---------- boss: the "Hive Warden" (31 x 13) ----------
const BOSS = mirror([
  '............XXXX',
  '..........XXXCCC',
  '.........XXCCCWW',
  '........XXXCCWWW',
  '..XX...XXXXXCCCC',
  '.XXXXXXXXXXXXXXX',
  'XXXXRRXXXXRRXXXX',
  'XXXXXXXXXXXXXXXX',
  '.XXOOXXXXXXXXOOX',
  '..XXXX..XXXXXXXX',
  '...XX....XXX.XXX',
  '...XX.....X...XX',
  '...G......G....G',
]);
const BOSS_PAL = {
  X: '#b04cff',
  C: '#6a1fb0',
  W: '#ffe66b',
  R: '#ff4d4d',
  O: '#ff9a3c',
  G: '#ffd23c',
};

export const SIZE = {
  player: { w: PLAYER[0].length, h: PLAYER.length },
  alien: { w: GLORP_A[0].length, h: GLORP_A.length },
  boss: { w: BOSS[0].length, h: BOSS.length },
};

export function buildSprites() {
  const alien = GLORP_COLORS.map((color) => {
    const pal = { X: color, W: '#ffffff', P: '#14131f' };
    return [render(GLORP_A, pal), render(GLORP_B, pal)];
  });
  return {
    player: render(PLAYER, PLAYER_PAL),
    player2: render(PLAYER, { X: '#ffc56b', W: '#ffffff', B: '#d8572a' }),
    alien,
    alienColors: GLORP_COLORS,
    boss: render(BOSS, BOSS_PAL),
    bossFlash: render(BOSS, whiteOut(BOSS_PAL)),
  };
}
