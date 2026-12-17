import { createCanvas, loadImage } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';

// In pixels at 2K, top-left origin. Leave space around every island for mips.
export const charts = {
  dawn: [16,16,736,1104], horses: [784,16,1248,416], laurel:[784,464,1248,320],
  sky:[16,1152,880,880], stone:[928,816,1104,664],
  brass:[928,1512,352,240], teal:[1312,1512,352,240], ivory:[1696,1512,336,240],
  jade:[928,1784,352,248], azure:[1312,1784,352,248], rust:[1696,1784,336,248],
};
const pigments = {
  brass:[222,155,62,3], teal:[16,68,78,11], ivory:[246,226,184,10],
  jade:[27,205,189,9], azure:[39,66,147,11], rust:[173,51,24,1], stone:[218,203,177,5],
};
export const keys = Object.values(pigments).map(([r,g,b,k])=>[...([r,g,b].map(v=>(v/255)**2.2)),k,1/7]);

export async function masters() {
  const sheet = createCanvas(2048,2048), ctx = sheet.getContext('2d');
  ctx.fillStyle = '#976d42'; ctx.fillRect(0,0,2048,2048);
  const images = {};
  for (const [name,file] of Object.entries({dawn:'guardian',horses:'procession',laurel:'laurel',sky:'starfield'})) {
    images[name] = await loadImage(fileURLToPath(new URL(`../art/${file}.png`, import.meta.url)));
  }
  let seed = 562;
  const rnd = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for (const [key,[x,y,w,h]] of Object.entries(charts)) {
    const tile = createCanvas(w,h), pen = tile.getContext('2d');
    if (images[key]) pen.drawImage(images[key],0,0,w,h);
    else {
      const px = pen.createImageData(w,h);
      for (let j=0;j<h;j++) for(let i=0;i<w;i++) {
        const s = i*0.032+j*0.057 + Math.sin(j*0.11+i*0.014)*0.37+Math.sin(i*0.2)*0.07;
        const vein = Math.pow(Math.abs(Math.sin(s + Math.cos(i*.017+j*.031)*3.2)), 80);
        const marble = (key==='stone'||key==='ivory');
        const tint = 1 + Math.sin(s)*0.034 + (rnd()-.5)*.085 - vein*(marble ? .09 : .025)
          - (marble && rnd() < .006 ? .17 : 0) + (key==='brass' ? .09*Math.sin(j*.044) : 0);
        const k = (j*w+i)*4;
        for (let c=0;c<3;c++) px.data[k+c] = tint*pigments[key][c];
        px.data[k+3]=255;
      }
      pen.putImageData(px,0,0);
    }
    // Extend the edges and all four corners into the gutters.
    for (const [sx,sw,tx,tw] of [[0,1,x-14,14],[0,w,x,w],[w-1,1,x+w,14]]) {
      for (const [sy,sh,ty,th] of [[0,1,y-14,14],[0,h,y,h],[h-1,1,y+h,14]]) {
        ctx.drawImage(tile,sx,sy,sw,sh,tx,ty,tw,th);
      }
    }
  }
  return { sheet, images, pixels:ctx.getImageData(0,0,2048,2048).data };
}
