// =============================================================
//  ink.js — thick outlines around every object, like a hand-inked drawing
//
//  The thin black lines on the model (EdgesGeometry, see main.js) draw every
//  sharp edge. On top of that, each object gets a thick outline where it
//  meets the background or another object, and where one part of it passes
//  in front of another. Done on the screen, after the model is drawn:
//
//  1. The visible surfaces are drawn once more into a hidden picture, each
//     object in its own "colour" (its number, the inkId attribute) and with
//     its depth (distance from the camera).
//  2. A full-screen pass looks around every pixel of that picture: where a
//     neighbour within the line width is another object, or lies much
//     further away, the pixel is painted black.
//
//  const ink = createInk(renderer);
//  ink.draw(scene, camera, objects)   // after renderer.render(scene, camera)
//  ink.width = 4.5, ink.innerWidth = 2.2   // line widths in CSS pixels
//
//  Each merged layer numbers its objects with an inkId attribute per vertex;
//  inkIds(n) hands out n numbers no other layer uses.
// =============================================================
import * as THREE from 'three';

let nextId = 0;
export function inkIds(n) { const first = nextId; nextId += n; return first; }
// Give an object the number -(n + 1) instead of n to outline only its rim
// and ignore the bumps inside it (gravel, foliage: otherwise every stone
// would get a black ring).
export const outlineOnly = n => -(n + 1);

// Hatching instead of colour, like a drawing: thin black diagonal lines
// across a surface. setHatch(material, gap) with gap in CSS pixels between
// the lines; 0 = plain white. (Works on the built-in three.js materials.)
export function addHatch(material) {
  material.userData.hatch = { value: new THREE.Vector2(0, 1) }; // gap, line width (device pixels)
  material.onBeforeCompile = shader => {
    shader.uniforms.hatch = material.userData.hatch;
    shader.fragmentShader = 'uniform vec2 hatch;\n' + shader.fragmentShader.replace('#include <dithering_fragment>',
      `#include <dithering_fragment>
      if (hatch.x > 0.0 && mod(gl_FragCoord.x + gl_FragCoord.y, hatch.x) < hatch.y) gl_FragColor.rgb = vec3(0.067);`);
  };
  material.customProgramCacheKey = () => 'hatch';
  return material;
}
export function setHatch(material, gap, pixelRatio = 1) {
  material.userData.hatch.value.set(gap * pixelRatio * Math.SQRT2, Math.max(1, pixelRatio) * 1.1);
}
// The same hatch for a swatch on the page (legend, list).
export const hatchCss = gap => gap ? `repeating-linear-gradient(-45deg, #111 0 1px, #fff 1px ${gap}px)` : '#fff';

// width: the outline where the model meets the background; between two
// objects, and where one passes in front of another, it is innerWidth.
export function createInk(renderer, { width = 4.5, innerWidth = 2.2, color = 0x111111 } = {}) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType), // 24-bit depth everywhere (16-bit gave black spots)
  });

  // Pass 1: object numbers as colours (24 bits: up to 16 million objects).
  const idMaterial = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    clipping: true,
    vertexShader: /* glsl */`
      attribute float inkId;
      flat varying float vId;
      #include <common>
      #include <clipping_planes_pars_vertex>
      void main() {
        vId = inkId;
        #include <begin_vertex>
        #include <project_vertex>
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */`
      flat varying float vId;
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        float rimOnly = vId < 0.0 ? 1.0 : 0.0;
        float id = rimOnly > 0.5 ? -vId : floor(vId + 0.5) + 1.0;   // 0 is the background
        // alpha: 1 = normal object, 0.5 = outline its rim only
        gl_FragColor = vec4(mod(id, 256.0), mod(floor(id / 256.0), 256.0), floor(id / 65536.0), 255.0 - 127.0 * rimOnly) / 255.0;
      }`,
  });

  // Pass 2: find the outlines and paint them over the picture on screen.
  const RINGS = 3; // fewer rings = less work per pixel
  const inkMaterial = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: {
      tId: { value: target.texture }, tDepth: { value: target.depthTexture },
      texel: { value: new THREE.Vector2() }, radius: { value: 2 }, depthStep: { value: 0.001 }, inner: { value: 0.5 },
      ink: { value: new THREE.Color(color) },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tId, tDepth;
      uniform vec2 texel;
      uniform float radius, depthStep, inner;
      uniform vec3 ink;
      varying vec2 vUv;
      // An object's number; negative for "rim only" objects (see outlineOnly).
      float idAt(vec2 uv) {
        vec4 c = texture2D(tId, uv);
        float id = dot(floor(c.rgb * 255.0 + 0.5), vec3(1.0, 256.0, 65536.0));
        return c.a < 0.75 ? -id : id;
      }
      // Two pixels belong to different objects. A "rim only" object (gravel)
      // is outlined against the background, not against what shows between its stones.
      bool differ(float a, float b) {
        return a != b && (a == 0.0 || b == 0.0 || (a > 0.0 && b > 0.0));
      }
      float depthAt(vec2 uv) { return texture2D(tDepth, uv).r; }
      void main() {
        float id = idAt(vUv), d = depthAt(vUv);
        float a = 0.0;
        // Rings from the outside in: the closer the edge, the darker the pixel
        // (a soft rim instead of jagged steps).
        for (int ring = 0; ring < ${RINGS}; ring++) {
          float r = radius * (1.0 - float(ring) / ${RINGS}.0);
          float weight = 0.55 + 0.45 * float(ring) / ${RINGS - 1}.0;
          bool outer = r > radius * inner + 0.01; // the outer rings only count against the background
          for (int k = 0; k < 4; k++) {
            vec2 dir = k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(0.0, 1.0) : k == 2 ? vec2(0.7071, 0.7071) : vec2(0.7071, -0.7071);
            vec2 o = dir * r * texel;
            float ia = idAt(vUv + o), ib = idAt(vUv - o);
            bool edge;
            if (outer) edge = (ia == 0.0) != (id == 0.0) || (ib == 0.0) != (id == 0.0);
            else {
              // Two objects only get a line between them where one stands in
              // front of the other. Faces of two objects lying in one plane
              // (touching) would flicker between the two and make black spots.
              float da = depthAt(vUv + o), db = depthAt(vUv - o);
              edge = (differ(ia, id) && (ia == 0.0 || abs(da - d) > depthStep * 0.25))
                  || (differ(ib, id) && (ib == 0.0 || abs(db - d) > depthStep * 0.25));
              if (!edge && id > 0.0) edge = abs(da + db - 2.0 * d) > depthStep;
            }
            // Same object: a jump in depth (one part in front of another).
            // Comparing both sides with the middle ignores smooth slopes.
            if (edge) a = max(a, weight);
          }
        }
        if (a == 0.0) discard;
        gl_FragColor = vec4(ink, a);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), inkMaterial);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const size = new THREE.Vector2();
  const hiddenNow = [];

  const api = {
    width, innerWidth,
    color,            // can be changed, e.g. grey while the section cut is on
    enabled: true,
    // objects: the meshes to outline (everything else drawn is left alone).
    draw(scene, camera, objects) {
      if (!api.enabled || !objects.length) return;
      renderer.getDrawingBufferSize(size);
      if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
      const pr = renderer.getPixelRatio();

      // Only the chosen objects take part in pass 1.
      const keep = new Set(objects);
      scene.traverse(o => {
        if ((o.isMesh || o.isLine || o.isPoints || o.isSprite) && o.visible && !keep.has(o)) { o.visible = false; hiddenNow.push(o); }
      });
      const planes = [].concat(objects[0].material)[0]?.clippingPlanes ?? null;
      if ((idMaterial.clippingPlanes?.length ?? 0) !== (planes?.length ?? 0)) idMaterial.needsUpdate = true;
      idMaterial.clippingPlanes = planes;
      const bg = scene.background, override = scene.overrideMaterial, autoClear = renderer.autoClear;
      const clear = renderer.getClearColor(new THREE.Color()), clearAlpha = renderer.getClearAlpha();
      scene.background = null;
      scene.overrideMaterial = idMaterial;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = true;
      renderer.clear(true, true, true);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setClearColor(clear, clearAlpha);
      scene.background = bg;
      scene.overrideMaterial = override;
      hiddenNow.forEach(o => (o.visible = true));
      hiddenNow.length = 0;

      // Pass 2 on top of what is already on screen.
      const u = inkMaterial.uniforms;
      u.texel.value.set(1 / size.x, 1 / size.y);
      u.radius.value = api.width * pr / 2;
      u.inner.value = Math.min(1, api.innerWidth / api.width);
      // A depth jump counts when it is several pixels deep.
      const pxWorld = camera.isOrthographicCamera ? (camera.top - camera.bottom) / camera.zoom / size.y : 0.01;
      u.depthStep.value = Math.max(2e-5, (pxWorld * u.radius.value * u.inner.value * 6) / Math.max(1e-6, camera.far - camera.near));
      u.ink.value.setHex(api.color);
      renderer.autoClear = false;
      renderer.render(quadScene, quadCam);
      renderer.autoClear = autoClear;
    },
    dispose() { target.dispose(); idMaterial.dispose(); inkMaterial.dispose(); quad.geometry.dispose(); },
  };
  return api;
}
