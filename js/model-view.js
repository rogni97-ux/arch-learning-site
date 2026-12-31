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
import { createInk } from './ink.js';
import { COLORS, ISO_DIR, sizeOf, readModel, mergeLayer, surfaceMaterial, lineMaterial, pickElement, oncePerFrame } from './model-kit.js';
import { reduceMotion } from './ui.js';

// Turn the loader's technical message into something a lecturer can act on.
// The text keys are in js/i18n-studio.js.
export function modelErrorKey(err) {
  const m = String(err?.message || err);
  if (/Unexpected token|JSON|Invalid typed array|magic|Unsupported asset/i.test(m)) return 'errNotGltf';
  if (/external|Failed to load buffer|Failed to fetch|\.bin/i.test(m)) return 'errExternalFiles';
  if (/extension|required|Loader instance|DRACOLoader|KTX2|Meshopt/i.test(m)) return 'errUnsupported';
  return 'errUnknown';
}

const GHOST = 0.1; // how visible the rest stays when a layer is selected

// "Walls_1" (three.js makes duplicate names unique) -> "Walls"; "Stone_cladding" -> "Stone cladding"
export const prettyName = n => (n || '').replace(/_\d+$/, '').replace(/_/g, ' ').trim();

export function createModelView(container, { onPick = () => {}, onHover = () => {} } = {}) {
  const scene = new THREE.Scene();
  scene.background = COLORS.background;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e5, 1e5);
  // (No preserveDrawingBuffer: snapshot() draws a frame and reads it at once.)
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  container.appendChild(renderer.domElement);
  const ink = createInk(renderer); // thick outline around the model, 1 px between objects

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2;
  controls.zoomToCursor = true;

  let dirty = 2;
  const invalidate = () => (dirty = 2);
  controls.addEventListener('change', invalidate);
  controls.addEventListener('start', () => (anim = null)); // the visitor takes over from a camera move

  let root = null;        // the loaded model
  let parts = {};         // key -> { mesh, lines, elements, box }
  let selected = null, hovered = null;
  let hidden = new Set(), marked = new Set();
  let viewSize = 10;      // how much of the model fits on screen (world units)
  let anim = null;
  let disposed = false;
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
    const size = sizeOf(box) || 1;
    const dir = instant ? ISO_DIR : camera.position.clone().sub(controls.target).normalize();
    const to = { target: center, pos: center.clone().add(dir.multiplyScalar(size * 2)), zoom: 1, size: size * 1.05 };
    if (instant || reduceMotion()) {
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
    const gltf = await readModel(buffer, renderer);
    if (disposed) return [];
    if (root) { scene.remove(root); disposeTree(root); }
    root = gltf.scene;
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
    modelSize = sizeOf(modelBox);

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
      parts[key] = buildLayer(list, assoc);
      layers.push({ key, name: prettyName(short.at(-1)), group: short.slice(0, -1).map(prettyName).join(' / '), count: list.length });
    }
    // Only now: buildLayer() needs to know which object each surface belongs to.
    drop.forEach(o => o.removeFromParent());
    scene.add(root);
    selected = hovered = null; hidden = new Set(); marked = new Set();
    paint();
    frameBox(modelBox, true);
    return layers;
  }

  // Each layer becomes one surface and one set of lines (js/model-kit.js).
  // Each object of the file (a polysurface, whose faces three.js keeps as
  // separate meshes in one group) gets its own thick outline.
  function buildLayer(list, assoc) {
    const objects = new Map();
    for (const m of list) {
      const obj = m.parent && assoc.get(m.parent)?.meshes !== undefined ? m.parent : m;
      if (!objects.has(obj)) objects.set(obj, []);
      objects.get(obj).push(m);
    }
    const { surface, lines, elements } = mergeLayer([...objects.values()], modelSize);
    const part = {
      mesh: new THREE.Mesh(surface, surfaceMaterial({ side: THREE.DoubleSide })),
      lines: new THREE.LineSegments(lines, lineMaterial()),
      elements,
      box: elements.reduce((b, e) => b.union(e.box), new THREE.Box3()),
    };
    root.add(part.mesh, part.lines);
    return part;
  }

  // ---------- Colours: selected, hovered, ghosted, hidden ----------
  function paint() {
    for (const [key, p] of Object.entries(parts)) {
      const isHidden = hidden.has(key);
      p.mesh.visible = p.lines.visible = !isHidden;
      const ghost = selected && key !== selected;
      const m = p.mesh.material;
      m.color.setHex(key === selected ? COLORS.selected : key === hovered ? COLORS.hover : marked.has(key) ? COLORS.marked : COLORS.model);
      if (m.transparent !== !!ghost) m.needsUpdate = p.lines.material.needsUpdate = true;
      m.transparent = !!ghost; m.opacity = ghost ? GHOST : 1; m.depthWrite = !ghost;
      p.lines.material.transparent = !!ghost; p.lines.material.opacity = ghost ? GHOST : 1;
      p.lines.material.color.setHex(key === selected ? COLORS.onSelected : COLORS.edges); // white inner lines on blue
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
    const shown = Object.entries(parts).filter(([, p]) => p.mesh.visible);
    const pick = list => pickElement(ray.ray, list, { bothSides: true })?.key ?? null;
    // While a layer is selected the others are see-through: click through them.
    return (selected && pick(shown.filter(([k]) => k === selected))) || pick(shown);
  }
  let down = null;
  const el = renderer.domElement;
  el.addEventListener('pointerdown', e => (down = { x: e.clientX, y: e.clientY }));
  el.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    down = null;
    onPick(pickAt(e));
  });
  // Hover, while no button is pressed (then the model is being turned).
  const hoverAt = oncePerFrame(e => {
    const k = pickAt(e);
    if (k !== hovered) { hovered = k; paint(); }
    el.style.cursor = k ? 'pointer' : '';
    onHover(k, e);
  });
  el.addEventListener('pointermove', e => { if (!e.buttons && e.pointerType !== 'touch') hoverAt(e); });
  el.addEventListener('pointerleave', () => { hoverAt.cancel(); if (hovered) { hovered = null; paint(); } onHover(null); });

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
    // A small picture of what is on screen now, for the lesson card.
    snapshot(width = 360) {
      const src = renderer.domElement, c = document.createElement('canvas');
      Object.assign(c, { width, height: Math.round(width * src.height / src.width) });
      draw(); // the 3D canvas only holds its picture until the next frame
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.7);
    },
    // Stop drawing and give the 3D context back (when leaving the page view).
    dispose() {
      disposed = true;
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
