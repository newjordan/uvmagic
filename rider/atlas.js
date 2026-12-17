// Same master art, three sets of islands. Pixel coordinates, image origin at top left.
export const layouts = [
  {name:'Monument', cells:{oak:[0,0,1.5,1.5], steel:[1.5,0,2.5,2], enamel:[15.5,0,.5,3], silk:[4,0,11.5,8], bronze:[0,2,4,6], gold:[0,8,16,8], plain:[0,1.5,1.5,.5]}},
  {name:'Heraldry', cells:{oak:[0,0,10,10], steel:[10,0,6,3], silk:[10,3,6,7], bronze:[0,10,4,6], gold:[4,10,9,6], enamel:[13,10,1,6], plain:[14,10,2,6]}},
  {name:'Armour', cells:{oak:[0,0,2,2], steel:[5,0,9.5,10], enamel:[14.5,0,1.5,10], silk:[0,2,5,8], bronze:[0,10,8,6], gold:[8,10,8,6], plain:[2,0,3,2]}},
];
export function island(layout,key) {
  const [x,y,w,h]=layout.cells[key];
  return [128*x+7,128*y+7,128*w-14,128*h-14];
}
// A single illuminated drawing for all three bakes. Keep the thin tracery
// in texture space so Compare reveals what the extra texels actually buy.
function enamel(c,w,h) {
  c.save(); c.scale(w/180,h/1260);
  const ground=c.createLinearGradient(0,0,180,0);
  for(const [x,color] of [[0,'#fffdeb'],[.17,'#abd4da'],[.24,'#fffef3'],[.5,'#7cb6bf'],[.76,'#f0fff8'],[.83,'#8baeb7'],[1,'#fffad7']]) ground.addColorStop(x,color);
  c.fillStyle=ground; c.fillRect(0,0,180,1260);
  function stroke(path, color, width, fill) {
    c.beginPath(); for (const p of path) c.lineTo(...p);
    if(fill){c.closePath();c.fillStyle=fill;c.fill();}
    c.lineJoin='round';c.strokeStyle=color;c.lineWidth=width;c.stroke();
  }
  for(const side of [-1,1]) {
    const x=a=>90+side*a;
    for(const d of [12,17,60,64,80])stroke([[x(d),0],[x(d),1260]],d%2?'#ffecab':'#b37826',2.4);
    for(let i=0;i<10;i++) {
      const y=i*126;
      const line=[[90,y],[x(49),y+63],[90,y+126]];
      stroke(line,'#694929',7);stroke(line,'#ffd376',4);
      stroke([[90,y+16],[x(34),y+63],[90,y+110]],'#cd9125',2);
      stroke([[x(70),y+43],[x(76),y+63],[x(70),y+83],[x(65),y+63]],'#ffdc78',2,'#035c48');
      stroke([[90,y+32],[x(14),y+63],[90,y+94]],'#ffeab7',3,side>0?'#0fa774':'#0c624a');
    }
  }
  c.restore();
}

// Build once per page (or offline using the WGPP packer). No canvas work in the render loop.
export function paint(canvas,make,layout,oak,metal) {
  const ctx=canvas.getContext('2d');
  ctx.imageSmoothingQuality='high';
  ctx.fillStyle='#765934';ctx.fillRect(0,0,2048,2048);
  for (const cell of Object.keys(layout.cells)) {
    const key=layout.sources?.[cell] ?? cell;
    const [x,y,w,h]=island(layout,cell);
    const sheet=make(w,h),c=sheet.getContext('2d');
    c.imageSmoothingQuality='high';
    if(key==='oak') c.drawImage(oak,0,0,w,h);
    else if(key==='enamel') enamel(c,w,h);
    else if(key==='silk') {
      c.fillStyle='#051410';c.fillRect(0,0,w,h);
      for(let i=0;i<10;i++) for(let j=0;j<8;j++) {
        const a=i*w/10,b=j*h/8;
        c.fillStyle=(i+j)%2?'#07100e':'#0b854b';c.fillRect(a,b,w/10+.5,h/8+.5);
        c.lineWidth=.8;c.strokeStyle='rgba(232,211,134,.32)';
        c.strokeRect(a+2,b+2,w/10-4,h/8-4);
      }
      c.globalAlpha=.14; c.globalCompositeOperation='screen'; c.drawImage(metal,0,0,w,h);
    } else if(key==='steel') {
      c.drawImage(metal,0,0,w,h);
      const px=c.getImageData(0,0,w,h), a=px.data;
      for(let i=0;i<a.length;i+=4){const l=(a[i]+a[i+1]+a[i+2])/3; a[i]=96+.69*l; a[i+1]=96+.69*a[i+1];a[i+2]=101+.67*a[i+2];}
      c.putImageData(px,0,0);
    } else if(key==='plain') {
      c.fillStyle='#ffffff';c.fillRect(0,0,w,h);
    } else {
      const globe=key==='gold', px=c.createImageData(w,h);
      let rng=1357;
      for(let j=0;j<h;j++)for(let i=0;i<w;i++) {
        const u=i/w*Math.PI*2, v=j/h, a=4*(i+j*w);
        rng=(Math.imul(rng,1664525)+1013904223)>>>0;
        const stream=2*Math.sin(4*u+14*v)+Math.cos(u*7-23*v)+Math.sin(u*16+v*33)*.38+Math.sin(u*33+v*61)*.14;
        const wave=Math.sin(3*u+v*29+stream+Math.cos(u*62+v*121)*.09);
        const line=Math.pow(Math.abs(wave),globe?92:24);
        const tint=1+(.5-rng/4294967296)*.094+stream*.035+(globe ? .42 : -.11)*line;
        px.data[a]=globe?226*tint:158*tint;px.data[a+1]=globe?146*tint:71*tint;px.data[a+2]=globe?47*tint:32*tint;px.data[a+3]=255;
      }
      c.putImageData(px,0,0);
    }
    // Bleed the seam in all directions before the mip chain is made.
    for(const [sx,sw,dx,dw] of [[0,1,x-7,7],[0,w,x,w],[w-1,1,x+w,7]]) {
      for(const [sy,sh,dy,dh] of [[0,1,y-7,7],[0,h,y,h],[h-1,1,y+h,7]]) ctx.drawImage(sheet,sx,sy,sw,sh,dx,dy,dw,dh);
    }
  }
  return canvas;
}
