import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';

export const designs = {
  hm_marble_statue: ['oak', 'White Oak'], ar_arc_triomphe: ['dawn', 'The gate of dawn'],
  mo_marble_giant: ['orrery', 'The grand orrery'], mo_sun_dial: ['dial', 'Solstice dial'],
  mo_star_gate: ['gate', 'Meridian gate'], nt_crystal_spire: ['prism', 'Prism garden'],
};

// The original game classifies the colour nearest each anchor in linear RGB.
const gold=[.95,.48,.05,3], ivory=[.92,.81,.67,10], silver=[.45,.5,.52,4];
const palette=[gold, ivory, silver, [.007,.032,.14,11], [.002,.4,.49,11], [.61,.5,.36,5]];
const cloth=[gold, ivory, silver, [.27,.034,.01,13], [.002,.21,.059,2], [.005,.009,.008,2], [.014,.41,.21,11], [.95,.98,1,10]];

export async function loadMaster(meta, fullMap, dir='artifacts/tripo/out') {
  const [key,design]=designs[meta.id], path=`${dir}/${key}`;
  const info=JSON.parse(readFileSync(`${path}.json`, 'utf8'));
  assert.equal(info.provider,'Tripo Studio');
  const map=fullMap ?? readFileSync(`${path}.jpg`), sheet=await loadImage(map);
  assert.equal(sheet.width,2048);assert.equal(sheet.height,2048);
  const ctx=createCanvas(2048,2048).getContext('2d');ctx.drawImage(sheet,0,0);
  const pixels=ctx.getImageData(0,0,2048,2048).data;
  const {tiles,...source}=info;
  if (key==='oak' && !fullMap) assert.equal(tiles.length,324);
  const near=readMesh(`${path}-near.bin`,info.near);
  const far=readMesh(`${path}-far.bin`,info.far);
  const bounds=[0,0,0];
  for(let i=0;i<near.positions.length;i++)bounds[i%3]=Math.max(bounds[i%3],Math.abs(near.positions[i]));
  // Both portals run along local Z, but their decorated faces look in
  // opposite directions on the island. Rotate both LODs, never mirror them.
  const turn=key==='dawn' ? 1 : key==='gate' ? -1 : 0;
  const [w,h,d]=meta.size, height=h/bounds[1];
  const radius=Math.min(w/(2*bounds[0]),d/(2*bounds[2]),height);
  const sx=turn?d/(2*bounds[0]):radius, sz=turn?w/(2*bounds[2]):radius;
  for (const {positions:p,normals:n,uv} of [near,far]) {
    for(let i=0;i<p.length;i+=3){
      p[i]*=sx;p[i+1]*=height;p[i+2]*=sz;
      n[i]/=sx;n[i+1]/=height;n[i+2]/=sz;
      if(turn){
        [p[i],p[i+2]]=[turn*p[i+2],-turn*p[i]];
        [n[i],n[i+2]]=[turn*n[i+2],-turn*n[i]];
      }
    }
    for(let i=0;i<uv.length;i++)uv[i]=Math.min(.99999,uv[i])*(!fullMap && tiles?.length ? .5 : 1);
  }
  return {design,source,tiles:fullMap?undefined:tiles,near,far,pixels,sheet,map,keys:key==='oak'?cloth:palette};
}

function readMesh(file,faces) {
  const b=readFileSync(file), count=b.readUInt32LE(0), size=b.readUInt32LE(4);
  assert.equal(size,faces*3);assert.equal(b.byteLength,8+count*32+size*2);
  const view=(offset,n)=>new Float32Array(b.buffer,b.byteOffset+8+offset*4,n);
  return {positions:view(0,3*count),normals:view(3*count,3*count),uv:view(6*count,2*count),
          indices:new Uint16Array(b.buffer,b.byteOffset+8+count*32,size)};
}
