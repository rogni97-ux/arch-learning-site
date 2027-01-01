// =============================================================
//  main.js — the 3D viewer
//  Loads a model, colours it, and handles hover / click, the
//  model switcher and the "Browse by" view modes.
//  Read docs/HOW-IT-WORKS.md for a plain-language tour.
// =============================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { showArticle, hideArticle } from './articles.js';
import { initSearch } from './search.js';
import { icon } from './icons.js';
import { createViewCube } from './viewcube.js';
import { initDoodle } from './doodle.js';
import { createSection } from './section.js';
import { createInk } from './ink.js';
import { prepareExplode, applyExplode } from './explode.js';
import { COLORS, ISO_DIR, sizeOf, readModel, mergeLayer, surfaceMaterial, lineMaterial, pickElement, oncePerFrame } from './model-kit.js';
import { SITE } from './page.js';
import { esc, store, getJSON, reduceMotion, hashParts } from './ui.js';
import { SHEET_HALF } from './drawers.js'; // phone layout: menu as a drawer, article as a sheet from below
import { t as tr, L, lang, rtl, switchLanguage, translatePage } from './i18n.js';

translatePage(); // interface text in the chosen language, right-to-left for Hebrew

// ---------- 1. Look & feel: change these to restyle the model ----------
// (The colours shared with the lesson pages are in js/model-kit.js; the grey
// behind the model is --view-bg in css/base.css.)
// "Colour by system / discipline": each group gets its own solid colour,
// in this order. A "color" in taxonomies.json is ignored.
const PALETTE = [0x3f7fbf, 0x2e9b78, 0xb56f9a, 0xc9b84a, 0x58a6c9, 0x8d76c4, 0x6fae6a, 0x9a9a9a];
// (The line widths of the thick outline are in js/ink.js, the material colours in content/materials.json.)
const GHOST_OPACITY = 0.06;  // default for the X-ray slider: how visible the rest stays when something is isolated
const FOCUS_MARGIN = 2.5;    // how much surroundings to show when zoomed to a clicked element
const MIN_FOCUS_SIZE = 6;    // metres: never zoom closer than this

// ---------- 2. Scene, camera, renderer ----------
const container = document.getElementById('viewer');
const loadingEl = document.getElementById('loading');
// If anything goes wrong while starting, say so on screen instead of hanging.
for (const ev of ['error', 'unhandledrejection']) addEventListener(ev, e => {
  if (e.reason instanceof DOMException) return; // only a skipped page fade, not a real problem
  if (!cur) loadingEl.textContent = tr('startError') + (e.message ?? e.reason?.message ?? '');
});
let cur = null;       // the model on screen: { id, cfg, root, parts, box }
const scene = new THREE.Scene();
scene.background = COLORS.background;

// An orthographic camera gives the "isometric" look (no perspective).
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true }); // stencil: needed by the section cut fill
// Phones get a slightly lower resolution: it looks the same on a small screen
// and needs about half the work per frame.
const isPhone = () => innerWidth <= 800;
const canHover = matchMedia('(hover: hover)').matches; // false on touch screens: nothing may depend on hovering
// The 3D view is redrawn only when needed: invalidate() asks for new frames
// (see the render loop at the end of this file).
let dirtyFrames = 2;
function invalidate(frames = 2) { dirtyFrames = Math.max(dirtyFrames, frames); }
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isPhone() ? 1.5 : 2));
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
camera.userData.target = controls.target; // the view cube reads where the camera looks
controls.enableDamping = true;      // smooth, slightly "heavy" orbit
controls.maxPolarAngle = Math.PI / 2; // don't go below the ground (exactly level is allowed, for elevations)

// Section cut tool (see js/section.js); switched on from the bottom bar.
const section = createSection(renderer, scene, key => partColor(key));
// Thick outlines around every object (js/ink.js), drawn after the model.
const ink = createInk(renderer);
// What gets a thick outline: every surface on screen that is not see-through.
const inkTargets = () => cur ? Object.values(cur.parts).map(p => p.mesh).filter(m => m.visible && !m.material[0].transparent) : [];
function draw() { renderer.render(scene, camera); ink.draw(scene, camera, inkTargets()); }

// ---------- 3. Settings: which models exist, and how parts are grouped ----------
// content/models.json   : every model, its layers, and each layer's systems/disciplines
// content/taxonomies.json : the lists of systems, disciplines… (the "Browse by" options)
// content/explode.json  : how the layers of a detail move apart
// content/materials.json: the colour of each material
const [settings, TAX, EXPLODE, { materials: MATERIALS }] = await Promise.all(['content/models.json', 'content/taxonomies.json', 'content/explode.json', 'content/materials.json'].map(getJSON));
const MODELS = settings.models;
// Scales, from far to close: City > Building > Floor > Detail. Each model
// belongs to one ("level" in models.json); the Scale button switches between them.
const LEVELS = settings.levels;
const LEVEL_IDS = Object.keys(LEVELS);
const modelsIn = lv => Object.keys(MODELS).filter(id => MODELS[id].level === lv);
const levelOf = id => LEVEL_IDS.indexOf(MODELS[id]?.level);
const lastInLevel = {}; // the model last shown at each scale, so the Scale button returns to it
const TAX_IDS = Object.keys(TAX).filter(k => !k.startsWith('_'));

let anim = null;      // current camera animation
let focusBox = null;  // box of the element just clicked, to zoom to
let focused = null;   // { key, el }: the clicked element (shown grey)
let hovered = null;   // part key under the mouse
let selected = null;  // part key currently isolated, e.g. "Envelope/Windows"
let group = null;     // group currently isolated: { tax, term, keys: Set }
let preview = null;   // Set of part keys isolated while hovering a group title
const hiddenIn = {};  // layers switched off, per model: { 'detail-aluminium': Set of part keys }
const isOff = key => !!hiddenIn[cur?.id]?.has(key);
let apart = 0;        // how far the model is taken apart, 0..1 (kept when switching aluminium / stone)
let browseBy = 'systems'; // which taxonomy the sidebar is grouped by
// Viewer settings remembered between visits (see section 10).
let ghostOpacity = store.get('xray', GHOST_OPACITY); // X-ray slider
let colourMode = store.get('colourMode', false);     // colour every part…
let colourBy = store.get('colourBy') === 'groups' ? 'groups' : 'materials'; // …by its material or by its group
let labelsOn = store.get('labels', false);           // name tags pinned to parts (off until switched on)
if (TAX[store.get('browseBy')]) browseBy = store.get('browseBy');

// ---------- 4. Loading a model ----------
const loaded = {};    // models already downloaded, by ID (switching back is instant)
async function loadModel(id) {
  if (loaded[id]) return loaded[id];
  const cfg = MODELS[id];
  loadingEl.style.display = '';
  let gltf;
  try {
    // Show download progress (in MB) while the model loads.
    const buffer = await new THREE.FileLoader().setResponseType('arraybuffer').loadAsync(cfg.file, p => {
      const mb = n => (n / 1e6).toFixed(1);
      loadingEl.textContent = `${tr('loading', L(cfg))} ${mb(p.loaded)}${p.total ? ` / ${mb(p.total)}` : ''} MB`;
    });
    gltf = await readModel(buffer, renderer);
  } catch (err) {
    loadingEl.textContent = tr('loadError') + err.message;
    throw err;
  }
  loadingEl.style.display = 'none';
  const root = gltf.scene;
  const assoc = gltf.parser.associations; // three.js object -> glTF node / mesh it came from
  const parts = {};   // "Envelope/Windows" -> { mesh, lines, elements, box }

  // Sort every surface into its layer. Outline lines exported with the
  // model, if any, are dropped: crisp edges are drawn below instead, so all
  // models look the same.
  const surfaces = {};  // "Envelope/Windows" -> [mesh, …]
  const drop = [];
  root.traverse(o => {
    if (o.isLine) drop.push(o);
    if (!o.isMesh) return;
    const key = findLayerKey(o, cfg);
    if (key) (surfaces[key] ??= []).push(o);
    drop.push(o);
  });
  const box = new THREE.Box3().setFromObject(root);

  // Each layer is merged into one surface and one set of lines (see
  // js/model-kit.js). Each element (e.g. one window) keeps its own triangle
  // range, so clicking still zooms to that element and paints it alone.
  for (const [key, list] of Object.entries(surfaces)) {
    const layerBox = new THREE.Box3();
    list.forEach(m => layerBox.expandByObject(m));
    const layerSize = sizeOf(layerBox);
    // Which element is each surface part of? Rhino exports every face of a
    // solid (a wall, a slab, a stone panel) as its own surface, all inside
    // one object of the file: that object is the element, however big it is.
    // A loose group of objects (a window = frame + glass + sill) is one
    // element too, unless that group is nearly the whole layer.
    const objectOf = m => (m.parent && assoc.get(m.parent)?.meshes !== undefined ? m.parent : m);
    const elementOf = m => {
      const obj = objectOf(m), parent = obj.parent;
      if (!parent || parent.name || parent === root) return obj;
      parent.userData.size ??= sizeOf(new THREE.Box3().setFromObject(parent));
      return parent.userData.size > layerSize * 0.4 ? obj : parent;
    };
    const byElement = new Map();
    for (const m of list) {
      const el = elementOf(m);
      if (!byElement.has(el)) byElement.set(el, []);
      byElement.get(el).push(m);
    }
    const { surface, lines: lineGeo, elements } = mergeLayer([...byElement.values()], sizeOf(box));
    // Each object keeps the name it has in the 3D file (used by js/explode.js).
    [...byElement.keys()].forEach((o, i) => (elements[i].name = o.userData.name ?? o.name ?? ''));
    // Two materials each: [0] the layer, [1] the clicked element (see paint()).
    const mesh = new THREE.Mesh(surface, [surfaceMaterial(), surfaceMaterial()]);
    mesh.userData = { noCap: cfg.layers[key].material === 'glass' && cfg.level !== 'detail' }; // glass panes of whole buildings are sheets: no section fill
    const lines = new THREE.LineSegments(lineGeo, [lineMaterial(), lineMaterial()]);
    root.add(mesh, lines);
    setFocusRange(mesh, null);
    parts[key] = { mesh, lines, elements, box: layerBox };
  }
  // Only now: elementOf() needs to know which object each surface belongs to.
  drop.forEach(o => o.removeFromParent());
  const model = { id, cfg, root, parts, box };
  prepareExplode(model, EXPLODE.models[id]);
  return (loaded[id] = model);
}

// Paint one element of a merged layer with the second material: the layer's
// triangles (and outline) are split into before / element / after.
function setFocusRange(obj, el) {
  const g = obj.geometry, isLine = obj.isLine;
  const total = g.attributes.position.count;
  const [s, e] = !el ? [total, total] : isLine ? [el.line, el.lineEnd] : [el.tri * 3, el.triEnd * 3];
  g.clearGroups();
  if (s > 0) g.addGroup(0, s, 0);
  if (e > s) g.addGroup(s, e - s, 1);
  if (total > e) g.addGroup(e, total - e, 0);
}

// Walk up from a surface through its parent groups and find a pair of
// names "Group/Layer" that is listed in the model's settings, e.g.
// [Geometry, Windows, Envelope, 01_Building, 01_MODEL] -> "Envelope/Windows".
// Three.js renames duplicate names ("Walls" twice -> "Walls_1"),
// so we also try the name without that "_1" ending.
function findLayerKey(obj, cfg) {
  const names = [];
  for (let o = obj.parent; o; o = o.parent) names.push((o.name || '').trim());
  for (let i = 1; i < names.length; i++) {
    for (const layer of [names[i - 1], names[i - 1].replace(/_\d+$/, '')]) {
      const key = `${names[i]}/${layer}`;
      if (cfg.layers[key]) return key;
    }
  }
  return null;
}

// Show another model: swap it into the scene and rebuild the sidebar.
// Between models the view fades: zooming in towards a closer scale
// (City > Building > Floor > Detail), out towards a farther one, or a
// plain fade between two models of the same scale.
// One model change at a time: a second click waits for the first to finish.
let switching = Promise.resolve();
// (A model that fails to load must not block the ones after it.)
function setModel(id) {
  const change = switching.then(() => changeModel(id));
  switching = change.catch(() => {});
  return change;
}
async function changeModel(id) {
  if (cur?.id === id) return;
  const loading = loadModel(id);
  loading.catch(() => {}); // handled below, once the fade is over
  const step = cur ? Math.sign(levelOf(id) - levelOf(cur.id)) : null;
  const fade = cur && !reduceMotion();
  const ZOOM = 2.2; // how far the camera zooms during the change
  const keepDir = cur ? currentDir() : null;
  if (fade) {
    anim = null;
    const z0 = camera.zoom, t0 = controls.target.clone();
    // Zooming in: head for what is selected, if anything.
    const t1 = step > 0 && (selected || group) ? currentBox().getCenter(new THREE.Vector3()) : t0;
    await tween(320, k => {
      fadeTo(1 - k);
      camera.zoom = z0 * Math.pow(step > 0 ? ZOOM : step < 0 ? 1 / ZOOM : 1.08, k);
      applyCam({ target: t0.clone().lerp(t1, k), dir: currentDir(), dist: camera.position.distanceTo(controls.target), zoom: camera.zoom });
    });
  }
  let m;
  try { m = await loading; } catch (err) {
    if (!cur) throw err;       // the first model: the message stays on screen
    fadeTo(1);                 // keep showing the model that was there…
    frame(cur.box);
    setTimeout(() => (loadingEl.style.display = 'none'), 4000); // …and the message for a moment
    throw err;
  }
  if (cur === m) { fadeTo(1); return; }
  if (cur) scene.remove(cur.root);
  cur = m;
  if (!m.canExplode) apart = 0;
  applyExplode(m, apart);
  lastInLevel[MODELS[id].level] = id;
  scene.add(m.root);
  // A section cut belongs to the model it was made on: start the next one uncut.
  if (section.on) section.setOn(false);
  section.setModel(m);
  selected = group = hovered = preview = focused = focusBox = null;
  buildSidebar();
  updateToolbar();
  frame(m.box, false, 1.1, keepDir ?? ISO_DIR);
  scheduleLabels();
  if (fade) {
    const z1 = camera.zoom;
    await tween(380, k => {
      fadeTo(k);
      camera.zoom = z1 * Math.pow(step > 0 ? 1 / ZOOM : step < 0 ? ZOOM : 0.93, 1 - k);
      camera.updateProjectionMatrix();
    });
  }
}

// Run fn(k) every frame for ms milliseconds, k going 0 → 1 (eased).
function tween(ms, fn) {
  return new Promise(done => {
    const t0 = performance.now();
    const tick = now => {
      const t = Math.min(1, (now - t0) / ms);
      fn(t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      invalidate();
      if (t < 1) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  });
}
// Fade the 3D view (and its name tags) in or out.
function fadeTo(v) {
  renderer.domElement.style.opacity = v;
  document.getElementById('labels').style.opacity = v;
}

// ---------- 5. Groups: which parts belong to a system / discipline ----------
const termsOf = (key, tax) => cur.cfg.layers[key]?.[tax] ?? [];
const keysIn = (tax, term) => new Set(Object.keys(cur.parts).filter(k => termsOf(k, tax).includes(term)));
const termLabel = (tax, term) => L(TAX[tax]?.terms[term]) || term;
function labelOf(key) { return L(cur.cfg.layers[key]) || key; }
// "Colour by group": each group gets the next solid colour in PALETTE.
const termColor = (tax, term) => PALETTE[Object.keys(TAX[tax].terms).indexOf(term) % PALETTE.length];
const groupColor = key => { const t = termsOf(key, browseBy)[0]; return t ? termColor(browseBy, t) : null; };
// The colour of a part's material (models.json says which, materials.json its colour).
const materialColor = key => { const m = MATERIALS[cur.cfg.layers[key]?.material]; return m ? parseInt(m.color.slice(1), 16) : null; };
// The section cut always shows colours: the materials, unless "by system" is on.
const partColor = key => colourMode && colourBy === 'groups' ? groupColor(key) : materialColor(key);
// Colours on screen now: on the whole model, or only where it is cut.
const coloursShown = () => colourMode || (section.on && section.fill);
const hex = c => '#' + c.toString(16).padStart(6, '0');
function boxOf(keys) {
  const b = new THREE.Box3();
  keys.forEach(k => b.union(cur.parts[k].box));
  return b.isEmpty() ? cur.box : b;
}

// ---------- 6. Camera framing (isometric start view) ----------

// margin: how much empty space to leave around the box (1.1 = tight fit,
// bigger = more surroundings visible). dir: direction to look from (for the
// view buttons); by default the current one, or isometric at start.
function frame(box, animate = true, margin = 1.1, dir = null) {
  const center = box.getCenter(new THREE.Vector3());
  // Never zoom in closer than MIN_FOCUS_SIZE metres, so tiny parts keep some context.
  // (Small detail models use their own size instead, so they fill the screen.)
  const minSize = Math.min(MIN_FOCUS_SIZE, sizeOf(cur.box));
  const size = Math.max(sizeOf(box), minSize);
  const { L, R, T, B } = freeArea(true);
  dir = (dir ?? (animate ? currentDir() : ISO_DIR)).clone().normalize();
  // With labels on, leave a column free on each side for the names (section 11).
  const w = R - L - labelRoom(R - L), h = B - T;
  let zoom = Math.min(w, h) / (size * margin);
  // Taken apart, a detail is long and thin: fit it as seen from here, not by its longest diagonal.
  if (cur.explode && box === cur.box) {
    const seen = seenSize(box, dir);
    zoom = Math.min(w / seen.w, (h - 40) / seen.h) / margin;
  }
  // The camera always stays well outside the model (distance based on the
  // whole model), so nothing gets cut off when zoomed in on a small part.
  const dist = sizeOf(cur.box) * 2;
  fit = { zoom, box, margin, target: center };
  const to = { target: center, dir, dist, zoom };
  if (!animate || reduceMotion()) { anim = null; applyCam(to); return scheduleLabels(); }
  const from = { target: controls.target.clone(), dir: currentDir(), dist: camera.position.distanceTo(controls.target), zoom: camera.zoom };
  // Turn the viewing direction along the shortest arc (works even for front -> back).
  anim = { from, to, t: 0, turn: new THREE.Quaternion().setFromUnitVectors(from.dir, dir) };
}
// The legend or a bar came or went: fit the model to the room that is left,
// unless the reader has zoomed to something themselves.
let fit = null; // the last fit: { zoom, box, margin, target }
// Is the view still as the site fitted it (turning the model does not count)?
const atFit = () => !fit || (!!anim && !anim.byReader) || (!anim && Math.abs(camera.zoom / fit.zoom - 1) < 0.02 && controls.target.distanceTo(fit.target) * camera.zoom < 6);
function refit() {
  if (atFit()) frame(fit?.box ?? currentBox(), true, fit?.margin);
}
// The room above the bars changed while the reader is zoomed in: move the
// camera along, so the model stays where it is on the screen.
function holdStill(before) {
  const px = (freeArea().B - before) / 2;
  if (!px) return;
  const by = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(-px / camera.zoom);
  controls.target.add(by);
  camera.position.add(by);
  invalidate();
}
// How wide and high a box looks from a direction, in units of the model.
function seenSize(box, dir) {
  const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right);
  const s = box.getSize(new THREE.Vector3());
  const along = v => Math.abs(v.x) * s.x + Math.abs(v.y) * s.y + Math.abs(v.z) * s.z;
  return { w: along(right), h: along(up) };
}
const currentDir = () => camera.position.clone().sub(controls.target).normalize();

function applyCam({ target, dir, dist, zoom }) {
  controls.target.copy(target);
  camera.position.copy(target).addScaledVector(dir, dist);
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
  invalidate();
}

// The part of the screen not covered by the rail, the parts list or the
// article: the model is centred and fitted inside it. final = where the
// article panel will end up (it slides in), instead of where it is right now.
const bottomBars = ['toolbar', 'explode-bar', 'section-bar', 'legend', 'label-key'].map(id => document.getElementById(id));
const RAIL_W = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rail-w')) || 52;
function freeArea(final = false) {
  const w = innerWidth;
  if (w <= 800) {
    // Phone: the article is a sheet at the bottom; the bars and the list of
    // numbered names stand there too. The model gets what is left above them.
    const open = document.body.classList.contains('panel-open') && !document.body.classList.contains('art-tucked');
    const sheet = final && open ? innerHeight * (1 - SHEET_HALF) : document.getElementById('panel').getBoundingClientRect().top;
    let B = Math.min(innerHeight, Math.max(sheet, innerHeight * (1 - SHEET_HALF)));
    if (!open) for (const el of bottomBars) if (!el.hidden) B = Math.min(B, el.getBoundingClientRect().top || B);
    return { L: 0, R: w, T: 0, B };
  }
  // The colour legend stands under the model: keep the model above it.
  const legend = document.getElementById('legend');
  const T = 0, B = legend.hidden ? innerHeight : legend.getBoundingClientRect().top;
  // The rail and list are on the left (on the right in Hebrew), the article
  // on the other side.
  const side = document.getElementById('sidebar').getBoundingClientRect();
  const rail = document.getElementById('rail').getBoundingClientRect();
  const railW = RAIL_W;
  const panel = document.getElementById('panel');
  const open = document.body.classList.contains('panel-open');
  const pr = panel.getBoundingClientRect();
  if (!rtl) {
    const L = side.width ? side.right : rail.left + railW;
    const R = final ? (open ? w - panel.offsetWidth : w) : Math.min(w, pr.left);
    return { L, R: Math.max(R, L + 100), T, B };
  }
  const R = side.width ? side.left : rail.right - railW;
  const L = final ? (open ? panel.offsetWidth : 0) : Math.max(0, pr.right);
  return { L: Math.min(L, R - 100), R, T, B };
}
// What the view buttons should frame: the selection, or the whole model.
function currentBox() {
  if (selected) return cur.parts[selected].box;
  if (group) return boxOf(group.keys);
  return cur.box;
}

// ---------- 7. Hover & selection ----------
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
const tooltip = document.getElementById('tooltip');

// While a button is held the model is being turned, and a finger never hovers.
const hoverAt = oncePerFrame(onHoverMove);
renderer.domElement.addEventListener('pointermove', e => { if (!e.buttons && e.pointerType !== 'touch') hoverAt(e); });
renderer.domElement.addEventListener('pointerdown', () => { hoverAt.cancel(); tooltip.hidden = true; });
renderer.domElement.addEventListener('pointerleave', () => {
  hoverAt.cancel();
  tooltip.hidden = true;
  if (hovered) { hovered = null; paint(); }
});
function onHoverMove(e) {
  if (!cur) return;
  // Over the view cube: show where a click would turn the camera.
  if (viewCube.hover(e.clientX, e.clientY)) {
    if (hovered) { hovered = null; paint(); }
    renderer.domElement.style.cursor = 'pointer';
    renderer.domElement.title = tr('cubeTip');
    tooltip.hidden = true;
    return;
  }
  renderer.domElement.title = '';
  const key = pickAt(e)?.key ?? null;
  if (key !== hovered) { hovered = key; paint(); }
  renderer.domElement.style.cursor = key ? 'pointer' : 'grab';
  tooltip.hidden = !key;
  if (key) {
    tooltip.textContent = labelOf(key);
    tooltip.style.left = e.clientX + 14 + 'px';
    tooltip.style.top = e.clientY + 14 + 'px';
  }
}

// A "click" only counts if the mouse barely moved (otherwise it was an orbit drag).
let downAt = null;
renderer.domElement.addEventListener('pointerdown', e => (downAt = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', e => {
  if (!cur || !downAt || e.button !== 0 || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  if (viewCube.click(e.clientX, e.clientY)) return;
  const hit = pickAt(e);
  const key = hit?.key ?? null;
  if (!key) { if (selected || group) location.hash = '#/' + cur.id; return; } // empty space = deselect
  // Zoom to the element that was clicked (e.g. one window), not the whole layer.
  const el = hit.element;
  focusBox = el.box.clone();
  focused = { key, el };
  if (key === selected) { frame(focusBox, true, FOCUS_MARGIN); focusBox = null; paint(); } // same layer
  else location.hash = partHash(key); // the URL drives selection (see route())
});

// Which parts are isolated right now (null = the whole model is shown).
function selectedKeys() { return selected ? new Set([selected]) : group ? group.keys : null; }

// The object at a point of the screen: { key, element, point }, or null.
function pickAt({ clientX, clientY }) {
  mouse.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(mouse, camera);
  // When a part or group is isolated, only those parts can be hovered/clicked.
  const sel = selectedKeys();
  const parts = Object.entries(cur.parts).filter(([k]) => !isOff(k) && (!sel || sel.has(k)));
  return pickElement(raycaster.ray, parts, { accept: section.keeps }); // skip what the section cut has hidden
}

const WHITE = new THREE.Color(0xffffff);
// With Colours on, the picked part keeps its own colour and the rest fades.
const REST_OPACITY = 0.3; // one object clicked: how visible the rest of its layer stays
// Lines around a picked part: a darker shade of its colour, so that thin parts
// such as pipes don't disappear under black lines.
const lineShade = new THREE.Color();
const shadeOf = key => { const c = partColor(key); return c === null ? COLORS.edges : lineShade.setHex(c).multiplyScalar(0.7).getHex(); };
// Re-colour every mesh based on the current hover / selection / view mode.
function paint() {
  invalidate(); // colours changed: draw a new frame
  if (!cur) return;
  const sel = selectedKeys();
  const visible = preview ?? sel;          // hovering a group title previews that group
  for (const [key, p] of Object.entries(cur.parts)) {
    const strong = visible?.has(key);
    const isHover = key === hovered && !sel?.has(key);
    const ghost = visible && !strong;
    p.mesh.visible = p.lines.visible = !isOff(key);
    // When one element was clicked, the rest of its layer turns light grey.
    const focusEl = selected && focused?.key === key ? focused.el : null;
    for (const m of [p.mesh, p.lines]) {
      setFocusRange(m, focusEl);
      m.material.forEach((mat, i) => {   // [0] the layer, [1] the clicked element
        // Selected parts are solid blue. One object clicked: only that object
        // (the whole polysurface) turns blue, the rest of its layer stays white.
        // With Colours on nothing turns blue: everything except the picked part fades.
        const picked = strong && (!focusEl || i === 1);
        const blue = picked && !colourMode;
        const rest = colourMode && strong && !picked;
        const faint = !!(ghost || rest);
        // Lines: white on a blue object, so its inner edges keep their contrast
        // (its outline comes from js/ink.js); grey while the section cut is on.
        if (m.isLine) mat.color.setHex(blue ? COLORS.onSelected : section.on ? COLORS.faded : colourMode && strong ? shadeOf(key) : COLORS.edges);
        else {
          const base = colourMode && !ghost ? partColor(key) ?? COLORS.model : COLORS.model;
          mat.color.setHex(blue ? COLORS.selected : isHover && !colourMode ? COLORS.hover : base);
          // Paler behind a cut, so the cut itself stands out.
          if (colourMode && section.on && !strong && !isHover) mat.color.lerp(WHITE, 0.6);
          // Part under the mouse: the others turn paler.
          if (colourMode && hovered && !visible && !isHover) mat.color.lerp(WHITE, 0.65);
        }
        // Switching transparency needs a shader rebuild, so flag it only on change.
        if (mat.transparent !== faint) mat.needsUpdate = true;
        mat.transparent = faint;
        mat.opacity = ghost ? ghostOpacity : rest ? REST_OPACITY : 1;
        mat.depthWrite = !faint;
      });
    }
  }
  document.querySelectorAll('#layer-list button').forEach(b =>
    b.classList.toggle('active', b.dataset.key === selected));
  document.querySelectorAll('#layer-list .cat-title').forEach(a =>
    a.classList.toggle('active', !!group && a.dataset.tax === group.tax && a.dataset.term === group.term));
  // The section cut fills and outlines only the parts that are not ghosted.
  section.setVisibleParts(k => !isOff(k) && (!visible || visible.has(k)));
  // With a cut, only the cut stays black.
  ink.color = section.on ? COLORS.faded : colourMode && selected && !preview ? shadeOf(selected) : COLORS.edges;
  markLabels();
  refreshLabels();
}

// ---------- 8. URL routing ----------
// The address says what is shown, so links can be shared and articles can link
// to each other:
//   #/building                          a model, nothing selected
//   #/building/Envelope/Windows         a part of a model
//   #/building/systems/Structure        a group (view mode) in a model
//   #/Envelope/Windows, #/Construction  older short links still work
const partHash = key => `#/${cur.id}/${key}`;
const groupHash = (tax, term) => `#/${cur.id}/${tax}/${term}`;

// Find a term by its ID or an old name (alias), in one taxonomy or any.
function findTerm(name, taxes = TAX_IDS) {
  for (const tax of taxes) {
    for (const [id, t] of Object.entries(TAX[tax].terms)) {
      if (id === name || t.aliases?.includes(name)) return { tax, term: id };
    }
  }
  return null;
}

// Read an address like the ones above: which model, and which part or group.
function parseHash(hash) {
  const segs = hashParts(hash);
  // Which model? The first part of the address, or keep the current one. A short
  // link to a part (#/Envelope/Windows) opens the model that has that part.
  let modelId = cur?.id ?? settings.default;
  if (MODELS[segs[0]]) modelId = segs.shift();
  else if (segs.length === 2 && !TAX[segs[0]] && !MODELS[modelId].layers[segs.join('/')]) {
    modelId = Object.keys(MODELS).find(id => MODELS[id].layers[segs.join('/')]) ?? modelId;
  }
  const key = segs.join('/');
  // #/article/<file>: a page not tied to a part (keeps the current model)
  if (segs[0] === 'article' && segs[1]) return { modelId, key: '', g: null, article: segs[1] };
  const g = TAX[segs[0]] && segs[1] ? findTerm(segs[1], [segs[0]]) : segs.length === 1 ? findTerm(segs[0]) : null;
  return { modelId, key, g };
}

let routeId = 0;
async function route() {
  const me = ++routeId;
  const { modelId, key, g, article } = parseHash(location.hash);
  try { await setModel(modelId); } catch { if (!cur) return; }
  if (me !== routeId) return; // another click arrived while the model was loading
  if (cur.id !== modelId) return history.replaceState(null, '', '#/' + cur.id); // it could not be loaded
  hovered = preview = null; // what the mouse was on may be gone from the page

  if (article) {
    // ----- a stand-alone article (calculators, topics with no part yet) -----
    selected = group = focused = null;
    document.body.classList.add('panel-open');
    paint();
    frame(cur.box);
    const a = settings.articles?.[article];
    setTitle(a ? L(a) : tr('articleNotFound'));
    const shown = await showArticle({
      file: article, title: a ? L(a) : tr('articleNotFound'), crumb: crumbs(tr('articleWhere')),
      fallback: a ? tr('notWritten') : tr('articleNotFoundText'),
    });
    if (shown) decorateLinks();
  } else if (cur.parts[key]) {
    // ----- one part -----
    selected = key;
    group = null;
    if (isOff(key)) switchLayers([key], true); // asked for by name: bring it back
    document.body.classList.add('panel-open');
    const layer = cur.cfg.layers[key];
    paint();
    revealSelection();
    // Clicked in 3D: zoom to that element. Chosen from the list: show the whole layer.
    if (focusBox) frame(focusBox, true, FOCUS_MARGIN);
    else { focused = null; paint(); frame(cur.parts[key].box); }
    focusBox = null;
    setTitle(L(layer), L(cur.cfg));
    const term = termsOf(key, browseBy)[0];
    const shown = await showArticle({
      file: layer.article,
      title: L(layer),
      crumb: crumbs(L(layer), term && [termLabel(browseBy, term), groupHash(browseBy, term)]),
      chips: chipsFor(key),
      after: partPager(key),
    });
    if (shown) decorateLinks();
  } else if (g) {
    // ----- a group: isolate every part of one system / discipline -----
    selected = null;
    focused = null;
    group = { ...g, keys: keysIn(g.tax, g.term) };
    if (browseBy !== g.tax) setBrowseBy(g.tax);
    document.body.classList.add('panel-open');
    paint();
    revealSelection();
    frame(boxOf(group.keys));
    const t = TAX[g.tax].terms[g.term];
    setTitle(L(t), L(cur.cfg));
    const shown = await showArticle({
      file: t.article,
      title: L(t),
      crumb: crumbs(L(t)),
      fallback: tr('groupIntro', L(t)),
      after: partList(group.keys),
    });
    if (shown) decorateLinks();
  } else {
    // ----- nothing selected: the whole model -----
    selected = group = focused = null;
    document.body.classList.remove('panel-open', 'list-pinned');
    hideArticle();
    setTitle(L(cur.cfg));
    paint();
    frame(cur.box, true, 1.1, resetView ? ISO_DIR : null);
    resetView = false;
  }
}
let explodeOpen = false; // the Take apart bar is showing
let resetView = false; // the Reset button was pressed: turn back to the start view too
window.addEventListener('hashchange', route);

// The browser tab (and history) says what is open: "Windows · Medium-rise · Building Anatomy".
const setTitle = (...names) => (document.title = [...names, tr('brand')].join(' · '));

// "Medium-rise › Envelope › Windows" above the title; middle: [name, address].
const crumbs = (last, middle) => [[L(cur.cfg), '#/' + cur.id], middle].filter(Boolean)
  .map(([name, href]) => `<a href="${href}">${esc(name)}</a> › `).join('') + esc(last);

// Previous / next part at the end of an article, in the order of the parts
// list, so the whole model can be read part by part.
function partPager(key) {
  const order = [...new Set(partGroups().flatMap(g => g.keys))];
  const i = order.indexOf(key);
  if (order.length < 2 || i < 0) return '';
  const link = (k, cls, iconName, label) => k ? `<a class="btn ${cls}" href="${partHash(k)}">${cls === 'prev' ? icon(iconName, 'icon flip come') : ''}` +
    `<span><small>${tr(label)}</small>${esc(labelOf(k))}</span>${cls === 'next' ? icon(iconName, 'icon flip go') : ''}</a>` : '';
  return `<nav class="part-pager">${link(order[i - 1], 'prev', 'back', 'prevPart')}${link(order[i + 1], 'next', 'arrow', 'followingPart')}</nav>`;
}

// Small links under the article title: every system and discipline of a part.
function chipsFor(key) {
  const rows = TAX_IDS.map(tax => {
    const terms = termsOf(key, tax);
    if (!terms.length) return '';
    return `<div class="chips"><span class="chips-label">${esc(L(TAX[tax]))}</span>` +
      terms.map(t => `<a class="chip" href="${groupHash(tax, t)}">${esc(termLabel(tax, t))}</a>`).join('') + '</div>';
  }).join('');
  return rows;
}

// The list of parts shown at the bottom of a group overview.
function partList(keys) {
  if (!keys.size) return `<p class="muted">${tr('noParts')}</p>`;
  return `<h2>${esc(tr('inThisModel', L(cur.cfg)))}</h2><ul>` +
    [...keys].map(k => `<li><a href="${partHash(k)}">${esc(labelOf(k))}</a></li>`).join('') + '</ul>';
}

const closeArticle = () => { if (cur && document.body.classList.contains('panel-open')) location.hash = '#/' + cur.id; };
document.getElementById('close').onclick = closeArticle;
// Reset: nothing selected, and the isometric view it all started with.
document.getElementById('reset').onclick = () => {
  if (!cur) return;
  resetView = true;
  if (document.body.classList.contains('panel-open')) closeArticle(); else route();
};
// Escape closes the article, unless it is closing something else first
// (the search box, draw mode, the model menu or the welcome card).
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || document.activeElement?.id === 'search' || doodle.on || !modelMenu.hidden || !welcome.hidden) return;
  closeArticle();
});

// ---------- 9. Sidebar: model switcher, "Browse by", and the grouped part list ----------
function setBrowseBy(tax) {
  browseBy = tax;
  store.set('browseBy', tax);
  buildSidebar();
  updateToolbar();
  paint();
  revealSelection();
}

// Fill a column of the icon rail: one button per item, icon + title. Buttons
// that are already there are kept (their look then changes smoothly).
function railButtons(el, items, activeId, onPick) {
  for (const { id, label, iconName, note, menu } of items) {
    let b = el.querySelector(`[data-id="${id}"]`);
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.dataset.id = id;
      b.title = label;
      b.innerHTML = `${icon(iconName)}<span class="lbl">${esc(label)}<small></small></span>` +
        (menu ? `<span class="more">${icon('chevron')}</span>` : '');
      if (menu) b.setAttribute('aria-haspopup', 'menu');
      b.onclick = () => onPick(id, b);
      el.append(b);
    }
    b.querySelector('small').textContent = note ?? '';
    b.classList.toggle('on', id === activeId);
    b.setAttribute('aria-pressed', id === activeId);
  }
}

// The menu of models at one scale (e.g. Building: tower, medium, small, public).
const modelMenu = document.getElementById('model-menu');
function openModelMenu(lv, btn) {
  if (!modelMenu.hidden && modelMenu.dataset.level === lv) return closeModelMenu();
  modelMenu.dataset.level = lv;
  modelMenu.setAttribute('aria-label', tr('chooseModelAt', L(LEVELS[lv])));
  modelMenu.innerHTML = `<div class="menu-title">${esc(L(LEVELS[lv]))}</div>`;
  for (const id of modelsIn(lv)) {
    const m = MODELS[id];
    const note = [m[`note_${lang}`] ?? m.note, m.placeholder && tr('placeholder')].filter(Boolean).join(' · ');
    const a = document.createElement('a');
    a.href = '#/' + id;
    a.setAttribute('role', 'menuitem');
    a.classList.toggle('on', id === cur.id);
    a.innerHTML = `${icon(m.icon)}<span>${esc(L(m))}${note ? `<small>${esc(note)}</small>` : ''}</span>`;
    a.onclick = closeModelMenu;
    modelMenu.appendChild(a);
  }
  // Beside the rail at its opened width (it may still be sliding open).
  const r = btn.getBoundingClientRect(), rail = document.getElementById('rail').getBoundingClientRect();
  // On a phone the rail never widens, so the menu sits right beside the button.
  const railOpen = isPhone() ? rail.width
    : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rail-open')) || 220;
  modelMenu.hidden = false;
  modelMenu.style.top = `${Math.min(r.top, innerHeight - modelMenu.offsetHeight - 12)}px`;
  if (rtl) { modelMenu.style.left = 'auto'; modelMenu.style.right = `${innerWidth - rail.right + railOpen + 8}px`; }
  else modelMenu.style.left = `${rail.left + railOpen + 8}px`;
  btn.setAttribute('aria-expanded', 'true');
  (modelMenu.querySelector('a.on') ?? modelMenu.querySelector('a'))?.focus({ preventScroll: true });
}
function closeModelMenu() {
  modelMenu.hidden = true;
  document.querySelectorAll('#model-switch [aria-expanded]').forEach(b => b.removeAttribute('aria-expanded'));
}
addEventListener('pointerdown', e => {
  if (!modelMenu.hidden && !modelMenu.contains(e.target) && !e.target.closest('#model-switch')) closeModelMenu();
});
// Keyboard: arrows move through the menu, Escape goes back to its button.
modelMenu.addEventListener('keydown', e => {
  const items = [...modelMenu.querySelectorAll('a')], i = items.indexOf(document.activeElement);
  const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  items.at(to % items.length).focus();
});
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || modelMenu.hidden) return;
  const btn = document.querySelector('#model-switch [aria-expanded]');
  closeModelMenu();
  btn?.focus();
});

// The Scale button: shows the scale on screen and opens the list of all four.
const scaleBox = document.getElementById('scale');
scaleBox.innerHTML = `<button id="scale-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="scale-menu"><span>${esc(tr('scale'))}: <b></b></span>${icon('down')}</button>
  <div id="scale-menu" class="pop" role="menu" aria-label="${esc(tr('scale'))}" hidden>${LEVEL_IDS.map(lv =>
    `<button type="button" role="menuitemradio" tabindex="-1" data-level="${lv}">${esc(L(LEVELS[lv]))}</button>`).join('')}</div>`;
const scaleBtn = document.getElementById('scale-btn'), scaleMenu = document.getElementById('scale-menu');
const scaleItems = [...scaleMenu.children];
// The model to show at a scale: the last one seen there, else the first real one.
const modelAt = lv => lastInLevel[lv] ?? modelsIn(lv).find(id => !MODELS[id].placeholder) ?? modelsIn(lv)[0];
function openScaleMenu(open) {
  scaleMenu.hidden = !open;
  scaleBtn.setAttribute('aria-expanded', open);
  if (open) scaleItems[levelOf(cur?.id)]?.focus({ preventScroll: true });
}
scaleBtn.onclick = () => openScaleMenu(scaleMenu.hidden);
scaleItems.forEach(b => b.onclick = () => {
  openScaleMenu(false);
  scaleBtn.focus({ preventScroll: true });
  if (cur && MODELS[cur.id].level !== b.dataset.level) location.hash = '#/' + modelAt(b.dataset.level);
});
addEventListener('pointerdown', e => { if (!scaleMenu.hidden && !scaleBox.contains(e.target)) openScaleMenu(false); });
// Keyboard: arrows move through the list, Escape goes back to the button
// (and closes nothing else), Tab leaves the list.
scaleBox.addEventListener('keydown', e => {
  if (scaleMenu.hidden) return;
  const i = scaleItems.indexOf(document.activeElement), n = scaleItems.length;
  const to = { ArrowDown: i + 1, ArrowUp: i < 0 ? n - 1 : i - 1 + n, Home: 0, End: n - 1 }[e.key];
  if (to !== undefined) { e.preventDefault(); scaleItems[to % n].focus(); }
  if (e.key === 'Escape') { e.stopPropagation(); openScaleMenu(false); scaleBtn.focus(); }
  if (e.key === 'Tab') openScaleMenu(false);
});
function updateScale() {
  const i = levelOf(cur.id);
  scaleBtn.querySelector('b').textContent = L(LEVELS[LEVEL_IDS[i]]);
  scaleItems.forEach((b, j) => b.setAttribute('aria-checked', j === i));
}

// Zoom buttons: they only move the camera and never change the model.
const ZOOM_STEP = 1.5;            // how much closer one press comes
const ZOOM_RANGE = [0.25, 40];    // farthest and closest, compared with the whole model on screen
const zoomBox = document.getElementById('zoom');
const [zoomInBtn, zoomOutBtn] = [['plus', 'zoomIn', () => zoomBy(ZOOM_STEP)], ['minus', 'zoomOut', () => zoomBy(1 / ZOOM_STEP)],
  ['fit', 'zoomFit', () => { if (cur) frame(cur.box); }]].map(([ic, key, onclick]) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', innerHTML: icon(ic), title: tr(key), onclick });
  b.setAttribute('aria-label', tr(key));
  zoomBox.append(b);
  return b;
});
function zoomLimits() {
  const { L, R, T, B } = freeArea(), whole = Math.min(R - L, B - T) / sizeOf(cur.box);
  return ZOOM_RANGE.map(k => k * whole);
}
function zoomBy(k) {
  if (!cur) return;
  const [min, max] = zoomLimits();
  // Pressed again while still moving: go on from where that move was heading.
  const now = { target: controls.target.clone(), dir: currentDir(), dist: camera.position.distanceTo(controls.target), zoom: camera.zoom };
  const end = anim ? anim.to : now;
  // Already past a limit (by pinching, say): stay there rather than jump back.
  const zoom = k > 1 ? Math.max(end.zoom, Math.min(max, end.zoom * k)) : Math.min(end.zoom, Math.max(min, end.zoom * k));
  const to = { ...end, zoom };
  if (reduceMotion()) { anim = null; applyCam(to); return scheduleLabels(); }
  anim = { from: now, to, t: 0, turn: new THREE.Quaternion().setFromUnitVectors(now.dir, to.dir), byReader: true };
  invalidate();
}
// At the closest or farthest the button turns pale.
function updateZoom() {
  if (!cur) return;
  const [min, max] = zoomLimits();
  for (const [b, end] of [[zoomInBtn, camera.zoom >= max * 0.999], [zoomOutBtn, camera.zoom <= min * 1.001]]) {
    if (b.getAttribute('aria-disabled') !== String(end)) b.setAttribute('aria-disabled', end);
  }
}

// Which groups are folded open, per model and list ("building|systems|Structure").
const openGroups = new Set();
const groupId = term => `${cur.id}|${browseBy}|${term}`;

// Versions of the same detail built differently (aluminium / stone facade):
// models that share a 'variant' group in content/models.json get a switch
// under the sidebar title. The selected part stays selected if the other
// version has it too, and the camera keeps its direction.
function buildVariantSwitch() {
  const box = document.getElementById('variant-switch');
  const v = MODELS[cur.id].variant;
  const ids = v ? Object.keys(MODELS).filter(id => MODELS[id].variant?.group === v.group) : [];
  box.hidden = ids.length < 2;
  if (box.hidden) return box.replaceChildren();
  const caption = L(settings.variants?.[v.group] ?? {});
  box.setAttribute('aria-label', caption);
  box.innerHTML = (caption ? `<span>${esc(caption)}</span>` : '') + ids.map(id =>
    `<button type="button" data-id="${id}" aria-pressed="${id === cur.id}">${esc(L(MODELS[id].variant))}</button>`).join('');
  box.querySelectorAll('button').forEach(b => b.onclick = () => {
    if (b.dataset.id === cur.id) return;
    const keep = selected && MODELS[b.dataset.id].layers[selected] ? '/' + selected : '';
    location.hash = '#/' + b.dataset.id + keep;
  });
}

// The groups of the parts list: [{ term, label, keys }].
function partGroups() {
  const keys = Object.keys(cur.cfg.layers).filter(k => cur.parts[k]);
  const groups = Object.entries(TAX[browseBy].terms)
    .map(([term, x]) => ({ term, label: L(x), keys: keys.filter(k => termsOf(k, browseBy).includes(term)) }))
    .filter(g => g.keys.length);
  const rest = keys.filter(k => !termsOf(k, browseBy).length);
  if (rest.length) groups.push({ term: '_rest', label: tr('notGrouped'), keys: rest });
  return groups;
}

function buildSidebar() {
  // Rail: one icon per scale. A scale with several models opens a menu.
  const curLevel = MODELS[cur.id].level;
  railButtons(document.getElementById('model-switch'),
    LEVEL_IDS.map(lv => {
      const shown = lv === curLevel ? cur.id : lastInLevel[lv];
      return { id: lv, label: L(LEVELS[lv]), iconName: LEVELS[lv].icon,
        note: modelsIn(lv).length > 1 && shown ? L(MODELS[shown]) : '', menu: modelsIn(lv).length > 1 };
    }),
    curLevel, (lv, btn) => {
      const ids = modelsIn(lv);
      if (ids.length === 1) { closeModelMenu(); location.hash = '#/' + ids[0]; }
      else openModelMenu(lv, btn);
    });
  updateScale();
  railButtons(document.getElementById('browse-by'),
    TAX_IDS.map(x => ({ id: x, label: L(TAX[x]), iconName: TAX[x].icon })), browseBy, setBrowseBy);
  document.getElementById('side-title').textContent = L(cur.cfg);
  document.getElementById('side-sub').textContent = tr(canHover ? 'groupedBy' : 'groupedByTouch', L(TAX[browseBy]).toLowerCase());
  buildVariantSwitch();

  // The list: one folding group per term that has parts in this model.
  // A part with two systems appears under both groups.
  const nav = document.getElementById('layer-list');
  nav.innerHTML = '';
  for (const g of partGroups()) {
    const div = document.createElement('div');
    div.className = 'cat';
    div.dataset.term = g.term;
    const head = document.createElement('div');
    head.className = 'cat-head';
    // The arrow folds the group open/closed; the name opens the group overview.
    head.innerHTML = `<button type="button" class="cat-toggle" aria-label="${esc(tr('showHide', g.label))}">${icon('chevron')}</button>` +
      (g.term === '_rest' ? `<span class="cat-title">${esc(g.label)}</span>`
        : `<a class="cat-title" href="${groupHash(browseBy, g.term)}" data-tax="${browseBy}" data-term="${g.term}">${esc(g.label)}</a>`) +
      `<span class="count">${g.keys.length}</span><button type="button" class="eye" data-keys="${esc(g.keys.join('|'))}" data-name="${esc(g.label)}"></button>`;
    if (g.term !== '_rest') head.querySelector('.cat-title').insertAdjacentHTML('afterbegin', `<i class="swatch" style="background:${hex(termColor(browseBy, g.term))}"></i>`);
    // Clicking anywhere on the row except the name folds the group.
    head.onclick = e => { if (!e.target.closest('a, .eye')) toggleGroup(div, g.term); };
    // View mode on hover: isolate every part of this group in the model.
    if (canHover) {
      head.onmouseenter = () => { preview = new Set(g.keys); paint(); };
      head.onmouseleave = () => { preview = null; paint(); };
    }
    div.appendChild(head);

    // Items: about four visible, the rest scroll inside the group.
    const items = document.createElement('div');
    for (const key of g.keys) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = labelOf(key);
      b.dataset.key = key;
      b.onclick = () => {
        if (selected === key) { focused = null; paint(); frame(cur.parts[key].box); } // already open: show whole layer
        else location.hash = partHash(key);
      };
      if (canHover) {
        b.onmouseenter = () => { hovered = key; paint(); };
        b.onmouseleave = () => { hovered = null; paint(); };
      }
      const row = document.createElement('div');
      row.className = 'part-row';
      row.append(b);
      row.insertAdjacentHTML('beforeend', `<button type="button" class="eye" data-keys="${esc(key)}" data-name="${esc(labelOf(key))}"></button>`);
      items.appendChild(row);
    }
    const fold = document.createElement('div'); // slides open and shut (css/explore.css)
    fold.className = 'cat-items';
    fold.append(items);
    div.append(fold);
    nav.appendChild(div);
    toggleGroup(div, g.term, openGroups.has(groupId(g.term)));
  }
  updateEyes();
}

// ---------- Layer switches: the eye next to every part and group ----------
// Unlike picking a part (which fades the rest), switching a layer off takes
// it out of the model completely, so what is behind it can be seen.
document.getElementById('layer-list').addEventListener('click', e => {
  const eye = e.target.closest('.eye');
  if (!eye) return;
  const keys = eye.dataset.keys.split('|');
  switchLayers(keys, keys.every(isOff));
});
const showAll = document.getElementById('show-all');
showAll.innerHTML = `${icon('eye')}<span>${esc(tr('showAllLayers'))}</span>`;
showAll.onclick = () => switchLayers(Object.keys(cur.parts), true);
function switchLayers(keys, show) {
  const off = (hiddenIn[cur.id] ??= new Set());
  for (const k of keys) if (show) off.delete(k); else off.add(k);
  if (!show && keys.includes(selected)) location.hash = '#/' + cur.id; // it is gone: nothing left to read about
  if (!show && keys.includes(hovered)) hovered = null;
  if (!show) preview = null;
  updateEyes();
  paint();
  section.refresh();
  scheduleLabels();
}
function updateEyes() {
  document.querySelectorAll('#layer-list .eye').forEach(b => {
    const off = b.dataset.keys.split('|').every(isOff);
    b.innerHTML = icon(off ? 'eyeOff' : 'eye');
    b.title = tr(off ? 'layerOn' : 'layerOff', b.dataset.name);
    b.setAttribute('aria-label', b.title);
    b.closest('.part-row, .cat-head').classList.toggle('off', off);
  });
  showAll.hidden = !hiddenIn[cur.id]?.size;
}

function toggleGroup(div, term, open = !div.classList.contains('open')) {
  div.classList.toggle('open', open);
  div.querySelector('.cat-toggle').setAttribute('aria-expanded', open);
  if (open) openGroups.add(groupId(term)); else openGroups.delete(groupId(term));
}

// Open the groups that hold what is selected, so it can be seen in the list.
function revealSelection() {
  document.querySelectorAll('#layer-list .cat').forEach(div => {
    const has = (selected && div.querySelector(`button[data-key="${CSS.escape(selected)}"]`)) ||
      (group && group.tax === browseBy && div.dataset.term === group.term);
    if (has) toggleGroup(div, div.dataset.term, true);
  });
  document.querySelector('#layer-list button.active')?.scrollIntoView({ block: 'nearest' });
}

// Rail tools: show/hide the list, reset the view.
// While an article is open the list folds away to give the model room;
// the list button brings it back ("pinned") until the article closes.
function railTool(id, iconName, label, tip, onClick) {
  const b = document.getElementById(id);
  b.innerHTML = `${icon(iconName)}<span class="lbl">${tr(label)}</span>`;
  b.title = tr(tip);
  if (onClick) b.onclick = onClick;
}
function showList(show = null) {
  const b = document.body.classList;
  if (b.contains('panel-open')) b.toggle('list-pinned', show ?? !b.contains('list-pinned'));
  else b.toggle('list-hidden', show === null ? !b.contains('list-hidden') : !show);
}
railTool('toggle-list', 'list', 'partsList', 'partsListTip', () => showList());
railTool('calc-btn', 'calc', 'calculators', 'calculatorsTip', () => (location.hash = '#/article/calculators')); // js/calculators.js
railTool('reset', 'recenter', 'reset', 'reset'); // see closeArticle above
railTool('lang', 'globe', 'language', 'languageTip', switchLanguage); // reloads the page, keeps the address
// The other pages of the site, the same as in the top bar there (js/page.js).
document.getElementById('site-links').innerHTML =
  [{ href: './', label: 'homePage', icon: 'home' }, ...SITE.filter(p => p.id !== 'explore')].map(p =>
    `<a href="${p.href}" title="${esc(tr(p.label))}">${icon(p.icon)}<span class="lbl">${esc(tr(p.label))}</span></a>`).join('');
// Came here from a course unit ("See it in the 3D model" adds ?from=<course>/<unit>):
// show a "Back to unit" button over the model. The ?from= part stays in the
// address while you click around, so the button stays too.
const fromUnit = new URLSearchParams(location.search).get('from');
if (fromUnit) {
  const [cid, uid] = fromUnit.split('/');
  getJSON('content/courses.json').then(data => {
    const u = data.courses?.[cid]?.units?.find(x => x.id === uid);
    if (!u) return;
    const a = document.createElement('a');
    a.id = 'back-to-unit';
    a.className = 'btn btn-primary pop';
    a.href = `courses.html#/${encodeURIComponent(cid)}/${encodeURIComponent(uid)}`;
    a.innerHTML = `${icon('back', 'icon come')}<span>${esc(tr('backToUnit', u[`title_${lang}`] ?? u.title))}</span>`;
    document.body.append(a);
    barsX = ''; invalidate(); // centre it with the other bars
  }).catch(() => {});
}

// ---------- 10. View tools: presets, X-ray, colour by group, labels ----------
// The bar at the bottom of the model area.
const toolbar = document.getElementById('toolbar');

// View cube (top corner): click a face for a plan or elevation, an edge or a
// corner for an angled view. See js/viewcube.js.
const viewCube = createViewCube(renderer, camera, dir => {
  if (!dir.x && !dir.z) dir.z = 0.0001; // straight down: keep "up" defined
  frame(currentBox(), true, 1.1, dir);
});
viewCube.setLabels(tr('cube'));

const xray = document.getElementById('xray');
xray.value = Math.round(ghostOpacity * 100);
xray.oninput = () => { ghostOpacity = Math.max(0.01, xray.value / 100); store.set('xray', ghostOpacity); paint(); };

const colourBtn = document.getElementById('colour-mode');
colourBtn.onclick = () => { colourMode = !colourMode; store.set('colourMode', colourMode); updateToolbar(); paint(); refit(); };
const labelsBtn = document.getElementById('labels-toggle');
labelsBtn.onclick = () => {
  labelsOn = !labelsOn; store.set('labels', labelsOn); updateToolbar(); scheduleLabels();
  refit(); // make (or give back) room for the names
};

// Draw mode: sketch over the dimmed model and save a picture. See js/doodle.js.
const doodle = initDoodle({
  glCanvas: renderer.domElement,
  render: () => { updateFrustum(); draw(); },
  onChange: () => { updateToolbar(); resize(); },
});
// Take apart: the slider pulls the layers of a detail away from each other
// (js/explode.js). The button opens it and plays the move once.
const explodeBtn = document.getElementById('explode-toggle');
const explodeBar = document.getElementById('explode-bar');
const explodePos = document.getElementById('explode-pos');
explodeBtn.innerHTML = `${icon('explode')}<span>${tr('explode')}</span>`;
let explodeMove = 0; // number of the latest move, so a new one stops the one before
function setApart(k, fitView = true) {
  apart = k;
  applyExplode(cur, k);
  showApart();
  section.refresh();
  if (!fitView) return scheduleLabels(); // zoomed in on something: stay there
  if (selected) frame(cur.parts[selected].box, false, 1.1, currentDir());
  else frame(currentBox(), false, 1.1, currentDir());
}
function showApart() {
  explodePos.value = Math.round(apart * 100);
  explodePos.nextElementSibling.textContent = `${Math.round(apart * 100)}%`;
}
explodePos.oninput = () => { explodeMove++; setApart(explodePos.value / 100, atFit()); };
explodeBtn.onclick = async () => {
  const me = ++explodeMove, from = apart, to = explodeOpen ? 0 : 1, model = cur;
  explodeOpen = !explodeOpen;
  focusBox = focused = null;
  updateToolbar();
  paint();
  if (from === to) return;
  if (reduceMotion()) return setApart(to);
  await tween(900, k => { if (me === explodeMove && cur === model) setApart(from + (to - from) * k); });
};
const doodleBtn = document.getElementById('doodle-toggle');
doodleBtn.onclick = () => doodle.toggle();
// Section cut: on/off, direction of the cut, position slider, flip.
const sectionBtn = document.getElementById('section-toggle');
const sectionBar = document.getElementById('section-bar');
sectionBtn.innerHTML = `${icon('section')}<span>${tr('section')}</span>`;
sectionBtn.onclick = () => { section.setOn(!section.on); updateToolbar(); paint(); refit(); scheduleLabels(); };
const cutAxis = document.getElementById('cut-axis');
// Three compact buttons named the way architects name axes (Z is up),
// each with an arrow showing which way the cut moves. The full name is the tooltip.
for (const [axis, name, arrow, key] of [['x', 'X', '↔', 'cutSide'], ['z', 'Y', '⤢', 'cutFront'], ['y', 'Z', '↕', 'cutPlan']]) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'axis-btn';
  b.innerHTML = `<b>${name}</b><span aria-hidden="true">${arrow}</span>`;
  b.title = tr(key);
  b.setAttribute('aria-label', `${name}: ${tr(key)}`);
  b.dataset.axis = axis;
  b.onclick = () => { section.setAxis(axis, camera.position); updateToolbar(); scheduleLabels(); };
  cutAxis.appendChild(b);
}
const cutPos = document.getElementById('cut-pos');
cutPos.oninput = () => { section.setPosition(cutPos.value / 1000); scheduleLabels(); };
const cutFlip = document.getElementById('cut-flip');
cutFlip.innerHTML = `${icon('flip')}<span>${tr('cutFlip')}</span>`;
cutFlip.onclick = () => { section.flip(); scheduleLabels(); };
const cutFill = document.getElementById('cut-fill');
cutFill.innerHTML = `${icon('fill')}<span>${tr('cutFill')}</span>`;
cutFill.onclick = () => { section.setFill(!section.fill); store.set('cutFill', section.fill); updateToolbar(); invalidate(); refreshLabels(); };
section.setFill(store.get('cutFill', true));

// Button states, the colour legend, and colour dots next to the group titles.
function updateToolbar() {
  colourBtn.innerHTML = `${icon('palette')}<span>${esc(tr('coloursShort'))}</span>`;
  if (cur && !cur.canExplode) explodeOpen = false;
  explodeBtn.hidden = !cur?.canExplode;
  explodeBtn.classList.toggle('on', explodeOpen);
  explodeBtn.setAttribute('aria-pressed', explodeOpen);
  explodeBar.hidden = !explodeOpen || doodle.on;
  document.body.classList.toggle('explode-on', !explodeBar.hidden);
  showApart();
  colourBtn.classList.toggle('on', colourMode);
  colourBtn.setAttribute('aria-pressed', colourMode);
  labelsBtn.innerHTML = `${icon('tag')}<span>${tr('labels')}</span>`;
  labelsBtn.classList.toggle('on', labelsOn);
  labelsBtn.setAttribute('aria-pressed', labelsOn);
  document.body.classList.toggle('colour-mode', colourMode && colourBy === 'groups'); // colour dots in the parts list
  sectionBtn.classList.toggle('on', section.on);
  sectionBtn.setAttribute('aria-pressed', section.on);
  sectionBar.hidden = !section.on || doodle.on;
  doodleBtn.innerHTML = `${icon('pen')}<span>${tr('doodle')}</span>`;
  doodleBtn.classList.toggle('on', doodle.on);
  doodleBtn.setAttribute('aria-pressed', doodle.on);
  document.body.classList.toggle('section-on', !sectionBar.hidden);
  cutFill.classList.toggle('on', section.fill);
  cutFill.setAttribute('aria-pressed', section.fill);
  cutAxis.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.axis === section.axis));
  const legend = document.getElementById('legend');
  legend.hidden = !cur || doodle.on || !coloursShown();
  if (legend.hidden) return;
  const byGroup = colourMode && colourBy === 'groups', keys = Object.keys(cur.parts);
  const items = byGroup
    ? Object.keys(TAX[browseBy].terms).filter(t => keys.some(k => termsOf(k, browseBy)[0] === t)).map(t => [hex(termColor(browseBy, t)), termLabel(browseBy, t)])
    : Object.entries(MATERIALS).filter(([id]) => keys.some(k => cur.cfg.layers[k].material === id)).map(([, m]) => [m.color, L(m)]);
  // With the whole model coloured: choose between materials and systems.
  const choice = !colourMode ? '' : `<div class="tb-group">${[['materials', tr('byMaterial')], ['groups', tr('colourBy', L(TAX[browseBy]).toLowerCase())]]
    .map(([id, text]) => `<button type="button" data-by="${id}" class="${id === colourBy ? 'on' : ''}" aria-pressed="${id === colourBy}">${esc(text)}</button>`).join('')}</div>`;
  legend.innerHTML = choice + `<div class="items">${items.map(([c, text]) => `<span><i style="background:${c}"></i>${esc(text)}</span>`).join('')}</div>`;
}
document.getElementById('legend').onclick = e => {
  const by = e.target.closest('[data-by]')?.dataset.by;
  if (!by || by === colourBy) return;
  colourBy = by;
  store.set('colourBy', by);
  updateToolbar();
  paint();
};

// ---------- 11. Labels beside the model, with leader lines ----------
// Like the callouts on a drawing: every part that can be seen gets its name,
// in two columns left and right of the model, joined to a dot on the part by
// a thin leader line. On a phone there is no room for names: the parts get
// numbers, and the names are listed under the model. The dots are worked out
// when the camera stops moving; while it moves, they follow the model.
const labelRoom = width => labelsOn && isPhone() ? 2 * 60 : labelsOn ? Math.min(2 * 170, width * 0.45) : 0;
const labelsEl = document.getElementById('labels');
const labelKeyEl = document.getElementById('label-key'); // phone: the numbered list
let anchors = [];          // [{ key, point: Vector3, el }]
let labelTimer = null;
function scheduleLabels() { clearTimeout(labelTimer); labelTimer = setTimeout(placeLabels, 150); }
// After a repaint, only redo the tags if a different set of parts is shown
// (redoing them on every hover would make them flicker).
let labelSig = '';
function refreshLabels() {
  const sig = labelKeys().join('|') + colourMode + colourBy + coloursShown();
  if (sig !== labelSig) { labelSig = sig; scheduleLabels(); }
}
controls.addEventListener('end', scheduleLabels);

function labelKeys() {
  if (!cur || !labelsOn) return [];
  const sel = preview ?? selectedKeys();
  return Object.keys(cur.parts).filter(k => !isOff(k) && (!sel || sel.has(k)));
}

// Where on the screen can each part be seen? The outline picture (js/ink.js)
// knows which object is at every pixel. For each part: the seen spot nearest
// to the middle of everything seen of it, away from its edges if possible.
const SPOT_STEP = 3;   // look at every 3rd pixel
const MIN_SPOTS = 4;   // a part showing less than this is too small to point at
function seenSpots(keys) {
  const { w, h, idAt } = ink.readIds();
  const partOf = new Map();
  for (const k of keys) for (const el of cur.parts[k].elements) partOf.set(el.id, k);
  const spots = new Map();
  for (let y = SPOT_STEP; y < h - SPOT_STEP; y += SPOT_STEP) {
    for (let x = SPOT_STEP; x < w - SPOT_STEP; x += SPOT_STEP) {
      const key = partOf.get(idAt(x, y));
      if (key === undefined) continue;
      const inside = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => partOf.get(idAt(x + a * SPOT_STEP, y + b * SPOT_STEP)) === key);
      if (!spots.has(key)) spots.set(key, []);
      spots.get(key).push([x / w * innerWidth, (1 - y / h) * innerHeight, inside]);
    }
  }
  const { L, R, T, B } = labelScope();
  for (const [key, all] of spots) {
    const list = all.filter(([x, y]) => x > L + 4 && x < R - 4 && y > T + 4 && y < B - 4);
    if (list.length < MIN_SPOTS) { spots.delete(key); continue; }
    const mx = list.reduce((n, s) => n + s[0], 0) / list.length, my = list.reduce((n, s) => n + s[1], 0) / list.length;
    const far = ([x, y, inside]) => Math.hypot(x - mx, y - my) + (inside ? 0 : 1e4);
    spots.set(key, list.sort((a, b) => far(a) - far(b)).slice(0, 5));
  }
  return spots;
}

// The part of the screen whose parts get a name. Zoomed in, that is only the
// middle, between the two columns of names: what the reader is looking at.
const underTopLeft = () => document.getElementById('variant-switch').hidden ? 60 : 122; // phone: below the Scale button and the switch under it
function labelScope() {
  const { L, R, T, B } = freeArea();
  if (atFit()) return { L, R, T, B, zoomed: false };
  const side = isPhone() ? 64 : Math.min(170, (R - L) * 0.2);
  return { L: L + side, R: R - side, T: T + (isPhone() ? Math.max(112, underTopLeft()) : 70), B: isPhone() ? B - 16 : Math.min(B - 16, innerHeight - 80), zoomed: true };
}

function placeLabels() {
  if (anim) return scheduleLabels(); // wait until the camera has arrived
  labelsEl.innerHTML = '';
  anchors = [];
  leaders = null;
  const keys = labelKeys();
  const phone = isPhone();
  const fitted = atFit(), roomBefore = freeArea().B;
  labelKeyEl.hidden = !phone || !keys.length || doodle.on;
  if (!keys.length) { labelKeyEl.replaceChildren(); if (!fitted) holdStill(roomBefore); invalidate(); return; }
  updateFrustum();
  camera.updateMatrixWorld();
  draw(); // so the outline picture shows the model as it stands now
  const spots = seenSpots(keys);
  const rows = [];
  // Every part has one fixed number: its place among all layers of the model.
  // Zooming or turning hides and shows numbers but never changes them.
  const numbers = Object.keys(cur.cfg.layers).filter(k => cur.parts[k]);
  for (const key of numbers.filter(k => keys.includes(k))) {
    // The point of the model behind that spot.
    let point = null, move = null;
    for (const [x, y] of spots.get(key) ?? []) {
      raycaster.setFromCamera(mouse.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), camera);
      const hit = pickElement(raycaster.ray, [[key, cur.parts[key]]], { accept: section.keeps });
      point = hit?.point; move = hit?.element.move;
      if (point) break;
    }
    if (!point) continue;
    const make = text => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = text;
      b.onclick = () => (location.hash = partHash(key));
      if (canHover) {
        b.onmouseenter = () => { hovered = key; paint(); };
        b.onmouseleave = () => { hovered = null; paint(); };
      }
      return b;
    };
    const n = numbers.indexOf(key) + 1;
    const el = make(phone ? n : esc(labelOf(key)));
    el.className = phone ? 'label num' : 'label';
    labelsEl.appendChild(el);
    if (phone) {
      el.setAttribute('aria-label', labelOf(key));
      rows.push(make(`<b>${n}</b>${coloursShown() ? `<i class="mat" style="background:${hex(partColor(key) ?? COLORS.model)}"></i>` : ''}<span>${esc(labelOf(key))}</span>`));
    }
    anchors.push({ key, point, move, at: cur.explode, el, row: rows.at(-1) });
  }
  // The list takes room under the model: if its height changes, fit the model
  // again, but never undo the reader's own zoom.
  const before = labelKeyEl.offsetHeight;
  labelKeyEl.replaceChildren(...rows);
  if (!fitted) holdStill(roomBefore);
  else if (phone && Math.abs(labelKeyEl.offsetHeight - before) > 2 && !document.body.classList.contains('panel-open')) refit();
  if (!anchors.length && fitted) return;
  // The leader lines and dots are drawn on one SVG under the names.
  leaders = document.createElementNS(SVG_NS, 'svg');
  leaders.setAttribute('class', 'leaders');
  labelsEl.prepend(leaders);
  // Zoomed in: small corners show which area the names belong to.
  const area = labelScope();
  labelsEl.classList.toggle('zoomed', area.zoomed);
  if (area.zoomed) {
    const { L, R, T, B } = area, c = 14, corners = document.createElementNS(SVG_NS, 'path');
    corners.setAttribute('class', 'scope');
    corners.setAttribute('d', `M${L},${T + c}V${T}H${L + c} M${R - c},${T}H${R}V${T + c} M${R},${B - c}V${B}H${R - c} M${L + c},${B}H${L}V${B - c}`);
    leaders.append(corners);
  }
  for (const a of anchors) {
    a.line = document.createElementNS(SVG_NS, 'polyline');
    a.dot = document.createElementNS(SVG_NS, 'circle');
    a.dot.setAttribute('r', 3.2);
    leaders.append(a.line, a.dot);
  }
  // Measure every name once now, not every frame (reading sizes while moving
  // things forces the browser to redo the page layout, which is slow).
  for (const a of anchors) a.w = a.el.offsetWidth || 80;
  markLabels();
  moveLabels();
  invalidate();
}

// Names of hovered and selected parts turn blue, with their leaders and dots.
function markLabels() {
  const sel = selectedKeys();
  for (const a of anchors) for (const e of [a.el, a.line, a.dot, a.row]) e?.classList.toggle('hot', a.key === hovered || !!sel?.has(a.key));
}

// Every frame: dots on the model, names in a column beside it, leaders between.
const SVG_NS = 'http://www.w3.org/2000/svg';
let leaders = null;
const rowH = () => isPhone() ? 30 : 24; // pixels between two names in a column
const gap = () => isPhone() ? 6 : 28;   // pixels between the model and the names
const SHOULDER = 12;    // the short level stroke of a leader, next to its name
function moveLabels() {
  if (!anchors.length) return;
  const ROW = rowH(), GAP = gap(), EDGE = isPhone() ? 6 : 14;
  const v = new THREE.Vector3();
  // Where the model (or the isolated parts) is on screen.
  const sel = preview ?? selectedKeys();
  const box = new THREE.Box3();
  for (const [k, p] of Object.entries(cur.parts)) if (!isOff(k) && (!sel || sel.has(k))) box.union(p.box);
  let minX = Infinity, maxX = -Infinity;
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
    const x = (v.x + 1) / 2 * innerWidth;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
  }
  const fa = freeArea(), phone = isPhone(), { R } = fa, { L } = fa;
  const items = anchors.map(a => {
    v.copy(a.point);
    if (a.move) v.addScaledVector(a.move, cur.explode - a.at); // the part has moved since
    v.project(camera);
    return { a, x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  });
  const mid = (Math.max(minX, fa.L) + Math.min(maxX, R)) / 2; // of what is on screen
  const widest = side => Math.max(0, ...items.filter(it => it.side === side).map(it => it.a.w));
  items.forEach(it => (it.side = it.x < mid ? 'left' : 'right'));
  // No room on one side (the model reaches the list, say)? All names go to the other.
  // (On a phone the numbers always stand at both edges of the screen.)
  const fits = side => phone || (side === 'left' ? minX - GAP - SHOULDER - widest('left') >= L + EDGE
    : maxX + GAP + SHOULDER + widest('right') <= R - EDGE);
  for (const [side, other] of [['left', 'right'], ['right', 'left']]) {
    if (fits(side)) continue;
    const moved = items.filter(it => it.side === side);
    moved.forEach(it => (it.side = other));
    if (!fits(other)) moved.forEach(it => (it.side = side)); // no room there either: leave them
  }
  // Far more names on one side? Hand over the ones nearest to the other side.
  for (const [full, other] of [['left', 'right'], ['right', 'left']]) {
    const mine = items.filter(it => it.side === full).sort((p, q) => full === 'left' ? q.x - p.x : p.x - q.x);
    const more = mine.length - (items.length - mine.length);
    if (more <= 4) continue;
    const moved = mine.slice(0, more >> 1);
    moved.forEach(it => (it.side = other));
    if (!fits(other)) moved.forEach(it => (it.side = full));
  }
  // Column edges: just outside the model, but never off the free area.
  const leftEdge = Math.max(L + EDGE + widest('left') + SHOULDER, Math.min(minX - GAP, mid - 40));
  const rightEdge = Math.min(R - EDGE - widest('right') - SHOULDER, Math.max(maxX + GAP, mid + 40));
  // Names stay below what stands in the top corners: the view cube (with the
  // Scale and zoom buttons on a large screen); on a phone, the Scale button
  // and the aluminium / stone switch.
  const underCube = phone ? 124 : 330, underSwitch = phone ? underTopLeft() + 14 : 70;
  const topOf = side => (side === 'right') !== rtl ? underCube : underSwitch;
  const bottom = phone ? fa.B - 20 : innerHeight - 90;
  for (const side of ['left', 'right']) {
    const col = items.filter(it => it.side === side).sort((p, q) => p.y - q.y);
    // On a low phone screen the numbers stand closer, down to just not touching.
    const row = phone ? Math.max(25, Math.min(ROW, (bottom - topOf(side)) / Math.max(1, col.length - 1))) : ROW;
    // Each name level with its dot, pushed apart so none overlap,
    // then the whole column lifted back if it ran off the bottom.
    let y = -Infinity;
    for (const it of col) { it.ly = Math.max(it.y, y + row, topOf(side)); y = it.ly; }
    for (let i = col.length - 1; i >= 0; i--) col[i].ly = Math.min(col[i].ly, i < col.length - 1 ? col[i + 1].ly - row : bottom);
    for (const it of col) {
      const edge = side === 'left' ? leftEdge : rightEdge;
      const dir = side === 'left' ? 1 : -1;       // from the name towards the model
      const elbow = edge + dir * SHOULDER;
      const textX = side === 'left' ? edge - it.a.w - 4 : edge + 4;
      it.a.el.style.transform = `translate(${Math.round(textX)}px, ${Math.round(it.ly - 11)}px)`;
      it.a.el.classList.toggle('right', side === 'right');
      it.a.line.setAttribute('points', `${edge},${it.ly} ${elbow},${it.ly} ${it.x},${it.y}`);
      it.a.dot.setAttribute('cx', it.x);
      it.a.dot.setAttribute('cy', it.y);
    }
  }
}

// ---------- 12. Links in articles that point at the model ----------
// A link like [the landing](#/detail-stair/Stair/Landing) highlights that part
// while the mouse is over it, and zooms to it when clicked.
function decorateLinks() {
  document.querySelectorAll('#article a[href^="#/"]:not(.chip, .btn, .crumb a)').forEach(a => {
    const r = parseHash(a.getAttribute('href'));
    if (r.modelId === cur.id && (cur.parts[r.key] || r.g)) a.classList.add('model-link');
  });
}
const articleEl = document.getElementById('article');
articleEl.addEventListener('mouseover', e => {
  const a = e.target.closest('a.model-link');
  if (!a) return;
  const r = parseHash(a.getAttribute('href'));
  if (cur.parts[r.key]) hovered = r.key; else if (r.g) preview = keysIn(r.g.tax, r.g.term);
  paint();
});
articleEl.addEventListener('mouseout', e => {
  if (!e.target.closest('a.model-link')) return;
  hovered = null; preview = null; paint();
});

// ---------- 13. Welcome card (first visit only) ----------
const welcome = document.getElementById('welcome');
welcome.querySelector('.tips').innerHTML = [
  ['rotate', 'tipRotate'], ['zoom', canHover ? 'tipZoom' : 'tipZoomTouch'], ['pointer', canHover ? 'tipClick' : 'tipClickTouch'],
  ['layers', canHover ? 'tipGroup' : 'tipGroupTouch'], ['cube', 'tipCube'],
].map(([i, k]) => `<li>${icon(i)}<span>${tr(k)}</span></li>`).join('');
function closeWelcome() { welcome.hidden = true; store.set('welcomed', true); }
document.getElementById('welcome-ok').onclick = closeWelcome;
renderer.domElement.addEventListener('pointerdown', () => !welcome.hidden && closeWelcome());
document.querySelector('.rail-brand').onclick = () => (welcome.hidden = false);
// Shown on the first visit only, and not when a link points at a part or an
// article (e.g. from a course): then the reader came to see that part.
welcome.hidden = store.get('welcomed', false) || location.hash.length > 2;

// Keyboard: "/" opens the parts list and jumps to search; Escape closes the welcome card.
window.addEventListener('keydown', e => {
  if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && !isPhone()) {
    e.preventDefault();
    showList(true); // the list may be folded away
    document.getElementById('search').focus();
  }
  if (e.key === 'Escape' && !welcome.hidden) closeWelcome();
});

// ---------- 14. Resize + render loop ----------
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  invalidate();
  updateFrustum();
  scheduleLabels();
}
let barsX = '';
function updateFrustum(fa = freeArea()) {
  const w = innerWidth, h = innerHeight;
  // Near and far planes just around the model: the depth picture the
  // outlines are found in (js/ink.js) is then sharp enough everywhere.
  if (cur) {
    const d = camera.position.distanceTo(controls.target), r = sizeOf(cur.box);
    camera.near = Math.max(0.01, d - r * 1.2); camera.far = d + r * 1.2;
  }
  // Ortho frustum in pixels, so camera.zoom = pixels per metre.
  camera.left = -w / 2; camera.right = w / 2;
  camera.top = h / 2; camera.bottom = -h / 2;
  // Centre the model in the free part of the screen (between the list and the
  // article). Uses the panel's live position, so it follows its slide animation.
  const { L, R, T, B } = fa;
  const lift = (T + B) / 2 - h / 2;
  camera.top += lift / camera.zoom; camera.bottom += lift / camera.zoom;
  const shift = w / 2 - (L + R) / 2;
  // (Three.js divides the frustum width by zoom but not its centre, hence / zoom.)
  camera.left += shift / camera.zoom; camera.right += shift / camera.zoom;
  camera.updateProjectionMatrix();
  // The bars are centred on the model through --mid (only touched when
  // they move: writing styles every frame makes the browser redo the layout).
  const x = `${(L + R) / 2}px`;
  if (x !== barsX) {
    barsX = x;
    document.documentElement.style.setProperty('--mid', x);
  }
}
window.addEventListener('resize', resize);
resize();

// Draw only when something changed (camera moving, colours, a panel sliding…).
// Drawing 60 frames a second while nothing moves keeps a phone busy and makes
// scrolling the article stutter. invalidate() asks for the next frame.
// Any touch, click, key or slider outside the article may change the view.
for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'input', 'keydown']) {
  addEventListener(ev, e => { if (!e.target.closest?.('#panel')) invalidate(); }, { capture: true, passive: true });
}
// Panels sliding in or out move the free area: keep drawing until they stop.
// (A time limit rather than counting start/end events, which can go missing.)
let slideUntil = 0;
const SLIDERS = new Set(['panel', 'sidebar', 'rail']);
addEventListener('transitionrun', e => {
  if (SLIDERS.has(e.target.id)) slideUntil = performance.now() + 450;
});
// One more frame at rest: a slow computer may have drawn the last one mid-slide.
for (const ev of ['transitionend', 'transitioncancel']) addEventListener(ev, e => { if (SLIDERS.has(e.target.id)) invalidate(); });
const sliding = () => performance.now() < slideUntil;
// On a phone, an open article covers the model: no need to draw it at all.
const coveredByArticle = () => isPhone() && document.body.classList.contains('panel-open') &&
  document.body.classList.contains('art-full') && !document.body.classList.contains('dragging') && !sliding();

let viewSide = ''; // what the article (or list) covers on the side of the view cube
let orbiting = false, glideUntil = 0;
controls.addEventListener('start', () => {
  orbiting = true;
  if (anim) { anim = null; scheduleLabels(); } // the visitor takes over from a camera move
});
controls.addEventListener('end', () => { orbiting = false; glideUntil = performance.now() + 1200; });

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  if (anim) {
    anim.t = Math.min(1, anim.t + dt / 0.6);           // 0.6 s animation
    const k = 1 - Math.pow(1 - anim.t, 3);             // ease-out
    applyCam({
      target: anim.from.target.clone().lerp(anim.to.target, k),
      dir: anim.from.dir.clone().applyQuaternion(new THREE.Quaternion().slerp(anim.turn, k)),
      dist: THREE.MathUtils.lerp(anim.from.dist, anim.to.dist, k),
      zoom: THREE.MathUtils.lerp(anim.from.zoom, anim.to.zoom, k),
    });
    if (anim.t >= 1) { anim = null; scheduleLabels(); }
  }
  controls.update();
  // While the visitor orbits or zooms, and for a moment after while the view
  // glides to a stop (damping), keep drawing. (controls.update() alone can
  // report tiny changes forever, so it is not used to decide.)
  if (orbiting || performance.now() < glideUntil) invalidate();
  if (sliding()) invalidate();
  if (dirtyFrames <= 0 || coveredByArticle()) return;
  dirtyFrames--;
  const fa = freeArea();
  updateFrustum(fa); // keeps the model centred while the panel slides
  draw();
  viewCube.render(rtl ? fa.L + 96 + 32 : fa.R); // top corner of the free area
  // The Scale and zoom buttons stand under the cube (on a phone, see explore.css).
  const side = `${Math.round(rtl ? fa.L : innerWidth - fa.R)}px`;
  if (side !== viewSide) { viewSide = side; document.documentElement.style.setProperty('--view-side', side); }
  updateZoom();
  moveLabels();
});
// When the article is pushed aside on a phone, draw the model again.
new MutationObserver(() => invalidate()).observe(document.body, { attributes: true, attributeFilter: ['class'] });

// ---------- 15. Start ----------
await route();

// Search box: every part of every model, plus the group overviews.
// Hovering a result highlights that part, if it is in the model on screen.
// (Built when the browser is idle, so it does not slow down the first view.)
const idle = window.requestIdleCallback ?? (fn => setTimeout(fn, 1500));
idle(() => initSearch([
  ...Object.entries(MODELS).flatMap(([id, m]) => Object.entries(m.layers).map(([key, l]) => ({
    hash: `${id}/${key}`, file: l.article, title: L(l), where: L(m),
  }))),
  ...TAX_IDS.flatMap(tax => Object.entries(TAX[tax].terms).filter(([, x]) => x.article).map(([term, x]) => ({
    hash: `${tax}/${term}`, file: x.article, title: L(x), where: L(TAX[tax]),
  }))),
  ...Object.entries(settings.articles ?? {}).map(([file, a]) => ({
    hash: `article/${file}`, file, title: L(a), where: tr('articleWhere'),
  })),
], hash => {
  const key = hash?.startsWith(cur.id + '/') ? hash.slice(cur.id.length + 1) : null;
  hovered = cur.parts[key] ? key : null;
  paint();
}));
