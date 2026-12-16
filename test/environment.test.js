import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeSurfaces, SIDE, LAYERS, surface } from '../src/surfaces.js';
import { textureBytes } from '../src/environment.js';

test('environment masters close both seams, even at negative UVs',()=>{
  for (let layer=0;layer<LAYERS.length;layer++) {
    for (let i=0;i<128;i++) {
      const x = i/128;
      for (const [u,v] of [[0,x],[x,0],[x,-x]]) {
        const a = surface(layer,u,v), b = surface(layer,u+1,v+1);
        assert.ok(a.every((n,j)=>Number.isFinite(n)&&Math.abs(b[j]-n)<1e-5),`layer ${layer} @ ${u},${v}`);
      }
    }
  }
});

test('environment texture budget includes the entire mip pyramid and all channels',()=>{
  const data=bakeSurfaces();
  assert.equal(data.length,4*SIDE**2*LAYERS.length);
  let bytes=0;
  for(let size=SIDE;size>=1;size/=2) bytes+=4*size*size*LAYERS.length;
  assert.equal(bytes,textureBytes);
  assert.ok(bytes<7*1024**2);
  for(let i=0;i<LAYERS.length;i++) {
    for(let channel=0;channel<4;channel++) {
      let hi=0,lo=255;
      for(let k=0;k<SIDE**2;k++) {
        const n=data[(i*SIDE**2+k)*4+channel];
        hi=Math.max(n,hi); lo=Math.min(n,lo);
      }
      assert.ok(hi-lo>32,`${LAYERS[i]} channel ${channel} flat`);
    }
  }
});
