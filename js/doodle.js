// =============================================================
//  doodle.js — draw on the screen, then save a picture
//
//  For lecturers: switch on "Draw" in the bottom bar, sketch over the model
//  with a finger, pen or mouse, and save the result as a PNG.
//  While drawing, the model is dimmed to 50% so the strokes stand out, and
//  the model cannot be turned (the drawing would no longer match it).
//  Leaving draw mode clears the drawing.
//
//  Three pen colours (picked in the bar); the width is set just below.
// =============================================================
import { icon } from './icons.js';
import { t } from './i18n.js';

// Bright shades, so each one stands out on the dimmed dark model.
const PEN_COLOURS = [['black', '#111111'], ['grey', '#8a8a8a'], ['white', '#ffffff']]; // black and white, like the rest of the site
const PEN_WIDTH = 2;            // in screen pixels
const DIM = 0.45;               // how much the model fades (under a white wash) while drawing

/**
 * @param {object} o
 * @param {HTMLCanvasElement} o.glCanvas  the 3D view's canvas
 * @param {() => void} o.render           draws the 3D view once (needed right before reading its pixels)
 * @param {() => void} o.onChange         called when draw mode turns on or off
 */
export function initDoodle({ glCanvas, render, onChange }) {
  // The drawing surface covers the whole screen, under the menus and bars.
  const layer = document.createElement('canvas');
  layer.id = 'doodle';
  layer.hidden = true;
  layer.style.setProperty('--dim', DIM);
  document.body.append(layer);
  const ctx = layer.getContext('2d');

  let on = false;
  let strokes = [];   // each stroke: { colour, pts: [[x, y], …] } in screen pixels
  let colour = PEN_COLOURS[0][1];
  let current = null;

  // ---------- size: match the screen, sharp on high-density displays ----------
  function fit() {
    const r = devicePixelRatio || 1;
    layer.width = Math.round(innerWidth * r);
    layer.height = Math.round(innerHeight * r);
    redraw();
  }
  addEventListener('resize', () => on && fit());

  // ---------- drawing ----------
  function drawStroke(c, { colour, pts }, scale) {
    c.strokeStyle = colour;
    c.fillStyle = colour;
    c.lineWidth = PEN_WIDTH * scale;
    c.lineCap = c.lineJoin = 'round';
    if (pts.length === 1) { // a tap makes a dot
      c.beginPath();
      c.arc(pts[0][0] * scale, pts[0][1] * scale, (PEN_WIDTH / 2) * scale, 0, Math.PI * 2);
      c.fill();
      return;
    }
    // Smooth line: curves through the midpoints between samples.
    c.beginPath();
    c.moveTo(pts[0][0] * scale, pts[0][1] * scale);
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i], [nx, ny] = pts[i + 1];
      c.quadraticCurveTo(x * scale, y * scale, ((x + nx) / 2) * scale, ((y + ny) / 2) * scale);
    }
    const last = pts[pts.length - 1];
    c.lineTo(last[0] * scale, last[1] * scale);
    c.stroke();
  }
  function redraw() {
    ctx.clearRect(0, 0, layer.width, layer.height);
    const s = layer.width / innerWidth;
    for (const st of strokes) drawStroke(ctx, st, s);
  }

  layer.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    layer.setPointerCapture(e.pointerId);
    current = [[e.clientX, e.clientY]];
    strokes.push({ colour, pts: current });
    redraw();
    updateBar();
  });
  layer.addEventListener('pointermove', e => {
    if (!current) return;
    // Fast pens and fingers send several points per frame; keep them all.
    for (const ev of e.getCoalescedEvents?.() ?? [e]) current.push([ev.clientX, ev.clientY]);
    // Redraw once per frame, not once per pen event.
    if (!redrawQueued) { redrawQueued = true; requestAnimationFrame(() => { redrawQueued = false; redraw(); }); }
  });
  let redrawQueued = false;
  const end = () => { current = null; };
  layer.addEventListener('pointerup', end);
  layer.addEventListener('pointercancel', end);

  // ---------- the bar with Undo / Clear / Save / Done ----------
  const bar = document.createElement('div');
  bar.id = 'doodle-bar';
  bar.hidden = true;
  const button = (iconName, label, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `${icon(iconName)}<span>${label}</span>`;
    b.title = label;
    b.onclick = onClick;
    bar.append(b);
    return b;
  };
  // Colour swatches
  const swatches = document.createElement('div');
  swatches.className = 'pen-colours';
  swatches.setAttribute('role', 'radiogroup');
  for (const [name, hex] of PEN_COLOURS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pen-swatch';
    b.style.setProperty('--c', hex);
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', t(name));
    b.title = t(name);
    b.onclick = () => { colour = hex; paintSwatches(); };
    b.dataset.hex = hex;
    swatches.append(b);
  }
  const paintSwatches = () => swatches.querySelectorAll('.pen-swatch')
    .forEach(b => b.setAttribute('aria-checked', b.dataset.hex === colour));
  paintSwatches();
  bar.append(swatches);
  const undoBtn = button('undo', t('undo'), () => { strokes.pop(); redraw(); updateBar(); });
  const clearBtn = button('trash', t('clear'), () => { strokes = []; redraw(); updateBar(); });
  button('download', t('saveImage'), save);
  const doneBtn = button('check', t('done'), () => setOn(false));
  doneBtn.classList.add('on');
  document.body.append(bar);
  function updateBar() { undoBtn.disabled = clearBtn.disabled = strokes.length === 0; }

  // ---------- save: model (dimmed) + drawing, as a PNG ----------
  function save() {
    const out = document.createElement('canvas');
    out.width = layer.width;
    out.height = layer.height;
    const c = out.getContext('2d');
    render(); // the 3D canvas only holds its picture until the next frame, so draw it now and copy it at once
    c.drawImage(glCanvas, 0, 0, out.width, out.height);
    c.fillStyle = `rgba(255, 255, 255, ${DIM})`;
    c.fillRect(0, 0, out.width, out.height);
    c.drawImage(layer, 0, 0);
    out.toBlob(blob => {
      const a = document.createElement('a');
      const d = new Date(), p = n => String(n).padStart(2, '0');
      a.download = `building-anatomy-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.png`;
      a.href = URL.createObjectURL(blob);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }, 'image/png');
  }

  // ---------- on / off ----------
  function setOn(v) {
    on = v;
    strokes = [];
    current = null;
    layer.hidden = bar.hidden = !on;
    document.body.classList.toggle('doodling', on);
    if (on) fit();
    updateBar();
    onChange?.(on);
  }
  addEventListener('keydown', e => {
    if (!on) return;
    if (e.key === 'Escape') setOn(false);
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); strokes.pop(); redraw(); updateBar(); }
  });

  return {
    get on() { return on; },
    toggle: () => setOn(!on),
    bar,
  };
}
