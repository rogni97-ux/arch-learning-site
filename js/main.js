// =============================================================
//  main.js — the 3D viewer
//  Loads a model, colours it, and handles hover / click, the
//  model switcher and the "Browse by" view modes.
//  Read docs/HOW-IT-WORKS.md for a plain-language tour.
// =============================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { showArticle, hideArticle } from './articles.js';
import { initSearch } from './search.js';
import { icon } from './icons.js';
import { createViewCube } from './viewcube.js';
import { createSection } from './section.js';
import { t as tr, L, lang, rtl, switchLanguage, translatePage } from './i18n.js';

translatePage(); // interface text in the chosen language, right-to-left for Hebrew

// ---------- 1. Look & feel: change these to restyle the model ----------
const COLORS = {
  background: 0x15171a,  // page background
  model:      0x3a3e44,  // the dark "clay" colour of the building
  glass:      0x22303a,  // windows
  edges:      0x6b7078,  // outline lines drawn on the model
  hover:      0xff9a3c,  // light orange when the mouse is over a part
  selected:   0xff7a00,  // strong orange when a part or group is selected
  selectedDim: 0x6e3300, // dark orange: rest of the layer when one element is clicked
};
const GHOST_OPACITY = 0.06;  // default for the X-ray slider: how visible the rest stays when something is isolated
const FOCUS_MARGIN = 2.5;    // how much surroundings to show when zoomed to a clicked element
const MIN_FOCUS_SIZE = 6;    // metres: never zoom closer than this
const EDGE_ANGLE = 30;       // degrees: edges sharper than this get an outline

// ---------- 2. Scene, camera, renderer ----------
const container = document.getElementById('viewer');
const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.background);

// An orthographic camera gives the "isometric" look (no perspective).
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true }); // stencil: needed by the section cut fill
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
camera.userData.target = controls.target; // the view cube reads where the camera looks
controls.enableDamping = true;      // smooth, slightly "heavy" orbit
controls.maxPolarAngle = Math.PI / 2; // don't go below the ground (exactly level is allowed, for elevations)

// Soft lighting: one sky/ground light + one sun for shading.
scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(1, 2, 1.5);
scene.add(sun);
// Section cut tool (see js/section.js); switched on from the bottom bar.
const section = createSection(renderer, scene);

// ---------- 3. Settings: which models exist, and how parts are grouped ----------
// content/models.json   : every model, its layers, and each layer's systems/disciplines
// content/taxonomies.json : the lists of systems, disciplines… (the "Browse by" options)
const loadingEl = document.getElementById('loading');
// If anything goes wrong while starting, say so on screen instead of hanging.
window.addEventListener('error', e => (loadingEl.textContent = tr('startError') + e.message));
const [settings, TAX] = await Promise.all(
  ['content/models.json', 'content/taxonomies.json'].map(u => fetch(u).then(r => r.json())));
const MODELS = settings.models;
const TAX_IDS = Object.keys(TAX).filter(k => !k.startsWith('_'));

const baseMaterial  = new THREE.MeshStandardMaterial({ color: COLORS.model, roughness: 0.85 });
const lineMaterial  = new THREE.LineBasicMaterial({ color: COLORS.edges });
const glassMaterial = new THREE.MeshStandardMaterial({ color: COLORS.glass, roughness: 0.2, metalness: 0.3 });

const ISO_DIR = new THREE.Vector3(1, 0.8, 1).normalize(); // camera direction from the target
let anim = null;      // current camera animation
let focusBox = null;  // box of the element just clicked, to zoom to
let focused = null;   // Set of the clicked element's objects (shown bright orange)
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
let labelsOn = saved('labels', true);            // name tags pinned to parts
// Visitors who asked their system for less motion get instant camera moves.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
try { browseBy = TAX[localStorage.getItem('browseBy')] ? localStorage.getItem('browseBy') : browseBy; } catch {}
const PALETTE = [0x3f7fbf, 0x2e9b78, 0xb56f9a, 0xc9b84a, 0x58a6c9, 0x8d76c4, 0x6fae6a, 0x9a9a9a];

// ---------- 4. Loading a model ----------
const loaded = {};    // models already downloaded, by ID (switching back is instant)
const gltfLoader = new GLTFLoader();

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
  const parts = {};   // "Envelope/Windows" -> { meshes: [], lines: [], box }

  // Every surface gets crisp outline edges drawn here (where two faces meet
  // at more than EDGE_ANGLE degrees). Outline lines exported with the model,
  // if any, are hidden so all models look the same.
  const objects = [];
  root.traverse(o => { if (o.isMesh || o.isLine) objects.push(o); });
  const edgeCache = new Map();
  for (const obj of objects) {
    if (obj.isLine) { obj.visible = false; continue; }
    const key = findLayerKey(obj, cfg);
    obj.userData.key = key;
    const isGlass = cfg.layers[key]?.material === 'glass';
    obj.material = (isGlass ? glassMaterial : baseMaterial).clone();
    // Glass panes are single sheets, not solids: the section tool must not fill them.
    obj.userData.noCap = isGlass;
    // Push surfaces back a hair so the edge lines draw cleanly on top.
    obj.material.polygonOffset = true;
    obj.material.polygonOffsetFactor = 1;
    obj.material.polygonOffsetUnits = 1;
    obj.userData.baseColor = obj.material.color.getHex();
    if (!edgeCache.has(obj.geometry)) edgeCache.set(obj.geometry, new THREE.EdgesGeometry(obj.geometry, EDGE_ANGLE));
    const edges = new THREE.LineSegments(edgeCache.get(obj.geometry), lineMaterial.clone());
    edges.userData = { key, baseColor: COLORS.edges };
    edges.raycast = () => {}; // outlines are never clicked
    obj.add(edges);
    if (!key) continue;
    const p = (parts[key] ??= { meshes: [], lines: [] });
    p.meshes.push(obj);
    p.lines.push(edges);
  }

  // Bounding boxes, used to frame the camera.
  for (const p of Object.values(parts)) {
    p.box = new THREE.Box3();
    p.meshes.forEach(m => p.box.expandByObject(m));
  }
  return (loaded[id] = { id, cfg, root, parts, box: new THREE.Box3().setFromObject(root) });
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
async function setModel(id) {
  const m = await loadModel(id);
  if (cur === m) return;
  if (cur) scene.remove(cur.root);
  cur = m;
  scene.add(m.root);
  section.setModel(m);
  selected = group = hovered = preview = focused = focusBox = null;
  buildSidebar();
  updateToolbar();
  frame(m.box, false);
  scheduleLabels();
}

// ---------- 5. Groups: which parts belong to a system / discipline ----------
const termsOf = (key, tax) => cur.cfg.layers[key]?.[tax] ?? [];
const keysIn = (tax, term) => new Set(Object.keys(cur.parts).filter(k => termsOf(k, tax).includes(term)));
const termLabel = (tax, term) => L(TAX[tax]?.terms[term]) || term;
function labelOf(key) { return L(cur.cfg.layers[key]) || key; }
// Colour of a group: "color" in taxonomies.json, or the next colour of a
// colour-blind-friendly palette (orange is kept for selection).
function termColor(tax, term) {
  const t = TAX[tax].terms[term];
  if (t?.color) return new THREE.Color(t.color).getHex();
  return PALETTE[Object.keys(TAX[tax].terms).indexOf(term) % PALETTE.length];
}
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
  const zoom = Math.min(R - L, innerHeight) / (size * margin);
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
}

// The part of the screen not covered by the rail, the parts list or the
// article: the model is centred and fitted inside it. final = where the
// article panel will end up (it slides in), instead of where it is right now.
function freeArea(final = false) {
  const w = innerWidth;
  if (w <= 800) return { L: 0, R: w };
  // The rail and list are on the left (on the right in Hebrew), the article
  // on the other side.
  const side = document.getElementById('sidebar').getBoundingClientRect();
  const rail = document.getElementById('rail').getBoundingClientRect();
  const railW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rail-w')) || 52;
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

renderer.domElement.addEventListener('pointermove', e => {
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
});

// A "click" only counts if the mouse barely moved (otherwise it was an orbit drag).
let downAt = null;
renderer.domElement.addEventListener('pointerdown', e => (downAt = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', e => {
  if (!cur || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  if (viewCube.click(e.clientX, e.clientY)) return;
  const hit = pickHit();
  const key = hit?.object.userData.key ?? null;
  if (!key) { if (selected || group) location.hash = '#/' + cur.id; return; } // empty space = deselect
  // Zoom to the element that was clicked (e.g. one window), not the whole layer.
  const el = elementOf(hit.object);
  focusBox = new THREE.Box3().setFromObject(el);
  focused = new Set();
  el.traverse(o => focused.add(o));
  if (key === selected) { frame(focusBox, true, FOCUS_MARGIN); focusBox = null; paint(); } // same layer
  else location.hash = partHash(key);  // the URL drives selection (see route())
});

// The clicked surface is often one face of a bigger element (a window is
// frame + glass + sill). Its parent group usually holds the whole element,
// so we frame that, unless the parent is the entire layer.
function elementOf(mesh) {
  const parent = mesh.parent;
  if (!parent || parent.name || parent === cur.root) return mesh; // named groups are layers
  // Some groups hold a whole facade; if the group is nearly as big as the
  // layer, use just the clicked surface instead.
  const groupSize = new THREE.Box3().setFromObject(parent).getSize(new THREE.Vector3()).length();
  const layerSize = cur.parts[mesh.userData.key].box.getSize(new THREE.Vector3()).length();
  return groupSize > layerSize * 0.4 ? mesh : parent;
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
  if (!cur) return;
  const sel = selectedKeys();
  const visible = preview ?? sel;          // hovering a group title previews that group
  for (const [key, p] of Object.entries(cur.parts)) {
    const strong = visible?.has(key);
    const isHover = key === hovered && !sel?.has(key);
    const ghost = visible && !strong;
    for (const m of [...p.meshes, ...p.lines]) {
      const mat = m.material;
      // When one element was clicked, the rest of its layer turns dark orange.
      const selColor = selected && focused && !focused.has(m) ? COLORS.selectedDim : COLORS.selected;
      if (m.isLine) {
        mat.color.setHex(strong ? selColor : isHover ? COLORS.selected : m.userData.baseColor);
      } else {
        const base = colourMode ? partColor(key) ?? m.userData.baseColor : m.userData.baseColor;
        mat.color.setHex(strong ? selColor : base);
        mat.emissive.setHex(isHover ? COLORS.hover : 0x000000);
        mat.emissiveIntensity = 0.35;
      }
      // Switching transparency needs a shader rebuild, so flag it only on change.
      if (mat.transparent !== !!ghost) mat.needsUpdate = true;
      mat.transparent = !!ghost;
      mat.opacity = ghost ? ghostOpacity : 1;
      mat.depthWrite = !ghost;
    }
  }
  document.querySelectorAll('#layer-list button').forEach(b =>
    b.classList.toggle('active', b.dataset.key === selected));
  document.querySelectorAll('#layer-list .cat-title').forEach(a =>
    a.classList.toggle('active', !!group && a.dataset.tax === group.tax && a.dataset.term === group.term));
  // The section cut fills and outlines only the parts that are not ghosted.
  section.setVisibleParts(k => !visible || visible.has(k));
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
  const g = TAX[segs[0]] && segs[1] ? findTerm(segs[1], [segs[0]]) : segs.length === 1 ? findTerm(segs[0]) : null;
  return { modelId, key, g };
}

let routeId = 0;
async function route() {
  const me = ++routeId;
  const { modelId, key, g } = parseHash(location.hash);
  await setModel(modelId);
  if (me !== routeId) return; // another click arrived while the model was loading

  if (cur.parts[key]) {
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
window.addEventListener('keydown', e => e.key === 'Escape' && document.activeElement?.id !== 'search' && (location.hash = '#/' + cur.id));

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
  for (const { id, label, iconName, note } of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `${icon(iconName)}<span class="lbl">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span>`;
    b.title = label;
    b.classList.toggle('on', id === activeId);
    b.setAttribute('aria-pressed', id === activeId);
    b.onclick = () => onPick(id);
    el.appendChild(b);
  }
}

// Which groups are folded open, per model and list ("building|systems|Structure").
const openGroups = new Set();
const groupId = term => `${cur.id}|${browseBy}|${term}`;

function buildSidebar() {
  // Rail: one icon per model, one per "Browse by" list.
  railButtons(document.getElementById('model-switch'),
    Object.entries(MODELS).map(([id, m]) => ({ id, label: L(m), iconName: m.icon,
      note: [lang === 'en' && m.scale, m.placeholder && tr('placeholder')].filter(Boolean).join(' · ') })),
    cur.id, id => (location.hash = '#/' + id));
  railButtons(document.getElementById('browse-by'),
    TAX_IDS.map(x => ({ id: x, label: L(TAX[x]), iconName: TAX[x].icon })), browseBy, setBrowseBy);
  document.getElementById('side-title').textContent = L(cur.cfg);
  document.getElementById('side-sub').textContent = tr('groupedBy', L(TAX[browseBy]).toLowerCase());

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
const resetBtn = document.getElementById('reset');
resetBtn.innerHTML = `${icon('home')}<span class="lbl">${tr('reset')}</span>`;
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
labelsBtn.onclick = () => { labelsOn = !labelsOn; save('labels', labelsOn); updateToolbar(); scheduleLabels(); };

// Section cut: on/off, direction of the cut, position slider, flip.
const sectionBtn = document.getElementById('section-toggle');
const sectionBar = document.getElementById('section-bar');
sectionBtn.innerHTML = `${icon('section')}<span>${tr('section')}</span>`;
sectionBtn.onclick = () => { section.setOn(!section.on); updateToolbar(); paint(); scheduleLabels(); };
const cutAxis = document.getElementById('cut-axis');
for (const [axis, key] of [['y', 'cutPlan'], ['z', 'cutFront'], ['x', 'cutSide']]) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = tr(key);
  b.dataset.axis = axis;
  b.onclick = () => { section.setAxis(axis, camera.position); updateToolbar(); scheduleLabels(); };
  cutAxis.appendChild(b);
}
const cutPos = document.getElementById('cut-pos');
cutPos.oninput = () => { section.setPosition(cutPos.value / 1000); scheduleLabels(); };
const cutFlip = document.getElementById('cut-flip');
cutFlip.innerHTML = `${icon('flip')}<span>${tr('cutFlip')}</span>`;
cutFlip.onclick = () => { section.flip(); scheduleLabels(); };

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
  sectionBar.hidden = !section.on;
  document.body.classList.toggle('section-on', section.on);
  cutAxis.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.axis === section.axis));
  const legend = document.getElementById('legend');
  if (!colourMode || !cur) { legend.hidden = true; return; }
  const used = Object.keys(TAX[browseBy].terms).filter(t => Object.keys(cur.parts).some(k => termsOf(k, browseBy)[0] === t));
  legend.innerHTML = used.map(t => `<span><i style="background:${hex(termColor(browseBy, t))}"></i>${esc(termLabel(browseBy, t))}</span>`).join('');
  legend.hidden = !used.length;
}

// ---------- 11. Labels pinned to parts ----------
// Up to MAX_LABELS name tags, each pinned to a visible point of its part.
// The pin points are worked out when the camera stops moving; while it moves,
// the tags simply follow those points.
const MAX_LABELS = 8;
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
    const step = Math.max(1, Math.floor(p.meshes.length / 12));
    let point = null;
    for (let i = 0; i < p.meshes.length && !point; i += step) {
      const m = p.meshes[i];
      m.userData.center ??= new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
      ndc.copy(m.userData.center).project(camera);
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
    const c = colourMode && partColor(key);
    el.innerHTML = `<i${c ? ` style="background:${hex(c)}"` : ''}></i>${esc(labelOf(key))}`;
    el.onclick = () => (location.hash = partHash(key));
    el.onmouseenter = () => { hovered = key; paint(); };
    el.onmouseleave = () => { hovered = null; paint(); };
    labelsEl.appendChild(el);
    anchors.push({ key, point, el });
  }
  moveLabels();
}

// Every frame: put each tag at its pin point, nudging tags that would overlap.
function moveLabels() {
  if (!anchors.length) return;
  const v = new THREE.Vector3();
  const placed = [];
  const items = anchors.map(a => {
    v.copy(a.point).project(camera);
    return { a, x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  }).sort((p, q) => p.y - q.y);
  for (const it of items) {
    const w = it.a.el.offsetWidth || 80, h = 24;
    let y = it.y - h - 8;
    for (const r of placed) if (it.x < r.x + r.w && it.x + w > r.x && y < r.y + h && y + h > r.y) y = r.y + h + 2;
    placed.push({ x: it.x, y, w });
    it.a.el.style.transform = `translate(${it.x - 6}px, ${y}px)`;
    it.a.el.style.setProperty('--stem', `${Math.max(8, it.y - y - h)}px`);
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
welcome.hidden = saved('welcomed', false);

// Keyboard: "/" jumps to search; Escape closes the welcome card.
window.addEventListener('keydown', e => {
  if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); document.getElementById('search').focus(); }
  if (e.key === 'Escape' && !welcome.hidden) closeWelcome();
});

// ---------- 14. Resize + render loop ----------
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  updateFrustum();
  scheduleLabels();
}
function updateFrustum() {
  const w = innerWidth, h = innerHeight;
  // Ortho frustum in pixels, so camera.zoom = pixels per metre.
  camera.left = -w / 2; camera.right = w / 2;
  camera.top = h / 2; camera.bottom = -h / 2;
  // Centre the model in the free part of the screen (between the list and the
  // article). Uses the panel's live position, so it follows its slide animation.
  const { L, R } = freeArea();
  const shift = w / 2 - (L + R) / 2;
  // (Three.js divides the frustum width by zoom but not its centre, hence / zoom.)
  camera.left += shift / camera.zoom; camera.right += shift / camera.zoom;
  camera.updateProjectionMatrix();
  // The view bar and legend sit centred under the model.
  toolbar.style.left = document.getElementById('legend').style.left = sectionBar.style.left = `${(L + R) / 2}px`;
}
window.addEventListener('resize', resize);
resize();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  updateFrustum(); // keeps the model centred while the panel slides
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
  renderer.render(scene, camera);
  viewCube.render(rtl ? freeArea().L + 96 + 32 : freeArea().R); // top corner of the free area
  moveLabels();
});

// ---------- 15. Start ----------
await route();

// Search box: every part of every model, plus the group overviews.
// Hovering a result highlights that part, if it is in the model on screen.
initSearch([
  ...Object.entries(MODELS).flatMap(([id, m]) => Object.entries(m.layers).map(([key, l]) => ({
    hash: `${id}/${key}`, file: l.article, title: L(l), where: L(m),
  }))),
  ...TAX_IDS.flatMap(tax => Object.entries(TAX[tax].terms).filter(([, x]) => x.article).map(([term, x]) => ({
    hash: `${tax}/${term}`, file: x.article, title: L(x), where: L(TAX[tax]),
  }))),
], hash => {
  const key = hash?.startsWith(cur.id + '/') ? hash.slice(cur.id.length + 1) : null;
  hovered = cur.parts[key] ? key : null;
  paint();
});
