// Build to a NEW directory; never write into the installed game. This export
// targets the source renderer, not the lab's instrumented/minified snapshot.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { storage, revision } from '../snapshot.js';
import { designs, loadMaster } from './import.js';
import { unpack, pack, encode } from './pack.js';

const [game, out] = process.argv.slice(2);
assert.ok(game && out, 'Usage: node lab/atelier/export.js <Wanderglass source> <new packs dir>');
const { uvPages } = await import(pathToFileURL(resolve(game, 'tools/uvpack.mjs')));
const html = readFileSync(join(storage, 'original.html'), 'utf8');
const assets = [...new Set(html.match(/[\w-]+\.[a-f\d]{10}\.bin/g))];
const hd = join(out, 'hd'), made = new Set();
mkdirSync(out); mkdirSync(hd);
for (const file of assets) {
  const [name, hash] = file.split('.');
  if (!/^(props|arches|colossi|landmarks|hd-[a-z_]+)$/.test(name)) continue;
  const src = join(storage, file), bytes = readFileSync(src);
  assert.equal(revision(bytes).slice(0, 10), hash, `Wrong snapshot: ${name}`);
  if (name.startsWith('hd-')) {
    if (!Object.hasOwn(designs, name.slice(3))) copyFileSync(src, join(hd, name.slice(3)+'.jpg'));
    continue;
  }
  const { entries, atlas } = unpack(bytes);
  const target = join(out, name+'.bin');
  if (!entries.some(e => Object.hasOwn(designs, e.meta.id))) { copyFileSync(src, target); continue; }
  const sheet = createCanvas(2048, 2048), ctx = sheet.getContext('2d');
  ctx.drawImage(await loadImage(atlas), 0, 0); ctx.imageSmoothingQuality = 'high';
  for (const e of entries) {
    const m = e.meta, { id, tile, cell } = m;
    if (!Object.hasOwn(designs, id)) continue;
    const [key] = designs[id];
    const read = file => readFileSync(join('artifacts/adaptive', key, file));
    const info = JSON.parse(read('pages.json'));
    const dir = key === 'oak' ? 'artifacts/adaptive/oak' : 'artifacts/tripo/out';
    const model = await loadMaster(m, read('base.jpg'), dir);
    assert.equal(model.source.sha256, info.source);
    assert.equal(revision(readFileSync(`${dir}/${key}-near.bin`)), info.near);
    const pages = [];
    for (const { name } of info.pages) {
      assert.notEqual(name, "base", "Reserved name for the full layout");
      assert.match(name, /^[a-z_]+$/);
      const jpg = read(name+'.jpg'), image = await loadImage(jpg);
      assert.deepEqual([image.width, image.height], [2048, 2048]);
      const b = read(name+'.uv');
      pages.push({ jpg, uv: new Float32Array(b.buffer, b.byteOffset, b.length / 4) });
    }
    e.near = encode(model.near, cell, model.pixels); e.far = encode(model.far, cell, model.pixels);
    m.uvPages = uvPages({ count: e.near.readUInt32LE(), indices: model.near.indices }, model.map, pages);
    m.sourceTris = model.source.sourceFaces; m.mk = model.keys; m.hd = 2048; m.hdBytes = model.map.length;
    m.nearTris = model.near.indices.length/3; m.farTris = model.far.indices.length/3;
    m.geometryGzip = gzipSync(Buffer.concat([e.near, e.far, e.collider])).length;
    delete m.nearError; delete m.farError;
    const x = tile*cell%2048, y = Math.floor(tile*cell/2048)*cell;
    ctx.drawImage(model.sheet, x, y, cell, cell);
    ctx.drawImage(model.sheet, x+2, y+2, cell-4, cell-4);
    writeFileSync(join(hd, id+'.jpg'), model.map);
    pages.forEach((p, i) => writeFileSync(join(hd, `${id}_uv_${'ab'[i]}.jpg`), p.jpg));
    assert.ok(!made.has(id)); made.add(id);
    console.log(key, m.nearTris, m.farTris, info.pages.map(p => p.name).join(', '));
  }
  const result = pack(entries, sheet.toBuffer('image/jpeg', 96));
  unpack(result);
  writeFileSync(target, result);
}
assert.equal(made.size, Object.keys(designs).length);
