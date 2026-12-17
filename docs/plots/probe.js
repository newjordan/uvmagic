// Probe cost at 60 fps, counting only frames in which a probe was drawn. Needs the same game build as measure.js.
import { chromium } from 'playwright'; import { writeFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath:'/usr/bin/chromium', args:['--use-angle=gl','--enable-gpu','--ozone-platform=x11','--mute-audio'] }), page = await b.newPage({ viewport:{ width:1920, height:1080 } });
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
const faces = { guardian:[[.07,.845,.12],[.13,.02,.5]], arrowmaker:[[.14,.885,.06],[.1,.05,.6]], waterston:[[.03,.77,.1],[.15,.06,.6]] };
await page.evaluate(() => { const L = G.sculptures, gl = G.renderer.ctx.gl, ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), open = []; G.settings.sculptSide = G.settings.sculptFullSide = undefined; G.settings.sculptMem = 512; G.settings.sculptRush = false; G.settings.adaptiveUV = 1; L.force = null; window.bin = { draw:[], probe:[], frames:0 };
  let drew = false; const da = gl.drawElements.bind(gl), dr = gl.drawArrays.bind(gl), di = gl.drawElementsInstanced.bind(gl); gl.drawElements = (...a) => { drew = true; da(...a); }; gl.drawArrays = (...a) => { drew = true; dr(...a); }; gl.drawElementsInstanced = (...a) => { drew = true; di(...a); };
  const f = L.screen, d = L.draw; const time = (fn, a, k) => { const q = gl.createQuery(); drew = false; gl.beginQuery(ext.TIME_ELAPSED_EXT, q); fn.apply(L, a); gl.endQuery(ext.TIME_ELAPSED_EXT); if (drew) open.push([window.bin[k], q]); };
  L.draw = (...a) => time(d, a, 'draw'); L.screen = (...a) => { time(f, a, 'probe'); window.bin.frames++; while (open.length && gl.getQueryParameter(open[0][1], gl.QUERY_RESULT_AVAILABLE)) { const [t, q] = open.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) t.push(gl.getQueryParameter(q, gl.QUERY_RESULT)/1e6); } }; thaw(); });
for (const [name, v] of Object.entries({ 'Whole court':null, ...Object.fromEntries(Object.entries(faces).map(([id, [aim, dir]]) => [id, [id, aim.map((v, i) => v+dir[i]/Math.hypot(...dir)*.55), aim]])) })) {
  const r = await page.evaluate(async v => { if (v) place(...v); else { const [x,y,z] = G.court.at, f = G.court.face; G.free = { x:x+Math.sin(f)*42, y:y+7, z:z+Math.cos(f)*42, yaw:Math.atan2(-Math.sin(f), Math.cos(f)), pitch:-.04, fov:.8 }; } await new Promise(r => setTimeout(r, 3000)); window.bin = { draw:[], probe:[], frames:0 }; await new Promise(r => setTimeout(r, 20000)); return window.bin; }, v);
  const q = (a, p) => a.slice().sort((x, y) => x-y)[Math.round((a.length-1)*p)]?.toFixed(3); console.log(name, 'frames', r.frames, 'probes', r.probe.length, 'probe ms q1/med/q3/p95/max', [.25,.5,.75,.95,1].map(p => q(r.probe, p)).join(' '), 'draw med', q(r.draw, .5)); }
await b.close();
