import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as T from 'three';
import { AdaptiveUV } from '../src/three.js';
import { layouts } from '../demo/atlases.js';
import { robot } from '../demo/robot.js';

const maps = layouts.map(() => ({ texture: new T.Texture({ width: 2048, height: 2048 }) }));

test('every layout packs exactly the same charts without overlap, holes or overflow', () => {
  for (const { charts } of layouts) {
    assert.deepEqual(Object.keys(charts).sort(), Object.keys(layouts[0].charts).sort());
    const seen = new Set();
    for (const [x,y,w,h] of Object.values(charts)) {
      assert.ok(x >= 0 && y >= 0 && x+w <= 16 && y+h <= 16);
      for (let u=x;u<x+w;u++) for(let v=y;v<y+h;v++) {
        assert.ok(!seen.has(16*v+u));
        seen.add(16*v+u);
      }
    }
    assert.equal(seen.size,256);
  }
});

test('real robot has three different valid UV sets; dispose restores shared materials', () => {
  const uv = new AdaptiveUV({layouts: maps});
  robot(uv);
  const originals = new Map(uv.entries);
  assert.ok(originals.size > 10);
  for (const [mesh,{original}] of originals) {
    assert.notEqual(mesh.material, original);
    const {uv, uv1, uv2} = mesh.geometry.attributes;
    for (const attr of [uv, uv1, uv2]) {
      assert.ok(attr.array.every(n => n > 0 && n < 1));
    }
    assert.notDeepEqual(uv.array, uv1.array);
    assert.notDeepEqual(uv1.array, uv2.array);
  }
  uv.dispose();
  for (const [mesh,{original}] of originals) assert.equal(mesh.material, original);
});

test('invalid layouts and missing UVs fail before a material is replaced', () => {
  assert.throws(() => new AdaptiveUV({ layouts: [] }), RangeError);
  assert.throws(() => new AdaptiveUV({ layouts: [{}, {}] }), TypeError);
  const uv = new AdaptiveUV({layouts: maps.slice(0,2)});
  const mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
  const original = mesh.material;
  assert.throws(() => uv.add(mesh), /uv1/);
  assert.equal(mesh.material, original);
  assert.throws(() => uv.pin(2), RangeError);
  uv.dispose();
});
