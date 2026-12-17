"""Mount the production Cycles fittings on the smaller WGPP game LOD only."""
import hashlib
import json
from pathlib import Path

import meshoptimizer
import numpy as np
from PIL import Image

ROOT = Path('artifacts/white-oak/chased')


class Fittings:
    def __init__(self, source):
        meta = json.loads((ROOT / 'manifest.json').read_text())
        assert meta['layouts']['body']['bake']['source'] == source
        self.layouts = meta['layouts']
        self.parts = meta['fittings']['parts']
        n = meta['vertices']
        raw = (ROOT / 'geometry.bin').read_bytes()
        assert len(raw) == 40*n + 12*meta['triangles']
        pos = np.frombuffer(raw, '<f4', 3*n).reshape(-1, 3)
        normals = np.frombuffer(raw, '<f4', 3*n, 12*n).reshape(-1, 3)
        idx = np.frombuffer(raw, '<u4', offset=40*n).reshape(-1, 3)
        idx = idx[self.layouts['body']['bake']['low_triangles']:]
        # Keep the visor openings and island borders. Positions in the
        # production file are metric; Tripo staging uses unit height.
        out = np.empty(idx.size, '<u4')
        count = meshoptimizer.simplify(
            out, idx.ravel(), pos,
            target_index_count=46000*3, target_error=.003,
            options=meshoptimizer.SIMPLIFY_LOCK_BORDER)
        self.ids, faces = np.unique(out[:count], return_inverse=True)
        self.faces = faces.reshape(-1, 3)
        self.pos = pos[self.ids]/10
        self.normal = normals[self.ids]
        part = np.full(n, -1, 'i')
        start = 0
        for i, info in enumerate(self.parts):
            part[idx[start:start+info['LOW']]] = i
            start += info['LOW']
        self.part = part[self.ids]
        assert start == len(idx) and len(np.unique(self.part)) == len(self.parts)
        assert not np.ptp(self.part[self.faces], axis=1).any()
        print('Oak fittings:', len(self.pos), 'vertices,', len(self.faces), 'triangles')

    def place(self, name, page, heights):
        # A narrow strip holds all fittings on UV0; give only the relevant
        # pieces their full Cycles charts on the two specialist pages.
        file = ROOT / name / 'WhiteOak_BaseColor.png'
        with file.open('rb') as f:
            assert hashlib.file_digest(f, 'sha256').hexdigest() == self.layouts[name]['files'][file.name]
        source = Image.open(file)
        rects = json.loads((ROOT/name/'coverage.json').read_text())['fittings']
        coords = np.fromfile(ROOT/name/'uv.bin', '<f4').reshape(-1, 2)[self.ids]*4096
        dest = np.full_like(coords, -1)
        for i in sorted(range(len(rects)), key=lambda k: -rects[k][3]):
            part = self.parts[i]['part']
            if name != 'body' and name != ('horse' if part == 'horse' else 'knight'):
                continue
            u, v, w, h = rects[i]
            scale = .5 if name == 'body' else 1
            rect = source.crop((u-8, v-8, u+w+8, v+h+8))
            if scale != 1:
                rect = rect.resize(tuple(round(j*scale) for j in rect.size), Image.Resampling.LANCZOS)
            width, height = rect.size
            floors = np.lib.stride_tricks.sliding_window_view(heights, width).max(axis=1)
            x = int(floors.argmin()); y = int(floors[x])
            assert y+height <= 2048
            page.paste(rect, (x,y)); heights[x:x+width] = y+height
            mask = self.part == i
            local = (coords[mask]-[u-8,v-8])/[w+16,h+16]
            assert local.min() >= 0 and local.max() <= 1
            dest[mask] = (local*[width,height]+[x,y])/2048
        return dest

    def mount(self, path, data, image):
        base = Image.new('RGB', (2048, 2048))
        heights = np.zeros(2048, dtype=int)
        fitting_uv = self.place('body', base, heights)
        top = int(heights.max())+4
        assert top <= 200 and (fitting_uv >= 0).all()
        base.paste(image.resize((2048, 2048-top), Image.Resampling.LANCZOS), (0, top))
        for level in ('near', 'far'):
            raw = data if level == 'near' else Path('artifacts/tripo/out/oak-far.bin').read_bytes()
            n, count = map(int, np.frombuffer(raw, '<u4', 2))
            pos = np.frombuffer(raw, '<f4', 3*n, 8).reshape(-1,3)
            normal = np.frombuffer(raw, '<f4', 3*n, 8+12*n).reshape(-1,3)
            uv = np.frombuffer(raw, '<f4', 2*n, 8+24*n).reshape(-1,2).copy()
            uv[:,1] = (top+uv[:,1]*(2048-top))/2048
            idx = np.frombuffer(raw, '<u2', count, 8+32*n).reshape(-1,3)
            if level == 'near':
                pos = np.vstack([pos, self.pos]); normal = np.vstack([normal, self.normal])
                uv = np.vstack([uv, fitting_uv]); idx = np.vstack([idx, self.faces+n])
            assert idx.max() < len(pos) < 65536
            with (path / f'oak-{level}.bin').open('wb') as f:
                np.array([len(pos),idx.size], '<u4').tofile(f)
                for arr in [pos,normal,uv]: arr.astype('<f4').tofile(f)
                idx.astype('<u2').tofile(f)
        return base
