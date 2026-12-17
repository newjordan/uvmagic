# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2", "pillow>=11", "meshoptimizer==0.2.30a0", "scipy>=1.14"]
# ///
"""Extract matched UV-only test fixtures from the existing private masters."""
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'atelier'))
from tripo import Master, ROOT, reduce, groups, specialize, pack_charts

OUT = Path('artifacts/study/input')
# Each trial has exactly two alternatives. Regions rank UV islands offline;
# the run-time selector has no access to these regions or to the camera path.
REGIONS = {
    'oak': [('shield', 'White Oak', 'Heraldry', None, None),
            ('gold', 'Gold marble', 'Globe', [-.006, .078, .105], [.115, .085, .074])],
    'dial': [('dial', 'Solstice Dial', 'Hour marks', [0, .7, .23], [.24, .068, .16])],
    'dawn': [('dawn', 'Gate of Dawn', 'Sunrise', [0, .818, .125], [.21, .115, .075])],
}


def extract(key, trials):
    model = Master(ROOT / 'masters' / f'{key}.glb')
    with model.path.open('rb') as f:
        sha = hashlib.file_digest(f, 'sha256').hexdigest()
    ids, idx = next(reduce(model, [158000 if key == 'oak' else 36000]))
    pos, uv = model.pos[ids], model.uv[ids]
    labels = groups(model, ids)
    assert not np.ptp(labels[idx].reshape(-1, 3), axis=1).any(), 'cross-island triangle'
    data = np.column_stack((pos, uv*4096))
    lo = np.full((labels.max()+1, 5), np.inf)
    hi = -lo
    np.minimum.at(lo, labels, data)
    np.maximum.at(hi, labels, data)
    centers = (hi[:, :3]+lo[:, :3])*.5
    # Decode once, never introduce a second JPEG pass. Keep the exact source
    # orientation and the same simplification and seams for all three arms.
    image = model.image('baseColorTexture')
    image.save(OUT / f'{key}-4.png', compress_level=1)
    image.resize((2048, 2048), Image.Resampling.LANCZOS).save(OUT / f'{key}-2.png', compress_level=1)
    for name, title, label, center, radii in trials:
        if name == 'shield':
            page, custom = specialize(image, pos, uv, labels, True)
        else:
            score = np.sum(((centers - center) / radii)**2, axis=1)
            page, custom = pack_charts(image, uv, labels, lo[:, 3:], hi[:, 3:], score)
        page.save(OUT / f'{name}-feature.png', compress_level=1)
        with (OUT / f'{name}.bin').open('wb') as f:
            for arr in (pos, uv, custom):
                f.write(arr.astype('<f4').tobytes())
            f.write(idx.astype('<u4').tobytes())
        moved = np.any(custom != uv*.5, axis=1)
        assert moved.any() and not np.ptp(moved[idx].reshape(-1, 3).astype(int), axis=1).any()
        print(title, len(idx)//3, 'triangles;', len(np.unique(labels[moved])), 'native islands', flush=True)
        yield dict(id=name, title=title, feature=label, key=key, vertices=len(pos), triangles=len(idx)//3,
                   sourceSHA256=sha, islands=len(centers), nativeIslands=len(np.unique(labels[moved])))


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    fixtures = {item['id']: item for key, trials in REGIONS.items() for item in extract(key, trials)}
    (OUT/'fixtures.json').write_text(json.dumps([fixtures[k] for k in ('shield','dial','dawn','gold')], indent=2)+'\n')
