import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { zipSync } from 'fflate';
import { pack, unpack, encode } from './pack.js';
import { designs, loadMaster } from './import.js';
import { prepare, revision, storage } from '../snapshot.js';

// No writes to the source game, no credentials, network, or paid jobs. Content
// filenames and the manifest are private to the local lab. Publish the manifest
// last so an interrupted bake cannot replace a working set with a partial one.
prepare();
const folder=join(storage,'atelier');
mkdirSync(folder,{recursive:true,mode:0o700});
const html=readFileSync(join(storage,'original.html'),'utf8');
const filenames=[...new Set(html.match(/[\w-]+\.[a-f\d]{10}\.bin/g))];
const packNames=filenames.filter(f=>/^(arches|colossi|landmarks|props)\./.test(f));
const catalog={snapshot:revision(html),files:{},assets:[]};
const made=new Set();
function replace(old,bytes){
  const name=(old.startsWith('hd-')?'hd-crafted':old.split('.')[0])+'.'+revision(bytes).slice(0,10)+'.bin';
  if(!Object.values(catalog.files).includes(name)) writeFileSync(join(folder,name),bytes);
  catalog.files[old]=name;
}
for (const file of packNames) {
  const raw=readFileSync(join(storage,file));
  const {entries,atlas}=unpack(raw);
  const page=createCanvas(2048,2048),ctx=page.getContext('2d');
  ctx.drawImage(await loadImage(atlas),0,0);ctx.imageSmoothingQuality='high';
  let changed=false;
  for(const e of entries) {
    const m=e.meta,{id,cell,tile}=m;
    const hd=filenames.find(f=>f.startsWith(`hd-${id}.`));
    const src=readFileSync(join(storage,hd));
    assert.equal(src.length,m.hdBytes);
    const record={id,pack:file,sourceFaces:m.sourceTris,sourceTexture:revision(src),side:m.hd,originalNear:m.nearTris,originalFar:m.farTris};
    catalog.assets.push(record);
    if(!Object.hasOwn(designs,id)) continue;
    const {design,source,tiles,near,far,pixels,sheet,map,keys}=await loadMaster(m);
    if(tiles)catalog.tiles=tiles;
    record.tripo=source;
    e.near=encode(near,cell,pixels);e.far=encode(far,cell,pixels);
    replace(hd,map);
    const x=(tile*cell)%2048,y=Math.floor(tile*cell/2048)*cell;
    ctx.drawImage(sheet,x,y,cell,cell);
    ctx.drawImage(sheet,x+2,y+2,cell-4,cell-4);
    m.sourceTris=source.sourceFaces;m.nearTris=near.indices.length/3;m.farTris=far.indices.length/3;
    m.hd=2048;m.hdBytes=map.length;m.mk=keys;
    m.geometryGzip=gzipSync(Buffer.concat([e.near,e.far,e.collider])).length;
    delete m.nearError;delete m.farError;
    record.design=design;
    record.near=m.nearTris;record.far=m.farTris;
    console.log(`${id} · ${record.design}: ${record.near} → ${record.far} faces`);
    changed=true;made.add(id);
  }
  if(changed) {
    const bytes=pack(entries,page.toBuffer('image/jpeg',94));
    unpack(bytes); // Check boundaries and every encoded index before publishing.
    replace(file,bytes);
  }
}
assert.equal(made.size,Object.keys(designs).length,'Expected replacement IDs in snapshot');
assert.equal(catalog.assets.length,filenames.filter(n=>n.startsWith('hd-')).length);
// Offer just the six portable models on the loopback art server. Neither
// the game packs nor the full-resolution Studio exports belong in this ZIP.
const models=Object.fromEntries(Object.values(designs).map(([key,name])=>[
  name.toLowerCase().replaceAll(' ','-')+'.glb', readFileSync(`artifacts/tripo/game/${key}.glb`),
]));
writeFileSync(join(folder,'models.tmp'),zipSync(models,{level:0}));
renameSync(join(folder,'models.tmp'),join(folder,'tripo-models.zip'));
writeFileSync(join(folder,'catalog.tmp'),JSON.stringify(catalog,null,2)+'\n');
renameSync(join(folder,'catalog.tmp'),join(folder,'catalog.json'));
console.log(`Checked ${catalog.assets.length} models, rebuilt ${made.size} near/far pairs and their 2K maps.`);
