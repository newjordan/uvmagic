# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2", "pillow>=11", "meshoptimizer==0.2.30a0", "scipy>=1.14"]
# ///
"""Offline LODs and atlas bakes for the six private Tripo Studio GLB exports."""
import hashlib
import io
import json
from pathlib import Path
import struct
import sys

import meshoptimizer
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix, csgraph

ROOT = Path('artifacts/tripo')
OUT = ROOT / 'out'
NAMES = {
    'oak': 'White Oak', 'dawn': 'Gate of Dawn', 'orrery': 'The Grand Orrery',
    'gate': 'Meridian Gate', 'dial': 'Solstice Dial', 'prism': 'Prism Garden',
}
VARIANTS = 'KHR_materials_variants'


class Master:
    """Strictly the uncompressed, single-primitive Tripo Studio GLB profile."""
    def __init__(self, path):
        self.path = path
        with path.open('rb') as file:
            magic, version, size, length, kind = struct.unpack('<4s4I', file.read(20))
            assert magic == b'glTF' and version == 2 and size == path.stat().st_size
            self.doc = json.loads(file.read(length))
            self.start = 28 + length
        obj = self.doc
        assert len(obj['nodes']) == len(obj['meshes']) == len(obj['materials']) == 1
        node = obj['nodes'][0]
        assert node['name'].startswith('tripo_node_') and node['mesh'] == 0
        assert not {'rotation', 'scale', 'matrix', 'translation'} & node.keys()
        prim, = obj['meshes'][0]['primitives']
        assert prim['mode'] == 4
        self.pos, self.normal, self.uv = [self.array(prim['attributes'][k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0')]
        self.faces = self.array(prim['indices']).reshape(-1, 3)
        assert self.faces.max() < len(self.pos) and 0 <= self.uv.min() <= self.uv.max() <= 1
        self.material = obj['materials'][0]

    def array(self, i):
        a = self.doc['accessors'][i]
        view = self.doc['bufferViews'][a['bufferView']]
        dtype = {5126: '<f4', 5125: '<u4'}[a['componentType']]
        n = {'VEC2': 2, 'VEC3': 3, 'SCALAR': 1}[a['type']]
        assert view.get('byteStride', 4*n) == 4*n and 'sparse' not in a
        offset = self.start + view.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.memmap(self.path, mode='r', dtype=dtype, offset=offset, shape=(a['count'], n))

    def image(self, key):
        field = self.material if key == 'normalTexture' else self.material['pbrMetallicRoughness']
        i = self.doc['textures'][field[key]['index']]['source']
        view = self.doc['bufferViews'][self.doc['images'][i]['bufferView']]
        with self.path.open('rb') as file:
            file.seek(self.start + view.get('byteOffset', 0))
            image = Image.open(io.BytesIO(file.read(view['byteLength'])))
        assert image.size == (4096, 4096)
        return image.convert('RGB')


def reduce(master, targets):
    # Collapse edges without welding across authored UV seams. Both levels use
    # indices into the same master, so normals and texture coordinates stay paired.
    source = master.faces.ravel()
    buf = np.empty_like(source)
    for target in targets:
        count = meshoptimizer.simplify(buf, source, master.pos, target_index_count=target*3,
                                       target_error=.019, options=meshoptimizer.SIMPLIFY_PRUNE)
        source = buf[:count].copy()
        verts, indices = np.unique(source, return_inverse=True)
        assert len(verts) and count % 3 == 0
        yield verts, indices.astype('<u4').ravel()


def groups(m, ids):
    # Original connectivity, not the decimated mesh: UV seams are already split
    # in the GLB. Never move an individual vertex away from its chart.
    links = coo_matrix((np.ones(m.faces.size, 'u1'), (m.faces.ravel(), np.roll(m.faces, 1, axis=1).ravel())),
                       shape=(len(m.pos),)*2)
    _, labels = csgraph.connected_components(links, directed=False)
    return np.unique(labels[ids], return_inverse=True)[1].ravel()


def specialize(image, pos, uv, labels, heraldry):
    # Retain a 1K fallback copy for all non-feature charts. Fill the L-shaped
    # remainder with whole, padded charts at the original 4K sampling scale.
    n = int(labels.max()) + 1
    data = np.column_stack((pos, uv*4096))
    lo = np.full((n, 5), np.inf)
    hi = -lo
    np.minimum.at(lo, labels, data)
    np.maximum.at(hi, labels, data)
    x, y, z = ((lo[:, :3]+hi[:, :3])*.5).T
    if heraldry:
        score = ((x-.064)/.14)**2 + ((y-.54)/.10)**2 + ((z-.09)/.061)**2
    else:
        score = ((x-.009)/.12)**2 + ((y-.674)/.112)**2 + ((z-.019)/.098)**2
        # Include the entire plume and ceremonial ornament in the armour pass.
        score[y > .735] *= .02
    return pack_charts(image, uv, labels, lo[:, 3:], hi[:, 3:], score)


def pack_charts(image, uv, labels, uv_min, uv_max, score, *, sparse=False, reserved=None):
    """Pack whole ranked islands; bounds are in the source 4K pixel grid."""
    page = reserved[0] if reserved else Image.new('RGB', (2048, 2048), '#694a2a')
    if sparse:
        # The field shader already samples the base. Mark entire unmoved
        # islands with U+2: outside the sheet, but with the original gradients.
        coords = uv.copy()
        coords[:, 0] += 2
    else:
        page.paste(image.resize((1024, 1024), Image.Resampling.LANCZOS))
        coords = uv*.5
    origin = np.maximum(0, np.floor(uv_min).astype(int)-7)
    size = np.minimum(4096, np.ceil(uv_max).astype(int)+7)-origin
    # Skyline packing. Prioritize hero-facing charts before spending the rest
    # on nearby cloth. Integer translations keep every full-res sample aligned.
    free = reserved[1] if reserved else np.zeros(2048, dtype=int)
    if not sparse:
        free[:1024] = 1024
    used = 0
    for k in np.argsort(score):
        if score[k] > 5.5:
            break
        w, h = size[k]
        if w > 2048 or h > 2048:
            continue
        floors = np.lib.stride_tricks.sliding_window_view(free, w).max(axis=1)
        a = int(floors.argmin())
        b = int(floors[a])
        if b+h > 2048:
            continue
        free[a:a+w] = b+h
        i, j = origin[k]
        page.paste(image.crop((i, j, i+w, j+h)), (a, b))
        mask = labels == k
        coords[mask] = (uv[mask]*4096 + [a-i, b-j])/2048
        used += 1
    assert used and coords.min() >= 0 and coords[:, 1].max() <= 1
    assert np.all((coords[:, 0] <= 1) | (sparse & (coords[:, 0] >= 2) & (coords[:, 0] <= 3)))
    return page, coords


def jpeg(image):
    data = io.BytesIO()
    image.save(data, 'JPEG', quality=96, subsampling=0)
    return data.getvalue()


def glb(path, name, pos, normals, indices, layouts, pbr, provenance, tangents=None):
    doc = {'asset': {'version': '2.0', 'generator': 'UV Magic · Tripo Studio LOD'},
           'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': name}],
           'extras': provenance, 'bufferViews': [], 'accessors': [], 'images': [], 'textures': [], 'materials': []}
    buf = bytearray()

    def block(raw):
        buf.extend(bytes(-len(buf) % 4))
        doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(raw)})
        buf.extend(raw)
        return len(doc['bufferViews'])-1

    def array(values, kind, bounds=False):
        raw = np.ascontiguousarray(values, dtype='<u4' if kind == 'SCALAR' else '<f4')
        assert np.isfinite(raw).all()
        acc = {'bufferView': block(raw.tobytes()), 'count': len(raw), 'type': kind,
               'componentType': 5125 if kind == 'SCALAR' else 5126}
        doc['bufferViews'][acc['bufferView']]['target'] = 34963 if kind == 'SCALAR' else 34962
        if bounds:
            acc.update(min=raw.min(axis=0).tolist(), max=raw.max(axis=0).tolist())
        doc['accessors'].append(acc)
        return len(doc['accessors'])-1

    def texture(label, raw):
        idx = len(doc['images'])
        doc['images'].append({'name': label, 'mimeType': 'image/jpeg', 'bufferView': block(raw)})
        doc['textures'].append({'source': idx, 'name': label})
        return idx

    assert np.allclose(np.linalg.norm(normals, axis=1), 1, atol=1e-5), 'Non-unit normals'
    if tangents is not None:
        assert np.allclose(np.linalg.norm(tangents[:, :3], axis=1), 1, atol=1e-5)
        assert np.all(np.abs(tangents[:, 3]) == 1)
    attrs = {'POSITION': array(pos, 'VEC3', True), 'NORMAL': array(normals, 'VEC3')}
    if tangents is not None:
        attrs['TANGENT'] = array(tangents, 'VEC4')
    prim = {'indices': array(indices, 'SCALAR'), 'attributes': attrs, 'material': 0}
    doc['meshes'] = [{'name': name, 'primitives': [prim]}]
    for i, (label, pixels, coords) in enumerate(layouts):
        attrs[f'TEXCOORD_{i}'] = array(coords, 'VEC2')
        texture(label, pixels)
    # Tangent-space maps always use the unchanged original chart orientation.
    rm, normal = texture('Metallic roughness', pbr[0]), texture('Normal', pbr[1])
    for i, (label, _, _) in enumerate(layouts):
        doc['materials'].append({'name': label, 'doubleSided': True, 'normalTexture': {'index': normal},
            'pbrMetallicRoughness': {'baseColorTexture': {'index': i, 'texCoord': i},
                                     'metallicRoughnessTexture': {'index': rm}}})
    if len(layouts) > 1:
        doc['extensionsUsed'] = [VARIANTS]
        doc['extensions'] = {VARIANTS: {'variants': [{'name': label} for label, _, _ in layouts]}}
        prim['extensions'] = {VARIANTS: {'mappings': [{'material': i, 'variants': [i]} for i in range(len(layouts))]}}
    doc['buffers'] = [{'byteLength': len(buf)}]
    buf.extend(bytes(-len(buf) % 4))
    header = json.dumps(doc, separators=(',', ':')).encode()
    header += b' '*(-len(header) % 4)
    with path.open('wb') as file:
        file.write(struct.pack('<4s4I', b'glTF', 2, 28+len(header)+len(buf), len(header), 0x4e4f534a))
        file.write(header)
        file.write(struct.pack('<II', len(buf), 0x004e4942))
        file.write(buf)


def game_page(image, pos, uv):
    # WGPP carries only one UV stream. The upper-left quadrant is a complete
    # 1K bake. The other three contain up to 48 high-detail tiles with gutters.
    x, y, z = pos.T
    weight = 1 + 25*((z > .032) & (y > .45) & (y < .62) & (x > -.025) & (x < .13))
    weight += 6*(y > .61)
    cell = np.minimum(17, (uv*4096/228).astype(int))
    score = np.bincount(cell[:, 0]+18*cell[:, 1], weights=weight, minlength=324)
    selected = iter(np.argsort(-score))
    slots = [-1]*324
    page = Image.new('RGB', (2048, 2048))
    page.paste(image.resize((1024, 1024), Image.Resampling.LANCZOS))
    for i in range(64):
        if i % 8 < 4 and i//8 < 4:
            continue
        src = int(next(selected))
        slots[src] = i
        x, y = (src % 18)*228-14, (src//18)*228-14
        page.paste(image.crop((x, y, x+256, y+256)), ((i % 8)*256, (i//8)*256))
    return jpeg(page), slots


def build(key):
    source = ROOT/'masters'/f'{key}.glb'
    model = Master(source)
    oak = key == 'oak'
    meta = {'provider': 'Tripo Studio', 'source': model.doc['nodes'][0]['name'], 'sourceFaces': len(model.faces),
            'sha256': hashlib.file_digest(source.open('rb'), 'sha256').hexdigest()}
    image = model.image('baseColorTexture')
    def down(im):
        return jpeg(im.resize((2048, 2048), Image.Resampling.LANCZOS))
    base = down(image)
    pbr = [down(model.image(k)) for k in ('metallicRoughnessTexture', 'normalTexture')]
    levels = reduce(model, [158000, 41000, 8500] if oak else [36000, 5500])
    if oak:
        ids, indices = next(levels)
        labels = groups(model, ids)
        assert np.all(np.ptp(labels[indices].reshape(-1, 3), axis=1) == 0)
        pos, uv = model.pos[ids], model.uv[ids]
        layouts = [('Monument', base, uv)]
        for label in ('Heraldry', 'Armour'):
            page, coords = specialize(image, pos, uv, labels, label == 'Heraldry')
            layouts.append((label, jpeg(page), coords))
        glb(Path('rider/art/white-oak.glb'), NAMES[key], pos*14.9, model.normal[ids], indices, layouts, pbr, meta)
        base_hd, meta['tiles'] = game_page(image, pos, uv)
    else:
        base_hd = base
    (OUT/f'{key}.jpg').write_bytes(base_hd)
    for level, (ids, indices) in zip(('near', 'far'), levels):
        assert 0 < len(ids) < 65536
        pos, normal, uv = model.pos[ids], model.normal[ids], model.uv[ids]
        if level == 'near':
            glb(ROOT/'game'/f'{key}.glb', NAMES[key], pos, normal, indices, [('Base', base, uv)], pbr, meta)
        meta[level] = len(indices)//3
        with (OUT/f'{key}-{level}.bin').open('wb') as file:
            file.write(struct.pack('<II', len(ids), len(indices)))
            for a in (pos, normal, uv):
                file.write(a.astype('<f4').tobytes())
            file.write(indices.astype('<u2').tobytes())
    (OUT/f'{key}.json').write_text(json.dumps(meta)+'\n')
    print(key, meta['sourceFaces'], '→', meta['near'], '→', meta['far'], flush=True)


if __name__ == '__main__':
    Path('rider/art').mkdir(parents=True, exist_ok=True)
    OUT.mkdir(exist_ok=True)
    (ROOT/'game').mkdir(exist_ok=True)
    for key in sys.argv[1:] or NAMES:
        build(key)
