// =============================================================
//  ui.js — small helpers every page uses
//  (safe text, remembered settings, choosing and dropping files)
// =============================================================

// Text that is safe to put inside HTML (also inside "attributes").
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// Settings and progress remembered in this browser. When storage is blocked
// (private windows, strict settings) everything still works, just not remembered.
export const store = {
  get(key, fallback = null) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  },
};

// Content files are always checked for a newer copy. (GitHub Pages lets
// browsers keep files for 10 minutes; the check is cheap when nothing changed.)
export async function getJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} (${res.status})`);
  return res.json();
}

// Visitors who asked their system for less motion get instant changes.
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Pick files with the browser's file dialog.
export function chooseFile(accept = '', multiple = false) {
  return new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple });
    input.onchange = () => resolve([...input.files]);
    input.click();
  });
}

// Accept files dropped on an element. (Call once per element.)
export function dropTarget(el, onFiles) {
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drag'); });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('drag'); });
  el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('drag'); onFiles([...e.dataTransfer.files]); });
}

// A big "drop a file here" area: drop, click, Enter or Space.
export function dropZone(el, accept, onFiles) {
  el.onclick = async () => onFiles(await chooseFile(accept));
  el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } };
  dropTarget(el, onFiles);
}

// The name that follows the mouse over a 3D view inside a page.
export function moveTip(tip, text, e) {
  tip.hidden = !text;
  if (!text) return;
  tip.textContent = text;
  const r = tip.parentElement.getBoundingClientRect();
  tip.style.left = `${e.clientX - r.left + 14}px`;
  tip.style.top = `${e.clientY - r.top + 14}px`;
}

// The address after #, split at the slashes: "#/building/Envelope" ->
// ['building', 'Envelope']. A mistyped address (a stray %) is read as it is.
export function hashParts(hash = location.hash) {
  const plain = hash.replace(/^#\/?/, '');
  let text = plain;
  try { text = decodeURIComponent(plain); } catch {}
  return text.split('/').filter(Boolean);
}
