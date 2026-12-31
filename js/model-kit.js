// =============================================================
//  model-kit.js — what the two 3D viewers have in common
//  (js/main.js for our own models, js/model-view.js for uploaded ones):
//  the colours, reading a .glb file, merging a layer into one fast mesh,
//  and finding what is under the mouse.
// =============================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { inkIds, outlineOnly } from './ink.js';

// ---------- Look: a black and white architectural drawing on grey ----------
// The grey behind the model is --view-bg at the top of css/base.css, so the
// page and the 3D view always match.
const cssColour = name => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#d4d4d4');
export const COLORS = {
  background: cssColour('--view-bg'),
  model:      0xffffff,  // surfaces, windows too
  edges:      0x111111,  // thin lines on every sharp edge
  selected:   0x2438e0,  // blue, the same as --select in css/base.css: what is selected
  hover:      0xb0b7f4,  // light blue: the part under the mouse
  marked:     0xe0e3fc,  // very light blue: parts with something to read (student lesson)
  faded:      0x858585,  // lines while the section cut is on, so the cut stands out
  onSelected: 0xffffff,  // inner lines of a selected (blue) object
};
export const ISO_DIR = new THREE.Vector3(1, 0.8, 1).normalize(); // the isometric view: from the target to the camera
const EDGE_ANGLE = 30;         // degrees: edges sharper than this get a line
const DENSE_TRIANGLES = 20000; // objects with more triangles get no thin edge lines
const TINY = 0.015;            // objects smaller than this share of the model share one outline

export const sizeOf = box => box.getSize(new THREE.Vector3()).length();

// ---------- Reading a file ----------
// Exporters often compress models: Draco or Meshopt for the geometry
// (Rhino, SketchUp, Blender, gltf-transform…) and KTX2 for textures. The
// decoders are stored with the site in js/vendor/addons/libs/, and are only
// downloaded when a model actually uses them.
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

export async function readModel(buffer, renderer) {
  const loader = new GLTFLoader();
  const used = extensionsUsed(buffer);
  if (used.includes('KHR_draco_mesh_compression')) {
    draco ??= new (await import('three/addons/loaders/DRACOLoader.js')).DRACOLoader().setDecoderPath(VENDOR + 'draco/gltf/');
    loader.setDRACOLoader(draco);
  }
  if (used.some(e => e === 'EXT_meshopt_compression' || e === 'KHR_meshopt_compression')) {
    meshopt ??= (await import('three/addons/libs/meshopt_decoder.module.js')).MeshoptDecoder;
    loader.setMeshoptDecoder(meshopt);
  }
  if (used.includes('KHR_texture_basisu')) {
    ktx2 ??= new (await import('three/addons/loaders/KTX2Loader.js')).KTX2Loader()
      .setTranscoderPath(VENDOR + 'basis/').detectSupport(renderer);
    loader.setKTX2Loader(ktx2);
  }
  const gltf = await loader.parseAsync(buffer, '');
  if (!gltf.scene) throw new Error('Unsupported asset: no scene');
  gltf.scene.updateMatrixWorld(true);
  return gltf;
}

// ---------- One layer = one mesh ----------
// SPEED: a model exported from Rhino can hold thousands of small surfaces.
// Drawn one by one (plus an outline each) that is thousands of draw calls
// per frame, which is what makes a phone lag; the triangle count itself is
// small. So each layer is merged into ONE surface and ONE set of lines.
//
// objects   : the layer's objects, each a list of three.js meshes
//             (a window = frame + glass + sill)
// modelSize : diagonal of the whole model
// Returns { surface, lines, elements }. elements says which triangles and
// lines belong to which object, and its box, so one object can still be
// clicked and coloured: { tri, triEnd, line, lineEnd, box, id }.
export function mergeLayer(objects, modelSize) {
  const corners = m => (m.geometry.index ?? m.geometry.attributes.position).count;
  const total = objects.flat().reduce((n, m) => n + corners(m), 0);
  const pos = new Float32Array(total * 3), ids = new Float32Array(total);
  const edges = [], elements = [];
  const v = new THREE.Vector3();
  let n = 0, lineCount = 0; // corners and line ends written so far
  // Every object gets its own thick outline (js/ink.js). Tiny ones (gravel,
  // screws…) share one number per layer, or they would drown in ink.
  const firstId = inkIds(objects.length + 1), sharedId = firstId + objects.length;

  objects.forEach((meshes, i) => {
    const el = { tri: n / 3, line: lineCount, box: new THREE.Box3() };
    const start = n;
    for (const m of meshes) {
      const P = m.geometry.attributes.position, index = m.geometry.index, count = corners(m);
      // A mirrored block turns its triangles inside out: turn them back.
      const mirrored = m.matrixWorld.determinant() < 0;
      for (let c = 0; c < count; c++, n++) {
        const k = mirrored ? c + [0, 1, -1][c % 3] : c;
        v.fromBufferAttribute(P, index ? index.getX(k) : k).applyMatrix4(m.matrixWorld);
        v.toArray(pos, n * 3);
        el.box.expandByPoint(v);
      }
      // A very dense object (52,000 triangles of gravel) would turn solid black
      // with an edge line on every face: it only gets its thick outline.
      if (count / 3 > DENSE_TRIANGLES) continue;
      const E = new THREE.EdgesGeometry(m.geometry, EDGE_ANGLE).attributes.position.applyMatrix4(m.matrixWorld);
      edges.push(E.array);
      lineCount += E.count;
    }
    el.triEnd = n / 3;
    el.lineEnd = lineCount;
    const id = sizeOf(el.box) < modelSize * TINY ? sharedId : firstId + i;
    el.id = id; // several tiny objects of a layer can share one
    ids.fill(el.triEnd - el.tri > DENSE_TRIANGLES ? outlineOnly(id) : id, start, n);
    elements.push(el);
  });

  const line = new Float32Array(lineCount * 3);
  let at = 0;
  for (const e of edges) { line.set(e, at); at += e.length; }
  const surface = new THREE.BufferGeometry();
  surface.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  surface.setAttribute('inkId', new THREE.BufferAttribute(ids, 1));
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.BufferAttribute(line, 3));
  return { surface, lines, elements };
}

// Every surface shows its plain colour, evenly lit, like paper: the lines
// give the form. Pushed back a hair so the lines draw cleanly on top.
export const surfaceMaterial = (options = {}) => new THREE.MeshBasicMaterial({
  color: COLORS.model, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...options });
export const lineMaterial = () => new THREE.LineBasicMaterial({ color: COLORS.edges });

// ---------- What is under the mouse? ----------
// The nearest object hit by the ray, or null: { key, element, point, distance }.
// parts: [[key, { mesh, elements }], …]; accept(point) can refuse a hit
// (e.g. the side a section cut has hidden). Only objects whose box the ray
// meets are looked at closely, so this stays fast in big models.
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
const HIT = new THREE.Vector3(), BOX_HIT = new THREE.Vector3();
export function pickElement(ray, parts, { accept = () => true, bothSides = false } = {}) {
  let best = null;
  for (const [key, { mesh, elements }] of parts) {
    const P = mesh.geometry.attributes.position;
    for (const element of elements) {
      if (!ray.intersectBox(element.box, BOX_HIT)) continue;
      const inside = element.box.containsPoint(ray.origin);
      if (best && !inside && BOX_HIT.distanceTo(ray.origin) > best.distance) continue;
      for (let i = element.tri * 3; i < element.triEnd * 3; i += 3) {
        A.fromBufferAttribute(P, i); B.fromBufferAttribute(P, i + 1); C.fromBufferAttribute(P, i + 2);
        if (!ray.intersectTriangle(A, B, C, !bothSides, HIT)) continue;
        const distance = HIT.distanceTo(ray.origin);
        if ((best && distance >= best.distance) || !accept(HIT)) continue;
        best = { key, element, point: HIT.clone(), distance };
      }
    }
  }
  return best;
}

// Run fn(event) at most once per frame, with the latest event: a mouse can
// send several moves per frame.
export function oncePerFrame(fn) {
  let last = null;
  const run = e => {
    if (!last) requestAnimationFrame(() => { const ev = last; last = null; if (ev) fn(ev); });
    last = e;
  };
  run.cancel = () => { last = null; };
  return run;
}
