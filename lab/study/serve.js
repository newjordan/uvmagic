import { createServer } from 'node:http';
import { createReadStream, readFileSync, statSync } from 'node:fs';

// Serve the measured outputs only. No access to Tripo exports or the game.
const out='artifacts/study/report';
const report=JSON.parse(readFileSync(`${out}/results.json`));
const files=new Map([['/', 'lab/study/index.html'],['/view.js','lab/study/view.js'],['/style.css','lab/study/style.css'],
  ['/results.json',`${out}/results.json`],['/inter.woff2','node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2']]);
for(const {id} of report.subjects){
  const stills=Object.values(report.poses).flatMap(p=>['S','A','R'].map(m=>`${id}-${p}-${m}.png`));
  for(const name of [...stills,`${id}.json`,`${id}.webm`]) files.set('/'+name,`${out}/${name}`);
}
const mime={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',json:'application/json',png:'image/png',webm:'video/webm',woff2:'font/woff2'};
const server=createServer((req,res)=>{
  const file=files.get(req.url.split('?')[0]);
  if(req.headers.host!==`127.0.0.1:${server.address().port}`||!file||!['HEAD','GET'].includes(req.method))return res.writeHead(404).end();
  const size=statSync(file).size;
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  const start=range?Number(range[1]):0,end=Math.min(size-1,range?.[2]?Number(range[2]):size-1);
  if(start>end)return res.writeHead(416,{'Content-Range':`bytes */${size}`}).end();
  if(range)res.setHeader('Content-Range',`bytes ${start}-${end}/${size}`);
  res.writeHead(range?206:200,{'Content-Type':mime[file.split('.').pop()],'Content-Length':end-start+1,'Accept-Ranges':'bytes',
    'Cache-Control':'no-cache','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'"});
  if(req.method==='HEAD')return res.end();
  createReadStream(file,{start,end}).pipe(res);
});
server.listen(Number(process.env.UV_STUDY_PORT||7475),'127.0.0.1',()=>console.log(`Private UV study: http://127.0.0.1:${server.address().port}/`));
