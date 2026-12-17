# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2", "pillow>=11", "meshoptimizer==0.2.30a0", "scipy>=1.14"]
# ///
"""Prepare a private White Oak field trial, without overwriting the art handoff."""
import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'atelier'))
import rework_oak
import tripo

OUT = Path('artifacts/wg/oak/input')
HERO = Path('rider/art/white-oak.glb')


def digest(path):
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def verify_hero(pos, normal, uv, idx, source, base, mr, nrm):
    # The Tripo master SHA is unchanged by a repaint. Require the actual
    # delivered geometry, UV0 and PBR images, not just that source ID.
    data = HERO.read_bytes()
    magic, version, size, n, kind = struct.unpack_from('<4s4I', data)
    assert (magic, version, size, kind) == (b'glTF', 2, len(data), 0x4e4f534a)
    doc = json.loads(data[20:20+n])
    assert doc['extras']['sha256'] == source

    def block(item):
        view = doc['bufferViews'][item['bufferView']]
        start = n + 28 + view.get('byteOffset', 0)
        return data[start:start + view['byteLength']]

    prim, = doc['meshes'][0]['primitives']
    for key, arr in [('POSITION', pos*14.9), ('NORMAL', normal), ('TEXCOORD_0', uv), ('indices', idx)]:
        accessor = prim['indices'] if key == 'indices' else prim['attributes'][key]
        assert block(doc['accessors'][accessor]) == arr.tobytes(), f'Hero mesh changed: {key}'
    images = {im['name']: block(im) for im in doc['images']}
    for name, im in [('Monument', base), ('Metallic roughness', mr), ('Normal', nrm)]:
        assert images[name] == tripo.jpeg(im), f'4K bake does not match delivered {name}'
    return hashlib.sha256(data).hexdigest(), images


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    model, levels, image, mr, nrm = rework_oak.run(maps_only=True)
    ids, idx = levels[0]
    pos, normal, uv = model.pos[ids], model.normal[ids], model.uv[ids]
    source = digest(model.path)
    base = image.resize((2048, 2048), Image.Resampling.LANCZOS)
    hero, maps = verify_hero(pos, normal, uv, idx, source, base,
                             mr.resize(base.size, Image.Resampling.LANCZOS), nrm)
    print('Matched GLB geometry, UV0, albedo, ORM and normal:', hero[:12], flush=True)
    # Use lossless colors in all three arms. The shared data maps are the
    # exact JPEGs from the GLB; normal/roughness never move with color UVs.
    image.save(OUT/'oak-4.png', compress_level=1)
    base.save(OUT/'oak-2.png', compress_level=1)
    (OUT/'normal.jpg').write_bytes(maps['Normal'])
    (OUT/'orm.jpg').write_bytes(maps['Metallic roughness'])
    (OUT/'oak.mesh').write_bytes(b''.join(a.tobytes() for a in (pos, normal, uv, idx)))

    labels = tripo.groups(model, ids)
    assert not np.ptp(labels[idx].reshape(-1, 3), axis=1).any()
    data = np.column_stack((pos, uv*4096))
    lo = np.full((labels.max()+1, 5), np.inf)
    hi = -lo
    np.minimum.at(lo, labels, data)
    np.maximum.at(hi, labels, data)
    centers = (lo[:, :3]+hi[:, :3])*.5

    def priority(center, radius):
        return np.sum(((centers-center)/radius)**2, axis=1)

    # Rank entire islands offline in object space, independent of shot IDs.
    regions = {
        'horse': priority([-.16, .595, .022], [.106, .095, .066]),
        'knight': np.minimum(priority([.020, .651, .023], [.078, .086, .058]),
                             priority([.061, .543, .085], [.075, .069, .043])),
    }
    layouts = []
    for name, score in regions.items():
        page, coords = tripo.pack_charts(image, uv, labels, lo[:, 3:], hi[:, 3:], score, sparse=True)
        moved = coords[:, 0] <= 1
        assert moved.any() and not np.ptp(moved[idx].reshape(-1, 3).astype(int), axis=1).any()
        print(name, len(np.unique(labels[moved])), 'full-density islands')
        page.save(OUT/f'{name}.png', compress_level=1)
        layouts.append(coords)
    np.column_stack(layouts).astype('<f4').tofile(OUT/'oak.uv')
    files = ['oak-2.png', 'oak-4.png', 'horse.png', 'knight.png', 'normal.jpg', 'orm.jpg', 'oak.mesh', 'oak.uv']
    manifest = dict(source=source, hero=hero, regions=list(regions), count=len(pos), triangles=len(idx)//3,
                    hashes={file: digest(OUT/file) for file in files})
    (OUT/'manifest.json').write_text(json.dumps(manifest, indent=2)+'\n')


if __name__ == '__main__':
    main()
