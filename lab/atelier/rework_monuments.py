# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2", "pillow>=11", "meshoptimizer==0.2.30a0", "scipy>=1.14"]
# ///
"""True 5M-triangle High-Poly -> Low-Poly BVH Normal/AO/Curvature Baker +
Nano Banana Piltover/Arcane PBR Rework for all 5 monuments."""
import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

sys.path.insert(0, str(Path(__file__).parent))
import tripo
from rework_oak import (
    bake_high_to_low,
    compute_lp_normals_and_tangents,
    load_baker,
    load_plate,
    rgb_to_hsv,
    rnm_blend,
    smoothstep,
    triplanar_sample,
)

ROOT = Path('artifacts/tripo')
REWORKED = ROOT / 'reworked'
MONUMENTS = ('dawn', 'orrery', 'gate', 'dial', 'prism')


def classify_monument(key, orig_rgb, orig_mr, pos):
    h, s, v = rgb_to_hsv(orig_rgb)
    orig_metal = orig_mr[..., 2]
    y = pos[..., 1]

    is_lapis = smoothstep(205.0, 222.0, h) * smoothstep(285.0, 268.0, h) * smoothstep(0.18, 0.34, s) * smoothstep(0.75, 0.55, v)
    is_cyan_crystal = smoothstep(158.0, 174.0, h) * smoothstep(222.0, 206.0, h) * smoothstep(0.24, 0.40, s)
    if key == 'prism':
        is_prism_spire = smoothstep(0.14, 0.21, y) * smoothstep(130.0, 155.0, h) * smoothstep(255.0, 235.0, h) * smoothstep(0.22, 0.36, s)
        is_cyan_crystal = np.maximum(is_cyan_crystal, is_prism_spire)
        is_lapis = is_lapis * (1.0 - is_prism_spire * 0.85)

    is_emerald = smoothstep(95.0, 115.0, h) * smoothstep(172.0, 154.0, h) * smoothstep(0.28, 0.46, s)

    if key == 'dawn':
        is_gold_color = smoothstep(26.0, 36.0, h) * smoothstep(62.0, 52.0, h) * smoothstep(0.32, 0.48, s) * smoothstep(0.25, 0.40, v)
        is_marble = smoothstep(0.46, 0.28, s) * smoothstep(0.30, 0.48, v) * (1.0 - is_lapis) * (1.0 - is_cyan_crystal) * (1.0 - is_emerald)
    else:
        is_gold_color = (
            smoothstep(22.0, 32.0, h) * smoothstep(68.0, 56.0, h)
            * np.clip(smoothstep(0.34, 0.50, s) + smoothstep(0.55, 0.78, orig_metal) * 0.45, 0.0, 1.0)
            * smoothstep(0.20, 0.34, v)
        )
        is_marble = (
            smoothstep(0.42, 0.24, s) * smoothstep(0.42, 0.60, v)
            * (1.0 - is_lapis) * (1.0 - is_cyan_crystal) * (1.0 - is_emerald)
        )

    filigree_bias = 0.55 if key == 'dawn' else (0.45 if key in ('orrery', 'dial', 'gate') else 0.50)
    is_gold_filigree = is_gold_color * filigree_bias
    is_gold_hammered = is_gold_color * (1.0 - filigree_bias)
    is_dark = smoothstep(0.22, 0.10, v) * (1.0 - is_lapis) * (1.0 - is_cyan_crystal)

    weights = {
        'prism_crystal': is_cyan_crystal * 2.8,
        'emerald_gem': is_emerald * 2.6,
        'lapis': is_lapis * 2.5,
        'alabaster': is_marble * 2.2,
        'gold_filigree': is_gold_filigree * 1.8,
        'gold_hammered': is_gold_hammered * 1.8,
        'steel': is_dark * 1.6,
    }
    total = sum(weights.values())
    unmatched = total < 0.05
    if unmatched.any():
        weights['alabaster'] = np.where(unmatched & (s < 0.35), 1.0, weights['alabaster'])
        weights['gold_hammered'] = np.where(unmatched & (s >= 0.35), 1.0, weights['gold_hammered'])
        total = sum(weights.values())
    total = np.maximum(total, 1e-6)
    for k in weights:
        weights[k] = (weights[k] / total).astype(np.float32)
    return weights


def process_monument(key, lib, plates, color_only=None):
    t0 = time.time()
    source = ROOT / 'masters' / f'{key}.glb'
    model = tripo.Master(source)
    S = 4096 if color_only else 2048

    orig_rgb = np.asarray(model.image('baseColorTexture').resize((S, S), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
    orig_mr = np.asarray(model.image('metallicRoughnessTexture').resize((S, S), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0

    # Decimate 5M high-poly -> 36k near low-poly & 5.5k far low-poly
    levels = list(tripo.reduce(model, [36000, 5500]))
    ids_near, idx_near = levels[0]
    pos_n = np.ascontiguousarray(model.pos[ids_near], dtype=np.float32)
    uv_n = np.ascontiguousarray(model.uv[ids_near], dtype=np.float32)
    idx_n = np.ascontiguousarray(idx_near, dtype=np.uint32)

    # Recompute clean angle-weighted smooth low-poly normals + explicit glTF VEC4 tangents
    lp_nrm_n, lp_tan_n = compute_lp_normals_and_tangents(pos_n, uv_n, idx_n)

    # TRUE 5M-tri High-Poly -> 36k Low-Poly BVH Normal, 20-ray AO, and High-Poly Curvature Bake!
    print(f'[{key:6s}] Baking {len(model.faces):,} HP tris -> {len(idx_n)//3:,} LP tris at {S}x{S}...', flush=True)
    out_pos, out_nrm_ws, out_nrm_ts, out_tan, out_bitan, out_ao, out_curv, _ = bake_high_to_low(
        lib, S,
        model.pos, model.normal, model.faces,
        pos_n, lp_nrm_n, lp_tan_n, uv_n, idx_n,
        cage_frac=0.015, ao_frac=0.085, ao_samples=20, dilate_iters=8,
    )

    weights = classify_monument(key, orig_rgb, orig_mr, out_pos)
    extent = float(np.max(pos_n.max(axis=0) - pos_n.min(axis=0)))
    sc = 1.0 / max(extent, 0.3)
    mat_spec = {
        'lapis':         (7.5 * sc,  0.38, 0.16, 0.06, 0.50, 0.34, 0.14),
        'prism_crystal': (9.5 * sc,  0.12, 0.08, 0.08, 0.56, 0.30, 0.28),
        'emerald_gem':   (14.0 * sc, 0.10, 0.08, 0.06, 0.52, 0.25, 0.24),
        'alabaster':     (8.5 * sc,  0.60, 0.14, 0.00, 0.44, 0.36, 0.14),
        'gold_hammered': (9.0 * sc,  0.28, 0.16, 0.91, 0.35, 0.28, 0.22),
        'gold_filigree': (18.0 * sc, 0.30, 0.20, 0.90, 0.58, 0.24, 0.24),
        'steel':         (12.0 * sc, 0.44, 0.18, 0.80, 0.45, 0.28, 0.18),
    }

    new_rgb = np.zeros((S, S, 3), dtype=np.float32)
    new_rough = np.zeros((S, S), dtype=np.float32)
    new_metal = np.zeros((S, S), dtype=np.float32)
    new_nrm_ts = np.zeros((S, S, 3), dtype=np.float32)

    orig_luma = 0.299 * orig_rgb[..., 0] + 0.587 * orig_rgb[..., 1] + 0.114 * orig_rgb[..., 2]
    macro_luma = gaussian_filter(orig_luma, sigma=3.5)

    strip = 256
    for y0 in range(0, S, strip):
        y1 = min(S, y0 + strip)
        sl = slice(y0, y1)
        H_s = y1 - y0
        N_pix = H_s * S

        pos_f = out_pos[sl].reshape(N_pix, 3)
        nrm_ws_f = out_nrm_ws[sl].reshape(N_pix, 3)
        nrm_ts_f = out_nrm_ts[sl].reshape(N_pix, 3)
        tan_f = out_tan[sl].reshape(N_pix, 3)
        bitan_f = out_bitan[sl].reshape(N_pix, 3)
        curv_f = out_curv[sl].reshape(N_pix)
        ao_f = out_ao[sl].reshape(N_pix)
        org_c = orig_rgb[sl].reshape(N_pix, 3)
        mac_l = macro_luma[sl].reshape(N_pix)

        acc_rgb = np.zeros((N_pix, 3), dtype=np.float32)
        acc_r = np.zeros(N_pix, dtype=np.float32)
        acc_m = np.zeros(N_pix, dtype=np.float32)
        acc_dp = np.zeros((N_pix, 3), dtype=np.float32)
        acc_edge = np.zeros(N_pix, dtype=np.float32)

        for name, (scale, r_base, r_var, met, n_str, tint_mix, edge_str) in mat_spec.items():
            w = weights[name][sl].reshape(N_pix)
            active = w > 0.005
            if not active.any():
                continue
            p_rgb, p_lvar, p_dp = triplanar_sample(plates[name], pos_f[active], nrm_ws_f[active], scale, n_str)
            if name == 'alabaster':
                fold = np.clip(0.84 + 0.28 * mac_l[active], 0.72, 1.12)[:, None]
                c_mod = np.clip((p_rgb * (1.0 - tint_mix) + org_c[active] * tint_mix) * fold, 0.0, 1.0)
            elif name == 'lapis':
                c_mod = np.clip(p_rgb * (1.0 - tint_mix) + org_c[active] * tint_mix * (1.0 + p_lvar[:, None] * 1.1), 0.0, 1.0)
            elif name == 'prism_crystal':
                c_mod = np.clip(p_rgb * 0.72 + org_c[active] * 0.28 * (1.0 + p_lvar[:, None] * 1.4), 0.0, 1.0)
            else:
                c_mod = np.clip(p_rgb * (1.0 - tint_mix) + org_c[active] * tint_mix * (1.0 + p_lvar[:, None] * 1.3), 0.0, 1.0)

            wa = w[active]
            acc_rgb[active] += c_mod * wa[:, None]
            acc_r[active] += np.clip(r_base - p_lvar * r_var * 2.0, 0.06, 0.96) * wa
            acc_m[active] += met * wa
            acc_dp[active] += p_dp * wa[:, None]
            acc_edge[active] += edge_str * wa

        crevice = np.clip(-curv_f, 0.0, 1.0)
        ao_factor = np.clip(ao_f * (1.0 - crevice * 0.30), 0.26, 1.0)
        shadow_tint = np.array([0.16, 0.14, 0.14], dtype=np.float32)
        acc_rgb = acc_rgb * ao_factor[:, None] + shadow_tint * (1.0 - ao_factor[:, None]) * acc_rgb * 0.35

        edge = np.clip(curv_f - 0.08, 0.0, 1.0) * acc_edge
        edge_color = np.where(acc_m[:, None] > 0.5, np.array([1.0, 0.95, 0.80], dtype=np.float32), np.array([0.96, 0.95, 0.90], dtype=np.float32))
        acc_rgb = np.clip(acc_rgb + edge[:, None] * edge_color * 0.46, 0.0, 1.0)
        acc_r = np.clip(acc_r + crevice * 0.14 + (1.0 - ao_f) * 0.12, 0.06, 0.96)

        du_ts = np.sum(acc_dp * tan_f, axis=1)
        dv_ts = np.sum(acc_dp * bitan_f, axis=1)
        n_ts = rnm_blend(nrm_ts_f, du_ts, dv_ts)

        new_rgb[sl] = acc_rgb.reshape(H_s, S, 3)
        new_rough[sl] = acc_r.reshape(H_s, S)
        new_metal[sl] = acc_m.reshape(H_s, S)
        new_nrm_ts[sl] = n_ts.reshape(H_s, S, 3)

    im_base = Image.fromarray(np.clip(new_rgb * 255.0 + 0.5, 0, 255).astype(np.uint8), 'RGB')
    if color_only:
        # Feed the camera pages from the full bake without replacing a shipped LOD.
        im_base.save(color_only / f'{key}.png', compress_level=1)
        print(f'Finished {source.stem}: {S}² colour master in {time.time()-t0:.1f}s', flush=True)
        return
    mr_u8 = np.zeros((S, S, 3), dtype=np.uint8)
    mr_u8[..., 0] = np.clip(out_ao * 255.0 + 0.5, 0, 255).astype(np.uint8)
    mr_u8[..., 1] = np.clip(new_rough * 255.0 + 0.5, 0, 255).astype(np.uint8)
    mr_u8[..., 2] = np.clip(new_metal * 255.0 + 0.5, 0, 255).astype(np.uint8)
    im_mr = Image.fromarray(mr_u8, 'RGB')
    im_nrm = Image.fromarray(np.clip((new_nrm_ts * 0.5 + 0.5) * 255.0 + 0.5, 0, 255).astype(np.uint8), 'RGB')

    base_jpg = tripo.jpeg(im_base)
    pbr = [tripo.jpeg(im_mr), tripo.jpeg(im_nrm)]
    meta = {
        'provider': 'Tripo Studio',
        'rework': '5M High-Poly -> Low-Poly BVH Normal/AO Bake + Nano Banana Piltover/Arcane PBR',
        'source': model.doc['nodes'][0]['name'],
        'sourceFaces': len(model.faces),
        'sha256': hashlib.file_digest(source.open('rb'), 'sha256').hexdigest(),
    }

    (ROOT / 'out' / f'{key}.jpg').write_bytes(base_jpg)
    for level, (ids, indices) in zip(('near', 'far'), levels):
        assert 0 < len(ids) < 65536
        pos_l, uv_l = model.pos[ids], model.uv[ids]
        if level == 'near':
            nrm_l, tan_l = lp_nrm_n, lp_tan_n
            tripo.glb(ROOT / 'game' / f'{key}.glb', tripo.NAMES[key], pos_l, nrm_l, indices, [('Base', base_jpg, uv_l)], pbr, meta, tangents=tan_l)
        else:
            nrm_l, _ = compute_lp_normals_and_tangents(pos_l, uv_l, indices)
        meta[level] = len(indices) // 3
        with (ROOT / 'out' / f'{key}-{level}.bin').open('wb') as file:
            file.write(np.array([len(ids), len(indices)], dtype='<u4').tobytes())
            for a in (pos_l, nrm_l, uv_l):
                file.write(a.astype('<f4').tobytes())
            file.write(indices.astype('<u2').tobytes())
    (ROOT / 'out' / f'{key}.json').write_text(json.dumps(meta) + '\n')
    print(f'[{key:6s}] Done in {time.time()-t0:.1f}s | AO={out_ao.mean():.2f} rough={new_rough.mean():.2f} metal={new_metal.mean():.2f}', flush=True)


def run(targets=None, color_only=None):
    REWORKED.mkdir(parents=True, exist_ok=True)
    lib = load_baker()
    plate_names = ('lapis', 'prism_crystal', 'emerald_gem', 'alabaster', 'gold_hammered', 'gold_filigree', 'steel')
    plates = {k: load_plate(k, size=1024) for k in plate_names}
    for key in targets or MONUMENTS:
        process_monument(key, lib, plates, color_only)


if __name__ == '__main__':
    run(sys.argv[1:])
