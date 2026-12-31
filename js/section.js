// =============================================================
//  section.js — the section cut tool
//  A plane cuts the model like a drawing section: everything on one side
//  is hidden, the cut surfaces are filled solid black (poché) and outlined in black.
//
//  How the black fill works (the "stencil" trick): for every surface,
//  its back faces add 1 and its front faces subtract 1 in a hidden
//  per-pixel counter. Where you look into a cut-open solid, the count is
//  not zero, and exactly there a black plane is drawn.
//  The outline is calculated: where each triangle crosses the plane.
// =============================================================
import * as THREE from 'three';
import { sizeOf } from './model-kit.js';

const FILL = 0x111111;     // cut surface colour: solid black, like poché on a drawing
const OUTLINE = 0x111111;  // cut edge colour

export function createSection(renderer, scene) {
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

  // The black fill: a big plane drawn only where the counter is not zero.
  let fill = true;   // false: the cut is only outlined, not filled
  const cap = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    color: FILL, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 0,
    stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.ReplaceStencilOp,
    stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  }));
  cap.renderOrder = 1.1;
  cap.onAfterRender = r => r.clearStencil();
  cap.visible = false;
  scene.add(cap);

  // The outline of the cut.
  const outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: OUTLINE }));
  outline.renderOrder = 3;
  outline.visible = false;
  scene.add(outline);

  let model = null;     // { root, parts, box }
  let on = false;
  let axis = 'y';       // 'y' = horizontal cut (plan), 'z' = front-back, 'x' = left-right
  let flipped = false;
  let t = 0.5;          // position of the cut along the axis, 0..1 across the model

  // Give every surface of a model its two invisible counting copies (once).
  function prepare(m) {
    m.root.traverse(o => {
      if (!o.isMesh || o.userData.stencil || o.userData.isStencil || o.userData.noCap) return;
      const b = new THREE.Mesh(o.geometry, backMat), f = new THREE.Mesh(o.geometry, frontMat);
      for (const s of [b, f]) { s.renderOrder = 1; s.userData.isStencil = true; s.raycast = () => {}; s.visible = false; o.add(s); }
      o.userData.stencil = [b, f];
      o.renderOrder = 2;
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
    // The black plane: big enough to cover the model, lying on the cut.
    const size = sizeOf(model.box) * 2;
    cap.scale.set(size, size, 1);
    cap.position.copy(p);
    cap.lookAt(p.clone().add(n));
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
    for (const { mesh, elements } of Object.values(model.parts)) {
      if (!mesh.visible || (mesh.userData.stencil && !mesh.userData.stencil[0].visible)) continue; // switched off or ghosted parts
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

  function showStencils(m, show) {
    m?.root.traverse(o => o.userData.stencil?.forEach(s => (s.visible = show)));
  }

  return {
    get on() { return on; },
    get axis() { return axis; },
    get fill() { return fill; },
    // Fill the cut surfaces (poché) or leave them open, showing only the cut outline.
    setFill(v) { fill = v; cap.visible = on && v; },
    // Called when another model is shown.
    setModel(m) {
      if (model) { setClipping(false); showStencils(model, false); }
      model = m;
      prepare(m);
      if (on) { setClipping(true); showStencils(m, true); placePlane(); }
    },
    setOn(v) {
      on = v;
      cap.visible = v && fill;
      outline.visible = v;
      setClipping(v);
      showStencils(model, v);
      if (v) placePlane();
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
      if (!on || !model) return;
      let changed = false;
      for (const [key, p] of Object.entries(model.parts)) {
        const show = isVisible(key);
        p.mesh.userData.stencil?.forEach(s => {
          if (s.visible !== show) { s.visible = show; changed = true; }
        });
      }
      if (changed) scheduleOutline();
    },
    // Is a point on the side of the model that is still shown?
    keeps(point) { return !on || plane.distanceToPoint(point) >= 0; },
  };
}
