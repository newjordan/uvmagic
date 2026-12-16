# UV Magic · private environment experiment

**Research only. No public release.** The adapter reads a local Wanderglass distribution. No game distribution, saves, screenshots, sounds or asset packs are included here. The game's ownership and license are independent of UV Magic. Do not redistribute the snapshot. The original character demo remains separate.

## Run locally

From the repository root, use Node 22.12+ and `npm ci`. By default the snapshotter reads `~/wanderglass/dist`. Override with `WG_DIST=/path/to/dist`. Only use a trusted local build. `npm run lab` binds `127.0.0.1:7471` (override `UV_PORT`); open the printed URL. Allow time for the game to compile shaders and grow the island. The adapter targets the build identified by the SHA-256 in the result files; changed bundles may need different hooks. It edits the response in memory, not the installed game.

- **Fly in** approaches the pier of the grand arch. Use **Split** to drag a comparison or **V** for a full-frame A/B. **1–6** switch views, **H** hides the toolbar, and scrolling adjusts the field of view.
- **Play marble** returns to the normal chase camera. Roll with WASD; select **UV Magic · Views** to return. The game runs locally in its offline test mode; remote fonts, relay, and persistence endpoints are not used. For strict storage isolation, use a fresh browser profile like the benchmark does.
- Run `npm run lab:bench` on Linux with hardware-accelerated Chromium, WebGL 2 and `EXT_disjoint_timer_query_webgl2`. Set `CHROMIUM_PATH` if needed. Run `python3 lab/contrast.py` (Pillow) afterwards. View `/report` on the lab server for lossless comparisons, the data table and JSON. Captures stay in ignored `artifacts/wg/measurements/`. These files are separate from the main Vite demo and its source archive.

## What changes

Wanderglass already streams HD maps. The environment path **keeps** them; it doesn't replace a unique artwork with an enlarged copy. The original character selector needs a second depth pass. On a forest of instances that would be costly, so this path measures the footprint per visible fragment inside the existing material pass instead.

- [`src/environment.js`](../src/environment.js) is a reusable WebGL 2 shader include, array upload and disposal API. Supply metre-space positions, their screen derivatives and a normal in the same basis. `uvMagicDensity` takes derivatives scaled to **source texels**. Density controls how much of the extra material is applied. Explicit gradients and mip filtering soften oblique surfaces. The coarse chart fades over 14–40 mm per pixel and the fine one over 1.5–8 mm per pixel. No readback, new draw call or per-object allocation is needed by the effect.
- [`src/surfaces.js`](../src/surfaces.js) bakes five tileable 512² RGBA8 layers once at lab startup. R/G encode relief slopes, B modulates luminance, A carries cavity information. A single array is shared across the game. One projection on an axis-aligned face, up to three per band on rounded forms. The oak uses a pre-wind position to keep the grain attached. The game adapter reserves texture unit 23. It is not a general-purpose patch for arbitrary game bundles.
- [`runtime.js`](runtime.js) maps selected landmarks to limestone, marble or bark, and applies relief to regular tree trunks and masonry. The arch has an additional hand-placed chart, stone courses and a new carved ornamental band. The source map doesn't contain those carvings. The effect creates material detail, **not new geometry or recovered historical detail**. It cannot fix faceted silhouettes or blurred faces. Classification and masking are approximate; the arch masks are specific to this mesh.

## First hardware results — not a release decision

RTX 3090, Chromium 159.0.8154.58, ANGLE OpenGL ES 3.2, High, TAA on. 4,480 timed frames: 2 resolutions × 7 views/paths × 10 native/adaptive pairs × 16 frames × 2 modes. Native uses the game's original shader programs, not the enhanced shader with a zero strength. Both modes share the lab wrapper, resident source textures, world and GPU allocation. The 6.67 MiB (6,990,500 bytes) figure counts **only** the new array including mips, not total VRAM, browser memory, duplicate A/B shader programs or staging. The lab server bakes and serves 5 MiB of base data.

[720p raw samples](results/720.json) · [1080p raw samples](results/1080.json)

| 1080p GPU ms | Native p50 | UV p50 | Native p95 | UV p95 | Paired Δ | Crop contrast |
|---|---:|---:|---:|---:|---:|---:|
| Grand arch | 4.278 | 4.345 | 6.964 | 7.826 | +0.069 | 0.99× |
| Stone figures | 4.256 | 4.397 | 4.975 | 5.215 | +0.171 | 1.26× |
| Carved frieze | 4.209 | 4.402 | 5.123 | 5.197 | +0.281 | 3.44× |
| Marble plinth | 4.106 | 4.229 | 4.972 | 4.905 | +0.109 | 1.64× |
| Oak grove | 2.582 | 2.604 | 4.002 | 3.465 | +0.002 | 1.64× |
| Marble giant | 3.419 | 3.553 | 4.425 | 4.281 | +0.103 | 1.13× |
| Flying approach | 4.819 | 4.841 | 7.319 | 6.248 | −0.057 | — |

**Method.** Hardware GL elapsed-time queries surround each full renderer invocation after warmup. Paired batches alternate AB and BA; the game simulation is held during each scene's synchronous sequence. Each approach repeats the same 16 poses. TAA history, staggered engine work and GPU load can still vary. The game's benchmark synchronizes at batch boundaries only. `wallMs` is its per-frame batch wall average, not the GPU sample. Disjoint results, failed HD loads, GL errors and software renderers are rejected. The harness also drives the marble and checks that it moves, and tests the fly-in and split UI.

Paired Δ is the median of the ten differences in within-batch medians, not the difference of the overall p50 columns. Across all 70 pairs per resolution the median difference was **+0.085 ms at 720p** and **+0.089 ms at 1080p**. There is meaningful scatter: the 1080p grand arch pair differences span −0.766 to +0.668 ms. Negative deltas do not establish a speedup. Frame times exclude game simulation, presentation, cold compilation and network load. This is not an FPS guarantee.

**Visual diagnostic.** Native → adaptive → repeated native, 16 settling frames plus a warmup per capture. Contrast is the ratio of mean absolute adjacent luma differences (both axes) in a fixed 400×360 centre crop at 720p, 600×540 at 1080p. Luma is Pillow's 8-bit L conversion. The JSON also records mean absolute image change and native-to-native drift. At 1080p the arch-wide change was 1.085 vs 0.976 control; the frieze was 19.152 vs 0.749. Contrast measures high-frequency change, not fidelity. Noise and new decoration can also raise it; judge the captures alongside the numbers.

**Still needed before publishing:** independent repeat sessions, midrange and integrated GPU coverage, cold-start and long gameplay frame pacing, and a visual review for seams, shimmer and unwanted material assignment. No release or deployment is authorized by this experiment.
