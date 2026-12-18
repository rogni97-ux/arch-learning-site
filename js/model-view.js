// =============================================================
//  model-view.js — a 3D viewer for ANY model a lecturer uploads
//
//  Used by the lesson studio (studio.html) and the student lesson page
//  (lesson.html). Unlike js/main.js, it knows nothing about our own
//  models: it reads the layers straight from the file.
//
//  How layers are found: Rhino, Revit, SketchUp, Blender… export each
//  layer (or category / tag / collection) as a named group, with the
//  surfaces inside it. So every group that directly holds surfaces is a
//  layer. A group with only one group inside ("Windows > Geometry") is
//  treated as one layer, named after the outer group.
//
//  const view = createModelView(container, { onPick, onHover });
//  const layers = await view.load(arrayBuffer);  // [{ key, name, group, count }]
//  view.select(key)  view.setHidden(keys)  view.setMarked(keys)  view.frame(key)
// =============================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createInk, inkIds, outlineOnly } from './ink.js';

// Exporters often compress models: Draco or Meshopt for the geometry
// (SketchUp, Blender, gltf-transform, Sketchfab…) and KTX2 for textures.
// The decoders are stored with the site in js/vendor/addons/libs/, and are
// only downloaded when a model actually uses them (see decodersFor below).
const VENDOR = new URL('./vendor/addons/libs/', import.meta.url).href;
let draco = null, ktx2 = null, meshopt = null;

// Which glTF extensions does the file use? A .glb starts with a JSON
// chunk that lists them; a .gltf file is that JSON on its own.
function extensionsUsed(buffer) {
  try {
    const head = new DataView(buffer, 0, Math.min(buffer.byteLength, 20));
    let json;
    if (head.byteLength >= 20 && head.getUint32(0, true) === 0x46546c67) { // "glTF"
      json = new TextDecoder().decode(new Uint8Array(buffer, 20, head.getUint32(12, true)));
    } else json = new TextDecoder().decode(buffer);
    return JSON.parse(json).extensionsUsed ?? [];
  } catch { return []; } // not readable here: let the loader report the problem
}

// Set up only the decoders this model needs.
async function decodersFor(loader, buffer, renderer) {
  const used = extensionsUsed(buffer);
  if (used.includes('KHR_draco_mesh_compression')) {
    if (!draco) {
      const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');
      draco = new DRACOLoader().setDecoderPath(VENDOR + 'draco/gltf/');
    }
    loader.setDRACOLoader(draco);
  }
  if (used.some(e => e === 'EXT_meshopt_compression' || e === 'KHR_meshopt_compression')) {
    meshopt ??= (await import('three/addons/libs/meshopt_decoder.module.js')).MeshoptDecoder;
    loader.setMeshoptDecoder(meshopt);
  }
  if (used.includes('KHR_texture_basisu')) {
    if (!ktx2) {
      const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
      ktx2 = new KTX2Loader().setTranscoderPath(VENDOR + 'basis/').detectSupport(renderer);
    }
    loader.setKTX2Loader(ktx2);
  }
}

// Turn the loader's technical message into something a lecturer can act on.
// The text keys are in js/i18n-studio.js.
export function modelErrorKey(err) {
  const m = String(err?.message || err);
  if (/Unexpected token|JSON|Invalid typed array|magic|Unsupported asset/i.test(m)) return 'errNotGltf';
  if (/external|Failed to load buffer|Failed to fetch|\.bin/i.test(m)) return 'errExternalFiles';
  if (/extension|required|Loader instance|DRACOLoader|KTX2|Meshopt/i.test(m)) return 'errUnsupported';
  return 'errUnknown';
}

// Black and white, like an architectural drawing (same look as js/main.js).
const COLORS = {
  background: 0xffffff,
  model: 0xffffff,     // white surfaces
  glass: 0xffffff,
  edges: 0x111111,     // thin black lines on sharp edges
};
// Hatching (thin diagonal lines) instead of colour: gap between lines in pixels.
const SELECTED = 0x10069f; // deep blue, rgb(16, 6, 159): the selected layer
const HOVER = 0x9d98d9;    // light blue: the layer under the mouse
const GHOST = 0.1;        // how visible the rest stays when a layer is selected
const EDGE_ANGLE = 30;    // degrees: sharper edges get an outline
const DENSE_TRIANGLES = 20000; // objects with more triangles get no thin edge lines
const ISO_DIR = new THREE.Vector3(1, 0.8, 1).normalize();

// "Walls_1" (three.js makes duplicate names unique) -> "Walls"; "Stone_cladding" -> "Stone cladding"
export const prettyName = n => (n || '').replace(/_\d+$/, '').replace(/_/g, ' ').trim();

export function createModelView(container, { onPick = () => {}, onHover = () => {} } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.background);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e5, 1e5);
  // (No preserveDrawingBuffer: snapshot() draws a frame and reads it at once.)
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  container.appendChild(renderer.domElement);
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI)); // even light: plain white faces, like paper
  const ink = createInk(renderer, { innerWidth: 1 }); // thick outline around the model, 1 px between objects

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2;
  controls.zoomToCursor = true;

  let dirty = 2;
  const invalidate = () => (dirty = 2);
  controls.addEventListener('change', invalidate);

  let root = null;        // the loaded model
  let parts = {};         // key -> { mesh, lines, box }
  let selected = null, hovered = null;
  let hidden = new Set(), marked = new Set();
  let viewSize = 10;      // how much of the model fits on screen (world units)
  let anim = null;
  let modelSize = 0;      // diagonal of the loaded model

  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    renderer.setSize(w, h);
    const a = w / h;
    camera.left = -viewSize * a / 2; camera.right = viewSize * a / 2;
    camera.top = viewSize / 2; camera.bottom = -viewSize / 2;
    // Near and far planes just around the model, so the depth picture the
    // outlines are found in (js/ink.js) is sharp: no black spots.
    if (modelSize) {
      const d = camera.position.distanceTo(controls.target);
      camera.near = d - modelSize * 1.5; camera.far = d + modelSize * 1.5;
    }
    camera.updateProjectionMatrix();
    invalidate();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  // Move the camera so a box fills the view (iso direction, smooth unless instant).
  function frameBox(box, instant = false) {
    if (!box || box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length() || 1;
    const dir = instant ? ISO_DIR : camera.position.clone().sub(controls.target).normalize();
    const to = { target: center, pos: center.clone().add(dir.multiplyScalar(size * 2)), zoom: 1, size: size * 1.05 };
    if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      controls.target.copy(to.target); camera.position.copy(to.pos);
      camera.zoom = 1; viewSize = to.size; resize(); controls.update();
      return;
    }
    anim = { t0: performance.now(), from: { target: controls.target.clone(), pos: camera.position.clone(), size: viewSize / camera.zoom }, to };
  }

  function step(now) {
    if (anim) {
      const k = Math.min(1, (now - anim.t0) / 450), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      controls.target.lerpVectors(anim.from.target, anim.to.target, e);
      camera.position.lerpVectors(anim.from.pos, anim.to.pos, e);
      camera.zoom = 1; viewSize = anim.from.size + (anim.to.size - anim.from.size) * e;
      resize();
      if (k === 1) anim = null;
    }
    controls.update();
    if (dirty > 0) { draw(); dirty--; }
    frameId = requestAnimationFrame(step);
  }
  let frameId = requestAnimationFrame(step);
  function draw() {
    renderer.render(scene, camera);
    ink.draw(scene, camera, Object.values(parts).map(p => p.mesh).filter(m => m.visible && !m.material.transparent));
  }

  // ---------- Loading and finding the layers ----------
  async function load(buffer) {
    const loader = new GLTFLoader();
    await decodersFor(loader, buffer, renderer);
    const gltf = await loader.parseAsync(buffer, '');
    if (!gltf.scene) throw new Error('Unsupported asset: no scene');
    if (root) { scene.remove(root); disposeTree(root); }
    root = gltf.scene;
    root.updateMatrixWorld(true);
    // Models from CAD are often Z-up and in millimetres; three.js is Y-up.
    // glTF exporters already convert, so nothing to do here.

    // One object of the file can hold several surfaces (one per material):
    // three.js then wraps them in a group. That group is the object, not a layer.
    const assoc = gltf.parser.associations;
    const isObject = n => n.isMesh || assoc.get(n)?.meshes !== undefined;
    const layerNodeOf = mesh => {
      let n = mesh.parent;
      while (n && n !== root && isObject(n)) n = n.parent;     // surfaces inside an object
      if (!n || n === root) return null;
      while (n.parent && n.parent !== root && n.parent.children.length === 1 && n.parent.name) n = n.parent;
      return n;
    };
    const pathOf = n => { const p = []; for (; n && n !== root; n = n.parent) p.unshift(n.name || '·'); return p; };

    const surfaces = new Map(); // layer node (or null) -> [mesh]
    const drop = [];
    root.traverse(o => {
      if (o.isLine || o.isPoints) drop.push(o);
      if (!o.isMesh) return;
      const n = layerNodeOf(o);
      if (!surfaces.has(n)) surfaces.set(n, []);
      surfaces.get(n).push(o);
      drop.push(o);
    });
    const modelBox = new THREE.Box3().setFromObject(root);
    modelSize = modelBox.getSize(new THREE.Vector3()).length();
    drop.forEach(o => o.removeFromParent());

    // Paths, without the wrapper groups every layer shares ("01_MODEL/01_Building").
    const entries = [...surfaces].map(([node, list]) => ({ node, list, path: node ? pathOf(node) : ['Model'] }));
    let common = 0;
    if (entries.length > 1) {
      while (entries.every(e => e.path.length > common + 1 && e.path[common] === entries[0].path[common])) common++;
    } else if (entries.length === 1) common = entries[0].path.length - 1;

    parts = {};
    const layers = [];
    const used = new Set();
    for (const { list, path } of entries) {
      let key = path.join('/');
      while (used.has(key)) key += '+';
      used.add(key);
      const short = path.slice(common);
      const isGlass = list.filter(m => [m.material].flat().some(mt => mt?.transparent || /glass|glaz/i.test(mt?.name))).length > list.length / 2
        || /glass|glaz|window pane/i.test(short.at(-1));
      parts[key] = buildLayer(key, list, isGlass, assoc, modelBox.getSize(new THREE.Vector3()).length() * 0.015);
      layers.push({ key, name: prettyName(short.at(-1)), group: short.slice(0, -1).map(prettyName).join(' / '), count: list.length });
    }
    selected = hovered = null; hidden = new Set(); marked = new Set();
    paint();
    frameBox(modelBox, true);
    return layers;
  }

  // Each layer becomes ONE surface mesh and ONE outline (fast, even with
  // thousands of small surfaces from CAD).
  // tiny: objects smaller than this share one outline number per layer (gravel, screws…).
  function buildLayer(key, list, isGlass, assoc, tiny) {
    const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const pos = [], nrm = [], ids = [], edge = [];
    const v = new THREE.Vector3(), mat = new THREE.Matrix4(), nmat = new THREE.Matrix3();
    // Each object of the file (a polysurface, whose faces three.js keeps as
    // separate meshes in one group) gets its own thick outline.
    const objectOf = m => (m.parent && assoc.get(m.parent)?.meshes !== undefined ? m.parent : m);
    const objects = [...new Set(list.map(objectOf))];
    const firstId = inkIds(objects.length + 1);
    const objBox = new THREE.Box3(), size = new THREE.Vector3();
    for (const m of list) {
      const n = objects.indexOf(objectOf(m));
      // (Not setFromObject: the object is already out of the tree, and that would reset its position.)
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const small = objBox.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).getSize(size).length() < tiny;
      const dense = (m.geometry.index ?? m.geometry.attributes.position).count / 3 > DENSE_TRIANGLES;
      const id = dense ? outlineOnly(firstId + n) : small ? firstId + objects.length : firstId + n;
      mat.multiplyMatrices(toRoot, m.matrixWorld);
      nmat.getNormalMatrix(mat);
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
      if (!g.attributes.normal) { g = g === m.geometry ? g.clone() : g; g.computeVertexNormals(); }
      const P = g.attributes.position, N = g.attributes.normal;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(mat); pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(N, i).applyMatrix3(nmat).normalize(); nrm.push(v.x, v.y, v.z);
        ids.push(id);
      }
      // A very dense object (52,000 triangles of gravel) would turn solid black
      // with an edge line on every face: it only gets its thick outline (ink.js).
      if (P.count / 3 > DENSE_TRIANGLES) continue;
      const E = new THREE.EdgesGeometry(m.geometry, EDGE_ANGLE).attributes.position;
      for (let i = 0; i < E.count; i++) { v.fromBufferAttribute(E, i).applyMatrix4(mat); edge.push(v.x, v.y, v.z); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('inkId', new THREE.Float32BufferAttribute(ids, 1));
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3));
    const surf = (new THREE.MeshStandardMaterial({ color: isGlass ? COLORS.glass : COLORS.model,
      roughness: 1, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    const mesh = new THREE.Mesh(geo, surf);
    mesh.userData = { key, isGlass };
    const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: COLORS.edges }));
    lines.raycast = () => {};
    root.add(mesh, lines);
    if (!root.parent) scene.add(root);
    geo.computeBoundingBox();
    const box = geo.boundingBox.clone().applyMatrix4(root.matrixWorld);
    return { mesh, lines, box };
  }

  // ---------- Colours: selected, hovered, ghosted, hidden ----------
  function paint() {
    for (const [key, p] of Object.entries(parts)) {
      const isHidden = hidden.has(key);
      p.mesh.visible = p.lines.visible = !isHidden;
      const ghost = selected && key !== selected;
      const m = p.mesh.material;
      m.color.setHex(key === selected ? SELECTED : key === hovered ? HOVER : p.mesh.userData.isGlass ? COLORS.glass : COLORS.model);
      m.transparent = !!ghost; m.opacity = ghost ? GHOST : 1; m.depthWrite = !ghost;
      p.lines.material.transparent = !!ghost; p.lines.material.opacity = ghost ? GHOST : 1;
      p.lines.material.color.setHex(key === selected ? 0xffffff : COLORS.edges); // white inner lines on blue
    }
    invalidate();
  }

  // ---------- Mouse: hover and click ----------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickAt(ev) {
    if (!root) return null;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(Object.values(parts).map(p => p.mesh).filter(m => m.visible), false);
    // While a layer is selected the others are see-through: click through them.
    const solid = hits.find(h => !selected || h.object.userData.key === selected);
    return (solid ?? hits[0])?.object.userData.key ?? null;
  }
  let down = null;
  const el = renderer.domElement;
  el.addEventListener('pointerdown', e => (down = { x: e.clientX, y: e.clientY }));
  el.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    down = null;
    onPick(pickAt(e));
  });
  // Hover: at most one ray test per frame, however fast the mouse moves.
  let lastMove = null, hoverQueued = false;
  el.addEventListener('pointermove', e => {
    if (e.buttons || e.pointerType === 'touch') return;
    lastMove = e;
    if (hoverQueued) return;
    hoverQueued = true;
    requestAnimationFrame(() => {
      hoverQueued = false;
      if (!lastMove) return;
      const ev = lastMove, k = pickAt(ev);
      if (k !== hovered) { hovered = k; paint(); onHover(k, ev); }
      else if (k) onHover(k, ev);
    });
  });
  el.addEventListener('pointerleave', () => { lastMove = null; if (hovered) { hovered = null; paint(); onHover(null); } });

  // Free the GPU memory of a model (its merged surfaces, outlines and materials).
  function disposeTree(obj) {
    obj.traverse(o => {
      o.geometry?.dispose();
      [o.material].flat().forEach(m => m?.dispose());
    });
  }

  return {
    load,
    select(key) { selected = key && parts[key] ? key : null; paint(); },
    hover(key) { hovered = key; paint(); },
    setHidden(keys) { hidden = new Set(keys); paint(); },
    setMarked(keys) { marked = new Set(keys); paint(); },
    frame(key) {
      if (key && parts[key]) return frameBox(parts[key].box);
      const all = new THREE.Box3();
      for (const [k, p] of Object.entries(parts)) if (!hidden.has(k)) all.union(p.box);
      frameBox(all);
    },
    snapshot() { draw(); return renderer.domElement.toDataURL('image/jpeg', 0.8); },
    // Stop drawing and give the 3D context back (when leaving the page view).
    dispose() {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      if (root) disposeTree(root);
      root = null; parts = {};
      ink.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
