# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2", "pillow>=11", "meshoptimizer==0.2.30a0", "scipy>=1.14"]
# ///
"""True 5M-triangle High-Poly -> Low-Poly BVH Normal/AO/Curvature Baker +
Nano Banana Arcane / League of Legends 4K PBR Texture Rework for White Oak."""
import ctypes
import hashlib
import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

sys.path.insert(0, str(Path(__file__).parent))
import tripo

ROOT = Path('artifacts/tripo')
PLATES = ROOT / 'plates'
REWORKED = ROOT / 'reworked'
BAKER_SO = Path(__file__).parent / '_bake_hp_to_lp.so'
BAKER_CPP = Path(__file__).parent / 'bake_hp_to_lp.cpp'


def load_baker():
    if not BAKER_SO.exists() or BAKER_CPP.stat().st_mtime > BAKER_SO.stat().st_mtime:
        subprocess.run(
            ['g++', '-O3', '-fopenmp', '-march=native', '-shared', '-fPIC',
             str(BAKER_CPP), '-o', str(BAKER_SO), '-lm'],
            check=True,
        )
    lib = ctypes.CDLL(str(BAKER_SO))
    f_ptr = ctypes.POINTER(ctypes.c_float)
    u32_ptr = ctypes.POINTER(ctypes.c_uint32)
    u8_ptr = ctypes.POINTER(ctypes.c_uint8)
    lib.bake_hp_to_lp.argtypes = [
        ctypes.c_int, ctypes.c_int,
        f_ptr, f_ptr, u32_ptr, ctypes.c_uint32,
        f_ptr, f_ptr, f_ptr, f_ptr, u32_ptr, ctypes.c_uint32,
        ctypes.c_float, ctypes.c_float, ctypes.c_int, ctypes.c_int,
        f_ptr, f_ptr, f_ptr, f_ptr, f_ptr, f_ptr, f_ptr, u8_ptr,
    ]
    return lib


def compute_lp_normals_and_tangents(pos, uv, indices):
    """Recompute clean angle-weighted welded smooth low-poly normals and glTF VEC4 tangents."""
    pos = np.ascontiguousarray(pos, dtype=np.float32)
    uv = np.ascontiguousarray(uv, dtype=np.float32)
    faces = indices.reshape(-1, 3)
    i0, i1, i2 = faces[:, 0], faces[:, 1], faces[:, 2]
    V = len(pos)

    # 1. Weld identical 3D positions so UV seams never create hard normal creases
    qpos = np.round(pos * 20000.0).astype(np.int64)
    keys = (qpos[:, 0] + 100000) + (qpos[:, 1] + 100000) * 200003 + (qpos[:, 2] + 100000) * 40001200009
    _, inv_weld = np.unique(keys, return_inverse=True)
    W_cnt = int(inv_weld.max()) + 1

    p0, p1, p2 = pos[i0], pos[i1], pos[i2]
    e01 = p1 - p0
    e02 = p2 - p0
    e12 = p2 - p1
    fn = np.cross(e01, e02)
    fn_len = np.linalg.norm(fn, axis=1, keepdims=True)
    fn_unit = fn / np.maximum(fn_len, 1e-12)

    # Corner angles for smooth angle-weighted vertex normals
    def corner_angle(a, b):
        la = np.linalg.norm(a, axis=1)
        lb = np.linalg.norm(b, axis=1)
        cos_t = np.sum(a * b, axis=1) / np.maximum(la * lb, 1e-12)
        return np.arccos(np.clip(cos_t, -1.0, 1.0))

    a0 = corner_angle(e01, e02)
    a1 = corner_angle(-e01, e12)
    a2 = corner_angle(-e02, -e12)

    wn = np.zeros((W_cnt, 3), dtype=np.float32)
    np.add.at(wn, inv_weld[i0], fn_unit * a0[:, None])
    np.add.at(wn, inv_weld[i1], fn_unit * a1[:, None])
    np.add.at(wn, inv_weld[i2], fn_unit * a2[:, None])
    wn_len = np.linalg.norm(wn, axis=1, keepdims=True)
    wn = np.where(wn_len > 1e-8, wn / np.maximum(wn_len, 1e-8), np.array([0.0, 1.0, 0.0], dtype=np.float32))
    lp_nrm = np.ascontiguousarray(wn[inv_weld], dtype=np.float32)

    # 2. Per-vertex tangents (glTF 2.0 VEC4: xyz + handedness sign w)
    uv0, uv1, uv2 = uv[i0], uv[i1], uv[i2]
    du1, du2 = uv1[:, 0] - uv0[:, 0], uv2[:, 0] - uv0[:, 0]
    dv1, dv2 = uv1[:, 1] - uv0[:, 1], uv2[:, 1] - uv0[:, 1]
    det = du1 * dv2 - du2 * dv1
    inv_det = np.where(np.abs(det) > 1e-10, 1.0 / np.where(np.abs(det) > 1e-10, det, 1.0), 0.0)
    ft = (e01 * dv2[:, None] - e02 * dv1[:, None]) * inv_det[:, None]
    fb = (e02 * du1[:, None] - e01 * du2[:, None]) * inv_det[:, None]

    tan_acc = np.zeros((V, 3), dtype=np.float32)
    bitan_acc = np.zeros((V, 3), dtype=np.float32)
    for iv in (i0, i1, i2):
        np.add.at(tan_acc, iv, ft)
        np.add.at(bitan_acc, iv, fb)

    dot_nt = np.sum(lp_nrm * tan_acc, axis=1, keepdims=True)
    t_orth = tan_acc - dot_nt * lp_nrm
    t_len = np.linalg.norm(t_orth, axis=1, keepdims=True)
    fallback = np.cross(lp_nrm, np.where(np.abs(lp_nrm[:, 1:2]) < 0.9, [0, 1, 0], [1, 0, 0]))
    fallback /= np.maximum(np.linalg.norm(fallback, axis=1, keepdims=True), 1e-8)
    t_unit = np.where(t_len > 1e-6, t_orth / np.maximum(t_len, 1e-8), fallback)
    cross_nt = np.cross(lp_nrm, t_unit)
    sgn = np.where(np.sum(cross_nt * bitan_acc, axis=1, keepdims=True) < 0.0, -1.0, 1.0).astype(np.float32)
    lp_tan = np.ascontiguousarray(np.concatenate([t_unit.astype(np.float32), sgn], axis=1), dtype=np.float32)
    return lp_nrm, lp_tan


def bake_high_to_low(lib, S, hp_pos, hp_nrm, hp_idx, lp_pos, lp_nrm, lp_tan, lp_uv, lp_idx,
                     cage_frac=0.012, ao_frac=0.09, ao_samples=24, dilate_iters=10):
    """Run the 32-thread C++ BVH high-poly -> low-poly normal, AO, and curvature bake."""
    hp_pos_c = np.ascontiguousarray(hp_pos, dtype=np.float32)
    hp_nrm_c = np.ascontiguousarray(hp_nrm, dtype=np.float32)
    hp_idx_c = np.ascontiguousarray(hp_idx.ravel(), dtype=np.uint32)
    lp_pos_c = np.ascontiguousarray(lp_pos, dtype=np.float32)
    lp_nrm_c = np.ascontiguousarray(lp_nrm, dtype=np.float32)
    lp_tan_c = np.ascontiguousarray(lp_tan, dtype=np.float32)
    lp_uv_c = np.ascontiguousarray(lp_uv, dtype=np.float32)
    lp_idx_c = np.ascontiguousarray(lp_idx.ravel(), dtype=np.uint32)

    extent = float(np.max(lp_pos_c.max(axis=0) - lp_pos_c.min(axis=0)))
    cage_dist = extent * cage_frac
    ao_radius = extent * ao_frac

    out_pos = np.zeros((S, S, 3), dtype=np.float32)
    out_nrm_ws = np.zeros((S, S, 3), dtype=np.float32)
    out_nrm_ts = np.zeros((S, S, 3), dtype=np.float32)
    out_tan = np.zeros((S, S, 3), dtype=np.float32)
    out_bitan = np.zeros((S, S, 3), dtype=np.float32)
    out_ao = np.ones((S, S), dtype=np.float32)
    out_curv = np.zeros((S, S), dtype=np.float32)
    out_mask = np.zeros((S, S), dtype=np.uint8)

    lib.bake_hp_to_lp(
        S, S,
        hp_pos_c.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        hp_nrm_c.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        hp_idx_c.ctypes.data_as(ctypes.POINTER(ctypes.c_uint32)),
        len(hp_idx_c) // 3,
        lp_pos_c.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        lp_nrm_c.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        lp_tan_c.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        lp_uv_c.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        lp_idx_c.ctypes.data_as(ctypes.POINTER(ctypes.c_uint32)),
        len(lp_idx_c) // 3,
        ctypes.c_float(cage_dist), ctypes.c_float(ao_radius),
        ctypes.c_int(ao_samples), ctypes.c_int(dilate_iters),
        out_pos.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        out_nrm_ws.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        out_nrm_ts.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        out_tan.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        out_bitan.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        out_ao.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        out_curv.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
        out_mask.ctypes.data_as(ctypes.POINTER(ctypes.c_uint8)),
    )
    out_nrm_ws /= np.maximum(np.linalg.norm(out_nrm_ws, axis=-1, keepdims=True), 1e-8)
    out_nrm_ts /= np.maximum(np.linalg.norm(out_nrm_ts, axis=-1, keepdims=True), 1e-8)
    out_tan /= np.maximum(np.linalg.norm(out_tan, axis=-1, keepdims=True), 1e-8)
    out_bitan /= np.maximum(np.linalg.norm(out_bitan, axis=-1, keepdims=True), 1e-8)
    return out_pos, out_nrm_ws, out_nrm_ts, out_tan, out_bitan, out_ao, out_curv, out_mask


def rnm_blend(base_ts, mic_dx, mic_dy):
    """Reoriented Normal Mapping (RNM): layer tangent-space micro-normals cleanly
    on top of the 5M->low-poly baked tangent-space normal without crushing bevels."""
    mic_z = np.sqrt(np.maximum(0.05, 1.0 - np.clip(mic_dx * mic_dx + mic_dy * mic_dy, 0.0, 0.95)))
    tx, ty, tz = base_ts[:, 0], base_ts[:, 1], base_ts[:, 2] + 1.0
    ux, uy, uz = -mic_dx, -mic_dy, mic_z
    dot_tu = (tx * ux + ty * uy + tz * uz) / np.maximum(tz, 0.1)
    rx = tx * dot_tu - ux
    ry = ty * dot_tu - uy
    rz = np.maximum(tz * dot_tu - uz, 0.05)
    rl = np.sqrt(rx * rx + ry * ry + rz * rz) + 1e-8
    return np.stack([rx / rl, ry / rl, rz / rl], axis=1)


def load_plate(name, size=1024):
    """Load a Nano Banana plate and compute seamless height derivatives."""
    im = Image.open(PLATES / f'{name}.jpg').convert('RGB')
    if im.size != (size, size):
        im = im.resize((size, size), Image.Resampling.LANCZOS)
    rgb = np.asarray(im, dtype=np.float32) / 255.0
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    dx = (np.roll(luma, -1, axis=1) - np.roll(luma, 1, axis=1)) * 0.5
    dy = (np.roll(luma, -1, axis=0) - np.roll(luma, 1, axis=0)) * 0.5
    luma_s = gaussian_filter(luma, sigma=1.4, mode='wrap')
    dx = dx * 0.65 + (np.roll(luma_s, -1, axis=1) - np.roll(luma_s, 1, axis=1)) * 0.85
    dy = dy * 0.65 + (np.roll(luma_s, -1, axis=0) - np.roll(luma_s, 1, axis=0)) * 0.85
    return {
        'rgb': rgb, 'luma': luma, 'mean_luma': float(luma.mean()),
        'dx': dx.astype(np.float32), 'dy': dy.astype(np.float32),
    }


def sample_bilinear(tex, u, v):
    H, W = tex.shape[:2]
    x = (u % 1.0) * W
    y = (v % 1.0) * H
    x0 = np.floor(x).astype(np.int32) % W
    y0 = np.floor(y).astype(np.int32) % H
    x1 = (x0 + 1) % W
    y1 = (y0 + 1) % H
    fx = (x - np.floor(x)).astype(np.float32)
    fy = (y - np.floor(y)).astype(np.float32)
    if tex.ndim == 3:
        fx = fx[:, None]
        fy = fy[:, None]
    return (tex[y0, x0] * (1 - fx) + tex[y0, x1] * fx) * (1 - fy) + (tex[y1, x0] * (1 - fx) + tex[y1, x1] * fx) * fy


def triplanar_sample(plate, pos_flat, nrm_flat, scale, normal_strength):
    an = np.abs(nrm_flat)
    w = np.power(an, 4.0)
    w /= np.sum(w, axis=1, keepdims=True) + 1e-8
    wx, wy, wz = w[:, 0], w[:, 1], w[:, 2]
    px, py, pz = pos_flat[:, 0] * scale, pos_flat[:, 1] * scale, pos_flat[:, 2] * scale

    rgb = (sample_bilinear(plate['rgb'], pz, py) * wx[:, None]
           + sample_bilinear(plate['rgb'], px, pz) * wy[:, None]
           + sample_bilinear(plate['rgb'], px, py) * wz[:, None])

    dx_x, dy_x = sample_bilinear(plate['dx'], pz, py), sample_bilinear(plate['dy'], pz, py)
    dx_y, dy_y = sample_bilinear(plate['dx'], px, pz), sample_bilinear(plate['dy'], px, pz)
    dx_z, dy_z = sample_bilinear(plate['dx'], px, py), sample_bilinear(plate['dy'], px, py)

    sx = np.where(nrm_flat[:, 0] >= 0, 1.0, -1.0)
    sy = np.where(nrm_flat[:, 1] >= 0, 1.0, -1.0)
    sz = np.where(nrm_flat[:, 2] >= 0, 1.0, -1.0)

    dp = np.zeros_like(nrm_flat)
    dp[:, 1] -= dy_x * wx
    dp[:, 2] -= dx_x * wx * sx
    dp[:, 0] -= dx_y * wy
    dp[:, 2] -= dy_y * wy * sy
    dp[:, 0] -= dx_z * wz * sz
    dp[:, 1] -= dy_z * wz
    dp -= np.sum(dp * nrm_flat, axis=1, keepdims=True) * nrm_flat
    dp *= normal_strength

    luma_var = (0.299 * rgb[:, 0] + 0.587 * rgb[:, 1] + 0.114 * rgb[:, 2]) - plate['mean_luma']
    return rgb, luma_var, dp


def rgb_to_hsv(rgb):
    mx = rgb.max(axis=-1)
    mn = rgb.min(axis=-1)
    df = mx - mn
    h = np.zeros_like(mx)
    nz = df > 1e-4
    rm = (mx == rgb[..., 0]) & nz
    gm = (mx == rgb[..., 1]) & nz
    bm = (mx == rgb[..., 2]) & nz
    h[rm] = ((rgb[rm, 1] - rgb[rm, 2]) / df[rm]) % 6.0
    h[gm] = ((rgb[gm, 2] - rgb[gm, 0]) / df[gm]) + 2.0
    h[bm] = ((rgb[bm, 0] - rgb[bm, 1]) / df[bm]) + 4.0
    h = (h * 60.0) % 360.0
    s = np.where(mx > 1e-4, df / np.maximum(mx, 1e-4), 0.0)
    return h, s, mx


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def classify_materials(orig_rgb, orig_mr, pos):
    h, s, v = rgb_to_hsv(orig_rgb)
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]

    in_globe = smoothstep(0.282, 0.255, y)
    in_plume = smoothstep(0.678, 0.708, y) * smoothstep(-0.025, 0.005, x)
    in_sword = smoothstep(0.655, 0.685, y) * smoothstep(-0.005, -0.035, x)
    in_shield = (
        smoothstep(0.025, 0.055, z)
        * smoothstep(0.43, 0.46, y) * smoothstep(0.65, 0.61, y)
        * smoothstep(-0.03, 0.00, x) * smoothstep(0.15, 0.12, x)
    )
    in_helm = (
        smoothstep(0.585, 0.605, y) * smoothstep(0.715, 0.690, y)
        * smoothstep(-0.035, -0.015, x) * smoothstep(0.065, 0.045, x)
        * smoothstep(-0.045, -0.020, z) * smoothstep(0.060, 0.035, z)
    )
    in_fetlock = smoothstep(0.268, 0.288, y) * smoothstep(0.375, 0.335, y)
    in_tail = smoothstep(0.060, 0.095, x) * smoothstep(0.27, 0.30, y) * smoothstep(0.54, 0.48, y)
    in_neck_mane = (
        smoothstep(-0.020, -0.055, x) * smoothstep(-0.165, -0.125, x)
        * smoothstep(0.44, 0.48, y) * smoothstep(0.71, 0.66, y)
        * smoothstep(-0.08, -0.04, z) * smoothstep(0.09, 0.05, z)
    )

    is_green_hue = smoothstep(75.0, 95.0, h) * smoothstep(175.0, 155.0, h)
    is_bright_gem = is_green_hue * smoothstep(0.54, 0.72, s) * smoothstep(0.36, 0.50, v) * (1.0 - in_plume)
    is_green_cloth = is_green_hue * smoothstep(0.22, 0.38, s) * smoothstep(0.10, 0.19, v) * (1.0 - is_bright_gem) * (1.0 - in_plume) * (1.0 - in_globe)
    is_dark = smoothstep(0.22, 0.12, v)
    is_dark_cloth = is_dark * (1.0 - in_plume) * (1.0 - in_globe) * (1.0 - in_helm * 0.75) * (1.0 - in_sword)

    is_red_brown = (smoothstep(32.0, 22.0, h) + smoothstep(345.0, 355.0, h)) * smoothstep(0.32, 0.48, s) * smoothstep(0.68, 0.46, v)
    is_horse = np.clip(is_red_brown, 0.0, 1.0) * (1.0 - in_globe) * (1.0 - in_plume) * (1.0 - in_sword) * (1.0 - is_dark_cloth)
    is_white_oak = in_shield * smoothstep(0.36, 0.20, s) * smoothstep(0.40, 0.56, v)
    is_sword_steel = in_sword * smoothstep(0.34, 0.16, s) * smoothstep(0.42, 0.58, v)

    is_neutral_metal = smoothstep(0.48, 0.28, s) * smoothstep(0.14, 0.24, v) * smoothstep(0.86, 0.70, v)
    is_helm_steel = in_helm * smoothstep(0.54, 0.34, s) * smoothstep(0.08, 0.18, v)
    is_pedestal_steel = in_globe * is_dark
    is_steel = np.clip(
        is_sword_steel + is_helm_steel
        + is_neutral_metal * (1.0 - in_plume) * (1.0 - in_globe) * (1.0 - in_shield * 0.85) * (1.0 - in_tail) * (1.0 - in_fetlock)
        + is_pedestal_steel,
        0.0, 1.0,
    )

    is_warm_gold_hue = smoothstep(24.0, 32.0, h) * smoothstep(64.0, 54.0, h) * smoothstep(0.22, 0.36, s) * smoothstep(0.20, 0.32, v)
    mane_pale_hair = smoothstep(0.72, 0.52, s) * smoothstep(0.32, 0.48, v)
    mane_zone = np.clip(in_tail + in_fetlock + in_neck_mane, 0.0, 1.0)
    is_mane = np.clip(
        is_warm_gold_hue
        * (1.0 - in_globe) * (1.0 - in_plume) * (1.0 - in_sword) * (1.0 - in_helm) * (1.0 - in_shield)
        * np.clip(mane_zone * (0.45 + 0.55 * mane_pale_hair) + in_tail * 0.65 + in_fetlock * 0.65, 0.0, 1.0),
        0.0, 1.0,
    )

    is_gold_all = is_warm_gold_hue * (1.0 - is_mane) * (1.0 - in_plume) * (1.0 - is_horse * 0.85) * (1.0 - is_steel * 0.65)
    in_globe_belt = in_globe * smoothstep(0.11, 0.135, y) * smoothstep(0.21, 0.185, y)
    filigree_zone = np.clip(
        in_shield * 0.9 + in_sword * 0.9 + in_helm * 0.75 + in_globe_belt
        + smoothstep(0.35, 0.42, y) * smoothstep(0.62, 0.56, y) * 0.55,
        0.0, 1.0,
    )
    is_gold_filigree = is_gold_all * filigree_zone * 0.72
    is_gold_hammered = is_gold_all * (1.0 - filigree_zone * 0.72)

    weights = {
        'emerald_gem': is_bright_gem * 2.8,
        'feather_plume': in_plume * 2.4,
        'white_oak': is_white_oak * 2.8,
        'emerald_cloth': is_green_cloth * 2.2,
        'dark_cloth': is_dark_cloth * 2.4,
        'horse_coat': is_horse * 2.0,
        'mane': is_mane * 2.2,
        'steel': is_steel * 1.9,
        'gold_filigree': is_gold_filigree * 1.6,
        'gold_hammered': is_gold_hammered * 1.6,
    }
    total = sum(weights.values())
    unmatched = total < 0.05
    if unmatched.any():
        weights['gold_hammered'] = np.where(unmatched & (v >= 0.25), 1.0, weights['gold_hammered'])
        weights['dark_cloth'] = np.where(unmatched & (v < 0.25), 1.0, weights['dark_cloth'])
        total = sum(weights.values())
    total = np.maximum(total, 1e-6)
    for k in weights:
        weights[k] = (weights[k] / total).astype(np.float32)
    return weights


def run(color_only=None):
    t0 = time.time()
    REWORKED.mkdir(parents=True, exist_ok=True)
    source = ROOT / 'masters' / 'oak.glb'
    model = tripo.Master(source)
    print(f'Loaded 5M-tri high-poly master oak.glb: {len(model.faces):,} faces ({time.time()-t0:.1f}s)', flush=True)

    orig_rgb = np.asarray(model.image('baseColorTexture'), dtype=np.float32) / 255.0
    orig_mr = np.asarray(model.image('metallicRoughnessTexture'), dtype=np.float32) / 255.0

    # Reduce 5M high-poly -> low-poly targets: 65k hero (clean low-poly!), 41k near, 8.5k far
    levels = list(tripo.reduce(model, [65000, 41000, 8500]))
    ids_hero, idx_hero = levels[0]
    pos_h = np.ascontiguousarray(model.pos[ids_hero], dtype=np.float32)
    uv_h = np.ascontiguousarray(model.uv[ids_hero], dtype=np.float32)
    idx_h = np.ascontiguousarray(idx_hero, dtype=np.uint32)

    # Recompute clean smooth low-poly normals & explicit glTF VEC4 tangents!
    lp_nrm_h, lp_tan_h = compute_lp_normals_and_tangents(pos_h, uv_h, idx_h)
    print(f'Low-poly hero: {len(pos_h):,} verts, {len(idx_h)//3:,} tris (recomputed smooth normals + tangents, {time.time()-t0:.1f}s)', flush=True)

    # TRUE 5M-tri High-Poly -> Low-Poly BVH Normal, 24-ray AO, and High-Poly Curvature Bake at 4K!
    S = 4096
    lib = load_baker()
    out_pos, out_nrm_ws, out_nrm_ts, out_tan, out_bitan, out_ao, out_curv, _ = bake_high_to_low(
        lib, S,
        model.pos, model.normal, model.faces,
        pos_h, lp_nrm_h, lp_tan_h, uv_h, idx_h,
        cage_frac=0.012, ao_frac=0.08, ao_samples=20, dilate_iters=8,
    )
    print(f'5M->65k High-to-Low 4K bake complete! AO mean={out_ao.mean():.2f} ({time.time()-t0:.1f}s)', flush=True)

    plate_names = [
        'emerald_cloth', 'dark_cloth', 'steel', 'gold_hammered', 'gold_filigree',
        'horse_coat', 'mane', 'white_oak', 'emerald_gem', 'feather_plume',
    ]
    plates = {k: load_plate(k, size=1024) for k in plate_names}
    weights = classify_materials(orig_rgb, orig_mr, out_pos)

    mat_spec = {
        'emerald_cloth': (28.0, 0.86, 0.12, 0.00, 0.58, 0.20, 0.06),
        'dark_cloth':    (28.0, 0.89, 0.10, 0.00, 0.52, 0.18, 0.05),
        'steel':         (24.0, 0.36, 0.22, 0.88, 0.50, 0.20, 0.26),
        'gold_hammered': (16.0, 0.30, 0.16, 0.92, 0.36, 0.24, 0.20),
        'gold_filigree': (34.0, 0.30, 0.20, 0.91, 0.62, 0.18, 0.24),
        'horse_coat':    (24.0, 0.74, 0.14, 0.00, 0.44, 0.32, 0.04),
        'mane':          (18.0, 0.64, 0.16, 0.00, 0.50, 0.22, 0.08),
        'white_oak':     (32.0, 0.56, 0.16, 0.04, 0.55, 0.22, 0.18),
        'emerald_gem':   (38.0, 0.10, 0.08, 0.06, 0.55, 0.18, 0.25),
        'feather_plume': (22.0, 0.82, 0.12, 0.00, 0.46, 0.70, 0.06),
    }

    new_rgb = np.zeros((S, S, 3), dtype=np.float32)
    new_rough = np.zeros((S, S), dtype=np.float32)
    new_metal = np.zeros((S, S), dtype=np.float32)
    new_nrm_ts = np.zeros((S, S, 3), dtype=np.float32)

    orig_luma_full = 0.299 * orig_rgb[..., 0] + 0.587 * orig_rgb[..., 1] + 0.114 * orig_rgb[..., 2]
    macro_luma = gaussian_filter(orig_luma_full, sigma=6.0)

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

        for name in plate_names:
            w = weights[name][sl].reshape(N_pix)
            active = w > 0.005
            if not active.any():
                continue
            scale, r_base, r_var, met, n_str, tint_mix, edge_str = mat_spec[name]
            p_rgb, p_lvar, p_dp = triplanar_sample(plates[name], pos_f[active], nrm_ws_f[active], scale, n_str)

            if name == 'feather_plume':
                c_mod = np.clip(org_c[active] * (p_rgb / 0.72), 0.0, 1.0)
            elif name in ('emerald_cloth', 'dark_cloth'):
                fold_mod = np.clip(0.84 + 0.32 * mac_l[active], 0.68, 1.15)[:, None]
                c_mod = np.clip(p_rgb * (1.0 - tint_mix) + org_c[active] * tint_mix, 0.0, 1.0) * fold_mod
            elif name == 'white_oak':
                c_mod = np.clip(p_rgb * 0.85 + org_c[active] * 0.15, 0.0, 1.0)
            elif name == 'steel':
                org_v = org_c[active].max(axis=1, keepdims=True)
                lift = np.clip(0.95 + 0.65 * smoothstep(0.30, 0.72, org_v), 0.90, 1.55)
                cool_steel = np.clip(p_rgb * lift * np.array([0.96, 1.0, 1.06], dtype=np.float32), 0.0, 1.0)
                c_mod = np.clip(cool_steel * (1.0 - tint_mix) + org_c[active] * tint_mix * (1.0 + p_lvar[:, None] * 1.3), 0.0, 1.0)
            else:
                c_mod = np.clip(p_rgb * (1.0 - tint_mix) + org_c[active] * tint_mix * (1.0 + p_lvar[:, None] * 1.4), 0.0, 1.0)

            wa = w[active]
            acc_rgb[active] += c_mod * wa[:, None]
            acc_r[active] += np.clip(r_base - p_lvar * r_var * 2.2, 0.06, 0.96) * wa
            acc_m[active] += met * wa
            acc_dp[active] += p_dp * wa[:, None]
            acc_edge[active] += edge_str * wa

        # Arcane lookdev: TRUE raytraced 5M-tri AO + high-poly curvature edge catches!
        crevice = np.clip(-curv_f, 0.0, 1.0)
        ao_factor = np.clip(ao_f * (1.0 - crevice * 0.32), 0.24, 1.0)
        shadow_tint = np.array([0.15, 0.13, 0.15], dtype=np.float32)
        acc_rgb = acc_rgb * ao_factor[:, None] + shadow_tint * (1.0 - ao_factor[:, None]) * acc_rgb * 0.35

        edge = np.clip(curv_f - 0.08, 0.0, 1.0) * acc_edge
        edge_color = np.where(acc_m[:, None] > 0.5, np.array([1.0, 0.94, 0.80], dtype=np.float32), np.array([0.92, 0.90, 0.82], dtype=np.float32))
        acc_rgb = np.clip(acc_rgb + edge[:, None] * edge_color * 0.48, 0.0, 1.0)
        acc_r = np.clip(acc_r + crevice * 0.14 + (1.0 - ao_f) * 0.12, 0.06, 0.96)

        # RNM blend: TRUE 5M->low-poly baked tangent-space normal + Nano Banana micro-normals!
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
        im_base.save(color_only / 'oak.png', compress_level=1)
        print(f'Finished {source.stem}: {S}² colour master in {time.time()-t0:.1f}s', flush=True)
        return
    mr_u8 = np.zeros((S, S, 3), dtype=np.uint8)
    mr_u8[..., 0] = np.clip(out_ao * 255.0 + 0.5, 0, 255).astype(np.uint8)
    mr_u8[..., 1] = np.clip(new_rough * 255.0 + 0.5, 0, 255).astype(np.uint8)
    mr_u8[..., 2] = np.clip(new_metal * 255.0 + 0.5, 0, 255).astype(np.uint8)
    im_mr = Image.fromarray(mr_u8, 'RGB')
    im_nrm = Image.fromarray(np.clip((new_nrm_ts * 0.5 + 0.5) * 255.0 + 0.5, 0, 255).astype(np.uint8), 'RGB')

    im_nrm.resize((1024, 1024), Image.Resampling.LANCZOS).save(REWORKED / 'oak_hp_baked_normal_1k.jpg', quality=95)
    Image.fromarray(np.clip(out_ao * 255.0, 0, 255).astype(np.uint8)).resize((1024, 1024), Image.Resampling.LANCZOS).save(REWORKED / 'oak_hp_baked_ao_1k.jpg', quality=95)

    meta = {
        'provider': 'Tripo Studio',
        'rework': '5M High-Poly -> Low-Poly BVH Normal/AO Bake + Nano Banana Arcane PBR',
        'source': model.doc['nodes'][0]['name'],
        'sourceFaces': len(model.faces),
        'sha256': hashlib.file_digest(source.open('rb'), 'sha256').hexdigest(),
    }

    def down2k(im):
        return tripo.jpeg(im.resize((2048, 2048), Image.Resampling.LANCZOS))

    base_2k = down2k(im_base)
    pbr_hero = [down2k(im_mr), tripo.jpeg(im_nrm)]
    pbr_game = [down2k(im_mr), down2k(im_nrm)]

    labels = tripo.groups(model, ids_hero)
    assert np.all(np.ptp(labels[idx_hero].reshape(-1, 3), axis=1) == 0)
    layouts = [('Monument', base_2k, uv_h)]
    for label in ('Heraldry', 'Armour'):
        page, coords = tripo.specialize(im_base, pos_h, uv_h, labels, label == 'Heraldry')
        layouts.append((label, tripo.jpeg(page), coords))

    tripo.glb(Path('rider/art/white-oak.glb'), 'White Oak', pos_h * 14.9, lp_nrm_h, idx_hero, layouts, pbr_hero, meta, tangents=lp_tan_h)
    print(f'Wrote rider/art/white-oak.glb ({Path("rider/art/white-oak.glb").stat().st_size/1e6:.2f} MB, 65k LP + 5M HP bake, {time.time()-t0:.1f}s)', flush=True)

    # Also update game/oak.glb (41k LP with clean smooth normals + tangents) and out/oak.*
    base_hd, meta['tiles'] = tripo.game_page(im_base, pos_h, uv_h)
    (ROOT / 'out' / 'oak.jpg').write_bytes(base_hd)
    for level, (ids, indices) in zip(('near', 'far'), levels[1:]):
        pos_l, uv_l = model.pos[ids], model.uv[ids]
        nrm_l, tan_l = compute_lp_normals_and_tangents(pos_l, uv_l, indices)
        if level == 'near':
            tripo.glb(ROOT / 'game' / 'oak.glb', 'White Oak', pos_l, nrm_l, indices, [('Base', base_2k, uv_l)], pbr_game, meta, tangents=tan_l)
        meta[level] = len(indices) // 3
        with (ROOT / 'out' / f'oak-{level}.bin').open('wb') as file:
            file.write(np.array([len(ids), len(indices)], dtype='<u4').tobytes())
            for a in (pos_l, nrm_l, uv_l):
                file.write(a.astype('<f4').tobytes())
            file.write(indices.astype('<u2').tobytes())
    (ROOT / 'out' / 'oak.json').write_text(json.dumps(meta) + '\n')
    print(f'Done! Total time: {time.time()-t0:.1f}s', flush=True)


if __name__ == '__main__':
    run()
