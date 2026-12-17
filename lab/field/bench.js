import {chromium} from 'playwright';
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {loadImage,createCanvas} from '@napi-rs/canvas';
import {storage,revision} from '../snapshot.js';
import {serve} from '../server.js';
import {integrate} from '../adapter.js';

const baked=process.argv.includes('--baked'),oak=baked||process.argv.includes('--oak');
const profile=baked?'baked':oak?'oak':true;
const folder=join(storage,oak?profile:'field');mkdirSync(folder,{recursive:true});
const targets=oak ? [['horse',1,2,'oak'],['knight',1,3,'oak'],['shield',1,4,'oak'],['pair',1,5,'oak']] :
  [['dawn',1,3,'dawn'],['shield',4,5,'oak'],['gold',4,6,'oak'],['dial',7,8,'dial']];
const width=1920,height=1080;
const stats=arr=>{
  if(!arr.length)return null;
  const a=arr.slice().sort((a,b)=>a-b),pct=x=>a[Math.ceil(x*a.length)-1];
  return {count:a.length,mean:a.reduce((s,x)=>s+x,0)/a.length,p50:pct(.5),p95:pct(.95),p99:pct(.99),max:a.at(-1)};
};
async function quality(name,data){
  const ctx=createCanvas(width,height).getContext('2d');
  const [s,a,r,c]=await Promise.all(['static','adaptive','reference','control'].map(async key=>{
    const bytes=Buffer.from(data[key],'base64');
    writeFileSync(join(folder,`field-${name}-${key}.png`),bytes);
    const image=await loadImage(bytes);assert.equal(image.width,width);assert.equal(image.height,height);
    ctx.drawImage(image,0,0);return ctx.getImageData(0,0,width,height).data;
  }));
  const mask=Buffer.from(data.mask,'base64');assert.equal(mask.length,width*height);
  const d=[0,0,0,0],sq=[0,0];let n=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(!mask[(height-y-1)*width+x])continue;
    n++;
    for(let j=4*(y*width+x);j<4*(y*width+x)+3;j++){
      d[0]+=Math.abs(s[j]-r[j]);d[1]+=Math.abs(a[j]-r[j]);
      d[2]+=Math.abs(c[j]-s[j]);d[3]+=Math.abs(s[j]-a[j]);
      sq[0]+=(s[j]-r[j])**2;sq[1]+=(a[j]-r[j])**2;
    }
  }
  assert.ok(n>3000,'Empty visible surface');
  const [base,adaptive,drift,change]=d.map(x=>x/(3*n));
  return {pixels:n,base,adaptive,drift,change,gain:100*(1-adaptive/base),psnr:sq.map(x=>10*Math.log10(255**2*3*n/x))};
}
const server=await serve(s=>integrate(s,profile),0,true,profile);
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--use-angle=gl','--ozone-platform=x11','--enable-gpu','--mute-audio']});
  const p=await browser.newPage({viewport:{width,height}}),errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message.slice(-450));});
  p.on('console',m=>{if(m.type()==='error'||m.text().includes('INVALID_'))errors.push(m.text().slice(-380));});
  p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(server.url))errors.push('External request');});
  await p.goto(server.url,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>window.uvLab?.ready,null,{timeout:50000});
  await p.evaluate(()=>{G.holdScale=true;G.settings.renderScale=1;});
  await p.waitForFunction(()=>G.renderer.stats.w===1920&&G.renderer.stats.h===1080&&uvLab.entries.length>=(uvLab.hero?1:3)&&!G.props.hd.waiting);
  const report=await p.evaluate(()=>{
    const gl=G.renderer.ctx.gl;
    return {gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),timers:!!gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      time:G.env.time,quality:G.settings.quality,taa:G.settings.taa,width:G.renderer.stats.w,height:G.renderer.stats.h,uvBytes:uvLab.uvBytes,shots:uvLab.shots,
      assets:uvLab.entries.map(({model:m,obj})=>({key:m.key,triangles:obj.mesh.count/3,hero:m.hero,source:m.source,extra:m.regions,uvHash:m.uvHash}))};
  });
  console.log(report.gpu,report.quality,report.width,report.height,'TAA',report.taa,report.assets.map(x=>x.key));
  assert.ok(report.timers&&report.taa&&!/swiftshader|software|llvmpipe/i.test(report.gpu));assert.equal(report.quality,'high');
  report.browser=browser.version();report.snapshot=revision(readFileSync(join(storage,'original.html')));report.page=server.hash;
  report.code=Object.fromEntries(['lab/field/bench.js','lab/field/assets.js',...(baked?['lab/blender/runtime.py','lab/blender/paint.py','lab/blender/heraldry.py','lab/blender/project.py','lab/blender/unwrap.py','lab/blender/release.py','lab/atelier/tripo.py']:oak?['lab/field/oak.py','lab/atelier/tripo.py','lab/atelier/rework_oak.py']:['lab/field/pier.py']),'lab/field/game.js','lab/field/probe.js','lab/adapter.js','lab/camera.js','lab/server.js','src/selector.js'].map(f=>[f,revision(readFileSync(f))]));
  // Warm both modes and the game's HD cache. No 4K color references during
  // timing; the hero's common 4K normal map stays resident in both arms.
  for(const i of [...targets.map(t=>t[2]),1]){
    await p.evaluate(async i=>{uvLab.visit(i);uvLab.setMode('native');for(let k=0;k<10;k++)await new Promise(requestAnimationFrame);uvLab.setMode('adaptive');},i);
    await p.waitForFunction(()=>!G.props.hd.waiting&&uvLab.state().length>0);
  }
  assert.deepEqual(errors,[]);
  if(oak){
    report.oak=JSON.parse(readFileSync(join(baked?'artifacts/white-oak':folder,'input/manifest.json')));
    assert.equal(report.assets.length,1);
    assert.equal(report.assets[0].hero,report.oak.hero);
    assert.equal(report.assets[0].triangles,report.oak.triangles);
    // Check real-time selection on camera cuts, without resetting or pinning.
    report.cuts=[];
    for(const [i,expected] of [[1,0],[2,1],[3,2],[1,0]]){
      await p.keyboard.press(String(i));
      await p.waitForFunction(target=>{
        const e=uvLab.state()[0];
        return e?.samples>=12&&e.to===target&&e.drawn.every((v,j)=>v===+(target===j+1));
      },expected,{timeout:4000});
      report.cuts.push(await p.evaluate(()=>uvLab.state()[0]));
    }
  }else{
    // A real rolling marble: no free camera, no animation of the player or its
    // coordinates. Record the chase camera from keyboard input for paired replay.
    await p.click('#uv-roll');
    await p.waitForTimeout(1500);
    await p.evaluate(()=>{
      window.roll=[];window.recording=true;
      const observe=now=>{
        if(!window.recording)return;
        const {eye,fwd,fov}=G.cam;
        roll.push({now,eye:[...eye],fwd:[...fwd],fov,p:[...G.marble.p],speed:G.marble.speed,state:uvLab.state(),
          frame:uvLab.frame,chase:G.cam.mode==='chase'&&!G.free,scale:G.settings.renderScale});requestAnimationFrame(observe);
      };requestAnimationFrame(observe);
    });
    await p.keyboard.down('w');await p.waitForTimeout(1520);
    await p.screenshot({path:join(folder,'field-play-adaptive.png')});
    await p.waitForTimeout(2300);await p.keyboard.up('w');
    report.roll=await p.evaluate(()=>{window.recording=false;return roll;});
    const roll=report.roll;
    report.distance=Math.hypot(roll.at(-1).p[0]-roll[0].p[0],roll.at(-1).p[2]-roll[0].p[2]);
    report.cadence=stats(roll.slice(1).map((r,i)=>r.now-roll[i].now));
    assert.ok(roll.length>30&&report.distance>10&&roll.every(r=>r.chase&&r.scale===1));
    report.inPlay=roll.filter(r=>r.state.some(e=>e.samples>=12)).length;
    report.inPlaySpecial=roll.filter(r=>r.state.some(e=>e.samples>=12&&e.drawn.some(x=>x>0))).length;
    console.log('W held, chase camera:',roll.length,'frames',report.distance.toFixed(1),'m',report.inPlay,'visible',report.inPlaySpecial,'specialized');
    assert.ok(report.inPlaySpecial>0&&roll.some(r=>r.speed>1&&r.state.some(e=>e.key==='dawn'&&e.drawn[1]>.99)));
    assert.ok(roll.slice(-10).some(r=>r.state.some(e=>e.key==='dawn'&&e.drawn[1]<.01)),'Did not return to the base layout');
    await p.click('#uv-play');
  }
  report.runs=[];
  const timingPaths=oak?targets:[['chase',1,1,'dawn'],...targets];
  for(const [id,from,to,key] of timingPaths){
    await p.evaluate(i=>uvLab.visit(i),from);
    await p.waitForTimeout(500);await p.waitForFunction(k=>!G.props.hd.waiting&&uvLab.state().some(e=>e.key===k),key);
    const path=await p.evaluate(async ({id,from,to,key})=>{
      const gl=G.renderer.ctx.gl,ext=gl.getExtension('EXT_disjoint_timer_query_webgl2'),run=G.renderer.render;
      const count=96,results=[];
      const pose=i=>{
        if(id==='chase'){
          const {eye,fwd,fov}=roll[Math.round((roll.length-1)*i/(count-1))];
          Object.assign(G.cam,{eye:[...eye],fwd:[...fwd],fov});return;
        }
        const x=Math.max(0,Math.min(1,(i-8)/44));
        const {x:a,y,z,yaw,pitch,fov}=uvLab.flight(x*x*(3-2*x),from-1,to-1),c=Math.cos(pitch);
        Object.assign(G.cam,{eye:[a,y,z],fwd:[Math.sin(yaw)*c,Math.sin(pitch),-Math.cos(yaw)*c],fov});
      };
      // Game's own render benchmark holds simulation time fixed. Same 96
      // camera poses per arm; 8-frame TAA phase aligned, alternating AB/BA.
      for(let pair=0;pair<4;pair++)for(const mode of pair%2?['adaptive','native']:['native','adaptive']){
        uvLab.setMode(mode);uvLab.reset();pose(0);G.bench(14);
        const queries=Array.from({length:count},()=>gl.createQuery());
        let j=-1;const trace=[];
        gl.getParameter(ext.GPU_DISJOINT_EXT);
        G.renderer.render=function(...args){
          const i=j++;pose(Math.max(i,0));if(i<0)return run.apply(this,args);
          const old=uvLab.probes;
          gl.beginQuery(ext.TIME_ELAPSED_EXT,queries[i]);run.apply(this,args);gl.endQuery(ext.TIME_ELAPSED_EXT);
          const e=uvLab.state().find(e=>e.key===key);
          trace.push([Number(uvLab.probes>old),...(e?.drawn||[0,0]),e?.samples||0]);
        };
        let wall;
        try{wall=G.bench(count);}finally{G.renderer.render=run;}
        if(j!==count)throw Error('Game hook drift');gl.flush();
        const until=performance.now()+8000;
        while(!gl.getQueryParameter(queries.at(-1),gl.QUERY_RESULT_AVAILABLE)){
          if(performance.now()>until)throw Error('GPU timeout');await new Promise(r=>setTimeout(r,4));
        }
        if(gl.getParameter(ext.GPU_DISJOINT_EXT))throw Error('Disjoint timer');
        const ms=queries.map(q=>{const v=gl.getQueryParameter(q,gl.QUERY_RESULT)*1e-6;gl.deleteQuery(q);return v;});
        if(ms.some(v=>!(v>0))||gl.getError()!==0||G.renderer.stats.w!==1920||G.renderer.stats.h!==1080)throw Error('Invalid frame');
        results.push({pair,mode,ms,trace,wall});
      }
      return {id,from,to,key,results};
    },{id,from,to,key});
    const forMode=m=>path.results.filter(r=>r.mode===m);
    const native=forMode('native'),adaptive=forMode('adaptive');
    path.base=stats(native.flatMap(r=>r.ms));path.adaptive=stats(adaptive.flatMap(r=>r.ms));
    path.delta=stats(adaptive.map((r,i)=>stats(r.ms).mean-stats(native[i].ms).mean));
    path.probe=stats(adaptive.flatMap(r=>r.ms.filter((_,j)=>r.trace[j][0])));
    path.active=adaptive.map(r=>r.trace.filter(([_,a,b,n])=>n>0&&(a||b)).length);
    report.runs.push(path);
    console.log(id,'mean GPU ms',path.base.mean.toFixed(3),path.adaptive.mean.toFixed(3),'delta',path.delta.mean.toFixed(3),'active',path.active);
  }
  assert.deepEqual(errors,[]);
  // Load references only after timing, then compare the real postprocessed
  // framebuffer. Lock camera, game time and jitter phase; repeat the baseline.
  await p.evaluate(()=>uvLab.loadReference());
  const captures=oak?targets:[...targets,['chase',0,0,'dawn']];
  for(const [id,,to,key] of captures){
    if(id==='chase'){
      // Freeze a second actual W-key chase at the pier. Unlike the timing
      // replay this retains the real marble position, camera and current world.
      await p.click('#uv-roll');await p.waitForTimeout(1400);
      await p.keyboard.down('w');
      report.capture=await p.evaluate(()=>new Promise((resolve,reject)=>{
        const start=performance.now();
        function tick(){
          if(performance.now()-start>7000)return reject(Error('Pier not reached'));
          if(G.marble.p[0]<48)return requestAnimationFrame(tick);
          G.holdFrame=true;
          resolve({chase:!G.free&&G.cam.mode==='chase',eye:G.cam.eye,p:G.marble.p,speed:G.marble.speed});
        }requestAnimationFrame(tick);
      }));
      await p.keyboard.up('w');assert.ok(report.capture.chase&&report.capture.speed>1);
    }else{
      await p.evaluate(i=>{uvLab.visit(i);uvLab.reset();uvLab.setMode('adaptive');},to);
      await p.waitForTimeout(1200);await p.waitForFunction(k=>!G.props.hd.waiting&&uvLab.state().some(e=>e.key===k),key);
    }
    const data=await p.evaluate(key=>{
      const gl=G.renderer.ctx.gl;
      const out={};
      G.bench(55);
      for(const [k,mode] of [['static','native'],['adaptive','adaptive'],['reference','reference'],['control','native']]){
        uvLab.setMode(mode);G.bench(31);out[k]=gl.canvas.toDataURL('image/png').split(',')[1];
        if(k==='adaptive'){
          out.state=uvLab.state().find(e=>e.key===key);
          const pixels=uvLab.mask(key);let mask='';
          for(let i=3;i<pixels.length;i+=4)mask+=String.fromCharCode(pixels[i]);out.mask=btoa(mask);
        }
      }
      if(gl.getError()||G.props.hd.failed||G.props.hd.waiting)throw Error('Bad HD capture');return out;
    },key);
    const row=report.runs.find(r=>r.id===id);
    row.state=data.state;row.quality=await quality(id,data);
    const slot=oak ? (id==='pair'?row.state.to-1:id==='horse'?0:1) : (id==='gold'||id==='chase'?1:0);
    assert.ok(row.state.drawn[slot]>.99,`UV switch missing at ${id}`);
    console.log(id,row.state.drawn,'MAE S/A/repeat',...[row.quality.base,row.quality.adaptive,row.quality.drift].map(v=>v.toFixed(4)),row.quality.pixels);
  }
  assert.deepEqual(errors,[]);report.hd=await p.evaluate(()=>G.props.hd);
  writeFileSync(join(folder,'field-results.json'),JSON.stringify(report));
  console.log('Wanderglass renderer:',report.runs.reduce((n,p)=>n+p.base.count+p.adaptive.count,0),'queries; HD',report.hd);
}finally{await browser?.close();server.close();}
