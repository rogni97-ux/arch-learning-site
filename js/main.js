// =============================================================
//  main.js — the 3D viewer
//  Loads a model, colours it, and handles hover / click, the
//  model switcher and the "Browse by" view modes.
//  Read docs/HOW-IT-WORKS.md for a plain-language tour.
// =============================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { showArticle, hideArticle } from './articles.js';
import { initSearch } from './search.js';
import { icon } from './icons.js';
import { createViewCube } from './viewcube.js';
import { initDoodle } from './doodle.js';
import { createSection } from './section.js';
import { createInk, inkIds, outlineOnly } from './ink.js';
import { peekArticle } from './drawers.js'; // phone layout: menu and article as swipe-in drawers
import { t as tr, L, lang, rtl, switchLanguage, translatePage } from './i18n.js';

translatePage(); // interface text in the chosen language, right-to-left for Hebrew

// ---------- 1. Look & feel: change these to restyle the model ----------
// Black and white, like an architectural drawing: white surfaces, black
// lines, and hatching (thin diagonal lines) instead of colours for what is
// hovered or selected. Thick outlines: see js/ink.js.
const COLORS = {
  background: 0xffffff,  // page background (white paper)
  model:      0xffffff,  // surfaces
  glass:      0xffffff,  // windows
  edges:      0x111111,  // thin lines on every sharp edge
  selected:   0x10069f,  // deep blue, rgb(16, 6, 159): the one colour, for what is selected
  hover:      0x9d98d9,  // light blue: the part under the mouse
  faded:      0xb4b4b4,  // lines while the section cut is on, so the cut stands out
  onSelected: 0xffffff,  // inner lines of a selected (blue) object
};
// "Colour by system / discipline": each group gets its own solid colour,
// in this order. A "color" in taxonomies.json is ignored.
const PALETTE = [0x3f7fbf, 0x2e9b78, 0xb56f9a, 0xc9b84a, 0x58a6c9, 0x8d76c4, 0x6fae6a, 0x9a9a9a];
const INK_WIDTH = 4.5;   // CSS pixels: the thick outline where the model meets the background
const INK_INNER = 1;     // CSS pixels: the outline between two objects
const GHOST_OPACITY = 0.06;  // default for the X-ray slider: how visible the rest stays when something is isolated
const FOCUS_MARGIN = 2.5;    // how much surroundings to show when zoomed to a clicked element
const MIN_FOCUS_SIZE = 6;    // metres: never zoom closer than this
const EDGE_ANGLE = 30;       // degrees: edges sharper than this get an outline
const DENSE_TRIANGLES = 20000; // objects with more triangles get no thin edge lines

// ---------- 2. Scene, camera, renderer ----------
const container = document.getElementById('viewer');
const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.background);

// An orthographic camera gives the "isometric" look (no perspective).
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true }); // stencil: needed by the section cut fill
// Phones get a slightly lower resolution: it looks the same on a small screen
// and needs about half the work per frame.
const isPhone = () => innerWidth <= 800;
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

// Even light from everywhere: every face is plain white, like paper. The
// lines and outlines show the form, as in a line drawing.
scene.add(new THREE.AmbientLight(0xffffff, Math.PI)); // π = full white (three.js light units)
// Section cut tool (see js/section.js); switched on from the bottom bar.
const section = createSection(renderer, scene);
// Thick outlines around every object (js/ink.js), drawn after the model.
const ink = createInk(renderer, { width: INK_WIDTH, innerWidth: INK_INNER });
// What gets a thick outline: every surface on screen that is not see-through.
const inkTargets = () => cur ? Object.values(cur.parts).flatMap(p => p.meshes).filter(m => m.visible && !m.material[0].transparent) : [];
function draw() { renderer.render(scene, camera); ink.draw(scene, camera, inkTargets()); }

// ---------- 3. Settings: which models exist, and how parts are grouped ----------
// content/models.json   : every model, its layers, and each layer's systems/disciplines
// content/taxonomies.json : the lists of systems, disciplines… (the "Browse by" options)
const loadingEl = document.getElementById('loading');
// If anything goes wrong while starting, say so on screen instead of hanging.
window.addEventListener('error', e => (loadingEl.textContent = tr('startError') + e.message));
// GitHub Pages lets browsers keep files for 10 minutes. 'no-cache' makes them
// check for a newer copy (cheap when nothing changed), so new models and
// articles show up as soon as they are published.
const FRESH = { cache: 'no-cache' };
const [settings, TAX] = await Promise.all(
  ['content/models.json', 'content/taxonomies.json'].map(u => fetch(u, FRESH).then(r => r.json())));
const MODELS = settings.models;
// Scales, from far to close: City > Building > Floor > Detail. Each model
// belongs to one ("level" in models.json); the zoom buttons step between them.
const LEVELS = settings.levels;
const LEVEL_IDS = Object.keys(LEVELS);
const modelsIn = lv => Object.keys(MODELS).filter(id => MODELS[id].level === lv);
const levelOf = id => LEVEL_IDS.indexOf(MODELS[id]?.level);
const lastInLevel = {}; // the model last shown at each scale, so zooming returns to it
const TAX_IDS = Object.keys(TAX).filter(k => !k.startsWith('_'));

const baseMaterial  = new THREE.MeshStandardMaterial({ color: COLORS.model, roughness: 1 });
const lineMaterial  = new THREE.LineBasicMaterial({ color: COLORS.edges });
const glassMaterial = new THREE.MeshStandardMaterial({ color: COLORS.glass, roughness: 1 });

const ISO_DIR = new THREE.Vector3(1, 0.8, 1).normalize(); // camera direction from the target
let anim = null;      // current camera animation
let focusBox = null;  // box of the element just clicked, to zoom to
let focused = null;   // { key, el }: the clicked element (shown grey)
let hovered = null;   // part key under the mouse
let selected = null;  // part key currently isolated, e.g. "Envelope/Windows"
let group = null;     // group currently isolated: { tax, term, keys: Set }
let preview = null;   // Set of part keys isolated while hovering a group title
let cur = null;       // the model on screen: { id, cfg, root, parts, box }
let browseBy = 'systems'; // which taxonomy the sidebar is grouped by
// Viewer settings remembered between visits (see section 10).
const saved = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
let ghostOpacity = saved('xray', GHOST_OPACITY); // X-ray slider
let colourMode = saved('colourMode', false);     // colour every part by its group
let labelsOn = saved('labels', false);           // name tags pinned to parts (off until switched on)
// Visitors who asked their system for less motion get instant camera moves.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
try { browseBy = TAX[localStorage.getItem('browseBy')] ? localStorage.getItem('browseBy') : browseBy; } catch {}

// ---------- 4. Loading a model ----------
const loaded = {};    // models already downloaded, by ID (switching back is instant)
const gltfLoader = new GLTFLoader();
// Models may be Draco-compressed (smaller download). The decoder is stored
// with the site and only fetched the first time such a model is opened.
gltfLoader.setDRACOLoader(new DRACOLoader().setDecoderPath(new URL('./vendor/addons/libs/draco/gltf/', import.meta.url).href));

async function loadModel(id) {
  if (loaded[id]) return loaded[id];
  const cfg = MODELS[id];
  loadingEl.style.display = '';
  const gltf = await gltfLoader.loadAsync(cfg.file, p => {
    // Show download progress (in MB) while the model loads.
    loadingEl.textContent = `${tr('loading', L(cfg))} ${(p.loaded / 1e6).toFixed(1)} MB` +
      (p.total ? ` of ${(p.total / 1e6).toFixed(1)} MB` : '');
  }).catch(err => {
    loadingEl.textContent = tr('loadError') + err.message;
    throw err;
  });
  loadingEl.style.display = 'none';
  const root = gltf.scene;
  const assoc = gltf.parser.associations; // three.js object -> glTF node / mesh it came from
  const parts = {};   // "Envelope/Windows" -> { meshes: [], lines: [], box }

  // Sort every surface into its layer. Outline lines exported with the
  // model, if any, are dropped: crisp edges are drawn below instead, so all
  // models look the same.
  root.updateMatrixWorld(true);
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
  drop.forEach(o => o.removeFromParent());

  // SPEED: a model exported from Rhino can hold thousands of small surfaces.
  // Drawn one by one (plus an outline each) that is thousands of draw calls
  // per frame, which is what makes a phone lag; the triangle count itself is
  // small. So each layer is merged into ONE surface mesh and ONE outline
  // mesh. Each element (e.g. one window) keeps its own triangle range, so
  // clicking still zooms to that element and paints it grey.
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  for (const [key, list] of Object.entries(surfaces)) {
    const isGlass = cfg.layers[key]?.material === 'glass';
    const layerBox = new THREE.Box3();
    list.forEach(m => layerBox.expandByObject(m));
    const layerSize = layerBox.getSize(new THREE.Vector3()).length();
    // Which element is each surface part of? Rhino exports every face of a
    // solid (a wall, a slab, a stone panel) as its own surface, all inside
    // one object of the file: that object is the element, however big it is.
    // A loose group of objects (a window = frame + glass + sill) is one
    // element too, unless that group is nearly the whole layer.
    const objectOf = m => (m.parent && assoc.get(m.parent)?.meshes !== undefined ? m.parent : m);
    const elementOf = m => {
      const obj = objectOf(m), parent = obj.parent;
      if (!parent || parent.name || parent === root) return obj;
      parent.userData.size ??= new THREE.Box3().setFromObject(parent).getSize(new THREE.Vector3()).length();
      return parent.userData.size > layerSize * 0.4 ? obj : parent;
    };
    const byElement = new Map();
    for (const m of list) {
      const el = elementOf(m);
      if (!byElement.has(el)) byElement.set(el, []);
      byElement.get(el).push(m);
    }
    // Copy the triangles and outlines of each element, one after another.
    const pos = [], nrm = [], ids = [], edge = [], elements = [];
    const v = new THREE.Vector3(), mat = new THREE.Matrix4(), nmat = new THREE.Matrix3();
    // Each element gets its own thick outline (js/ink.js). Tiny ones (gravel,
    // screws…) share one number per layer, or they would drown in ink.
    const firstId = inkIds(byElement.size + 1), sharedId = firstId + byElement.size;
    const tiny = box.getSize(new THREE.Vector3()).length() * 0.015;
    for (const meshes of byElement.values()) {
      const inkId = firstId + elements.length, idStart = ids.length;
      const el = { tri: pos.length / 9, line: edge.length / 3, box: new THREE.Box3() };
      for (const m of meshes) {
        mat.multiplyMatrices(toRoot, m.matrixWorld);
        nmat.getNormalMatrix(mat);
        let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
        if (!g.attributes.normal) { g = g === m.geometry ? g.clone() : g; g.computeVertexNormals(); }
        const P = g.attributes.position, N = g.attributes.normal;
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(mat); pos.push(v.x, v.y, v.z); el.box.expandByPoint(v);
          v.fromBufferAttribute(N, i).applyMatrix3(nmat).normalize(); nrm.push(v.x, v.y, v.z);
          ids.push(inkId);
        }
        // A very dense object (52,000 triangles of gravel) would turn solid black
        // with an edge line on every face: it only gets its thick outline (ink.js).
        if (P.count / 3 > DENSE_TRIANGLES) continue;
        const E = new THREE.EdgesGeometry(m.geometry, EDGE_ANGLE).attributes.position;
        for (let i = 0; i < E.count; i++) { v.fromBufferAttribute(E, i).applyMatrix4(mat); edge.push(v.x, v.y, v.z); }
      }
      el.triEnd = pos.length / 9;
      el.lineEnd = edge.length / 3;
      el.box.applyMatrix4(root.matrixWorld);
      let id = el.box.getSize(v).length() < tiny ? sharedId : inkId;
      if (el.triEnd - el.tri > DENSE_TRIANGLES) id = outlineOnly(id);
      if (id !== inkId) ids.fill(id, idStart);
      elements.push(el);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('inkId', new THREE.Float32BufferAttribute(ids, 1));
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3));
    // Two materials each: [0] the layer, [1] the clicked element (see paint()).
    const surfaceMat = () => {
      const m = (isGlass ? glassMaterial : baseMaterial).clone();
      // Push surfaces back a hair so the edge lines draw cleanly on top.
      m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 1;
      return m;
    };
    const mesh = new THREE.Mesh(geo, [surfaceMat(), surfaceMat()]);
    mesh.userData = { key, baseColor: mesh.material[0].color.getHex(), noCap: isGlass }; // glass panes are sheets: no section fill
    const lines = new THREE.LineSegments(lineGeo, [lineMaterial.clone(), lineMaterial.clone()]);
    lines.userData = { key, baseColor: COLORS.edges };
    lines.raycast = () => {}; // outlines are never clicked
    root.add(mesh, lines);
    setFocusRange(mesh, null);
    // A few points spread over the layer, where its name tag may sit.
    const step = Math.max(1, Math.floor(elements.length / 12));
    const anchors = elements.filter((_, i) => i % step === 0).map(e => e.box.getCenter(new THREE.Vector3()));
    parts[key] = { meshes: [mesh], lines: [lines], elements, anchors, box: layerBox };
  }
  return (loaded[id] = { id, cfg, root, parts, box });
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
function setModel(id) { return (switching = switching.then(() => changeModel(id))); }
async function changeModel(id) {
  if (cur?.id === id) return;
  const loading = loadModel(id);
  const step = cur ? Math.sign(levelOf(id) - levelOf(cur.id)) : null;
  const fade = cur && !reduceMotion;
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
  const m = await loading;
  if (cur === m) { fadeTo(1); return; }
  if (cur) scene.remove(cur.root);
  cur = m;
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
const partColor = key => { const t = termsOf(key, browseBy)[0]; return t ? termColor(browseBy, t) : null; };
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
  const minSize = Math.min(MIN_FOCUS_SIZE, cur.box.getSize(new THREE.Vector3()).length());
  const size = Math.max(box.getSize(new THREE.Vector3()).length(), minSize);
  const { L, R } = freeArea(true);
  // With labels on, leave a column free on each side for the names (section 11).
  const zoom = Math.min(R - L - labelRoom(R - L), innerHeight) / (size * margin);
  dir = (dir ?? (animate ? currentDir() : ISO_DIR)).clone().normalize();
  // The camera always stays well outside the model (distance based on the
  // whole model), so nothing gets cut off when zoomed in on a small part.
  const dist = cur.box.getSize(new THREE.Vector3()).length() * 2;
  const to = { target: center, dir, dist, zoom };
  if (!animate || reduceMotion) { anim = null; applyCam(to); return scheduleLabels(); }
  const from = { target: controls.target.clone(), dir: currentDir(), dist: camera.position.distanceTo(controls.target), zoom: camera.zoom };
  // Turn the viewing direction along the shortest arc (works even for front -> back).
  anim = { from, to, t: 0, turn: new THREE.Quaternion().setFromUnitVectors(from.dir, dir) };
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
const RAIL_W = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rail-w')) || 52;
function freeArea(final = false) {
  const w = innerWidth;
  if (w <= 800) return { L: 0, R: w };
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
    return { L, R: Math.max(R, L + 100) };
  }
  const R = side.width ? side.left : rail.right - railW;
  const L = final ? (open ? panel.offsetWidth : 0) : Math.max(0, pr.right);
  return { L: Math.min(L, R - 100), R };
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

// At most one hover test per frame: a ray test walks every triangle of the
// model, and a mouse can send several moves per frame.
let lastMove = null, hoverQueued = false;
renderer.domElement.addEventListener('pointermove', e => {
  lastMove = e;
  if (hoverQueued) return;
  hoverQueued = true;
  requestAnimationFrame(() => { hoverQueued = false; onHoverMove(lastMove); });
});
function onHoverMove(e) {
  if (!cur) return;
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  // Over the view cube: show where a click would turn the camera.
  if (viewCube.hover(e.clientX, e.clientY)) {
    if (hovered) { hovered = null; paint(); }
    renderer.domElement.style.cursor = 'pointer';
    renderer.domElement.title = tr('cubeTip');
    tooltip.hidden = true;
    return;
  }
  renderer.domElement.title = '';
  const key = pick();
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
  if (!cur || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  if (viewCube.click(e.clientX, e.clientY)) return;
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  const hit = pickHit();
  const key = hit?.object.userData.key ?? null;
  if (!key) { if (selected || group) location.hash = '#/' + cur.id; return; } // empty space = deselect
  // Zoom to the element that was clicked (e.g. one window), not the whole layer.
  const el = elementAt(key, hit.faceIndex);
  focusBox = el.box.clone();
  focused = { key, el };
  if (key === selected) { frame(focusBox, true, FOCUS_MARGIN); focusBox = null; paint(); } // same layer
  else { peekArticle(); location.hash = partHash(key); } // the URL drives selection (see route())
});

// The clicked surface is often one face of a bigger element (a window is
// frame + glass + sill). loadModel() grouped each element's triangles
// together (its parent group, unless that group is nearly the whole layer);
// find the element that holds the clicked triangle.
function elementAt(key, face) {
  const els = cur.parts[key].elements;
  let lo = 0, hi = els.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (els[mid].tri <= face) lo = mid; else hi = mid - 1; }
  return els[lo];
}

// Which parts are isolated right now (null = the whole model is shown).
function selectedKeys() { return selected ? new Set([selected]) : group ? group.keys : null; }

function pickHit() {
  raycaster.setFromCamera(mouse, camera);
  // When a part or group is isolated, only those parts can be hovered/clicked.
  const sel = selectedKeys();
  const targets = Object.entries(cur.parts).filter(([k]) => !sel || sel.has(k)).flatMap(([, p]) => p.meshes);
  // Skip anything the section cut has hidden.
  return raycaster.intersectObjects(targets, false).find(h => section.keeps(h.point)) ?? null;
}
function pick() { return pickHit()?.object.userData.key ?? null; }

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
    // When one element was clicked, the rest of its layer turns light grey.
    const focusEl = selected && focused?.key === key ? focused.el : null;
    for (const m of [...p.meshes, ...p.lines]) {
      setFocusRange(m, focusEl);
      m.material.forEach((mat, i) => {   // [0] the layer, [1] the clicked element
        // Selected parts are solid deep blue. One object clicked: only that
        // object (the whole polysurface) turns blue, the rest of its layer stays white.
        const blue = strong && (!focusEl || i === 1);
        // Lines: white on a blue object, so its inner edges keep their contrast
        // (its outline comes from js/ink.js); grey while the section cut is on.
        if (m.isLine) mat.color.setHex(blue ? COLORS.onSelected : section.on ? COLORS.faded : m.userData.baseColor);
        else {
          const base = colourMode ? partColor(key) ?? m.userData.baseColor : m.userData.baseColor;
          mat.color.setHex(blue ? COLORS.selected : isHover ? COLORS.hover : base);
        }
        // Switching transparency needs a shader rebuild, so flag it only on change.
        if (mat.transparent !== !!ghost) mat.needsUpdate = true;
        mat.transparent = !!ghost;
        mat.opacity = ghost ? ghostOpacity : 1;
        mat.depthWrite = !ghost;
      });
    }
  }
  document.querySelectorAll('#layer-list button').forEach(b =>
    b.classList.toggle('active', b.dataset.key === selected));
  document.querySelectorAll('#layer-list .cat-title').forEach(a =>
    a.classList.toggle('active', !!group && a.dataset.tax === group.tax && a.dataset.term === group.term));
  // The section cut fills and outlines only the parts that are not ghosted.
  section.setVisibleParts(k => !visible || visible.has(k));
  ink.color = section.on ? COLORS.faded : COLORS.edges; // with a cut, only the cut stays black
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
  const segs = decodeURIComponent(hash.replace(/^#\/?/, '')).split('/').filter(Boolean);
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
  await setModel(modelId);
  if (me !== routeId) return; // another click arrived while the model was loading

  if (article) {
    // ----- a stand-alone article (calculators, topics with no part yet) -----
    selected = group = focused = null;
    document.body.classList.add('panel-open');
    paint();
    frame(cur.box);
    const a = settings.articles?.[article];
    await showArticle({
      file: article, title: a ? L(a) : tr('articleNotFound'), crumb: esc(tr('articleWhere')),
      fallback: a ? tr('notWritten') : tr('articleNotFoundText'),
    });
    decorateLinks();
  } else if (cur.parts[key]) {
    // ----- one part -----
    selected = key;
    group = null;
    document.body.classList.add('panel-open');
    const layer = cur.cfg.layers[key];
    paint();
    revealSelection();
    // Clicked in 3D: zoom to that element. Chosen from the list: show the whole layer.
    if (focusBox) frame(focusBox, true, FOCUS_MARGIN);
    else { focused = null; paint(); frame(cur.parts[key].box); }
    focusBox = null;
    await showArticle({
      file: layer.article,
      title: L(layer),
      crumb: `<a href="#/${cur.id}">${esc(L(cur.cfg))}</a> › ${esc(L(layer))}`,
      chips: chipsFor(key),
    });
    decorateLinks();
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
    await showArticle({
      file: t.article,
      title: L(t),
      crumb: `<a href="#/${cur.id}">${esc(L(cur.cfg))}</a> › ${esc(L(TAX[g.tax]))}`,
      fallback: tr('groupIntro', L(t)),
      after: partList(group.keys),
    });
    decorateLinks();
  } else {
    // ----- nothing selected: the whole model -----
    selected = group = focused = null;
    document.body.classList.remove('panel-open', 'list-pinned');
    hideArticle();
    paint();
    frame(cur.box);
  }
}
window.addEventListener('hashchange', route);

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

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

document.getElementById('close').onclick = () => (location.hash = '#/' + cur.id);
document.getElementById('reset').onclick = () => (location.hash = '#/' + cur.id);
// Escape closes the article, unless it is closing something else first
// (the search box, draw mode, the model menu or the welcome card).
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !cur || document.activeElement?.id === 'search' || doodle.on || !modelMenu.hidden || !welcome.hidden) return;
  location.hash = '#/' + cur.id;
});

// ---------- 9. Sidebar: model switcher, "Browse by", and the grouped part list ----------
function setBrowseBy(tax) {
  browseBy = tax;
  try { localStorage.setItem('browseBy', tax); } catch {}
  buildSidebar();
  updateToolbar();
  paint();
  revealSelection();
}

// Fill a column of the icon rail: one button per item, icon + title.
function railButtons(el, items, activeId, onPick) {
  el.innerHTML = '';
  for (const { id, label, iconName, note, menu } of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `${icon(iconName)}<span class="lbl">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span>` +
      (menu ? `<span class="more">${icon('chevron')}</span>` : '');
    b.title = label;
    b.dataset.id = id;
    b.classList.toggle('on', id === activeId);
    b.setAttribute('aria-pressed', id === activeId);
    if (menu) b.setAttribute('aria-haspopup', 'menu');
    b.onclick = () => onPick(id, b);
    el.appendChild(b);
  }
}

// The menu of models at one scale (e.g. Building: tower, medium, small, public).
const modelMenu = document.getElementById('model-menu');
function openModelMenu(lv, btn) {
  if (!modelMenu.hidden && modelMenu.dataset.level === lv) return closeModelMenu();
  modelMenu.dataset.level = lv;
  modelMenu.setAttribute('aria-label', tr('chooseModel', L(LEVELS[lv])));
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
  modelMenu.querySelector('a.on, a')?.focus({ preventScroll: true });
}
function closeModelMenu() {
  modelMenu.hidden = true;
  document.querySelectorAll('#model-switch [aria-expanded]').forEach(b => b.removeAttribute('aria-expanded'));
}
addEventListener('pointerdown', e => {
  if (!modelMenu.hidden && !modelMenu.contains(e.target) && !e.target.closest('#model-switch')) closeModelMenu();
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !modelMenu.hidden) closeModelMenu(); });

// Scale ladder under the view cube: zoom out / the four scales / zoom in.
const lod = document.getElementById('lod');
function stepModel(d) {
  const lv = LEVEL_IDS[levelOf(cur.id) + d];
  if (!lv) return null;
  return lastInLevel[lv] && MODELS[lastInLevel[lv]] ? lastInLevel[lv] : modelsIn(lv).find(id => !MODELS[id].placeholder) ?? modelsIn(lv)[0];
}
function updateLod() {
  const i = levelOf(cur.id);
  const outTo = stepModel(-1), inTo = stepModel(1);
  lod.innerHTML =
    `<button type="button" class="lod-zoom" data-go="${outTo ?? ''}" ${outTo ? '' : 'disabled'} title="${outTo ? esc(tr('zoomOut', L(LEVELS[LEVEL_IDS[i - 1]]))) : ''}" aria-label="${outTo ? esc(tr('zoomOut', L(LEVELS[LEVEL_IDS[i - 1]]))) : ''}">${icon('zoomOut')}</button>` +
    LEVEL_IDS.map((lv, j) => {
      const to = j === i ? cur.id : lastInLevel[lv] ?? modelsIn(lv).find(id => !MODELS[id].placeholder) ?? modelsIn(lv)[0];
      return `<button type="button" class="lod-step${j === i ? ' on' : ''}" data-go="${to}" title="${esc(L(LEVELS[lv]))}" aria-label="${esc(L(LEVELS[lv]))}"${j === i ? ' aria-current="true"' : ''}><i></i><span>${esc(L(LEVELS[lv]))}</span></button>`;
    }).join('') +
    `<button type="button" class="lod-zoom" data-go="${inTo ?? ''}" ${inTo ? '' : 'disabled'} title="${inTo ? esc(tr('zoomIn', L(LEVELS[LEVEL_IDS[i + 1]]))) : ''}" aria-label="${inTo ? esc(tr('zoomIn', L(LEVELS[LEVEL_IDS[i + 1]]))) : ''}">${icon('zoomIn')}</button>`;
  lod.querySelectorAll('button[data-go]').forEach(b => {
    b.onclick = () => { if (b.dataset.go && b.dataset.go !== cur.id) location.hash = '#/' + b.dataset.go; };
  });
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
  updateLod();
  railButtons(document.getElementById('browse-by'),
    TAX_IDS.map(x => ({ id: x, label: L(TAX[x]), iconName: TAX[x].icon })), browseBy, setBrowseBy);
  document.getElementById('side-title').textContent = L(cur.cfg);
  document.getElementById('side-sub').textContent = tr('groupedBy', L(TAX[browseBy]).toLowerCase());
  buildVariantSwitch();

  // The list: one folding group per term that has parts in this model.
  // A part with two systems appears under both groups.
  const nav = document.getElementById('layer-list');
  nav.innerHTML = '';
  const keys = Object.keys(cur.cfg.layers).filter(k => cur.parts[k]);
  const groups = Object.entries(TAX[browseBy].terms)
    .map(([term, x]) => ({ term, label: L(x), keys: keys.filter(k => termsOf(k, browseBy).includes(term)) }))
    .filter(g => g.keys.length);
  const rest = keys.filter(k => !termsOf(k, browseBy).length);
  if (rest.length) groups.push({ term: '_rest', label: tr('notGrouped'), keys: rest });

  for (const g of groups) {
    const div = document.createElement('div');
    div.className = 'cat';
    div.dataset.term = g.term;
    div.classList.toggle('open', openGroups.has(groupId(g.term)));
    const head = document.createElement('div');
    head.className = 'cat-head';
    // The arrow folds the group open/closed; the name opens the group overview.
    head.innerHTML = `<button type="button" class="cat-toggle" aria-label="${esc(tr('showHide', g.label))}">${icon('chevron')}</button>` +
      (g.term === '_rest' ? `<span class="cat-title">${esc(g.label)}</span>`
        : `<a class="cat-title" href="${groupHash(browseBy, g.term)}" data-tax="${browseBy}" data-term="${g.term}">${esc(g.label)}</a>`) +
      `<span class="count">${g.keys.length}</span>`;
    if (g.term !== '_rest') head.querySelector('.cat-title').insertAdjacentHTML('afterbegin', `<i class="swatch" style="background:${hex(termColor(browseBy, g.term))}"></i>`);
    // Clicking anywhere on the row except the name folds the group.
    head.onclick = e => { if (!e.target.closest('a')) toggleGroup(div, g.term); };
    // View mode on hover: isolate every part of this group in the model.
    head.onmouseenter = () => { preview = new Set(g.keys); paint(); };
    head.onmouseleave = () => { preview = null; paint(); };
    div.appendChild(head);

    // Items: about four visible, the rest scroll inside the group.
    const items = document.createElement('div');
    items.className = 'cat-items';
    for (const key of g.keys) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = labelOf(key);
      b.dataset.key = key;
      b.onclick = () => {
        if (selected === key) { focused = null; paint(); frame(cur.parts[key].box); } // already open: show whole layer
        else location.hash = partHash(key);
      };
      b.onmouseenter = () => { hovered = key; paint(); };
      b.onmouseleave = () => { hovered = null; paint(); };
      items.appendChild(b);
    }
    div.appendChild(items);
    nav.appendChild(div);
  }
}

function toggleGroup(div, term, open = !div.classList.contains('open')) {
  div.classList.toggle('open', open);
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
const toggleList = document.getElementById('toggle-list');
toggleList.innerHTML = `${icon('list')}<span class="lbl">${tr('partsList')}</span>`;
toggleList.title = tr('partsListTip');
toggleList.onclick = () => {
  const b = document.body.classList;
  if (b.contains('panel-open')) b.toggle('list-pinned'); else b.toggle('list-hidden');
};
// Back to the start page.
const homeBtn = document.getElementById('home-btn');
homeBtn.innerHTML = `${icon('home')}<span class="lbl">${tr('homePage')}</span>`;
homeBtn.title = tr('homePageTip');
homeBtn.onclick = () => (location.href = './');
// To the course list.
const coursesBtn = document.getElementById('courses-btn');
coursesBtn.innerHTML = `${icon('cap')}<span class="lbl">${tr('goCourses')}</span>`;
coursesBtn.title = tr('coursesTip');
coursesBtn.onclick = () => (location.href = 'courses.html');
// Came here from a course unit ("See it in the 3D model" adds ?from=<course>/<unit>):
// show a "Back to unit" button over the model. The ?from= part stays in the
// address while you click around, so the button stays too.
const fromUnit = new URLSearchParams(location.search).get('from');
if (fromUnit) {
  const [cid, uid] = fromUnit.split('/');
  fetch('content/courses.json', FRESH).then(r => r.json()).then(data => {
    const u = data.courses?.[cid]?.units?.find(x => x.id === uid);
    if (!u) return;
    const a = document.createElement('a');
    a.id = 'back-to-unit';
    a.href = `courses.html#/${encodeURIComponent(cid)}/${encodeURIComponent(uid)}`;
    a.innerHTML = `${icon('back')}<span>${esc(tr('backToUnit', u[`title_${lang}`] ?? u.title))}</span>`;
    document.body.append(a);
  }).catch(() => {});
}
// Calculators page (ramp, stair, roof drainage, beam), see js/calculators.js
const calcBtn = document.getElementById('calc-btn');
calcBtn.innerHTML = `${icon('calc')}<span class="lbl">${tr('calculators')}</span>`;
calcBtn.title = tr('calculatorsTip');
calcBtn.onclick = () => (location.hash = '#/article/calculators');
const resetBtn = document.getElementById('reset');
resetBtn.innerHTML = `${icon('recenter')}<span class="lbl">${tr('reset')}</span>`;
resetBtn.title = tr('reset');
// Language switch: English <-> Hebrew (reloads the page, keeps the address).
const langBtn = document.getElementById('lang');
langBtn.innerHTML = `${icon('globe')}<span class="lbl">${tr('language')}</span>`;
langBtn.title = tr('languageTip');
langBtn.onclick = switchLanguage;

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
xray.oninput = () => { ghostOpacity = Math.max(0.01, xray.value / 100); save('xray', ghostOpacity); paint(); };

const colourBtn = document.getElementById('colour-mode');
colourBtn.onclick = () => { colourMode = !colourMode; save('colourMode', colourMode); updateToolbar(); paint(); };
const labelsBtn = document.getElementById('labels-toggle');
labelsBtn.onclick = () => {
  labelsOn = !labelsOn; save('labels', labelsOn); updateToolbar(); scheduleLabels();
  frame(selectedKeys() ? boxOf([...selectedKeys()]) : cur.box); // make (or give back) room for the names
};

// Draw mode: sketch over the dimmed model and save a picture. See js/doodle.js.
const doodle = initDoodle({
  glCanvas: renderer.domElement,
  render: () => { updateFrustum(); draw(); },
  onChange: () => { updateToolbar(); resize(); },
});
const doodleBtn = document.getElementById('doodle-toggle');
doodleBtn.onclick = () => doodle.toggle();
// Section cut: on/off, direction of the cut, position slider, flip.
const sectionBtn = document.getElementById('section-toggle');
const sectionBar = document.getElementById('section-bar');
sectionBtn.innerHTML = `${icon('section')}<span>${tr('section')}</span>`;
sectionBtn.onclick = () => { section.setOn(!section.on); updateToolbar(); paint(); scheduleLabels(); };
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
cutFill.onclick = () => { section.setFill(!section.fill); save('cutFill', section.fill); updateToolbar(); invalidate(); };
section.setFill(saved('cutFill', true));

// Button states, the colour legend, and colour dots next to the group titles.
function updateToolbar() {
  colourBtn.innerHTML = `${icon('palette')}<span>${esc(tr('colourBy', L(TAX[browseBy]).toLowerCase()))}</span>`;
  colourBtn.classList.toggle('on', colourMode);
  colourBtn.setAttribute('aria-pressed', colourMode);
  labelsBtn.innerHTML = `${icon('tag')}<span>${tr('labels')}</span>`;
  labelsBtn.classList.toggle('on', labelsOn);
  labelsBtn.setAttribute('aria-pressed', labelsOn);
  document.body.classList.toggle('colour-mode', colourMode);
  sectionBtn.classList.toggle('on', section.on);
  sectionBtn.setAttribute('aria-pressed', section.on);
  sectionBar.hidden = !section.on || doodle.on;
  doodleBtn.innerHTML = `${icon('pen')}<span>${tr('doodle')}</span>`;
  doodleBtn.classList.toggle('on', doodle.on);
  doodleBtn.setAttribute('aria-pressed', doodle.on);
  document.body.classList.toggle('section-on', section.on);
  cutFill.classList.toggle('on', section.fill);
  cutFill.setAttribute('aria-pressed', section.fill);
  cutAxis.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.axis === section.axis));
  const legend = document.getElementById('legend');
  if (!colourMode || !cur) { legend.hidden = true; return; }
  const used = Object.keys(TAX[browseBy].terms).filter(t => Object.keys(cur.parts).some(k => termsOf(k, browseBy)[0] === t));
  legend.innerHTML = used.map(t => `<span><i style="background:${hex(termColor(browseBy, t))}"></i>${esc(termLabel(browseBy, t))}</span>`).join('');
  legend.hidden = !used.length;
}

// ---------- 11. Labels beside the model, with leader lines ----------
// Like the callouts on a drawing: up to MAX_LABELS names stand in two
// columns, left and right of the model, each joined to a dot on its part by
// a thin leader line. The dots are worked out when the camera stops moving;
// while it moves, the dots follow the model and the leaders follow the dots.
const MAX_LABELS = 8;
// Room the camera leaves free beside the model for the names, in pixels.
const labelRoom = width => labelsOn ? Math.min(2 * 170, width * 0.45) : 0;
const labelsEl = document.getElementById('labels');
let anchors = [];          // [{ key, point: Vector3, el }]
let labelTimer = null;
function scheduleLabels() { clearTimeout(labelTimer); labelTimer = setTimeout(placeLabels, 150); }
// After a repaint, only redo the tags if a different set of parts is shown
// (redoing them on every hover would make them flicker).
let labelSig = '';
function refreshLabels() {
  const sig = labelKeys().join('|') + colourMode;
  if (sig !== labelSig) { labelSig = sig; scheduleLabels(); }
}
controls.addEventListener('end', scheduleLabels);

function labelKeys() {
  if (!cur || !labelsOn) return [];
  const sel = preview ?? selectedKeys();
  return [...(sel ?? Object.keys(cur.parts))].slice(0, MAX_LABELS);
}

function placeLabels() {
  if (anim) return scheduleLabels(); // wait until the camera has arrived
  labelsEl.innerHTML = '';
  anchors = [];
  leaders = null;
  const keys = labelKeys();
  if (!keys.length) return;
  camera.updateMatrixWorld();
  const visible = new Set(keys);
  const sel = preview ?? selectedKeys();
  const targets = Object.entries(cur.parts).filter(([k]) => !sel || sel.has(k)).flatMap(([, p]) => p.meshes);
  const { L, R } = freeArea();
  const ndc = new THREE.Vector3();
  for (const key of keys) {
    const p = cur.parts[key];
    // Try a few surfaces of the part; keep the first point that is on screen
    // and not hidden behind another part.
    let point = null;
    for (let i = 0; i < p.anchors.length && !point; i++) {
      ndc.copy(p.anchors[i]).project(camera);
      const sx = (ndc.x + 1) / 2 * innerWidth, sy = (1 - ndc.y) / 2 * innerHeight;
      if (sx < L + 20 || sx > R - 60 || sy < 20 || sy > innerHeight - 90) continue;
      raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
      const hit = raycaster.intersectObjects(targets, false).find(h => section.keeps(h.point));
      if (hit && hit.object.userData.key === key) point = hit.point.clone();
    }
    if (!point) continue;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'label';
    el.textContent = labelOf(key);
    el.onclick = () => { peekArticle(); location.hash = partHash(key); };
    el.onmouseenter = () => { hovered = key; paint(); };
    el.onmouseleave = () => { hovered = null; paint(); };
    labelsEl.appendChild(el);
    anchors.push({ key, point, el });
  }
  if (!anchors.length) return;
  // The leader lines and dots are drawn on one SVG under the names.
  leaders = document.createElementNS(SVG_NS, 'svg');
  leaders.setAttribute('class', 'leaders');
  labelsEl.prepend(leaders);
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
  for (const a of anchors) for (const e of [a.el, a.line, a.dot]) e?.classList.toggle('hot', a.key === hovered || !!sel?.has(a.key));
}

// Every frame: dots on the model, names in a column beside it, leaders between.
const SVG_NS = 'http://www.w3.org/2000/svg';
let leaders = null;
const ROW = 24;         // pixels between two names in a column
const GAP = 28;         // pixels between the model and the names
const SHOULDER = 12;    // the short level stroke of a leader, next to its name
function moveLabels() {
  if (!anchors.length) return;
  const v = new THREE.Vector3();
  // Where the model (or the isolated parts) is on screen.
  const sel = preview ?? selectedKeys();
  const box = new THREE.Box3();
  for (const [k, p] of Object.entries(cur.parts)) if (!sel || sel.has(k)) box.union(p.box);
  let minX = Infinity, maxX = -Infinity;
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
    const x = (v.x + 1) / 2 * innerWidth;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
  }
  // Keep clear of the view cube and scale ladder (right side; left in Hebrew).
  const fa = freeArea(), room = innerWidth > 800 ? 110 : 0, L = fa.L + (rtl ? room : 0), R = fa.R - (rtl ? 0 : room);
  const items = anchors.map(a => {
    v.copy(a.point).project(camera);
    return { a, x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  });
  const mid = (minX + maxX) / 2;
  const widest = side => Math.max(0, ...items.filter(it => it.side === side).map(it => it.a.w));
  items.forEach(it => (it.side = it.x < mid ? 'left' : 'right'));
  // No room on one side (the model reaches the list, say)? All names go to the other.
  const fits = side => side === 'left' ? minX - GAP - SHOULDER - widest('left') >= L + 14
    : maxX + GAP + SHOULDER + widest('right') <= R - 14;
  for (const [side, other] of [['left', 'right'], ['right', 'left']]) {
    if (fits(side)) continue;
    const moved = items.filter(it => it.side === side);
    moved.forEach(it => (it.side = other));
    if (!fits(other)) moved.forEach(it => (it.side = side)); // no room there either: leave them
  }
  // Column edges: just outside the model, but never off the free area.
  const leftEdge = Math.max(L + 14 + widest('left') + SHOULDER, Math.min(minX - GAP, mid - 40));
  const rightEdge = Math.min(R - 14 - widest('right') - SHOULDER, Math.max(maxX + GAP, mid + 40));
  const top = 70, bottom = innerHeight - 90;
  for (const side of ['left', 'right']) {
    const col = items.filter(it => it.side === side).sort((p, q) => p.y - q.y);
    // Each name level with its dot, pushed apart so none overlap,
    // then the whole column lifted back if it ran off the bottom.
    let y = -Infinity;
    for (const it of col) { it.ly = Math.max(it.y, y + ROW, top); y = it.ly; }
    for (let i = col.length - 1; i >= 0; i--) col[i].ly = Math.min(col[i].ly, i < col.length - 1 ? col[i + 1].ly - ROW : bottom);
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
  document.querySelectorAll('#article a[href^="#/"]:not(.chip)').forEach(a => {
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
  ['rotate', 'tipRotate'], ['zoom', 'tipZoom'], ['pointer', 'tipClick'], ['layers', 'tipGroup'], ['cube', 'tipCube'],
].map(([i, k]) => `<li>${icon(i)}<span>${tr(k)}</span></li>`).join('');
function closeWelcome() { welcome.hidden = true; save('welcomed', true); }
document.getElementById('welcome-ok').onclick = closeWelcome;
renderer.domElement.addEventListener('pointerdown', () => !welcome.hidden && closeWelcome());
document.querySelector('.rail-brand').onclick = () => (welcome.hidden = false);
// Shown on the first visit only, and not when a link points at a part or an
// article (e.g. from a course): then the reader came to see that part.
welcome.hidden = saved('welcomed', false) || location.hash.length > 2;

// Keyboard: "/" jumps to search; Escape closes the welcome card.
window.addEventListener('keydown', e => {
  if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); document.getElementById('search').focus(); }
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
    const d = camera.position.distanceTo(controls.target), r = cur.box.getSize(new THREE.Vector3()).length();
    camera.near = Math.max(0.01, d - r * 1.2); camera.far = d + r * 1.2;
  }
  // Ortho frustum in pixels, so camera.zoom = pixels per metre.
  camera.left = -w / 2; camera.right = w / 2;
  camera.top = h / 2; camera.bottom = -h / 2;
  // Centre the model in the free part of the screen (between the list and the
  // article). Uses the panel's live position, so it follows its slide animation.
  const { L, R } = fa;
  const shift = w / 2 - (L + R) / 2;
  // (Three.js divides the frustum width by zoom but not its centre, hence / zoom.)
  camera.left += shift / camera.zoom; camera.right += shift / camera.zoom;
  camera.updateProjectionMatrix();
  // The view bar and legend sit centred under the model (only touched when
  // they move: writing styles every frame makes the browser redo the layout).
  const x = `${(L + R) / 2}px`;
  if (x !== barsX) {
    barsX = x;
    toolbar.style.left = document.getElementById('variant-switch').style.left = document.getElementById('legend').style.left = sectionBar.style.left = doodle.bar.style.left = x;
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
const sliding = () => performance.now() < slideUntil;
// On a phone, an open article covers the model: no need to draw it at all.
const coveredByArticle = () => isPhone() && document.body.classList.contains('panel-open') &&
  !document.body.classList.contains('art-tucked') && !document.body.classList.contains('dragging') && !sliding();

let orbiting = false, glideUntil = 0;
controls.addEventListener('start', () => (orbiting = true));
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
  // The scale ladder sits under the cube.
  const lodX = Math.round((rtl ? fa.L + 96 + 32 : fa.R) - 16 - 48 - lod.offsetWidth / 2);
  if (lod.dataset.x !== String(lodX)) { lod.dataset.x = lodX; lod.style.left = `${lodX}px`; }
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
