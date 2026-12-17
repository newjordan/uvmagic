import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const mounted=process.argv.includes('--fittings');
const old='artifacts/white-oak/loupe';
const root=mounted?'artifacts/white-oak/chased':old;
const files=new Map();
function add(path,source){files.set('/'+path,source);}
add('','lab/loupe/index.html');
for(const name of ['style.css','viewer.js','material.js']) add(name,'lab/loupe/'+name);
for(const name of ['feedback','shaders','selector'])add(name+'.js',`src/${name}.js`);
for(const name of ['three.module.js','three.core.js'])add(name,`node_modules/three/build/${name}`);
add('inter.woff2','node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');
for(const name of ['geometry.bin','manifest.json','WhiteOak-Loupe.blend','WhiteOak-Variants.glb','WhiteOak-Materials.zip','comparison.jpg','repair.jpg'])add(name,join(root,name));
add('legacy-atlas.jpg',join(old,'legacy-atlas.jpg'));
if(mounted){
  add('legacy/uv.bin',join(old,'body/uv.bin'));
  add('cycles.jpg',join(root,'cycles.jpg'));
}
for(const name of ['body','horse','knight']){
  for(const path of ['atlas.jpg','normal8.png','WhiteOak_ORM.png','WhiteOak_BaseColor.png','uv.bin'])add(`${name}/${path}`,join(root,name,path));
}
for(const c of ['Normal','ORM','BaseColor']){
  add(`legacy/${c}.png`,c==='Normal'?join(old,'legacy-normal.png'):`artifacts/white-oak/release/textures/WhiteOak_${c}.png`);
  for(const page of ['body','horse','knight'])add(`small/${page}/${c}.png`,join(root,page,`${c}-2k.png`));
}
for(const name of ['all','horse','eye','helm','visor','shield','pair'])add(`shots/${name}.jpg`,join(root,'shots',name+'.jpg'));
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.json':'application/json','.jpg':'image/jpeg','.png':'image/png','.glb':'model/gltf-binary','.zip':'application/zip'};
const server=createServer((req,res)=>{
  const file=files.get(req.url.split('?')[0]);
  if(!file||req.headers.host!==`127.0.0.1:${server.address().port}`||!['GET','HEAD'].includes(req.method))return res.writeHead(404).end();
  const stat=statSync(file,{throwIfNoEntry:false});
  if(!stat)return res.writeHead(404).end();
  const ext=extname(file),etag=`"${stat.size}-${stat.mtimeMs}"`;
  res.setHeader('Cache-Control','private, no-cache');res.setHeader('ETag',etag);
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'");
  if(req.headers['if-none-match']===etag)return res.writeHead(304).end();
  if(['.glb','.zip','.blend'].includes(ext))res.setHeader('Content-Disposition',`attachment; filename="${file.split('/').at(-1)}"`);
  res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream','Content-Length':stat.size});
  if(req.method==='HEAD')return res.end();
  createReadStream(file).on('error',()=>res.destroy()).pipe(res);
});
server.listen(Number(process.env.UV_LOUPE_PORT||(mounted?7480:7479)),'127.0.0.1',()=>console.log(`White Oak · material comparison http://127.0.0.1:${server.address().port}/`));
