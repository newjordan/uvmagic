import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {storage,revision} from '../snapshot.js';

// Separate from the original Tripo study: the source model ID alone cannot
// distinguish a material rework. Pin the actual GLB and each derived file.
export function oakAssets(catalog,baked=false){
  const dir=baked?'artifacts/white-oak/input':join(storage,'oak/input'),id='hm_marble_statue';
  const {hashes,...model}=JSON.parse(readFileSync(join(dir,'manifest.json')));
  const record=catalog.assets.find(a=>a.id===id);
  const hd=catalog.files[Object.keys(catalog.files).find(f=>f.startsWith(`hd-${id}.`))];
  assert.equal(record.tripo.sha256,model.source);
  assert.equal(!!model.baked,baked);
  assert.ok(hd);
  if(!baked){
    assert.equal(record.tripo.rework,'Nano Banana Arcane PBR','Rebuild the art overlay with the reworked Oak');
    assert.ok(hd.includes(revision(readFileSync('artifacts/tripo/out/oak.jpg')).slice(0,10)));
  }
  const release='artifacts/white-oak/release';
  const hero=baked?join(release,'WhiteOak.glb'):'rider/art/white-oak.glb';
  assert.equal(revision(readFileSync(hero)),model.hero,'Rebuild the matching White Oak UV pages');
  assert.deepEqual(model.regions,['horse','knight']);
  const assets=new Map();
  const dataMaps=baked?['normal.png','orm.png']:['normal.jpg','orm.jpg'];
  const originals={'oak-4.png':'BaseColor','normal.png':'Normal','orm.png':'ORM'};
  for(const file of ['oak.mesh','oak.uv',...dataMaps,'oak-2.png','oak-4.png','horse.png','knight.png']){
    const path=baked&&originals[file]?join(release,'textures',`WhiteOak_${originals[file]}.png`):join(dir,file);
    assert.equal(revision(readFileSync(path)),hashes[file],`Mismatched Oak bake: ${file}`);
    assets.set(file==='oak-2.png'?hd:`field/${file}`,path);
  }
  return {assets,config:{[id]:{key:'oak',...model,uvHash:hashes['oak.uv']}}};
}

// Match each game LOD vertex to the 4K master by position AND UV, preserving
// seams. The game statue is a further reduction of the study's 158k mesh.
const subjects={
  ar_arc_triomphe:['dawn','dawn','pier'], mo_sun_dial:['dial','dial'], hm_marble_statue:['oak','shield','gold'],
};
export function fieldAssets(catalog){
  const dir='artifacts/study/input';
  const fixtures=JSON.parse(readFileSync(join(dir,'fixtures.json')));
  const assets=new Map(),config={};
  for(const [id,[key,...regions]] of Object.entries(subjects)){
    const record=catalog.assets.find(a=>a.id===id);
    const mesh=readFileSync(`artifacts/tripo/out/${key}-near.bin`), count=mesh.readUInt32LE();
    const path=catalog.files[Object.keys(catalog.files).find(f=>f.startsWith(`hd-${id}.`))];
    assert.ok(path && mesh.readUInt32LE(4)===record.near*3);
    // Stream the real 2K base through the game's native HD cache. In particular
    // the original art overlay uses only a quadrant of its oak color sheet.
    assets.set(path,join(dir,`${key}-2.png`));
    assets.set(`field/${key}-4.png`,join(dir,`${key}-4.png`));
    const uvs=Buffer.alloc(count*8*regions.length);
    const hash=(b,p,u)=>b.toString('hex',p,p+12)+b.toString('hex',u,u+8);
    for(const [slot,name] of regions.entries()){
      const f=fixtures.find(x=>x.id===(name==='pier'?'dawn':name));
      assert.equal(record.tripo.sha256,f.sourceSHA256);
      const b=readFileSync(join(dir,`${name}.bin`)), n=f.vertices;
      if(name==='pier')assert.ok(b.subarray(0,20*n).equals(readFileSync(join(dir,'dawn.bin')).subarray(0,20*n)),'Wrong pier mesh');
      const pairs=new Map();
      for(let j=0;j<n;j++){
        const v=hash(b,j*12,n*12+j*8), offset=20*n+j*8;
        if(pairs.has(v) && n!==count)assert.equal(b.readBigUInt64LE(offset),b.readBigUInt64LE(pairs.get(v)));
        pairs.set(v,offset);
      }
      for(let i=0;i<count;i++){
        const v=hash(mesh,8+12*i,8+24*count+i*8);
        const offset=n===count && hash(b,i*12,n*12+i*8)===v ? 20*n+i*8 : pairs.get(v);
        assert.ok(offset,`Missing ${key} vertex ${i}`);
        b.copy(uvs,(i*regions.length+slot)*8,offset,offset+8);
      }
      assets.set(`field/${name}.png`,join(dir,`${name}-feature.png`));
    }
    assets.set(`field/${key}.uv`,uvs);
    config[id]={key,count,regions,source:record.tripo.sha256,uvHash:revision(uvs)};
  }
  return {config,assets};
}
