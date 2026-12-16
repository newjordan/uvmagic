import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { existsSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from './server.js';
import { integrate } from './adapter.js';
import { prepare, storage, revision } from './snapshot.js';

// Test a real local snapshot, never the live server or a user's browser profile.
const profiles = [{width:1280,height:720},{width:1920,height:1080}];
const pairs = 10, frames = 16;
prepare();

const server = await serve(integrate);
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: ['--use-angle=gl','--enable-gpu','--ozone-platform=x11','--mute-audio'],
  });
  const page = await browser.newPage({viewport:profiles[0]});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{ if(m.type()==='error') errors.push(m.text().slice(0,300)); });
  page.on('request',r=>{ if (/^https?:/.test(r.url()) && !r.url().startsWith(server.url)) errors.push('External request'); });
  await page.goto(server.url,{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForFunction(()=>window.uvLab?.ready,null,{timeout:40000}).catch(e=>{throw Error(errors.join('; ')||e.message)});
  await page.waitForFunction(()=>G.props.hd.count>0 && !G.props.hd.waiting);
  await page.click('#uv-play');
  const home = await page.evaluate(()=>G.marble.p.slice());
  await page.keyboard.down('w'); await page.waitForTimeout(720); await page.keyboard.up('w');
  const rolledMetres = await page.evaluate(home=>Math.hypot(G.marble.p[0]-home[0],G.marble.p[2]-home[2]),home);
  assert.ok(rolledMetres>0.05,'Marble did not roll');
  await page.click('#uv-play');
  await page.click('[data-mode=split]');
  await page.click('#uv-fly');
  await page.waitForFunction(()=>document.querySelector('#uv-field select').value==='3',null,{timeout:12000});
  await page.screenshot({path:join(storage,'lab.jpg'),quality:91});
  await page.click('[data-mode=adaptive]');
  // Exercise both shader variants before collecting numbers. Let pending
  // impostor bakes, LOD work and late HD uploads finish away from the queries.
  await page.evaluate(async()=>{
    for (const mode of ['native','adaptive']) {
      uvLab.setMode(mode);
      for(let i=1;i<=uvLab.shots.length;i++) {
        uvLab.visit(i);
        for(let n=0;n<12 || (G.props.hd.waiting && n<90);n++) await new Promise(requestAnimationFrame);
      }
    }
  });
  for(const viewport of profiles) {
    const out = join(storage,'measurements',String(viewport.height));
    mkdirSync(out,{recursive:true});
    await page.setViewportSize(viewport);
    await page.waitForFunction(({width,height})=>G.renderer.stats.w===width&&G.renderer.stats.h===height,viewport);
    const device = await page.evaluate(()=>{
      const gl=G.renderer.ctx.gl;
      const gpu=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
      const queries=!!gl.getExtension('EXT_disjoint_timer_query_webgl2');
      return {gpu,queries,width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,quality:G.settings.quality,
        taa:G.settings.taa,bytes:uvLab.textureBytes,programs:uvLab.programs.sort()};
    });
    console.log(device);
    assert.ok(!/llvmpipe|swiftshader|software/i.test(device.gpu),'Use a hardware GPU to measure');
    assert.ok(device.queries,'GPU timer extension required');
    assert.deepEqual(device.programs,['prop','tree','tripo']);
    assert.equal(device.width,viewport.width); assert.equal(device.height,viewport.height);
    assert.deepEqual(errors,[]);
    const report = { device, chromium: browser.version(),snapshot:server.hash,pairs,frames,scenes:[] };
    report.code = Object.fromEntries(['src/environment.js','src/surfaces.js','lab/runtime.js','lab/adapter.js','lab/camera.js','lab/server.js','lab/snapshot.js','lab/bench.js','lab/contrast.py'].map(p=>[p,revision(readFileSync(p))]));
    report.rolledMetres=rolledMetres;
    const shots = await page.evaluate(()=>uvLab.shots);
    for (let id=1;id<=shots.length+1;id++) {
      const travel=id>shots.length;
      const name=travel?'Flying approach':shots[id-1][0];
      const hd = await page.evaluate(async id=>{
        uvLab.visit(id); uvLab.day();
        for(let i=0;i<24 || G.props.hd.waiting && i<120;i++) await new Promise(requestAnimationFrame);
        return G.props.hd;
      },travel?1:id);
      assert.equal(hd.failed+hd.waiting,0);
      // Hold simulation time through the entire synchronous A/B series. AB BA
      // interleaving counters order bias. Query actual submitted GL work per
      // frame, not requestAnimationFrame frequency or the game's smoothed FPS.
      const result = await page.evaluate(async ({pairs,frames,travel})=>{
        const gl=G.renderer.ctx.gl, ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
        const original=G.renderer.render, queries=[], batches=[], captures=[];
        const draw=(i)=>{
          if (!travel) return;
          const {x,y,z,yaw,pitch,fov}=uvLab.flight(i/(frames-1));
          const c=Math.cos(pitch);
          Object.assign(G.cam,{eye:[x,y,z],fwd:[Math.sin(yaw)*c,Math.sin(pitch),-Math.cos(yaw)*c],fov});
        };
        const native='native', adaptive='adaptive';
        for (const mode of [native,adaptive]) {
          uvLab.setMode(mode);
          let i=0;
          G.bench(frames,()=>draw(Math.max(0,i++-1)));
        }
        gl.getParameter(ext.GPU_DISJOINT_EXT);
        let index;
        G.renderer.render=function(...args){
          const j = index++;
          draw(Math.max(j,0));
          if (j<0) return original.apply(this,args); // throwaway warmup in G.bench
          const q=gl.createQuery();
          gl.beginQuery(ext.TIME_ELAPSED_EXT,q);
          original.apply(this,args);
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          queries.push(q);
        };
        try {
          for(let pair=0;pair<pairs;pair++) {
            for(const mode of pair%2?[adaptive,native]:[native,adaptive]) {
              uvLab.setMode(mode);
              index=-1;
              const wallMs=G.bench(frames);
              if(index!==frames) throw Error('Game render hook changed');
              batches.push({pair,mode,wallMs});
            }
          }
        } finally {G.renderer.render=original;}
        if (!travel) {
          // Same camera, same world time; control drift with a second native
          // render. Lossless framebuffer extracts are kept only on this machine.
          for(const mode of [native,adaptive,native]) {
            uvLab.setMode(mode);
            G.bench(16);
            captures.push(gl.canvas.toDataURL('image/png').split(',')[1]);
          }
        }
        uvLab.setMode(adaptive);
        const deadline=performance.now()+5000;
        while(!gl.getQueryParameter(queries.at(-1),gl.QUERY_RESULT_AVAILABLE)) {
          if(performance.now()>deadline) throw Error('GPU query timeout');
          await new Promise(r=>setTimeout(r,12));
        }
        if (gl.getParameter(ext.GPU_DISJOINT_EXT)) throw Error('Discarding disjoint GPU sample');
        const times=queries.map(q=>{const ms=gl.getQueryParameter(q,gl.QUERY_RESULT)*1e-6; gl.deleteQuery(q);return ms;});
        if(times.some(t=>!(t>0))) throw Error('Missing GPU time');
        return {batches:batches.map((b,i)=>({...b,gpuMs:times.slice(i*frames,(i+1)*frames)})),captures,error:gl.getError()};
      },{pairs,frames,travel});
      assert.equal(result.error,0);
      assert.deepEqual(errors,[]);
      result.captures.forEach((data,i)=>writeFileSync(join(out,`${id}-${['native','adaptive','control'][i]}.png`), Buffer.from(data,'base64')));
      const quantile=(arr,q)=>{
        const values=arr.slice().sort((a,b)=>a-b), x=(values.length-1)*q;
        return values[Math.floor(x)]*(1-x%1)+values[Math.ceil(x)]*(x%1);
      };
      const summary = {};
      for(const mode of ['native','adaptive']) {
        const b=result.batches.filter(t=>t.mode===mode), samples=b.flatMap(t=>t.gpuMs);
        summary[mode]={p50:quantile(samples,.5),p95:quantile(samples,.95),wallMedian:quantile(b.map(t=>t.wallMs),.5)};
      }
      const differences=Array.from({length:pairs},(_,i)=>{
        const batch=mode=>result.batches.find(t=>t.pair===i && t.mode===mode);
        return quantile(batch('adaptive').gpuMs,.5)-quantile(batch('native').gpuMs,.5);
      });
      summary.pairedDelta=quantile(differences,.5);
      summary.pairRange=[Math.min(...differences),Math.max(...differences)];
      report.scenes.push({name,hd,summary,batches:result.batches});
      console.log(name,...Object.values(summary).slice(0,2).map(t=>'p50/p95 '+t.p50.toFixed(3)+'/'+t.p95.toFixed(3)), 'paired',summary.pairedDelta.toFixed(3));
    }
    writeFileSync(join(out,'timings.json'),JSON.stringify(report,null,2)+'\n');
    console.log('Private results:',out);
  }
} finally {
  await browser?.close();
  server.close();
}
