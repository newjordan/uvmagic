# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2", "pillow>=11", "meshoptimizer==0.2.30a0", "scipy>=1.14"]
# ///
"""Bake private, matching colour pages for the native Wanderglass props renderer."""
from pathlib import Path
import hashlib
import json
import sys

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix, csgraph

import tripo
from fittings import Fittings

OUT = Path('artifacts/adaptive')
# Feature priorities in each source mesh's local space, not camera presets.
REGIONS = {
    'oak': [('horse', [-.16, .595, .022], [.106, .095, .066]),
            ('knight', [.020, .651, .023], [.078, .086, .058])],
    'dawn': [('sunrise', [0, .818, .125], [.21, .115, .075]),
             ('pier', [0, .17, 0], [.46, .14, .2])],
    'dial': [('hour_marks', [0, .7, .23], [.24, .068, .16])],
    'prism': [('facets', [0, .6, .15], [.32, .3, .24])],
    'gate': [('crown', [0, .857, .064], [.28, .18, .14]),
             ('threshold', [0, .173, .06], [.37, .18, .15])],
    'orrery': [('globe', [0, .69, .22], [.28, .21, .26]),
               ('pedestal', [0, .146, .157], [.27, .15, .22])],
}


def generate(key, rebake):
    info = json.loads((tripo.OUT / f'{key}.json').read_text())
    with (tripo.ROOT / 'masters' / f'{key}.glb').open('rb') as f:
        assert hashlib.file_digest(f, 'sha256').hexdigest() == info['sha256']
    if rebake:
        import rework_monuments
        import rework_oak
        if key == 'oak':
            rework_oak.run(color_only=OUT / 'color')
        else:
            rework_monuments.run([key], color_only=OUT / 'color')
    image = Image.open(OUT / 'color' / f'{key}.png')
    assert image.size == (4096, 4096)
    path = OUT / key
    path.mkdir(exist_ok=True)
    # The final near LOD is already split at UV seams. Rank complete connected
    # components; never interpolate from an allocated chart to an absent one.
    mesh = (tripo.OUT / f'{key}-near.bin').read_bytes()
    fittings = Fittings(info['sha256']) if key == 'oak' else None
    base = fittings.mount(path, mesh, image) if fittings else image.resize((2048, 2048), Image.Resampling.LANCZOS)
    (path / 'base.jpg').write_bytes(tripo.jpeg(base))
    n, count = map(int, np.frombuffer(mesh, '<u4', 2))
    pos = np.frombuffer(mesh, '<f4', 3*n, 8).reshape(-1, 3)
    uv = np.frombuffer(mesh, '<f4', 2*n, 8+24*n).reshape(-1, 2)
    faces = np.frombuffer(mesh, '<u2', count, 8+32*n).reshape(-1, 3)
    assert len(mesh) == 8+32*n+count*2 and len(faces) == info['near'] and faces.max() < n
    links = coo_matrix((np.ones(count, 'u1'), (faces.ravel(), np.roll(faces, 1, axis=1).ravel())), shape=(n, n))
    groups, labels = csgraph.connected_components(links, directed=False)
    data = np.column_stack((pos, uv*4096))
    lo = np.full((groups, 5), np.inf)
    hi = -lo
    np.minimum.at(lo, labels, data)
    np.maximum.at(hi, labels, data)
    centres = (lo[:, :3]+hi[:, :3])*.5
    pages = []
    assert all(name != "base" for name, *_ in REGIONS[key])
    for name, focus, radius in REGIONS[key]:
        score = np.sum(((centres-focus)/radius)**2, axis=1)
        if name == 'knight':
            shield = np.sum(((centres-[.061, .543, .085])/[.075, .069, .043])**2, axis=1)
            score = np.minimum(score, shield)
        reserved = None
        if fittings:
            reserved = (Image.new('RGB', (2048, 2048), '#694a2a'), np.zeros(2048, dtype=int))
            detail = fittings.place(name, *reserved)
        page, coords = tripo.pack_charts(image, uv, labels, lo[:, 3:], hi[:, 3:], score, sparse=True, reserved=reserved)
        moved = coords[:, 0] <= 1
        delta = (coords*2048 - uv*4096)[moved]
        assert np.allclose(delta, np.rint(delta), atol=.001) and moved.any()
        coords[~moved] = -1
        assert np.all(moved[faces] == moved[faces[:, :1]])
        (path / f'{name}.jpg').write_bytes(tripo.jpeg(page))
        if fittings:
            coords = np.vstack([coords, detail])
        coords.astype('<f4').tofile(path / f'{name}.uv')
        pages.append(dict(name=name, charts=len(np.unique(labels[moved])), faces=int(moved[faces[:, 0]].sum())))
    if fittings:
        mesh = (path / 'oak-near.bin').read_bytes()
        info['near'] = int(np.frombuffer(mesh, '<u4', 2)[1])//3
        (path / 'oak.json').write_text(json.dumps(info))
    report = dict(near=hashlib.sha256(mesh).hexdigest(), source=info['sha256'], pages=pages)
    (path / 'pages.json').write_text(json.dumps(report, indent=2)+'\n')
    print(key, pages, flush=True)


if __name__ == '__main__':
    (OUT / 'color').mkdir(parents=True, exist_ok=True)
    for name in REGIONS:
        generate(name, '--reuse-color' not in sys.argv)
