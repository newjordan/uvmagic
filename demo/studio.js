import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { robot } from './robot.js';

export function studio(canvas, uv) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(30, 1, .04, 120);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = .12;
  controls.minDistance = 1.24;
  controls.maxDistance = 26;
  controls.maxPolarAngle = Math.PI * .65;
  controls.zoomToCursor = true;
  const environment = new RoomEnvironment();
  const pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(environment, .04).texture;
  scene.environmentIntensity = .52;
  environment.dispose(); pmrem.dispose();
  const key = new T.DirectionalLight(0xfff7ed, 2.12);
  key.position.set(-4, 8, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  key.shadow.normalBias = .012;
  key.shadow.bias = -.0002;
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 6, bottom: -3, near: .1, far: 24 });
  key.shadow.camera.updateProjectionMatrix();
  const rim = new T.DirectionalLight(0xe5efff, 2.4);
  rim.position.set(3, 4, -3);
  scene.add(key, rim, new T.HemisphereLight(0xffffff, 0xd7d2ce, .54), robot(uv));
  floor(scene);

  // Paths change only the camera. UV selection never sees a shot name or index.
  function shot(index) {
    const [x, y, z, height, width, yaw, tilt] = [
      [0, 2.49, 0, 7.99, 4.9, .355, .116],
      [.04, 4.31, .50, 2.34, Math.min(3.12, camera.aspect * 3.46), .15, .08],
      [1.301, 1.495, .708, Math.min(1.29, 1.78 / camera.aspect), 1.07, T.MathUtils.clamp(.68 - .42 * camera.aspect, -.37, .1), .30],
    ][index];
    const distance = Math.max(height, width / camera.aspect) / (2 * Math.tan(camera.fov * Math.PI / 360));
    const target = new T.Vector3(x, y, z);
    const position = new T.Vector3().setFromSphericalCoords(distance, Math.PI/2 - tilt, yaw).add(target);
    return { position, target };
  }
  let move, active = 0, dirty = true;
  function travel(index, instant = false) {
    active = index;
    controls.update();
    move = { from: camera.position.clone(), origin: controls.target.clone(), ...shot(index), elapsed: 0 };
    if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) advance(2);
  }
  function advance(dt) {
    if (!move) return;
    move.elapsed += dt;
    const t = Math.min(1, move.elapsed / 1.18);
    const s = t * t * (3 - 2*t);
    camera.position.lerpVectors(move.from, move.position, s);
    controls.target.lerpVectors(move.origin, move.target, s);
    if (t === 1) move = null;
    dirty = true;
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (w * h === 0) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w/h;
    camera.updateProjectionMatrix();
    // Give small displays extra sampling headroom to resolve fine print.
    uv.feedback.targetDensity = Math.max(1, 1870 / (Math.min(h, w * 1.2) * renderer.getPixelRatio()));
    if (active !== null) travel(active, true);
    dirty = true;
  }
  resize();
  new ResizeObserver(resize).observe(canvas);
  function interrupt() { move = active = null; }
  controls.addEventListener('start', interrupt);
  controls.addEventListener('change', () => { dirty = true; });
  function zoom(scale) {
    interrupt();
    const delta = camera.position.clone().sub(controls.target);
    camera.position.copy(controls.target).addScaledVector(delta, scale);
    controls.update();
    dirty = true;
  }
  let lastSplit, lastLayout, unsettled, blending;
  function frame(dt) {
    advance(dt);
    controls.update();
    const sel = uv.selector;
    // Settle on one final observation after a short movement or camera cut.
    if (dirty) unsettled = true;
    if (dirty || unsettled || !uv.report || sel.candidate !== null || sel.from !== sel.to ||
        lastSplit !== uv.compare || lastLayout !== sel.to || uv.elapsed === Infinity) {
      const last = uv.report;
      const report = uv.update(renderer, scene, camera, dt);
      if (last !== report && sel.from === sel.to) unsettled = false;
      if (dirty || lastLayout !== sel.to || lastSplit !== uv.compare || blending || sel.from !== sel.to) {
        renderer.render(scene, camera);
      }
      blending = sel.from !== sel.to;
      dirty = false;
      lastSplit = uv.compare;
      lastLayout = sel.to;
      return report;
    }
    // Static camera: no GPU readbacks or renders until input resumes.
    return uv.report;
  }
  return { frame, travel, zoom, controls };
}

function floor(scene) {
  const grid = new T.GridHelper(42, 42, 0x818580, 0x9a9e9a);
  grid.material.transparent = true;
  grid.material.opacity = .19;
  grid.material.depthWrite = false;
  scene.add(grid);
  const shadow = document.createElement('canvas');
  shadow.width = shadow.height = 256;
  const ctx = shadow.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 127);
  grad.addColorStop(0, '#14151afe'); grad.addColorStop(.45, '#1e1c21aa'); grad.addColorStop(1, '#28272f00');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 256, 256);
  const map = new T.CanvasTexture(shadow);
  for (const [x, z, w, h, opacity] of [[0, 0, 5.8, 3.5, .2], [.7, -.48, 5, 2.4, .14],
    [-.5, .15, 1.58, 2.35, .64], [.5, .15, 1.58, 2.35, .64]]) {
    const mesh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map, opacity, transparent: true, depthWrite: false }));
    mesh.position.set(x, .004, z);
    mesh.rotation.x = -Math.PI/2;
    scene.add(mesh);
  }
}
