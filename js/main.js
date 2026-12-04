// =============================================================
//  main.js — the 3D viewer
//  Loads the building, colours it, and handles hover / click.
//  Read docs/HOW-IT-WORKS.md for a plain-language tour.
// =============================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { showArticle, hideArticle } from './articles.js';
import { initSearch } from './search.js';

// ---------- 1. Look & feel: change these to restyle the model ----------
const COLORS = {
  background: 0x15171a,  // page background
  model:      0x3a3e44,  // the dark "clay" colour of the building
  glass:      0x22303a,  // windows
  edges:      0x6b7078,  // outline lines drawn on the model
  hover:      0xff9a3c,  // light orange when the mouse is over a part
  selected:   0xff7a00,  // strong orange when a part is selected
  selectedDim: 0x6e3300, // dark orange: rest of the layer when one element is clicked
};
const GHOST_OPACITY = 0.06;  // how visible the other parts stay when one is isolated
const FOCUS_MARGIN = 2.5;    // how much surroundings to show when zoomed to a clicked element
const MIN_FOCUS_SIZE = 6;    // metres: never zoom closer than this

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

// ---------- 3. Load layer config + model ----------
const config = await fetch('content/layers.json').then(r => r.json());

const baseMaterial  = new THREE.MeshStandardMaterial({ color: COLORS.model, roughness: 0.85 });
const lineMaterial  = new THREE.LineBasicMaterial({ color: COLORS.edges });
const glassMaterial = new THREE.MeshStandardMaterial({ color: COLORS.glass, roughness: 0.2, metalness: 0.3 });

const ISO_DIR = new THREE.Vector3(1, 0.8, 1).normalize(); // camera direction from the target
let anim = null; // current camera animation
let focusBox = null; // box of the element just clicked, to zoom to
let focused = null;  // Set of the clicked element's objects (shown bright orange)
let hovered = null;   // layer key under the mouse
let selected = null;  // layer key currently isolated
const parts = {};           // "Envelope/Windows" -> { meshes: [], box }
let modelBox;               // bounding box of the whole building

const MODEL_URL = 'model/building.glb'; // swap this file to change the building
const loadingEl = document.getElementById('loading');
// If anything goes wrong while starting, say so on screen instead of hanging.
window.addEventListener('error', e => (loadingEl.textContent = 'Could not start: ' + e.message));
const gltf = await new GLTFLoader().loadAsync(MODEL_URL, p => {
  // Show download progress (in MB) while the model loads.
  loadingEl.textContent = `Loading model… ${(p.loaded / 1e6).toFixed(1)} MB` +
    (p.total ? ` of ${(p.total / 1e6).toFixed(1)} MB` : '');
}).catch(err => {
  loadingEl.textContent = 'Could not load the 3D model: ' + err.message;
  throw err;
});
const model = gltf.scene;
scene.add(model);

// Walk through every object in the model. For each mesh, look at the names
// of its parent groups to find its category and layer (e.g. Envelope/Windows).
model.traverse(obj => {
  // The model contains two kinds of objects: surfaces (Mesh) and edge
  // outlines (Line). Both belong to a layer, but only surfaces are clickable.
  if (!obj.isMesh && !obj.isLine) return;
  const key = findLayerKey(obj);
  obj.userData.key = key;
  if (obj.isLine) {
    obj.material = lineMaterial.clone();
  } else {
    obj.material = (key === 'Envelope/Windows' ? glassMaterial : baseMaterial).clone();
    // Push surfaces back a hair so the edge lines draw cleanly on top.
    obj.material.polygonOffset = true;
    obj.material.polygonOffsetFactor = 1;
    obj.material.polygonOffsetUnits = 1;
  }
  obj.userData.baseColor = obj.material.color.getHex();
  if (!key) return;
  const p = (parts[key] ??= { meshes: [], lines: [] });
  (obj.isLine ? p.lines : p.meshes).push(obj);
});

function findLayerKey(mesh) {
  // Collect ancestor names from the mesh up to the root, e.g.
  // [Geometry, Windows, Envelope, 01_Building, 01_MODEL]
  // Three.js renames duplicate names ("Walls" twice -> "Walls_1"),
  // so we also try the name without that "_1" ending.
  const names = [];
  for (let o = mesh.parent; o; o = o.parent) names.push((o.name || '').trim());
  // Find the category, then the group just below it is the layer.
  const i = names.findIndex(n => config.categories[n]);
  if (i < 1) return null;
  for (const layer of [names[i - 1], names[i - 1].replace(/_\d+$/, '')]) {
    const key = `${names[i]}/${layer}`;
    if (config.layers[key]) return key;
  }
  return null;
}

// Bounding boxes, used to frame the camera.
modelBox = new THREE.Box3().setFromObject(model);
for (const p of Object.values(parts)) {
  p.box = new THREE.Box3();
  p.meshes.forEach(m => p.box.expandByObject(m));
}

document.getElementById('loading').remove();
buildSidebar();
// Search box; hovering a result highlights that part in the model.
initSearch(config, key => { hovered = parts[key] ? key : null; paint(); });
resize();
frame(modelBox, false);

// ---------- 4. Camera framing (isometric start view) ----------

// margin: how much empty space to leave around the box (1.1 = tight fit,
// bigger = more surroundings visible).
function frame(box, animate = true, margin = 1.1) {
  const center = box.getCenter(new THREE.Vector3());
  // Never zoom in closer than MIN_FOCUS_SIZE metres, so tiny parts keep some context.
  const size = Math.max(box.getSize(new THREE.Vector3()).length(), MIN_FOCUS_SIZE);
  const panelOpen = document.body.classList.contains('panel-open');
  const zoom = Math.min(viewW(panelOpen), viewH()) / (size * margin);
  // Keep the current viewing direction when animating, ISO at start.
  const dir = animate ? camera.position.clone().sub(controls.target).normalize() : ISO_DIR;
  // The camera always stays well outside the building (distance based on the
  // whole model), so nothing gets cut off when zoomed in on a small part.
  const distance = modelBox.getSize(new THREE.Vector3()).length() * 2;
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

// ---------- 5. Hover & selection ----------
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
const tooltip = document.getElementById('tooltip');

renderer.domElement.addEventListener('pointermove', e => {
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
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  const hit = pickHit();
  const key = hit?.object.userData.key ?? null;
  if (!key) { if (selected) location.hash = ''; return; } // click on empty space = deselect
  // Zoom to the element that was clicked (e.g. one window), not the whole layer.
  const el = elementOf(hit.object);
  focusBox = new THREE.Box3().setFromObject(el);
  focused = new Set();
  el.traverse(o => focused.add(o));
  if (key === selected) { frame(focusBox, true, FOCUS_MARGIN); focusBox = null; paint(); } // same layer
  else location.hash = '#/' + key;  // the URL drives selection (see route())
});

// The clicked surface is often one face of a bigger element (a window is
// frame + glass + sill). Its parent group usually holds the whole element,
// so we frame that, unless the parent is the entire layer.
function elementOf(mesh) {
  const parent = mesh.parent;
  if (!parent || parent.name || parent === model) return mesh; // named groups are layers
  // Some groups hold a whole facade; if the group is nearly as big as the
  // layer, use just the clicked surface instead.
  const groupSize = new THREE.Box3().setFromObject(parent).getSize(new THREE.Vector3()).length();
  const layerSize = parts[mesh.userData.key].box.getSize(new THREE.Vector3()).length();
  return groupSize > layerSize * 0.4 ? mesh : parent;
}

function pickHit() {
  raycaster.setFromCamera(mouse, camera);
  // When a part is isolated, only that part can be hovered/clicked.
  const targets = selected ? parts[selected].meshes : Object.values(parts).flatMap(p => p.meshes);
  return raycaster.intersectObjects(targets, false)[0] ?? null;
}
function pick() { return pickHit()?.object.userData.key ?? null; }

// Re-colour every mesh based on the current hover/selection state.
function paint() {
  for (const [key, p] of Object.entries(parts)) {
    const isSel = key === selected;
    const isHover = key === hovered && !isSel;
    const ghost = selected && !isSel;
    for (const m of [...p.meshes, ...p.lines]) {
      const mat = m.material;
      // When one element was clicked, the rest of its layer turns dark orange.
      const selColor = focused && !focused.has(m) ? COLORS.selectedDim : COLORS.selected;
      if (m.isLine) {
        mat.color.setHex(isSel ? selColor : isHover ? COLORS.selected : m.userData.baseColor);
      } else {
        mat.color.setHex(isSel ? selColor : m.userData.baseColor);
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
}

function labelOf(key) { return config.layers[key]?.label ?? key; }

// ---------- 6. URL routing: #/Envelope/Windows selects windows ----------
// Using the URL means articles can link to each other and links can be shared.
async function route() {
  const key = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  if (parts[key]) {
    selected = key;
    document.body.classList.add('panel-open');
    await showArticle(config.layers[key].article, key, config);
    paint();
    // Clicked in 3D: zoom to that element. Chosen from the list: show the whole layer.
    if (focusBox) frame(focusBox, true, FOCUS_MARGIN);
    else { focused = null; frame(parts[key].box); }
    focusBox = null;
  } else if (config.categories[key]) {
    // Category overview article, whole building stays visible.
    selected = null;
    focused = null;
    document.body.classList.add('panel-open');
    await showArticle(config.categories[key].article, null, config);
    paint();
    frame(modelBox);
  } else {
    selected = null;
    focused = null;
    document.body.classList.remove('panel-open');
    hideArticle();
    paint();
    frame(modelBox);
  }
}
window.addEventListener('hashchange', route);
route();

document.getElementById('close').onclick = () => (location.hash = '');
document.getElementById('reset').onclick = () => (location.hash = '');
window.addEventListener('keydown', e => e.key === 'Escape' && (location.hash = ''));

// ---------- 7. Sidebar: list of categories and their layers ----------
function buildSidebar() {
  const nav = document.getElementById('layer-list');
  for (const [cat, c] of Object.entries(config.categories)) {
    const group = document.createElement('div');
    group.className = 'cat';
    group.innerHTML = `<a class="cat-title" href="#/${cat}">${c.label}</a>`;
    for (const key of Object.keys(config.layers).filter(k => k.startsWith(cat + '/'))) {
      if (!parts[key]) continue; // layer listed in config but not in model
      const b = document.createElement('button');
      b.textContent = labelOf(key);
      b.dataset.key = key;
      b.onclick = () => {
        if (selected === key) { focused = null; paint(); frame(parts[key].box); } // already open: show whole layer
        else location.hash = '#/' + key;
      };
      b.onmouseenter = () => { hovered = key; paint(); };
      b.onmouseleave = () => { hovered = null; paint(); };
      group.appendChild(b);
    }
    nav.appendChild(group);
  }
}

// ---------- 8. Resize + render loop ----------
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
