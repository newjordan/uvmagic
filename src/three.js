import { Vector2 } from 'three';
import { LayoutSelector } from './selector.js';
import { Feedback } from './feedback.js';
import { patchColor } from './shaders.js';

export { LayoutSelector, summarize } from './selector.js';

/** One controller per set of meshes that share a single atlas choice. */
export class AdaptiveUV {
  constructor({ layouts, probeSize = 160, sampleHz = 8, targetDensity = 1,
    releaseUnused = false, ...selection }) {
    if (!Array.isArray(layouts) || ![2, 3].includes(layouts.length)) {
      throw new RangeError('Provide two or three layouts, starting with the general-purpose atlas');
    }
    for (const { texture } of layouts) {
      if (!texture?.isTexture || !texture.image?.width || !texture.image?.height) {
        throw new TypeError('Each layout needs a loaded Three.js texture');
      }
    }
    if (!Number.isInteger(probeSize) || probeSize < 1 || probeSize > 2048 ||
        !Number.isFinite(sampleHz) || sampleHz <= 0 || !Number.isFinite(targetDensity) || targetDensity <= 0) {
      throw new RangeError('Invalid probeSize, sampleHz or targetDensity');
    }
    this.layouts = layouts;
    this.selector = new LayoutSelector(selection);
    this.feedback = new Feedback(layouts, probeSize, targetDensity);
    this.interval = 1 / sampleHz;
    this.elapsed = Infinity;
    this.bufferSize = new Vector2();
    this.entries = new Map();
    this.materials = new Map();
    this.releaseUnused = releaseUnused;
    this.bound = new Set();
    this.compare = 0;
    this.report = null;
    this.uniforms = {
      magicFrom: { value: 0 }, magicTo: { value: 0 }, magicBlend: { value: 0 },
      magicSplit: { value: 0 }, magicMapA: { value: layouts[0].texture },
      magicMapB: { value: layouts[0].texture }, magicReference: { value: layouts[0].texture },
    };
  }

  /** Replaces just the base-color map on a cloned built-in material. */
  add(mesh, regionName = 'Subject') {
    const original = mesh.material;
    if (!mesh.isMesh || mesh.isBatchedMesh || original?.transparent ||
        !(original?.isMeshStandardMaterial || original?.isMeshBasicMaterial || original?.isMeshPhongMaterial)) {
      throw new TypeError('Expected a mesh with a single opaque Basic, Standard, Physical or Phong material');
    }
    if (this.entries.has(mesh)) throw new Error('Mesh already registered');
    const { attributes } = mesh.geometry;
    for (let i = 0; i < this.layouts.length; i++) {
      const key = `uv${i || ''}`;
      if (attributes[key]?.itemSize !== 2 || attributes[key].count !== attributes.position.count) {
        throw new Error(`Missing or invalid ${key} on ${mesh.name || 'mesh'}`);
      }
    }
    const regions = this.feedback.regions;
    if (!regions.includes(regionName)) {
      if (regions.length >= 255) throw new RangeError('Too many regions');
      regions.push(regionName);
    }
    if (!this.materials.has(original)) {
      const material = original.clone();
      material.map = null;
      material.onBeforeCompile = shader => patchColor(shader, this.uniforms, this.layouts.length);
      material.customProgramCacheKey = () => `uvmagic:${this.layouts.length}`;
      this.materials.set(original, material);
    }
    this.entries.set(mesh, { original, region: regions.indexOf(regionName) + 1 });
    mesh.material = this.materials.get(original);
    return this;
  }

  /** null = camera-driven; an index forces one layout through the same crossfade. */
  pin(index) {
    if (index !== null && (!Number.isInteger(index) || !this.layouts[index])) {
      throw new RangeError('Unknown layout');
    }
    this.selector.pinned = index;
    this.selector.candidate = null;
    this.elapsed = Infinity;
  }

  /** Call before rendering to the drawing buffer. dt is in seconds. */
  update(renderer, scene, camera, dt) {
    const { x: width, y: height } = renderer.getDrawingBufferSize(this.bufferSize);
    if (!width || !height) return this.report;
    this.elapsed += dt;
    let scores;
    if (this.elapsed >= this.interval) {
      this.elapsed = 0;
      this.report = this.feedback.read(renderer, scene, camera, this.entries, width, height);
      scores = this.report.samples ? this.report.scores : [];
    }
    this.selector.update(dt, scores);
    this.sync(width);
    return this.report;
  }

  sync(width) {
    const { from, to, blend } = this.selector;
    const u = this.uniforms;
    u.magicFrom.value = from;
    u.magicTo.value = to;
    u.magicBlend.value = blend;
    u.magicSplit.value = width * this.compare;
    u.magicMapA.value = this.layouts[from].texture;
    u.magicMapB.value = this.layouts[to].texture;
    u.magicReference.value = this.compare > 0 ? this.layouts[0].texture : u.magicMapA.value;
    if (this.releaseUnused) {
      const next = new Set([u.magicMapA.value, u.magicMapB.value, u.magicReference.value]);
      for (const texture of this.bound) if (!next.has(texture)) texture.dispose();
      this.bound = next;
    }
  }

  dispose() {
    for (const [mesh, { original }] of this.entries) mesh.material = original;
    for (const material of this.materials.values()) material.dispose();
    for (const texture of this.bound) texture.dispose();
    this.entries.clear();
    this.materials.clear();
    this.bound.clear();
    this.feedback.dispose();
  }
}
