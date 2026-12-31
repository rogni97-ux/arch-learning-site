// =============================================================
//  section.js — the section cut tool
//  A plane cuts the model like a drawing section: everything on one side
//  is hidden, the cut surfaces are filled with the colour of their material
//  (content/materials.json) and outlined in black.
//
//  How the fill works (the "stencil" trick): for every surface,
//  its back faces add 1 and its front faces subtract 1 in a hidden
//  per-pixel counter. Where you look into a cut-open solid, the count is
//  not zero, and exactly there a coloured plane is drawn.
//  The outline is calculated: where each triangle crosses the plane.
// =============================================================
import * as THREE from 'three';
import { sizeOf } from './model-kit.js';

const FILL = 0x111111;     // cut surface of a part without a colour: solid black, like poché on a drawing
const OUTLINE = 0x111111;  // cut edge colour

// colorOf(key): the colour a part is filled with where it is cut.
export function createSection(renderer, scene, colorOf = () => null) {
  renderer.localClippingEnabled = true;
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  const planes = [plane];

  const stencilBase = {
    depthWrite: false, depthTest: false, colorWrite: false, stencilWrite: true,
    stencilFunc: THREE.AlwaysStencilFunc, clippingPlanes: planes,
  };
  const backMat = new THREE.MeshBasicMaterial({ ...stencilBase, side: THREE.BackSide,
    stencilFail: THREE.IncrementWrapStencilOp, stencilZFail: THREE.IncrementWrapStencilOp, stencilZPass: THREE.IncrementWrapStencilOp });
  const frontMat = new THREE.MeshBasicMaterial({ ...stencilBase, side: THREE.FrontSide,
    stencilFail: THREE.DecrementWrapStencilOp, stencilZFail: THREE.DecrementWrapStencilOp, stencilZPass: THREE.DecrementWrapStencilOp });

  // The fill: for every part a big plane in the part's own colour, drawn only
  // where that part's counter is not zero. The parts take turns: count, fill,
  // clear the counter, next part.
  let fill = true;   // false: the cut is only outlined, not filled
  const caps = [];   // one plane per part of the model (reused between models)
  const capShape = new THREE.PlaneGeometry(1, 1);
  function makeCap() {
    const cap = new THREE.Mesh(capShape, new THREE.MeshBasicMaterial({
      color: FILL, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 0,
      stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.ReplaceStencilOp,
      stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    }));
    cap.frustumCulled = false;
    cap.onAfterRender = r => r.clearStencil();
    cap.visible = false;
    scene.add(cap);
    return cap;
  }

  // The outline of the cut.
  const outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: OUTLINE }));
  outline.renderOrder = 3;
  outline.visible = false;
  scene.add(outline);

  const capAt = new THREE.Object3D(); // where the fill planes lie
  let model = null;     // { root, parts, box }
  let on = false;
  let axis = 'y';       // 'y' = horizontal cut (plan), 'z' = front-back, 'x' = left-right
  let flipped = false;
  let t = 0.5;          // position of the cut along the axis, 0..1 across the model

  // Give every surface of a model its two invisible counting copies (once),
  // and decide the order of filling: thin things (anchors, membranes) come
  // last, so they stay visible inside the thick ones (insulation, concrete).
  function prepare(m) {
    if (m.cutOrder) return;
    const v = new THREE.Vector3();
    const bulk = p => p.elements.reduce((sum, el) => { el.box.getSize(v); return sum + v.x * v.y * v.z; }, 0) / p.elements.length;
    m.cutOrder = Object.keys(m.parts).sort((a, b) => bulk(m.parts[b]) - bulk(m.parts[a]));
    m.cutOrder.forEach((key, i) => {
      const o = m.parts[key].mesh;
      o.renderOrder = 2;
      if (o.userData.noCap) return;
      o.userData.stencil = [backMat, frontMat].map(mat => {
        const s = new THREE.Mesh(o.geometry, mat);
        s.renderOrder = 1 + i / 1000;
        s.userData.isStencil = true; s.raycast = () => {}; s.visible = false;
        o.add(s);
        return s;
      });
    });
  }

  // Which parts are cut right now: shown, and reached by the plane. Only those
  // are counted and filled.
  let isShown = () => true;
  function showCaps() {
    caps.forEach(c => (c.visible = false));
    if (!model) return;
    const at = plane.coplanarPoint(new THREE.Vector3())[axis];
    model.cutOrder.forEach((key, i) => {
      const p = model.parts[key], s = p.mesh.userData.stencil;
      if (!s) return;
      const cut = on && fill && isShown(key) && p.box.min[axis] <= at && p.box.max[axis] >= at;
      s.forEach(x => (x.visible = cut));
      if (!cut) return;
      const cap = caps[i] ??= makeCap();
      cap.renderOrder = 1 + (i + 0.5) / 1000;
      cap.material.color.setHex(colorOf(key) ?? FILL);
      cap.position.copy(capAt.position); cap.quaternion.copy(capAt.quaternion); cap.scale.copy(capAt.scale);
      cap.visible = true;
    });
  }

  function setClipping(enable) {
    model?.root.traverse(o => {
      if (!o.material || o.userData.isStencil) return;
      for (const mat of [].concat(o.material)) {   // a layer has two materials (see main.js)
        mat.clippingPlanes = enable ? planes : null;
        mat.needsUpdate = true;
      }
    });
  }

  // Place the plane from axis / position / flip.
  function placePlane() {
    if (!model) return;
    const n = new THREE.Vector3(axis === 'x' ? -1 : 0, axis === 'y' ? -1 : 0, axis === 'z' ? -1 : 0);
    if (flipped) n.negate();
    const min = model.box.min[axis], max = model.box.max[axis];
    const p = model.box.getCenter(new THREE.Vector3());
    p[axis] = min + (max - min) * t;
    plane.setFromNormalAndCoplanarPoint(n, p);
    // The fill planes: big enough to cover the model, lying on the cut.
    const size = sizeOf(model.box) * 2;
    capAt.scale.set(size, size, 1);
    capAt.position.copy(p);
    capAt.lookAt(p.clone().add(n));
    showCaps();
    scheduleOutline();
  }

  // Outline: for every visible surface, where its triangles cross the plane.
  let outlineQueued = false;
  function scheduleOutline() {
    if (outlineQueued) return;
    outlineQueued = true;
    requestAnimationFrame(() => { outlineQueued = false; buildOutline(); });
  }
  function buildOutline() {
    if (!on || !model) return;
    const out = [];
    // The cut always runs along one axis, so a triangle crosses it when its
    // corners lie on both sides of one number.
    const at = plane.coplanarPoint(new THREE.Vector3())[axis], k = 'xyz'.indexOf(axis);
    // Lift the lines a hair towards the viewer so they draw on top of the fill.
    const lift = plane.normal[axis] * -sizeOf(model.box) * 0.0005;
    for (const [key, { mesh, elements }] of Object.entries(model.parts)) {
      if (!mesh.visible || !isShown(key)) continue; // switched off or ghosted parts
      const P = mesh.geometry.attributes.position.array;
      for (const el of elements) {
        if (el.box.min[axis] > at || el.box.max[axis] < at) continue; // the cut misses this object
        for (let i = el.tri * 9; i < el.triEnd * 9; i += 9) {
          const above = [P[i + k] > at, P[i + 3 + k] > at, P[i + 6 + k] > at];
          if (above[0] === above[1] && above[1] === above[2]) continue;
          for (let c = 0; c < 3; c++) {          // the two sides that cross the cut
            const d = (c + 1) % 3;
            if (above[c] === above[d]) continue;
            const p = i + c * 3, q = i + d * 3, f = (at - P[p + k]) / (P[q + k] - P[p + k]);
            for (let j = 0; j < 3; j++) out.push(j === k ? at + lift : P[p + j] + (P[q + j] - P[p + j]) * f);
          }
        }
      }
    }
    outline.geometry.dispose();
    outline.geometry = new THREE.BufferGeometry();
    outline.geometry.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  }

  return {
    get on() { return on; },
    get axis() { return axis; },
    get fill() { return fill; },
    // Fill the cut surfaces (poché) or leave them open, showing only the cut outline.
    setFill(v) { fill = v; showCaps(); },
    // Called when another model is shown.
    setModel(m) {
      if (model) { setClipping(false); for (const p of Object.values(model.parts)) p.mesh.userData.stencil?.forEach(s => (s.visible = false)); }
      model = m;
      prepare(m);
      isShown = () => true;
      if (on) { setClipping(true); placePlane(); } else showCaps();
    },
    setOn(v) {
      on = v;
      outline.visible = v;
      setClipping(v);
      if (v) placePlane(); else showCaps();
    },
    // New axis: keep the half that faces away from the viewer, so the cut faces them.
    setAxis(a, eye) {
      axis = a;
      if (eye && model) {
        const toEye = eye[a] - model.box.getCenter(new THREE.Vector3())[a];
        flipped = toEye < 0; // default normal points to -axis, i.e. the viewer is on +axis
      }
      placePlane();
    },
    setPosition(v) { t = v; placePlane(); },
    flip() { flipped = !flipped; placePlane(); },
    // The model changed shape (taken apart, a layer switched off): cut it again.
    refresh() { if (on) placePlane(); },
    // Ghosted parts should not be filled or outlined: call after repainting.
    // paint() calls this on every hover, so the outline (which walks every
    // triangle) is only rebuilt when the set of shown parts really changed.
    setVisibleParts(isVisible) {
      if (!model) return;
      const shown = new Set(Object.keys(model.parts).filter(isVisible));
      const changed = Object.keys(model.parts).some(k => isShown(k) !== shown.has(k));
      isShown = k => shown.has(k);
      showCaps(); // also picks up changed colours
      if (on && changed) scheduleOutline();
    },
    // Is a point on the side of the model that is still shown?
    keeps(point) { return !on || plane.distanceToPoint(point) >= 0; },
  };
}
