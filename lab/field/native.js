// Camera controls only. The game bundle itself owns layout choice, streaming,
// shader and comparison. Serve a local --dev build and its exact assets only.
import { createServer } from 'node:http';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { offline } from '../server.js';

const root = process.env.WG_DIST || 'artifacts/wg-pr/dist';
const source = readFileSync(join(root, 'dev.html'), 'utf8');
if (!source.includes('adaptiveUVSplit') || !source.includes('hm_marble_statue_uv_a')) throw Error('Build with the adaptive packs first');
const html = offline(source).replace('new WebSocket(url)', 'null; throw Error("Offline lab")').replace('</body>', '<script type="module" src="/review.js"></script></body>');
const assets = new Map([...new Set(html.match(/[\w-]+\.[a-f\d]{10}\.bin/g))].map(file => [file, join(root, file)]));
assets.set('review.js', 'lab/field/review.js'); assets.set('camera.js', 'lab/camera.js');
for (const name of ['adaptive-packs.zip', 'contact.jpg']) assets.set(name, 'artifacts/adaptive/'+name);
const server = createServer((req, res) => {
  const file = req.url.slice(1).split('?')[0];
  if (req.headers.host !== `127.0.0.1:${server.address().port}` || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(403).end();
  res.setHeader('Cache-Control', 'private, no-cache');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self' blob: data:; connect-src 'self' blob: data:; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
  if (!file) return res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(html);
  if (file === 'favicon.ico') return res.writeHead(204).end();
  if (/^(api\/|relay\/|build\.json$)/.test(file)) return res.writeHead(200, {'Content-Type':'application/json'}).end('{}');
  if (file === 'audio/manifest.json') return res.writeHead(204).end();
  const path = assets.get(file), stat = path && statSync(path, { throwIfNoEntry:false });
  if (!stat) return res.writeHead(404).end();
  const type = { js:'text/javascript', jpg:'image/jpeg', zip:'application/zip' }[file.split('.').pop()] || 'application/octet-stream';
  res.writeHead(200, {'Content-Type':type, 'Content-Length':stat.size});
  if (req.method === 'HEAD') return res.end();
  createReadStream(path).on('error', () => res.destroy()).pipe(res);
});
server.listen(Number(process.env.UV_PORT || 7482), '127.0.0.1', () => console.log(`Native UV review http://127.0.0.1:${server.address().port}/`));
