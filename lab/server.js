import { bakeSurfaces } from '../src/surfaces.js';
import { createServer } from 'node:http';
import { readFileSync, existsSync, createReadStream, statSync } from 'node:fs';
import { join } from 'node:path';
import { storage, revision } from './snapshot.js';

export function offline(html) {
  return html.replace(/<link[^>]+https:\/\/fonts\.[^>]+>/g,'').replace('<head>', '<head><style id="wg-fonts"></style>')
    .replace('<head>',`<head><script>window.WG_CHECK=true</script>`)
    .replace('new WebSocket(Q)', 'null;throw Error("Offline lab")');
}
export async function serve(transform, port = 0, artwork = false, field = false) {
  let html = readFileSync(join(storage,'original.html'),'utf8');
  const overlay = new Set();
  let trial;
  if (artwork) {
    const catalog = JSON.parse(readFileSync(join(storage,'atelier/catalog.json'),'utf8'));
    if (catalog.snapshot !== revision(html)) throw Error('Rebuild the art overlay for this snapshot');
    for (const [key,value] of Object.entries(catalog.files)) {
      if (![key,value].every(f=>/^[\w-]+\.[a-f\d]{10}\.bin$/.test(f)) || !html.includes(key)) throw Error('Invalid overlay');
      html = html.replaceAll(key,value);
      overlay.add(value);
    }
    if (catalog.tiles?.length!==324 || !catalog.tiles.every(i=>Number.isInteger(i)&&i>=-1&&i<64)) throw Error('Rebake the Tripo tile table');
    if(field){
      const {oakAssets,fieldAssets}=await import('./field/assets.js');
      trial=field==='oak'||field==='baked'?oakAssets(catalog,field==='baked'):fieldAssets(catalog);
    }
    const config=trial ? `window.uvField=${JSON.stringify(trial.config)}` : `window.uvTiles=${JSON.stringify(catalog.tiles)}`;
    html=html.replace('<head>',`<head><script>window.uvArt=true;${config}</script>`);
  }
  const files = new Set(html.match(/[\w-]+\.[a-f\d]{10}\.bin/g));
  const page = transform(offline(html));
  const layers = trial ? null : bakeSurfaces();
  const modules = new Map(['src/environment.js','src/surfaces.js','lab/runtime.js','lab/camera.js','lab/atelier/sheet.js'].map(path=>[path,readFileSync(path)]));
  if(trial)for(const f of ['lab/field/game.js','lab/field/probe.js','src/selector.js'])modules.set(f,readFileSync(f));
  const server = createServer((req,res) => {
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; connect-src 'self' blob: data:; frame-ancestors 'none'");
    res.setHeader('Cache-Control','no-store');
    const path = req.url.split('?')[0].slice(1);
    if (req.headers.host !== `127.0.0.1:${server.address().port}`) return res.writeHead(403).end();
    if (path.startsWith('api/') || path.startsWith('relay/') || path === 'build.json') return res.writeHead(200,{'Content-Type':'application/json'}).end('{}');
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    if (path === '') return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(page);
    // Explicit allowlist: never serve the work folder, venv, or master inputs.
    if(field==='baked' && /^(WhiteOak\.(blend|glb)|WhiteOak-4K\.zip|details\.jpg|(horse|knight|portrait|shield|statue)\.png|bake\.json)$/.test(path)){
      const file=join('artifacts/white-oak/release',path);
      if(!existsSync(file))return res.writeHead(404).end();
      const ext=path.split('.').at(-1);
      const mime={png:'image/png',jpg:'image/jpeg',json:'application/json',glb:'model/gltf-binary',blend:'application/octet-stream',zip:'application/zip'};
      res.setHeader('Content-Type',mime[ext]);
      res.setHeader('Content-Length',statSync(file).size);
      if(['glb','blend','zip'].includes(ext))res.setHeader('Content-Disposition',`attachment; filename="${path}"`);
      if(req.method==='HEAD')return res.end();
      return createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    }
    if(trial?.assets.has(path)){
      const file=trial.assets.get(path);
      if(Buffer.isBuffer(file))return res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(file);
      res.setHeader('Content-Type',file.endsWith('.png')?'image/png':file.endsWith('.jpg')?'image/jpeg':'application/octet-stream');
      return createReadStream(file).pipe(res);
    }
    if(trial && /^(field-report|field-results\.json|field-(dawn|shield|dial|gold|chase|play|horse|knight|pair)-(static|adaptive|reference|control)\.png)$/.test(path)){
      const file=path==='field-report'?'lab/field/report.html':join(storage,field==='baked'?'baked':field==='oak'?'oak':'field',path);
      if(!existsSync(file))return res.writeHead(404).end();
      res.setHeader('Content-Type',path==='field-report'?'text/html;charset=utf-8':path.endsWith('.json')?'application/json':'image/png');
      return createReadStream(file).pipe(res);
    }
    if (!trial && artwork && path === 'tripo-models.zip') {
      const file = join(storage,'atelier',path);
      if (!existsSync(file)) return res.writeHead(404).end();
      res.setHeader('Content-Type','application/zip');
      res.setHeader('Content-Disposition','attachment; filename="tripo-models.zip"');
      return createReadStream(file).pipe(res);
    }
    // Read-only report and PNGs from the two local benchmark profiles.
    if (!trial && (path === 'report' || /^measurements\/(720|1080)\/(results\.json|[1-6]-(adaptive|native|control)\.png)$/.test(path))) {
      const file = path==='report' ? 'lab/report.html' : join(storage,path);
      const type = path==='report' ? 'text/html;charset=utf-8' : path.endsWith('.png') ? 'image/png' : 'application/json';
      if (!existsSync(file)) return res.writeHead(404).end();
      res.setHeader('Content-Type',type);
      return createReadStream(file).pipe(res);
    }
    if (path === 'favicon.ico') return res.writeHead(204).end();
    if (modules.has(path)) return res.writeHead(200,{'Content-Type':'text/javascript'}).end(modules.get(path));
    if (path === 'tiles.rgba') return res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(layers);
    if (files.has(path) || /^audio\/(manifest\.json|[\w-]+\.mp3)$/.test(path)) {
      const file = join(storage,overlay.has(path)?'atelier':'',path);
      if (existsSync(file)) return createReadStream(file).pipe(res);
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  return { url:`http://127.0.0.1:${server.address().port}/`, hash:revision(html), close:()=>server.close() };
}
