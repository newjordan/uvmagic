import * as T from 'three';
import { AdaptiveUV } from '../src/three.js';

// A 64x64 quad fills the view. Body UVs span 16 texels, close UVs span 64.
// Two differently colored charts make wrong UV / texture pairings observable.
export function probe() {
  const renderer = new T.WebGLRenderer();
  renderer.setSize(64,64);
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1,1,1,-1,.1,10);
  camera.position.z = 3;
  const layouts = [0,1].map(id => {
    const data = new Uint8Array(128 * 128 * 4);
    for (let i=0; i<data.length; i+=4) {
      const u = i/4 % 128;
      const rgb = id ? (u >= 64 ? [0,0,255] : [0,255,0]) : (u < 16 ? [255,0,0] : [0,255,0]);
      data.set([...rgb,255],i);
    }
    const texture = new T.DataTexture(data,128,128);
    texture.needsUpdate = true;
    return {texture};
  });
  const uv = new AdaptiveUV({ layouts, probeSize: 32, dwell: 0, fade: 1, releaseUnused: true });
  const geom = new T.PlaneGeometry(2,2);
  const coord = geom.attributes.uv;
  const alt = coord.clone();
  for (let i=0; i<coord.count; i++) {
    alt.setXY(i, .5+.5*coord.getX(i), .5*coord.getY(i));
    coord.setXY(i, coord.getX(i)/8, coord.getY(i)/8);
  }
  geom.setAttribute('uv1', alt);
  const quad = new T.Mesh(geom, new T.MeshBasicMaterial());
  const block = new T.Mesh(new T.PlaneGeometry(2,2), new T.MeshBasicMaterial());
  block.position.z = 1;
  block.visible = false;
  scene.add(quad,block);
  uv.add(quad);
  function draw(dt,x=32) {
    uv.update(renderer, scene, camera,dt);
    renderer.render(scene, camera);
    const gl = renderer.getContext(), p = new Uint8Array(4);
    gl.readPixels(x,32,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);
    return [...p.slice(0,3)];
  }
  const start = draw(0);
  const { scores, samples } = uv.report;
  const middle = draw(.5);
  const end = draw(.5);
  const resident = renderer.info.memory.textures;
  uv.compare = .5;
  const left = draw(.2, 12), right = draw(.2, 51);
  block.visible = true;
  draw(.2);
  const occluded = uv.report.samples;
  uv.dispose(); renderer.dispose();
  return {start,middle,end,scores,samples,occluded,left,right,resident};
}
