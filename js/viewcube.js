// =============================================================
//  viewcube.js — the small cube in the corner that shows which way the
//  camera looks, and turns the camera when clicked.
//  Click a face for a plan or an elevation, an edge for a 45° view,
//  a corner for an axonometric view from that corner.
//  It is drawn with the same renderer as the model, in a small square.
// =============================================================
import * as THREE from 'three';

const SIZE = 96;           // pixels
const MARGIN = 16;         // pixels from the corner of the free area

export function createViewCube(renderer, mainCamera, onPick) {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-0.95, 0.95, 0.95, -0.95, 0.1, 10);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xbbbbbb, 2.6));

  // Box face order in three.js: +x, -x, +y, -y, +z, -z
  const faceKeys = ['right', 'left', 'top', 'bottom', 'front', 'back'];
  const materials = faceKeys.map(() => new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), materials);
  scene.add(cube);
  cube.add(new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry),
    new THREE.LineBasicMaterial({ color: 0x111111 })));
  // A soft highlight that shows which face / edge / corner the mouse is over.
  const hoverMark = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.85, depthTest: false }));
  hoverMark.visible = false;
  scene.add(hoverMark);

  // Face labels are drawn on small canvases, so they can change language.
  function setLabels(labels) {
    faceKeys.forEach((k, i) => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#111111';
      g.font = '700 30px Heebo, Assistant, system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(labels[k] ?? k, 64, 64);
      materials[i].map?.dispose();
      materials[i].map = new THREE.CanvasTexture(c);
      materials[i].map.colorSpace = THREE.SRGBColorSpace;
      materials[i].needsUpdate = true;
    });
  }

  let rect = null;  // where the cube is drawn on screen: { x, y, size }
  const ray = new THREE.Raycaster();

  // Which direction does the screen point (x, y) on the cube stand for?
  // Near the middle of a face: that face. Near an edge: the two faces.
  // Near a corner: three faces. The camera never goes below the ground.
  function dirAt(x, y) {
    if (!rect || x < rect.x || x > rect.x + rect.size || y < rect.y || y > rect.y + rect.size) return null;
    const ndc = new THREE.Vector2((x - rect.x) / rect.size * 2 - 1, -((y - rect.y) / rect.size * 2 - 1));
    ray.setFromCamera(ndc, cam);
    const hit = ray.intersectObject(cube, false)[0];
    if (!hit) return null;
    const p = hit.point;
    const d = new THREE.Vector3(...['x', 'y', 'z'].map(a => (Math.abs(p[a]) > 0.3 ? Math.sign(p[a]) : 0)));
    if (d.y < 0) d.y = 0;
    return d.lengthSq() ? d : null;
  }

  return {
    setLabels,
    // Draw the cube in the top-right corner of the free area (right edge R).
    render(R) {
      rect = { x: R - SIZE - MARGIN, y: MARGIN, size: SIZE };
      const dir = mainCamera.position.clone().sub(mainCamera.userData.target ?? new THREE.Vector3()).normalize();
      cam.position.copy(dir).multiplyScalar(3);
      cam.quaternion.copy(mainCamera.quaternion);
      const h = renderer.domElement.clientHeight;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.setScissorTest(true);
      renderer.setScissor(rect.x, h - rect.y - SIZE, SIZE, SIZE);
      renderer.setViewport(rect.x, h - rect.y - SIZE, SIZE, SIZE);
      renderer.render(scene, cam);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, renderer.domElement.clientWidth, h);
      renderer.autoClear = true;
    },
    // Mouse over the cube: show where a click would turn the camera.
    hover(x, y) {
      const d = dirAt(x, y);
      hoverMark.visible = !!d;
      if (d) hoverMark.position.copy(d).multiplyScalar(0.5);
      return !!d;
    },
    // Click on the cube: turn the camera. Returns true if the click was used.
    click(x, y) {
      const d = dirAt(x, y);
      if (d) onPick(d.normalize());
      return !!d;
    },
  };
}
