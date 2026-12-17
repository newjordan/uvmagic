import { createCanvas, loadImage } from '@napi-rs/canvas';
import { Color } from 'three';
import { paint, island } from '../../rider/atlas.js';
import { sheetLayout } from './sheet.js';
import { sculpt, finish } from '../../rider/sculpt.js';

// The game's WGPP shader has a single UV set and no per-part material. Fold
// tints into the atlas, with the common metals in separate padded swatches.
export async function riderSheet() {
  const load = name=>loadImage(`rider/art/${name}.webp`);
  const [oak,metal] = await Promise.all([load('oak'),load('metal')]);
  const sheet=paint(createCanvas(2048,2048),createCanvas,sheetLayout,oak,metal);
  const ctx=sheet.getContext('2d');
  const colors=Object.keys(finish).filter(k=>finish[k][0]==='plain');
  const rects={};
  for (const [id,[chart,tint]] of Object.entries(finish)) {
    if(chart!=='plain') {rects[id]=island(sheetLayout,chart);continue;}
    const i=colors.indexOf(id),x=1792+i%2*128,y=1280+Math.floor(i/2)*128;
    ctx.fillStyle='#'+new Color(tint).getHexString();ctx.fillRect(x,y,128,128);
    rects[id]=[x+44,y+44,40,40];
  }
  return {sheet,rects,pixels:ctx.getImageData(0,0,2048,2048).data};
}
export function riderModel(meta,far,rects) {
  const positions=[],normals=[],uv=[],indices=[];
  const scale=meta.size[1]/1491;
  for (const [key,g] of sculpt(far?0:1)) {
    const base=positions.length/3;
    const [x,y,w,h]=rects[key];
    for(let j=0;j<g.p.length;j++) {
      positions.push((g.p[j]+(j%3===1?200:0))*scale);
      normals.push(g.n[j]);
    }
    for(let j=0;j<g.uv.length;j+=2)uv.push((x+g.uv[j]*w)/2048,(y+(1-g.uv[j+1])*h)/2048);
    for(const index of g.idx)indices.push(index+base);
  }
  return {positions,normals,uv,indices};
}
