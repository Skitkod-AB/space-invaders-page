// Keyboard + touch input. The game reads `input` every frame after pollInput().

export const input = { x: 0, y: 0, fire: false, beam: false, touch: false };

const keys = new Set();
const stick = { x: 0, y: 0 };
const firePointers = new Set();
const beamPointers = new Set();
let beamBtn = null;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function initInput({ onStart, onPause, isMenu }) {
  input.touch = matchMedia('(pointer: coarse)').matches;

  addEventListener('keydown', (e) => {
    if (e.target?.closest?.('#lobby')) return; // Preserve native form and button keys.
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Enter'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Enter' || e.code === 'Space') onStart();
    if (e.code === 'KeyP' || e.code === 'Escape') onPause();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  if (input.touch) setupTouch(onStart, onPause, isMenu);
}

export function pollInput() {
  const kx = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0)
    - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
  const ky = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0)
    - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0);
  input.x = clamp(kx + stick.x, -1, 1);
  input.y = clamp(ky + stick.y, -1, 1);
  input.fire = keys.has('Space') || firePointers.size > 0;
  input.beam = keys.has('KeyB') || keys.has('KeyX') || beamPointers.size > 0;
}

// The BEAM button only shows on phones while the beam cannon is armed.
export function showBeamButton(on, remaining) {
  if (!beamBtn) return;
  if (beamBtn.hidden === on) beamBtn.hidden = !on;
  if (!on) return;
  beamBtn.classList.toggle('cooling', remaining > 0);
  if (remaining > 0) beamBtn.style.setProperty('--ready', (1 - remaining) * 360 + 'deg');
}

// One player's share of the keyboard, for two players on one keyboard (?local2).
const SCHEMES = {
  wasd: { l: ['KeyA'], r: ['KeyD'], u: ['KeyW'], d: ['KeyS'], f: ['Space'], b: ['KeyE'] },
  arrows: {
    l: ['ArrowLeft'], r: ['ArrowRight'], u: ['ArrowUp'], d: ['ArrowDown'],
    f: ['Enter', 'NumpadEnter', 'ShiftRight'],
    b: ['Slash', 'ControlRight'],
  },
};
const anyKey = (codes) => codes.some((c) => keys.has(c));

export function keyInput(scheme) {
  const k = SCHEMES[scheme];
  return {
    x: (anyKey(k.r) ? 1 : 0) - (anyKey(k.l) ? 1 : 0),
    y: (anyKey(k.d) ? 1 : 0) - (anyKey(k.u) ? 1 : 0),
    fire: anyKey(k.f),
    beam: anyKey(k.b),
  };
}

// Ask for fullscreen + landscape lock (works on Android; iPhone ignores it,
// there "Add to Home Screen" gives the fullscreen experience instead).
function goFullscreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => screen.orientation?.lock?.('landscape'))
    .catch(() => {});
}

function setupTouch(onStart, onPause, isMenu) {
  document.body.classList.add('touch');

  // Stop the page from scrolling, zooming or showing menus while playing.
  const block = (e) => e.preventDefault();
  document.addEventListener('touchmove', block, { passive: false });
  document.addEventListener('gesturestart', block);
  document.addEventListener('contextmenu', block);
  document.addEventListener('dblclick', block);

  const $ = (id) => document.getElementById(id);
  const zone = $('stick-zone');
  const base = $('stick-base');
  const knob = $('stick-knob');
  const fireZone = $('fire-zone');
  const fireBtn = $('fire-btn');
  const pauseBtn = $('pause-btn');

  const tapStart = () => {
    if (isMenu()) {
      goFullscreen();
      onStart();
    }
  };

  // ----- floating joystick: appears wherever the left thumb lands -----
  const R = 55; // max knob travel in CSS px
  let stickId = null;
  let cx = 0;
  let cy = 0;

  const placeBase = () => {
    base.style.left = `${cx}px`;
    base.style.top = `${cy}px`;
  };
  const resetStick = () => {
    stickId = null;
    base.classList.remove('active');
    base.style.left = '';
    base.style.top = '';
    knob.style.transform = '';
    stick.x = 0;
    stick.y = 0;
  };
  const moveStick = (e) => {
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    let d = Math.hypot(dx, dy);
    if (d > R) {
      // Drag the base along with the thumb so it never "runs out".
      const over = d - R;
      cx += (dx / d) * over;
      cy += (dy / d) * over;
      dx = e.clientX - cx;
      dy = e.clientY - cy;
      d = R;
      placeBase();
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    let nx = dx / R;
    let ny = dy / R;
    if (Math.hypot(nx, ny) < 0.18) nx = ny = 0; // dead zone
    stick.x = nx;
    stick.y = ny;
  };

  zone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    tapStart();
    if (stickId !== null) return;
    stickId = e.pointerId;
    zone.setPointerCapture?.(stickId);
    cx = e.clientX;
    cy = e.clientY;
    placeBase();
    base.classList.add('active');
    moveStick(e);
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickId) moveStick(e);
  });
  const endStick = (e) => {
    if (e.pointerId === stickId) resetStick();
  };
  zone.addEventListener('pointerup', endStick);
  zone.addEventListener('pointercancel', endStick);
  zone.addEventListener('lostpointercapture', endStick);

  // ----- fire: the whole right half is a fire area, hold to auto-fire -----
  fireZone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    tapStart();
    fireZone.setPointerCapture?.(e.pointerId);
    firePointers.add(e.pointerId);
    fireBtn.classList.add('active');
  });
  const endFire = (e) => {
    firePointers.delete(e.pointerId);
    if (firePointers.size === 0) fireBtn.classList.remove('active');
  };
  fireZone.addEventListener('pointerup', endFire);
  fireZone.addEventListener('pointercancel', endFire);
  fireZone.addEventListener('lostpointercapture', endFire);

  // ----- beam cannon button (only visible while armed) -----
  beamBtn = $('beam-btn');
  if (beamBtn) {
    beamBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      beamBtn.setPointerCapture?.(e.pointerId);
      beamPointers.add(e.pointerId);
    });
    const endBeam = (e) => beamPointers.delete(e.pointerId);
    beamBtn.addEventListener('pointerup', endBeam);
    beamBtn.addEventListener('pointercancel', endBeam);
    beamBtn.addEventListener('lostpointercapture', endBeam);
  }

  pauseBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onPause();
  });
}
