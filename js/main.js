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
const GHOST_OPACITY = 0.06;  // how visible the other parts stay when one is isolated
const FOCUS_MARGIN = 2.5;    // how much surroundings to show when zoomed to a clicked element
const MIN_FOCUS_SIZE = 6;    // metres: never zoom closer than this
const EDGE_ANGLE = 30;       // degrees: edges sharper than this get an outline

// ---------- 2. Scene, camera, renderer ----------
const container = document.getElementById('viewer');
const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.background);

// An orthographic camera gives the "isometric" look (no perspective).
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;      // smooth, slightly "heavy" orbit
controls.maxPolarAngle = Math.PI / 2 - 0.05; // don't go below the ground

// Soft lighting: one sky/ground light + one sun for shading.
scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(1, 2, 1.5);
scene.add(sun);

// ---------- 3. Settings: which models exist, and how parts are grouped ----------
// content/models.json   : every model, its layers, and each layer's systems/disciplines
// content/taxonomies.json : the lists of systems, disciplines… (the "Browse by" options)
const loadingEl = document.getElementById('loading');
// If anything goes wrong while starting, say so on screen instead of hanging.
window.addEventListener('error', e => (loadingEl.textContent = 'Could not start: ' + e.message));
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
try { browseBy = TAX[localStorage.getItem('browseBy')] ? localStorage.getItem('browseBy') : browseBy; } catch {}

// ---------- 4. Loading a model ----------
const loaded = {};    // models already downloaded, by ID (switching back is instant)
const gltfLoader = new GLTFLoader();

async function loadModel(id) {
  if (loaded[id]) return loaded[id];
  const cfg = MODELS[id];
  loadingEl.style.display = '';
  const gltf = await gltfLoader.loadAsync(cfg.file, p => {
    // Show download progress (in MB) while the model loads.
    loadingEl.textContent = `Loading ${cfg.label}… ${(p.loaded / 1e6).toFixed(1)} MB` +
      (p.total ? ` of ${(p.total / 1e6).toFixed(1)} MB` : '');
  }).catch(err => {
    loadingEl.textContent = 'Could not load the 3D model: ' + err.message;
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
    obj.material = (cfg.layers[key]?.material === 'glass' ? glassMaterial : baseMaterial).clone();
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
  selected = group = hovered = preview = focused = focusBox = null;
  buildSidebar();
  frame(m.box, false);
}

// ---------- 5. Groups: which parts belong to a system / discipline ----------
const termsOf = (key, tax) => cur.cfg.layers[key]?.[tax] ?? [];
const keysIn = (tax, term) => new Set(Object.keys(cur.parts).filter(k => termsOf(k, tax).includes(term)));
const termLabel = (tax, term) => TAX[tax]?.terms[term]?.label ?? term;
function labelOf(key) { return cur.cfg.layers[key]?.label ?? key; }
function boxOf(keys) {
  const b = new THREE.Box3();
  keys.forEach(k => b.union(cur.parts[k].box));
  return b.isEmpty() ? cur.box : b;
}

// ---------- 6. Camera framing (isometric start view) ----------

// margin: how much empty space to leave around the box (1.1 = tight fit,
// bigger = more surroundings visible).
function frame(box, animate = true, margin = 1.1) {
  const center = box.getCenter(new THREE.Vector3());
  // Never zoom in closer than MIN_FOCUS_SIZE metres, so tiny parts keep some context.
  // (Small detail models use their own size instead, so they fill the screen.)
  const minSize = Math.min(MIN_FOCUS_SIZE, cur.box.getSize(new THREE.Vector3()).length());
  const size = Math.max(box.getSize(new THREE.Vector3()).length(), minSize);
  const panelOpen = document.body.classList.contains('panel-open');
  const zoom = Math.min(viewW(panelOpen), viewH()) / (size * margin);
  // Keep the current viewing direction when animating, ISO at start.
  const dir = animate ? camera.position.clone().sub(controls.target).normalize() : ISO_DIR;
  // The camera always stays well outside the model (distance based on the
  // whole model), so nothing gets cut off when zoomed in on a small part.
  const distance = cur.box.getSize(new THREE.Vector3()).length() * 2;
  const to = { target: center, pos: center.clone().addScaledVector(dir, distance), zoom };
  if (!animate) return applyCam(to);
  anim = { from: { target: controls.target.clone(), pos: camera.position.clone(), zoom: camera.zoom }, to, t: 0 };
}

function applyCam({ target, pos, zoom }) {
  controls.target.copy(target);
  camera.position.copy(pos);
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
}

// Usable width for the model (the article panel covers part of the screen).
function viewW(panelOpen) {
  const panel = document.getElementById('panel');
  return window.innerWidth - (panelOpen && window.innerWidth > 800 ? panel.offsetWidth : 0);
}
function viewH() { return window.innerHeight; }

// ---------- 7. Hover & selection ----------
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
const tooltip = document.getElementById('tooltip');

renderer.domElement.addEventListener('pointermove', e => {
  if (!cur) return;
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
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
  return raycaster.intersectObjects(targets, false)[0] ?? null;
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
        mat.color.setHex(strong ? selColor : m.userData.baseColor);
        mat.emissive.setHex(isHover ? COLORS.hover : 0x000000);
        mat.emissiveIntensity = 0.35;
      }
      // Switching transparency needs a shader rebuild, so flag it only on change.
      if (mat.transparent !== !!ghost) mat.needsUpdate = true;
      mat.transparent = !!ghost;
      mat.opacity = ghost ? GHOST_OPACITY : 1;
      mat.depthWrite = !ghost;
    }
  }
  document.querySelectorAll('#layer-list button').forEach(b =>
    b.classList.toggle('active', b.dataset.key === selected));
  document.querySelectorAll('#layer-list .cat-title').forEach(a =>
    a.classList.toggle('active', !!group && a.dataset.tax === group.tax && a.dataset.term === group.term));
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

let routeId = 0;
async function route() {
  const me = ++routeId;
  const segs = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/').filter(Boolean);
  // Which model? The first part of the address, or keep the current one. A short
  // link to a part (#/Envelope/Windows) opens the model that has that part.
  let modelId = cur?.id ?? settings.default;
  if (MODELS[segs[0]]) modelId = segs.shift();
  else if (segs.length === 2 && !TAX[segs[0]] && !MODELS[modelId].layers[segs.join('/')]) {
    modelId = Object.keys(MODELS).find(id => MODELS[id].layers[segs.join('/')]) ?? modelId;
  }
  await setModel(modelId);
  if (me !== routeId) return; // another click arrived while the model was loading

  const key = segs.join('/');
  const g = TAX[segs[0]] && segs[1] ? findTerm(segs[1], [segs[0]]) : segs.length === 1 ? findTerm(segs[0]) : null;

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
      title: layer.label,
      crumb: `<a href="#/${cur.id}">${esc(cur.cfg.label)}</a> › ${esc(layer.label)}`,
      chips: chipsFor(key),
    });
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
      title: t.label,
      crumb: `<a href="#/${cur.id}">${esc(cur.cfg.label)}</a> › ${esc(TAX[g.tax].label)}`,
      fallback: `Parts of the model that belong to **${t.label}**.`,
      after: partList(group.keys),
    });
  } else {
    // ----- nothing selected: the whole model -----
    selected = group = focused = null;
    document.body.classList.remove('panel-open');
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
    return `<div class="chips"><span class="chips-label">${esc(TAX[tax].label)}</span>` +
      terms.map(t => `<a class="chip" href="${groupHash(tax, t)}">${esc(termLabel(tax, t))}</a>`).join('') + '</div>';
  }).join('');
  return rows;
}

// The list of parts shown at the bottom of a group overview.
function partList(keys) {
  if (!keys.size) return `<p class="muted">No parts of this model belong here yet.</p>`;
  return `<h2>In this model: ${esc(cur.cfg.label)}</h2><ul>` +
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
    Object.entries(MODELS).map(([id, m]) => ({ id, label: m.label, iconName: m.icon,
      note: [m.scale, m.placeholder && 'placeholder'].filter(Boolean).join(' · ') })),
    cur.id, id => (location.hash = '#/' + id));
  railButtons(document.getElementById('browse-by'),
    TAX_IDS.map(t => ({ id: t, label: TAX[t].label, iconName: TAX[t].icon })), browseBy, setBrowseBy);
  document.getElementById('side-title').textContent = cur.cfg.label;
  document.getElementById('side-sub').textContent = `Grouped by ${TAX[browseBy].label.toLowerCase()} · hover a group to isolate it`;

  // The list: one folding group per term that has parts in this model.
  // A part with two systems appears under both groups.
  const nav = document.getElementById('layer-list');
  nav.innerHTML = '';
  const keys = Object.keys(cur.cfg.layers).filter(k => cur.parts[k]);
  const groups = Object.entries(TAX[browseBy].terms)
    .map(([term, t]) => ({ term, label: t.label, keys: keys.filter(k => termsOf(k, browseBy).includes(term)) }))
    .filter(g => g.keys.length);
  const rest = keys.filter(k => !termsOf(k, browseBy).length);
  if (rest.length) groups.push({ term: '_rest', label: 'Not grouped yet', keys: rest });

  for (const g of groups) {
    const div = document.createElement('div');
    div.className = 'cat';
    div.dataset.term = g.term;
    div.classList.toggle('open', openGroups.has(groupId(g.term)));
    const head = document.createElement('div');
    head.className = 'cat-head';
    // The arrow folds the group open/closed; the name opens the group overview.
    head.innerHTML = `<button type="button" class="cat-toggle" aria-label="Show or hide ${esc(g.label)}">${icon('chevron')}</button>` +
      (g.term === '_rest' ? `<span class="cat-title">${esc(g.label)}</span>`
        : `<a class="cat-title" href="${groupHash(browseBy, g.term)}" data-tax="${browseBy}" data-term="${g.term}">${esc(g.label)}</a>`) +
      `<span class="count">${g.keys.length}</span>`;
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
const toggleList = document.getElementById('toggle-list');
toggleList.innerHTML = `${icon('list')}<span class="lbl">Parts list</span>`;
toggleList.title = 'Show or hide the parts list';
toggleList.onclick = () => document.body.classList.toggle('list-hidden');
const resetBtn = document.getElementById('reset');
resetBtn.innerHTML = `${icon('home')}<span class="lbl">Reset view</span>`;
resetBtn.title = 'Reset view';

// ---------- 10. Resize + render loop ----------
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  updateFrustum();
}
function updateFrustum() {
  const w = innerWidth, h = innerHeight;
  // Ortho frustum in pixels, so camera.zoom = pixels per metre.
  camera.left = -w / 2; camera.right = w / 2;
  camera.top = h / 2; camera.bottom = -h / 2;
  // Shift the view left when the panel is open so the model stays centred
  // in the visible area.
  // Uses the panel's live position, so the shift follows its slide animation.
  const panelLeft = document.getElementById('panel').getBoundingClientRect().left;
  const visibleW = innerWidth > 800 ? Math.min(w, panelLeft) : w;
  const shift = (w - visibleW) / 2;
  // (Three.js divides the frustum width by zoom but not its centre, hence / zoom.)
  camera.left += shift / camera.zoom; camera.right += shift / camera.zoom;
  camera.updateProjectionMatrix();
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
      pos: anim.from.pos.clone().lerp(anim.to.pos, k),
      zoom: THREE.MathUtils.lerp(anim.from.zoom, anim.to.zoom, k),
    });
    if (anim.t >= 1) anim = null;
  }
  controls.update();
  renderer.render(scene, camera);
});

// ---------- 11. Start ----------
await route();

// Search box: every part of every model, plus the group overviews.
// Hovering a result highlights that part, if it is in the model on screen.
initSearch([
  ...Object.entries(MODELS).flatMap(([id, m]) => Object.entries(m.layers).map(([key, l]) => ({
    hash: `${id}/${key}`, file: l.article, title: l.label, where: m.label,
  }))),
  ...TAX_IDS.flatMap(tax => Object.entries(TAX[tax].terms).filter(([, t]) => t.article).map(([term, t]) => ({
    hash: `${tax}/${term}`, file: t.article, title: t.label, where: TAX[tax].label,
  }))),
], hash => {
  const key = hash?.startsWith(cur.id + '/') ? hash.slice(cur.id.length + 1) : null;
  hovered = cur.parts[key] ? key : null;
  paint();
});
