// Private, local-only measurement. No game, service credentials or network jobs.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync, createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const input='artifacts/study/input', out='artifacts/study/report';
const fixtures=JSON.parse(readFileSync(`${input}/fixtures.json`));
const files=['lab/study/experiment.js','src/three.js','src/selector.js','src/shaders.js','src/feedback.js',
  'node_modules/three/build/three.module.js','node_modules/three/build/three.core.js'];
const paths=new Map(files.map(f=>['/'+f,f]));
for(const f of fixtures) for(const file of [`${f.id}.bin`,`${f.key}-2.png`,`${f.key}-4.png`,`${f.id}-feature.png`]) {
  paths.set('/input/'+file,`${input}/${file}`);
}
const server=createServer((req,res)=>{
  if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end(`<!doctype html><link rel="icon" href="data:,"><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>`);
  const path=paths.get(req.url);
  if(!path)return res.writeHead(404).end();
  res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.png')?'image/png':'application/octet-stream');
  createReadStream(path).pipe(res);
});
const mean=x=>x.reduce((a,b)=>a+b,0)/x.length;
function stats(list){
  if(!list.length)return null;
  const sorted=[...list].sort((a,b)=>a-b), pct=p=>sorted[Math.ceil(p*sorted.length)-1];
  return {n:list.length,mean:mean(list),p50:pct(.5),p95:pct(.95),p99:pct(.99),max:sorted.at(-1)};
}
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
function textureBytes(n){let size=0;for(;n>=1;n/=2)size+=n*n*4;return size;}
function summarize(row){
  const {trials,track,changes,probe}=row;
  const timing={};
  for(const mode of ['S','A','P','R']){
    const runs=trials.filter(t=>t.mode===mode);
    const gpu=runs.flatMap(t=>t.gpu);
    timing[mode]={gpu:stats(gpu),submit:stats(runs.flatMap(t=>t.submit)),runs:runs.map(t=>mean(t.gpu))};
  }
  const timeline=mode=>track.map((s,i)=>mean(trials.filter(t=>t.mode===mode).map(t=>t.gpu[i])));
  const byFrame=timeline('A'), resident=timeline('P');
  const conditional=test=>stats(trials.filter(t=>t.mode==='A').flatMap(t=>t.gpu.filter((_,i)=>test(track[i],track[i-1]))));
  const events=track.flatMap((s,i)=>s.to!==(track[i-1]?.to??0)?[i]:[]);
  const cuts=changes.filter(c=>c.cut).map(c=>c.cut.mae);
  const settled=track.at(-1).mix===0 && track.at(-1).to===0;
  const peakMaps=Math.max(...track.map(s=>s.maps));
  const memory={map: textureBytes(2048),reference:textureBytes(4096),peak:peakMaps*textureBytes(2048),
    uv:row.vertices*8,feedback:probe[0]*probe[1]*8};
  return {timing,byFrame,resident,events,settled,memory,peakMaps,cut:stats(cuts),step:stats(changes.map(c=>c.mae)),
    stepP99:stats(changes.map(c=>c.p99)),probeCost:conditional(s=>s.probe),ordinary:conditional(s=>!s.probe && s.maps===1),
    upload:conditional((s,prev)=>s.maps>(prev?.maps??1))};
}
async function evaluate(id,images,pose,width,height){
  const ctx=createCanvas(width,height).getContext('2d');
  async function read(mode){
    const file=`${id}-${pose}-${mode}.png`;
    const data=Buffer.from(images[`${pose}-${mode}`],'base64');
    writeFileSync(`${out}/${file}`,data);
    const img=await loadImage(data);assert.equal(img.width,width);assert.equal(img.height,height);
    ctx.clearRect(0,0,width,height);ctx.drawImage(img,0,0);
    return ctx.getImageData(0,0,width,height).data;
  }
  const ref=await read('R');const result={};const base=new Uint16Array(width*height);
  let improved=0,worse=0;
  for(const mode of ['S','A']){
    const px=await read(mode);
    let abs=0,sq=0,count=0;
    for(let i=0;i<px.length;i+=4){
      if(px[i+3]!==ref[i+3])throw Error('Mask mismatch');
      if(!ref[i+3])continue;
      let difference=0;
      for(let j=0;j<3;j++){
        const err=px[i+j]-ref[i+j];difference+=Math.abs(err);sq+=err*err;
      }
      abs+=difference;
      if(mode==='S')base[i/4]=difference;
      else if(difference<base[i/4])improved++;
      else if(difference>base[i/4])worse++;
      count++;
    }
    assert.ok(count>10000 && sq>=0,'Too few subject pixels');
    const mse=sq/(3*count);
    result[mode]={mae:abs/(3*count),mse,psnr:mse?10*Math.log10(255**2/mse):null};
    result.pixels=count;
  }
  result.improved=improved;result.worse=worse;
  result.gain=result.S.mae>0?100*(1-result.A.mae/result.S.mae):null;
  return result;
}
mkdirSync(out,{recursive:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}/`;
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--use-angle=gl','--enable-gpu','--ozone-platform=x11','--mute-audio']});
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-600));});
  page.on('request',r=>{if(r.url().startsWith('http')&&!r.url().startsWith(base))errors.push('External request');});
  await page.goto(base);
  const code=[...files.slice(0,5),'lab/study/prepare.py','lab/atelier/tripo.py','lab/study/bench.js'];
  const report={recorded:new Date().toISOString(),browser:browser.version(),three:JSON.parse(readFileSync('node_modules/three/package.json')).version,
    code:Object.fromEntries(code.map(p=>[p,sha(p)])),subjects:[]};
  for(const f of fixtures){
    const start=performance.now();
    const {captures,video,...run}=await page.evaluate(async f=>(await import('/lab/study/experiment.js')).measure(f),f)
      .catch(e=>{throw Error([e.message,...errors].join('\n'))});
    assert.deepEqual(errors,[]);
    const {device,settings,frames,dt,orders,poses,probe,trials,track,changes,path}=run;
    const row={...f,probe,path,trials,track,changes};
    const summary=summarize(row);
    if(!report.device){Object.assign(report,{device,settings,frames,dt,orders,poses});console.log(device);}
    assert.deepEqual(report.device,device);
    const quality={};
    for(const [i,pose] of Object.entries(poses)){
      quality[pose]={...await evaluate(f.id,captures,pose,device.width,device.height),mix:track[i].mix};
    }
    const raw={...row,summary,quality};
    writeFileSync(`${out}/${f.id}.json`,JSON.stringify(raw));
    report.subjects.push({...f,probe,path,summary,quality,track});
    const clip=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','30','-vcodec','mjpeg','-i','pipe:0',
      '-c:v','libvpx-vp9','-threads','6','-row-mt','1','-cpu-used','5','-deadline','realtime','-pix_fmt','yuv420p','-crf','18','-b:v','0',`${out}/${f.id}.webm`],
      {input:Buffer.concat(video.map(x=>Buffer.from(x,'base64')))});
    assert.equal(clip.status,0,clip.stderr?.toString()||String(clip.error));
    console.log(f.title,Math.round(performance.now()-start)+'ms',Object.fromEntries(Object.entries(quality).map(([k,v])=>[k,[v.S.mae,v.A.mae,v.gain,v.mix].map(x=>x?.toFixed(3))])),
      'switch frames',summary.events,'GPU S/A/P/R',Object.values(summary.timing).map(t=>t.gpu.mean.toFixed(3)));
  }
  writeFileSync(`${out}/results.json`,JSON.stringify(report));
} finally {await browser?.close();server.close();}
