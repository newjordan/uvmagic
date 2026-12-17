// Rebuild the contact sheet and seven filmstrip thumbnails from live draws.
// Start serve.js first. Only repair.jpg uses archived "before" frames.
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {createCanvas,loadImage} from '@napi-rs/canvas';

const mounted=process.argv.includes('--fittings');
const out=mounted?'artifacts/white-oak/chased':'artifacts/white-oak/loupe';
await mkdir(`${out}/shots`,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',
  args:['--use-angle=gl','--enable-gpu','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:2048,height:1070}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  // Bootstrap even on the first run when no thumbnails exist yet.
  await page.route('**/shots/*.jpg',r=>r.fulfill({contentType:'image/png',body:createCanvas(1,1).toBuffer('image/png')}));
  await page.goto(`http://127.0.0.1:${process.env.UV_LOUPE_PORT||(mounted?7480:7479)}/?size=4&shot=all`);
  await page.waitForFunction(()=>window.loupe);
  await page.addStyleTag({content:'.pane,#density,#divider{display:none!important}'});
  const captures=[];
  const buttons=page.locator('#shots button');
  for(let i=0;i<await buttons.count();i++){
    const id=await buttons.nth(i).locator('img').evaluate(el=>el.src.split('/').at(-1));
    if(i)await buttons.nth(i).click();
    await page.waitForFunction(i=>loupe.state().shot===i&&loupe.state().settled,i);
    const state=await page.evaluate(()=>loupe.state());
    const ratio=await page.locator('#density strong').textContent();
    console.log(id,state.page,ratio);
    const raw=await page.locator('#stage').screenshot();
    const image=await loadImage(raw),w=image.width/2,h=image.height;
    const thumb=createCanvas(240,180);
    thumb.getContext('2d').drawImage(image,w,0,w,h,0,0,240,180);
    await writeFile(`${out}/shots/${id}`,thumb.toBuffer('image/jpeg',94));
    if(i===2||i===4)captures.push({raw:raw.toString('base64'),ratio,title:i===2?'Horse  /  Eye':'Knight  /  Visor'});
  }
  if(errors.length||captures.length!==2)throw Error(errors.join('\n')||'Missing portrait');
  const jpg=await page.evaluate(async rows=>{
    const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1980;
    const c=canvas.getContext('2d');
    c.fillStyle='#0e1215';c.fillRect(0,0,2048,1980);
    function text(value,x,y,size,color='#f4f6f5',weight=620){
      c.fillStyle=color;c.font=`${weight} ${size}px Inter`;c.fillText(value,x,y);
    }
    const mint='#a2f2ce';
    text('UV Magic',38,64,38,mint,740);text('White Oak',249,64,38);
    text('4096 × 4096    /    Same mesh, camera and light',1400,62,25,'#bdc8cb',500);
    for(const [i,row] of rows.entries()){
      const y=98+i*928;
      const img=new Image();img.src='data:image/png;base64,'+row.raw;await img.decode();
      if(img.width!==2048||img.height!==840)throw Error('Unexpected stage dimensions');
      c.fillStyle='#181f23';c.fillRect(0,y,2048,88);
      text('A    Static 4K',38,y+55,30);text(row.title,325,y+55,27,'#b4bec1',500);
      text('B    Adaptive 4K',1062,y+55,30,mint);
      text(row.ratio+'  center texel density',1638,y+55,25,mint,550);
      c.drawImage(img,0,y+88);
      c.fillStyle='#ffffff55';c.fillRect(1023,y,2,928);
    }
    return canvas.toDataURL('image/jpeg',.975).split(',')[1];
  },captures);
  await writeFile(`${out}/comparison.jpg`,Buffer.from(jpg,'base64'));
  if(mounted){
    // Reproduce the square framing of the archived adaptive 4K comparisons.
    await page.setViewportSize({width:1440,height:950});
    const plate=createCanvas(1440,3040),ctx=plate.getContext('2d');
    ctx.fillStyle='#10161a';ctx.fillRect(0,0,1440,3040);
    ctx.font='bold 30px sans-serif';ctx.fillStyle='#e3eaed';ctx.fillText('Before   /   Adaptive 4K',26,54);
    ctx.fillStyle='#a2f2ce';ctx.fillText('Rebuilt   /   Adaptive 4K',746,54);
    for(const [row,i] of [2,4,5,1].entries()){
      const shot=['all','horse','eye','helm','visor','shield','pair'][i];
      await buttons.nth(i).click();
      await page.waitForFunction(i=>loupe.state().shot===i&&loupe.state().settled,i);
      const before=await loadImage(`artifacts/white-oak/loupe/debug/start-${shot}-0.png`);
      const after=await loadImage(await page.locator('#stage').screenshot());
      if(after.width!==1440||after.height!==720)throw Error('Unexpected repair framing');
      const y=80+row*740;ctx.drawImage(before,0,y);ctx.drawImage(after,720,0,720,720,720,y,720,720);
    }
    await writeFile(`${out}/repair.jpg`,plate.toBuffer('image/jpeg',98));
  }
}finally{await browser.close()}
