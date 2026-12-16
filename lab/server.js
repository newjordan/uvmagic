import { bakeSurfaces } from '../src/surfaces.js';
import { createServer } from 'node:http';
import { readFileSync, existsSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { storage, revision } from './snapshot.js';

export function offline(html) {
  return html.replace(/<link[^>]+https:\/\/fonts\.[^>]+>/g,'').replace('<head>', '<head><style id="wg-fonts"></style>')
    .replace('<head>',`<head><script>window.WG_CHECK=true</script>`)
    .replace('new WebSocket(Q)', 'null;throw Error("Offline lab")');
}
export async function serve(transform, port = 0) {
  const html = readFileSync(join(storage,'original.html'),'utf8');
  const files = new Set(html.match(/[\w-]+\.[a-f\d]{10}\.bin/g));
  const page = transform(offline(html));
  const layers = bakeSurfaces();
  const modules = new Map(['src/environment.js','src/surfaces.js','lab/runtime.js','lab/camera.js'].map(path=>[path,readFileSync(path)]));
  const server = createServer((req,res) => {
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; connect-src 'self' blob: data:; frame-ancestors 'none'");
    res.setHeader('Cache-Control','no-store');
    const path = req.url.split('?')[0].slice(1);
    if (req.headers.host !== `127.0.0.1:${server.address().port}`) return res.writeHead(403).end();
    if (path.startsWith('api/') || path.startsWith('relay/') || path === 'build.json') return res.writeHead(200,{'Content-Type':'application/json'}).end('{}');
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    if (path === '') return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(page);
    // Read-only report and PNGs from the two local benchmark profiles.
    if (path === 'report' || /^measurements\/(720|1080)\/(results\.json|[1-6]-(adaptive|native|control)\.png)$/.test(path)) {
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
      const file = join(storage,path);
      if (existsSync(file)) return createReadStream(file).pipe(res);
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  return { url:`http://127.0.0.1:${server.address().port}/`, hash:revision(html), close:()=>server.close() };
}
