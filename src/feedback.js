import { Color, DoubleSide, ShaderMaterial, Vector3, WebGLRenderTarget } from 'three';
import { feedbackFragment, feedbackVertex } from './shaders.js';
import { summarize } from './selector.js';

/** A low-resolution depth-tested pass. The color channels are data, not display colors. */
export class Feedback {
  constructor(layouts, size, targetDensity) {
    this.size = size;
    this.targetDensity = targetDensity;
    this.scales = new Vector3();
    this.dimensions = layouts.map(({ texture }) => Math.sqrt(texture.image.width * texture.image.height));
    this.target = new WebGLRenderTarget(1, 1);
    this.materials = new Map();
    this.regions = [];
  }

  material(id, side) {
    const key = `${id}:${side}`;
    if (!this.materials.has(key)) {
      const material = new ShaderMaterial({
        side,
        uniforms: { regionID: { value: id }, densityScale: { value: this.scales } },
        vertexShader: feedbackVertex(this.dimensions.length),
        fragmentShader: feedbackFragment,
      });
      // An unregistered opaque object can hide the subject without having UVs.
      material.defaultAttributeValues.uv2 = [0, 0];
      this.materials.set(key, material);
    }
    return this.materials.get(key);
  }

  read(renderer, scene, camera, objects, width, height) {
    const ratio = this.size / Math.max(width, height);
    const w = Math.max(1, Math.round(width * ratio));
    const h = Math.max(1, Math.round(height * ratio));
    this.target.setSize(w, h);
    if (this.pixels?.length !== w * h * 4) this.pixels = new Uint8Array(w * h * 4);
    const scale = Math.sqrt((w * h) / (width * height)) / this.targetDensity;
    this.dimensions.forEach((d, i) => this.scales.setComponent(i, d * scale));

    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel();
    const color = renderer.getClearColor(new Color());
    const alpha = renderer.getClearAlpha();
    const { background, overrideMaterial } = scene;
    const shadows = renderer.shadowMap.enabled;
    const swapped = [];
    try {
      scene.background = scene.overrideMaterial = null;
      renderer.shadowMap.enabled = false;
      scene.traverseVisible(object => {
        const original = object.material;
        if (!original || original.visible === false) return;
        swapped.push([object, original]);
        const id = objects.get(object)?.region ?? 0;
        if (!object.isMesh || original.transparent || !id && original.depthWrite === false) {
          object.visible = false;
        } else {
          object.material = this.material(id, original.side ?? DoubleSide);
        }
      });
      renderer.setRenderTarget(this.target);
      renderer.setClearColor(0, 0);
      if (!renderer.autoClear || !renderer.autoClearColor || !renderer.autoClearDepth) renderer.clear();
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(this.target, 0, 0, w, h, this.pixels);
    } finally {
      for (const [object, original] of swapped) {
        object.material = original;
        object.visible = true;
      }
      scene.background = background;
      scene.overrideMaterial = overrideMaterial;
      renderer.shadowMap.enabled = shadows;
      renderer.setClearColor(color, alpha);
      renderer.setRenderTarget(previous, face, mip);
    }
    return summarize(this.pixels, this.dimensions.length, this.regions);
  }

  dispose() {
    for (const material of this.materials.values()) material.dispose();
    this.target.dispose();
  }
}
