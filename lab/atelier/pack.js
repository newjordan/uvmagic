// Read/write only the version used by our local snapshot. Keep unmodified mesh
// blocks byte-for-byte, including the optional, separately quantized collider.
import { gzipSync, gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

const header = (...values) => {
  const bytes = Buffer.alloc(4 * values.length);
  values.forEach((v, i) => bytes.writeUInt32LE(v, i * 4));
  return bytes;
};
export function unpack(file) {
  const b = gunzipSync(file);
  assert.ok(b.toString('ascii', 0, 4) === 'WGPP' && b.readUInt32LE(4) === 4, 'Expected WGPP v4');
  const count = b.readUInt32LE(8);
  let offset = 16 + b.readUInt32LE(12);
  const items = JSON.parse(b.toString('utf8', 16, offset));
  assert.equal(items.length, count);
  const end = offset + 4 + b.readUInt32LE(offset);
  const atlas = b.subarray(offset + 4, end);
  offset = end;
  function block(triangles, collision = false) {
    const at = offset, n = b.readUInt32LE(at), ni = b.readUInt32LE(at + 4);
    assert.ok(n > 0 && n < 65536 && ni === triangles * 3 && b.readFloatLE(at + 8) > 0);
    offset += 12 + n * (collision ? 6 : 13) + ni * 2;
    let index = 0;
    for (let p = offset - ni * 2; p < offset; p += 2) {
      index = (index + b.readUInt16LE(p)) & 65535;
      assert.ok(index < n, 'Invalid WGPP index');
    }
    return b.subarray(at, offset);
  }
  const entries = items.map(meta => ({ meta, near: block(meta.nearTris), far: block(meta.farTris),
    collider: meta.collisionTris ? block(meta.collisionTris, true) : Buffer.alloc(0) }));
  assert.equal(offset, b.length);
  return { entries, atlas };
}

export function pack(entries, atlas) {
  const meta = Buffer.from(JSON.stringify(entries.map(e => e.meta)));
  return gzipSync(Buffer.concat([Buffer.from('WGPP'), header(4, entries.length, meta.length),
    meta, header(atlas.length), atlas, ...entries.flatMap(e => [e.near,e.far,e.collider])]), { level: 4 });
}

// Quantization is per model. Positions are in metres with y=0 on the ground,
// colors linear RGB565, normals oct8, UVs normalized within a padded atlas cell.
export function encode({ positions, normals, uv, indices }, cell, pixels) {
  const n = positions.length / 3;
  assert.ok(n && n <= 65535 && normals.length === n * 3 && uv.length === n * 2);
  assert.ok(indices.length % 3 === 0 && positions.every(Number.isFinite));
  let extent = 0;
  for (const value of positions) extent = Math.max(extent, Math.abs(value));
  const q = extent / 2047;
  const out = Buffer.alloc(12 + 13*n + 2*indices.length);
  header(n, indices.length).copy(out);
  out.writeFloatLE(q, 8);
  for (let i=0; i<n; i++) {
    const p = 12 + i*5, k = 3*i;
    const quantize = j => Math.round(positions[k+j] / q) + 2047;
    out.writeUIntLE(quantize(0) + (quantize(1) << 12), p, 3);
    out.writeUInt16LE(quantize(2), p+3);
    let x = normals[k], y = normals[k+1];
    const z = normals[k+2], d = Math.abs(x)+Math.abs(y)+Math.abs(z);
    assert.ok(d > 0 && Number.isFinite(d));
    x /= d; y /= d;
    if (z < 0) [x,y] = [(1-Math.abs(y))*Math.sign(x||1), (1-Math.abs(x))*Math.sign(y||1)];
    out[12+5*n+i*2] = Math.round((x+1)*127.5);
    out[13+5*n+i*2] = Math.round((y+1)*127.5);
    const u = uv[2*i], v = uv[2*i+1];
    assert.ok(u>=0 && u<1 && v>=0 && v<1);
    const at = 4*(Math.floor(u*2048)+Math.floor(v*2048)*2048);
    const rgb = [31,63,31].map((max,c) => Math.round((pixels[at+c]/255)**2.2 * max));
    out.writeUInt16LE((rgb[0]<<11) + (rgb[1]<<5) + rgb[2], 12+7*n+2*i);
    for (let j=0; j<2; j++) {
      out.writeUInt16LE(Math.round((2+uv[2*i+j]*(cell-4))*65535/cell), 12+9*n+4*i+j*2);
    }
  }
  let last = 0;
  indices.forEach((id,i) => {
    assert.ok(Number.isInteger(id) && id >= 0 && id < n);
    out.writeUInt16LE((id-last)&65535, 12+13*n+i*2);
    last = id;
  });
  return out;
}
