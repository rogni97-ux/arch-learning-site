// =============================================================
//  explode.js — "Take apart": moves the layers of a model away from
//  each other, like an exploded drawing.
//
//  Which way and how far each layer travels is written in
//  content/explode.json. The points of the model are really moved (not only
//  drawn elsewhere), so clicking, labels, outlines and the section cut all
//  keep working on the model as it stands.
// =============================================================
import * as THREE from 'three';

// Find the rule of every object and remember where everything stood.
// rules: the list for this model in content/explode.json (or undefined).
// Returns true if anything in the model can move.
export function prepareExplode(model, rules) {
  if (!rules?.length) return (model.canExplode = false);
  const mid = new THREE.Vector3();
  for (const [key, p] of Object.entries(model.parts)) {
    const own = rules.filter(r => r.layer === key);
    for (const el of p.elements) {
      const y = el.box.getCenter(mid).y;
      const rule = own.find(r => (!r.object || [].concat(r.object).some(o => el.name.startsWith(o))) &&
        (r.above === undefined || y > r.above) && (r.below === undefined || y < r.below));
      el.move = rule ? new THREE.Vector3(...rule.move) : null;
      if (el.move) el.home = el.box.clone();
    }
    if (p.elements.some(el => el.move)) {
      p.home = [p.mesh, p.lines].map(o => o.geometry.attributes.position.array.slice());
    }
  }
  model.explode = 0;
  return (model.canExplode = Object.values(model.parts).some(p => p.home));
}

// Put the model at k: 0 = assembled, 1 = fully apart.
export function applyExplode(model, k) {
  if (!model.canExplode || model.explode === k) return;
  model.explode = k;
  model.box.makeEmpty();
  for (const p of Object.values(model.parts)) {
    if (p.home) {
      [p.mesh, p.lines].forEach((o, i) => {
        const attr = o.geometry.attributes.position, from = p.home[i], to = attr.array;
        for (const el of p.elements) {
          if (!el.move) continue;
          const x = el.move.x * k, y = el.move.y * k, z = el.move.z * k;
          const [a, b] = i ? [el.line, el.lineEnd] : [el.tri * 3, el.triEnd * 3];
          for (let n = a * 3; n < b * 3; n += 3) {
            to[n] = from[n] + x; to[n + 1] = from[n + 1] + y; to[n + 2] = from[n + 2] + z;
          }
        }
        attr.needsUpdate = true;
      });
      p.box.makeEmpty();
      for (const el of p.elements) {
        if (el.move) {
          el.box.min.copy(el.home.min).addScaledVector(el.move, k);
          el.box.max.copy(el.home.max).addScaledVector(el.move, k);
        }
        p.box.union(el.box);
      }
      // three.js skips what lies outside the view, judged by this ball.
      for (const o of [p.mesh, p.lines]) o.geometry.boundingSphere = p.box.getBoundingSphere(new THREE.Sphere());
    }
    model.box.union(p.box);
  }
}
