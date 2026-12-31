// =============================================================
//  drawers.js — phone layout (screens up to 800 px wide)
//
//  On a phone the menu (scales, "Browse by", parts list) is a drawer that
//  slides in from the left. Its handle sits on the screen edge:
//    · tap it to open or close the drawer
//    · drag it sideways to pull the drawer in or push it out
//    · drag it up or down to move the handle out of the way (remembered)
//  An open drawer can also be swiped back towards its edge.
//
//  The article is a sheet that rises from the bottom. It opens over the
//  lower half, so the part it is about stays in view above it. Drag the grip
//  at its top up to read on the whole screen, or down to put it away.
//  On larger screens this file does nothing; the CSS keeps the desktop layout.
// =============================================================
import { icon } from './icons.js';
import { t } from './i18n.js';
import { store } from './ui.js';

const phone = matchMedia('(max-width: 800px)');
const body = document.body;
const rail = document.getElementById('rail');
const sidebar = document.getElementById('sidebar');
const panel = document.getElementById('panel');

// How far the menu travels, in pixels (read from the CSS).
const menuWidth = () => rail.offsetWidth + sidebar.offsetWidth;
// Height of the article sheet, as a share of the screen (css/explore.css
// has the same numbers): half, or full. Put away, only the grip shows.
export const SHEET_HALF = 0.5;
const SHEET_FULL = 0.94, GRIP = 44;

// Open state. The article only exists while one is shown (body.panel-open,
// set by main.js). Its three sizes: 'half', 'full' (body.art-full) and
// 'tucked' (body.art-tucked).
const isMenuOpen = () => body.classList.contains('menu-open');
const sheetSize = () => body.classList.contains('art-tucked') ? 'tucked' : body.classList.contains('art-full') ? 'full' : 'half';
const setMenu = open => body.classList.toggle('menu-open', open);
const setSheet = size => {
  body.classList.toggle('art-tucked', size === 'tucked');
  body.classList.toggle('art-full', size === 'full');
  grip.setAttribute('aria-expanded', size !== 'tucked');
};

// ---------- the menu handle ----------
function makeHandle(id, side, iconName, label) {
  const b = document.createElement('button');
  b.id = id;
  b.type = 'button';
  b.className = `edge-handle ${side}`;
  b.innerHTML = icon(iconName);
  b.setAttribute('aria-label', label);
  b.title = label;
  // Height on screen, as a fraction of the window height, remembered.
  b.style.top = `${store.get(id + '-y', 0.5) * 100}%`;
  document.body.append(b);
  return b;
}
const menuHandle = makeHandle('menu-handle', 'left', 'list', t('openMenu'));

// ---------- the grip of the article sheet ----------
const grip = document.createElement('button');
grip.id = 'sheet-grip';
grip.type = 'button';
grip.setAttribute('aria-label', t('sheetSize'));
panel.prepend(grip);
// Keyboard and a plain tap: half <-> full, or back up when it was put away.
const nextSize = () => setSheet(sheetSize() === 'half' ? 'full' : 'half');
grip.addEventListener('click', e => e.detail === 0 && nextSize());
grip.addEventListener('pointerdown', e => {
  if (!phone.matches || (e.pointerType === 'mouse' && e.button !== 0)) return;
  grip.setPointerCapture(e.pointerId);
  const y0 = e.clientY, h0 = panel.offsetHeight, t0 = performance.now();
  let moved = false;
  const move = ev => {
    if (!moved && Math.abs(ev.clientY - y0) < 6) return;
    if (!moved) { moved = true; body.classList.add('dragging'); }
    const h = Math.min(innerHeight * SHEET_FULL, Math.max(GRIP, h0 + y0 - ev.clientY));
    panel.style.height = `${h}px`;
  };
  const up = ev => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', up);
    grip.removeEventListener('pointercancel', up);
    const share = panel.offsetHeight / innerHeight;
    body.classList.remove('dragging');
    panel.style.height = '';
    if (!moved) { if (ev.type === 'pointerup') nextSize(); return; }
    // A quick flick goes one size up or down; a slow drag stops at the nearest size.
    const speed = (y0 - ev.clientY) / Math.max(1, performance.now() - t0); // px per ms, up is positive
    const from = h0 / innerHeight;
    if (speed > 0.5) setSheet(from < 0.3 ? 'half' : 'full');
    else if (speed < -0.5) setSheet(from > 0.7 && share > 0.3 ? 'half' : 'tucked');
    else setSheet(share > 0.72 ? 'full' : share > 0.27 ? 'half' : 'tucked');
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up);
  grip.addEventListener('pointercancel', up);
});

// ---------- dragging ----------
// One gesture on the handle or the menu. Decides after a few pixels whether it
// is sideways (move the menu) or up/down (move the handle; handle only).
function dragGesture(el, handle = null) {
  el.addEventListener('pointerdown', e => {
    if (!phone.matches || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const x0 = e.clientX, y0 = e.clientY, t0 = performance.now();
    const width = menuWidth();
    const startOpen = isMenuOpen();
    let mode = null; // 'x' (drawer), 'y' (handle) or null (not decided yet: maybe a tap)
    let p = startOpen ? 1 : 0;
    // Handles keep the pointer even when the finger leaves them. (Drawers do
    // not, so that taps on links and buttons inside them still work.)
    if (handle) el.setPointerCapture?.(e.pointerId);

    const move = ev => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!mode) {
        if (Math.hypot(dx, dy) < 8) return;
        mode = Math.abs(dx) > Math.abs(dy) ? 'x' : handle ? 'y' : 'none';
        if (mode === 'x') body.classList.add('dragging');
      }
      if (mode === 'x') {
        p = Math.min(1, Math.max(0, (startOpen ? 1 : 0) + dx / width));
        body.style.setProperty('--menu-p', p);
      } else if (mode === 'y') {
        const top = Math.min(innerHeight - 40, Math.max(40, ev.clientY));
        handle.style.top = `${top}px`;
      }
      if (mode && mode !== 'none') ev.preventDefault();
    };
    const up = ev => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      body.classList.remove('dragging');
      body.style.removeProperty('--menu-p');
      if (mode === 'x') {
        // A quick flick counts even if it did not reach halfway.
        const speed = (ev.clientX - x0) / Math.max(1, performance.now() - t0); // px per ms
        const open = speed > 0.5 ? true : speed < -0.5 ? false : p > 0.5;
        setMenu(open);
      } else if (mode === 'y') {
        const frac = parseFloat(handle.style.top) / innerHeight;
        handle.style.top = `${frac * 100}%`;
        store.set(handle.id + '-y', frac);
      } else if (!mode && handle && ev.type === 'pointerup') {
        setMenu(!isMenuOpen()); // a tap on the handle
      }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  });
}

// Keyboard (Enter / Space on the focused handle) toggles too.
menuHandle.addEventListener('click', e => e.detail === 0 && setMenu(!isMenuOpen()));

dragGesture(menuHandle, menuHandle);
// Swipe the open menu back towards its edge (vertical scrolling still works).
dragGesture(rail);
dragGesture(sidebar);

// ---------- keep things tidy ----------
// Choosing something in the menu shows its article, so the menu closes.
// Every new article opens at half height, so the part it is about stays in
// view; someone reading on the whole screen keeps the whole screen.
let lastHash = location.hash;
addEventListener('hashchange', () => {
  if (!phone.matches || location.hash === lastHash) return;
  lastHash = location.hash;
  setMenu(false);
  if (sheetSize() === 'tucked' || !body.classList.contains('panel-open')) setSheet('half');
});
// Leaving phone size: back to the normal desktop layout.
phone.addEventListener('change', () => { setMenu(false); setSheet('half'); });
