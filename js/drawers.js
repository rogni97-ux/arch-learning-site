// =============================================================
//  drawers.js — phone layout (screens up to 800 px wide)
//
//  On a phone the menu (scales, "Browse by", parts list) is a drawer that
//  slides in from the left, and the article is a drawer that slides in from
//  the right. Each has a small handle on the screen edge:
//    · tap it to open or close the drawer
//    · drag it sideways to pull the drawer in or push it out
//    · drag it up or down to move the handle out of the way (remembered)
//  An open drawer can also be swiped back towards its edge.
//  On larger screens this file does nothing; the CSS keeps the desktop layout.
// =============================================================
import { icon } from './icons.js';
import { t } from './i18n.js';

const phone = matchMedia('(max-width: 800px)');
const body = document.body;
const rail = document.getElementById('rail');
const sidebar = document.getElementById('sidebar');
const panel = document.getElementById('panel');

// How far each drawer travels, in pixels (read from the CSS).
const menuWidth = () => rail.offsetWidth + sidebar.offsetWidth;
const articleWidth = () => panel.offsetWidth;

// Open state. The article drawer only exists while an article is shown
// (body.panel-open, set by main.js); "tucked" means pushed out of the way.
const isMenuOpen = () => body.classList.contains('menu-open');
const isArticleOpen = () => body.classList.contains('panel-open') && !body.classList.contains('art-tucked');
// Only one drawer is open at a time: opening one tucks the other away.
export const setMenu = open => {
  body.classList.toggle('menu-open', open);
  if (open) body.classList.add('art-tucked');
};
const setArticle = open => {
  body.classList.toggle('art-tucked', !open);
  if (open) body.classList.remove('menu-open');
};

// ---------- the two handles ----------
function makeHandle(id, side, iconName, label) {
  const b = document.createElement('button');
  b.id = id;
  b.type = 'button';
  b.className = `edge-handle ${side}`;
  b.innerHTML = icon(iconName);
  b.setAttribute('aria-label', label);
  b.title = label;
  // Height on screen, as a fraction of the window height, remembered.
  let y = 0.5;
  try { y = JSON.parse(localStorage.getItem(id + '-y')) ?? 0.5; } catch {}
  b.style.top = `${y * 100}%`;
  document.body.append(b);
  return b;
}
const menuHandle = makeHandle('menu-handle', 'left', 'list', t('openMenu'));
const articleHandle = makeHandle('article-handle', 'right', 'chevron', t('openArticle'));

// ---------- dragging ----------
// One gesture on a handle or a drawer. Decides after a few pixels whether it
// is sideways (move the drawer) or up/down (move the handle; handles only).
function dragGesture(el, { drawer, handle }) {
  el.addEventListener('pointerdown', e => {
    if (!phone.matches || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const x0 = e.clientX, y0 = e.clientY, t0 = performance.now();
    const width = drawer === 'menu' ? menuWidth() : articleWidth();
    const startOpen = drawer === 'menu' ? isMenuOpen() : isArticleOpen();
    const sign = drawer === 'menu' ? 1 : -1; // menu opens to the right, article to the left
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
        p = Math.min(1, Math.max(0, (startOpen ? 1 : 0) + sign * dx / width));
        body.style.setProperty(drawer === 'menu' ? '--menu-p' : '--art-p', p);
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
      body.style.removeProperty('--art-p');
      if (mode === 'x') {
        // A quick flick counts even if it did not reach halfway.
        const speed = (ev.clientX - x0) * sign / Math.max(1, performance.now() - t0); // px per ms
        const open = speed > 0.5 ? true : speed < -0.5 ? false : p > 0.5;
        drawer === 'menu' ? setMenu(open) : setArticle(open);
      } else if (mode === 'y') {
        const frac = parseFloat(handle.style.top) / innerHeight;
        handle.style.top = `${frac * 100}%`;
        try { localStorage.setItem(handle.id + '-y', JSON.stringify(frac)); } catch {}
        handle.dataset.dragged = '1'; // so the click that follows is not a tap
      } else if (!mode && handle && ev.type === 'pointerup') {
        // A tap on a handle: toggle its drawer.
        drawer === 'menu' ? setMenu(!isMenuOpen()) : setArticle(!isArticleOpen());
      }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  });
}

// Keyboard (Enter / Space on a focused handle) toggles too.
menuHandle.addEventListener('click', e => e.detail === 0 && setMenu(!isMenuOpen()));
articleHandle.addEventListener('click', e => e.detail === 0 && setArticle(!isArticleOpen()));

dragGesture(menuHandle, { drawer: 'menu', handle: menuHandle });
dragGesture(articleHandle, { drawer: 'article', handle: articleHandle });
// Swipe an open drawer back towards its edge (vertical scrolling still works).
dragGesture(rail, { drawer: 'menu' });
dragGesture(sidebar, { drawer: 'menu' });
dragGesture(panel, { drawer: 'article' });

// ---------- keep things tidy ----------
// Choosing something in the menu shows its article, so the menu closes.
// A new article always opens fully, even if the last one was tucked away.
// Exception: a part picked by tapping the model (or its name tag) keeps the
// article tucked at the side, so the model stays in view; the handle pulses
// once to show the article is there to pull open.
let lastHash = location.hash;
let peek = false;
export const peekArticle = () => { peek = true; };
addEventListener('hashchange', () => {
  const wasPeek = peek;
  peek = false;
  if (!phone.matches || location.hash === lastHash) return;
  lastHash = location.hash;
  setMenu(false);
  setArticle(!wasPeek);
  if (wasPeek) {
    articleHandle.classList.remove('pulse');
    void articleHandle.offsetWidth; // restart the animation
    articleHandle.classList.add('pulse');
  }
});
// Leaving phone size: back to the normal desktop layout.
phone.addEventListener('change', () => { setMenu(false); setArticle(true); });
