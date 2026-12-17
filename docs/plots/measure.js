// Image error, layout choice and GPU time of UV culling in Wanderglass. Needs a Wanderglass dev build with its sculpture packs, served on port 7496: node docs/plots/measure.js out.json
// Error: every setting is drawn at one frozen instant, 12 frames averaged, and compared on the sculpture's own pixels with the
// ordinary full sheet at 4K. That reference favors full sheets, not culled ones. Layouts are the ones the selector chose.
import { chromium } from 'playwright'; import { writeFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath:'/usr/bin/chromium', args:['--use-angle=gl','--enable-gpu','--ozone-platform=x11','--mute-audio','--disable-frame-rate-limit','--disable-gpu-vsync'] }), page = await b.newPage({ viewport:{ width:1920, height:1080 } });
page.on('pageerror', e => console.log('page error:', e.message));
await page.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window), clock = performance.now.bind(performance); let queue = [], at = null;
  window.requestAnimationFrame = cb => at === null ? raf(t => at === null ? cb(t) : queue.push(cb)) : queue.push(cb); performance.now = () => at ?? clock();
  window.freeze = () => { at = clock(); }; window.thaw = () => { at = null; const q = queue; queue = []; for (const f of q) raf(f); }; window.step = (ms = 1000/60) => { at += ms; const q = queue; queue = []; for (const f of q) f(at); }; });
await page.goto('http://127.0.0.1:7496/dev.html'); await page.waitForFunction(() => window.G?.readyAt && G.sculptures?.list.length === 3, null, { timeout:180000 }); await page.waitForTimeout(5000);
await page.evaluate(() => G.start('roam')); await page.waitForTimeout(6000);
await page.evaluate(() => { G.holdScale = true; Object.assign(G.settings, { renderScale:1, sculptRush:true, sculptMem:4096 }); Object.assign(G.env, { time:.36, paused:true, cloudCover:.12, cloudTarget:.12, rain:0, rainTarget:0, wet:0, storm:0, weatherTimer:1e9 }); freeze();
  const gl = G.renderer.ctx.gl, L = G.sculptures, N = 1920*1080, buf = new Uint8Array(N*4);
  window.place = (id, eye, aim) => { const s = G.court.list.find(q => q.id === id), c = Math.cos(s.yaw), z = Math.sin(s.yaw), W = ([a,b,d]) => [s.x+(a*c+d*z)*s.tall, s.y+b*s.tall, s.z+(d*c-a*z)*s.tall], e = W(eye), a = W(aim), d = a.map((v, i) => v-e[i]); G.free = { x:e[0], y:e[1], z:e[2], yaw:Math.atan2(d[0],-d[2]), pitch:Math.atan2(d[1],Math.hypot(d[0],d[2])), fov:.56 }; };
  const late = () => L.waiting > 0;
  window.settle = async (n) => { for (let i = 0; i < n || late(); i++) { step(); if (late()) await new Promise(r => setTimeout(r, 4)); if (i > 3000) throw Error('not settled'); await new Promise(r => setTimeout(r, 0)); } };
  window.sizes = (page, full = page) => { G.settings.sculptSide = page; G.settings.sculptFullSide = full; };
  // one setting held: no clock, no choosing
  window.wear = async (id, layout, page, black) => { const s = L.list.find(q => q.id === id), i = s.meta.layouts.indexOf(layout); sizes(page); s.stone0 ??= s.stone; s.stone = black ? [s.stone0[0], 0, 0] : s.stone0;
    s.choice = { from:i, to:i, want:i, candidate:i, progress:1, samples:0, scores:[] }; L.force = layout; let k = 0; do { step(0); if (late()) await new Promise(r => setTimeout(r, 4)); } while ((late() || k++ < 6)); if (s.mix[0] !== (i ? 1 : 0)) throw Error('layout not worn'); };
  window.shoot = () => { const sum = new Float32Array(N*3); for (let f = 0; f < 12; f++) { step(0); gl.readPixels(0, 0, 1920, 1080, gl.RGBA, gl.UNSIGNED_BYTE, buf); for (let i = 0, j = 0; i < N*4; i += 4, j += 3) { sum[j] += buf[i]; sum[j+1] += buf[i+1]; sum[j+2] += buf[i+2]; } } for (let j = 0; j < sum.length; j++) sum[j] /= 12; return sum; };
  window.rms = (a, b, m) => { let s = 0, n = 0; for (let i = 0; i < N; i++) if (m[i]) { for (let k = 0; k < 3; k++) s += (a[3*i+k]-b[3*i+k])**2; n += 3; } return Math.sqrt(s/n); };
});
const faces = { guardian:[[.07,.845,.12],[.13,.02,.5]], arrowmaker:[[.14,.885,.06],[.1,.05,.6]], waterston:[[.03,.77,.1],[.15,.06,.6]] }, dists = [.3,.4,.55,.75,1,1.4,2,2.8], out = { when:new Date().toISOString(), view:'1920x1080', error:[], gpu:{} };
for (const [id, [aim, dir]] of Object.entries(faces)) for (const d of dists) {
  const l = Math.hypot(...dir), eye = aim.map((v, i) => v+dir[i]/l*d), r = await page.evaluate(async ([id, eye, aim]) => {
    place(id, eye, aim); const L = G.sculptures, s = L.list.find(q => q.id === id), chose = {};
    for (const S of [512,1024,2048]) { sizes(S); L.force = null; s.choice = { from:0, to:0, want:0, candidate:0, progress:1, samples:0, scores:[] }; await settle(120); chose[S] = s.meta.layouts[s.choice.to]; }
    await wear(id, 'full', 4096); const ref = shoot(), again = shoot(); await wear(id, 'full', 4096, true); const dark = shoot(), m = new Uint8Array(ref.length/3); let n = 0; for (let i = 0; i < m.length; i++) if (Math.abs(ref[3*i]-dark[3*i])+Math.abs(ref[3*i+1]-dark[3*i+1])+Math.abs(ref[3*i+2]-dark[3*i+2]) > 18) { m[i] = 1; n++; }
    const res = { pixels:n, noise:rms(ref, again, m), chose, full:{}, culled:{} };
    for (const S of [512,1024,2048]) { await wear(id, 'full', S); res.full[S] = rms(shoot(), ref, m); if (chose[S] === 'full') res.culled[S] = res.full[S]; else { await wear(id, chose[S], S); res.culled[S] = rms(shoot(), ref, m); } }
    return res; }, [id, eye, aim]);
  out.error.push({ id, d, ...r }); console.log(id, d, JSON.stringify(r));
}
// GPU time of the sculpture layer, culling on and off in alternating blocks, as the game ships on high (2K full, 4K layouts).
await page.evaluate(() => { const L = G.sculptures, gl = G.renderer.ctx.gl, ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), open = []; if (!ext) throw Error('no timer'); window.bin = null; for (const s of L.list) s.stone = s.stone0 ?? s.stone; G.settings.sculptSide = G.settings.sculptFullSide = undefined; G.settings.sculptMem = 512; G.settings.sculptRush = false; L.force = null;
  for (const k of ['draw','screen']) { const f = L[k]; L[k] = (...a) => { if (!window.bin) return f.apply(L, a); const q = gl.createQuery(), to = window.bin[k]; gl.beginQuery(ext.TIME_ELAPSED_EXT, q); f.apply(L, a); gl.endQuery(ext.TIME_ELAPSED_EXT); open.push([to, q]); while (open.length && gl.getQueryParameter(open[0][1], gl.QUERY_RESULT_AVAILABLE)) { const [t, o] = open.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) t.push(gl.getQueryParameter(o, gl.QUERY_RESULT)/1e6); gl.deleteQuery(o); } }; } thaw(); });
const views = { 'Whole court':null, ...Object.fromEntries(Object.entries(faces).map(([id, [aim, dir]]) => [id, [id, aim.map((v, i) => v+dir[i]/Math.hypot(...dir)*.55), aim]])) };
for (const [name, v] of Object.entries(views)) { out.gpu[name] = await page.evaluate(async v => { if (v) place(...v); else { const [x,y,z] = G.court.at, f = G.court.face; G.free = { x:x+Math.sin(f)*42, y:y+7, z:z+Math.cos(f)*42, yaw:Math.atan2(-Math.sin(f), Math.cos(f)), pitch:-.04, fov:.8 }; }
    const on = { draw:[], screen:[] }, off = { draw:[], screen:[] }, nap = ms => new Promise(r => setTimeout(r, ms)); G.settings.adaptiveUV = 1; await nap(4000); let worn = [];
    for (let k = 0; k < 16; k++) { const a = (k%4 === 1 || k%4 === 2); G.settings.adaptiveUV = a ? 1 : 0; await nap(1400); if (a) worn = G.sculptures.state().map(s => s.to); window.bin = a ? on : off; await nap(1000); window.bin = null; await nap(60); }
    return { on, off, worn }; }, v); const md = a => a.slice().sort((x, y) => x-y)[a.length >> 1]; const g = out.gpu[name]; console.log(name, g.worn.join(), 'on', md(g.on.draw).toFixed(3), g.on.draw.length, 'off', md(g.off.draw).toFixed(3), g.off.draw.length, 'probe mean', (g.on.screen.reduce((a, b) => a+b, 0)/g.on.screen.length).toFixed(4)); }
writeFileSync(process.argv[2], JSON.stringify(out)); await b.close();
