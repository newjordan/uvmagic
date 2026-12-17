# UV Magic · private environment experiment

**Optional research workflows. Private inputs not included.** The adapter reads a local Wanderglass distribution. No game distribution, saves, screenshots, sounds or asset packs are included here. The game's ownership and license are independent of UV Magic. Do not redistribute the snapshot. The original character demo remains separate.

## Native WebGL2 port · six-prop pack

This path uses the **game source renderer**, not string changes to a compiled shader. It requires a clean game checkout with `tools/uvpack.mjs`, a trusted local WGPP v4 snapshot (`artifacts/wg/original.html` and matching packs), six licensed high-poly masters, the reworked `artifacts/tripo/out` LODs and material plates, and the completed `artifacts/white-oak/chased` Blender output described below. None is needed for the public character demo.

```sh
# In UV Magic, after the private authoring steps. Use a new destination.
uv run lab/atelier/pages.py          # six 4096² colour bakes; --reuse-color uses an existing matching set
node lab/atelier/export.js /path/to/game artifacts/adaptive/packs
# In a disposable game checkout: place that folder at assets/packs, then
# npm ci && node build.mjs --dev
WG_DIST=/path/to/game/dist npm run lab:native
```

Open `http://127.0.0.1:7482/`. **1** wide, **2** horse, **3** knight, **4** eye, **5** visor; use the menu for the other five models. Drag the split, press **V** to compare, or select **Play marble**. The local server supplies camera controls only; streaming, selection and blending run in the game. The built-in 2K base and one or two sparse 2K pages per model use the same near geometry. A missing chart keeps the general sample. The original UV basis drives game relief, not the separate 4K studio material shader.

The Oak near mesh combines 40,996 body and 46,000 reduced fitting triangles. The pack retains original game collision blocks, not a new collision bake. The 16 fittings come from the portrait build; the eye and tack are on the portrait side. Texture memory is a soft cache budget, not a guarantee of one resident map. A local 1600 × 900 WebGL2 check on an RTX 3090 visited 20 camera stops and selected all ten specialist pages. This tests routing, **not** fidelity equivalence or frame-time improvement.

The optional Three.js rider study is separate: `npm run dev:rider` with the matching private `rider/art/white-oak.glb`, then open `/rider/`. The standard build does not include this entry point.

## Archived snapshot experiments

From the repository root, use Node 22.12+ and `npm ci`. By default the snapshotter reads `~/wanderglass/dist`. Override with `WG_DIST=/path/to/dist`. Only use a trusted local build. `npm run lab` binds `127.0.0.1:7471` (override `UV_PORT`); open the printed URL. Allow time for the game to compile shaders and grow the island. The adapter targets the build identified by the SHA-256 in the result files; changed bundles may need different hooks. It edits the response in memory, not the installed game.

- **Fly in** approaches the pier of the grand arch. Use **Split** to drag a comparison or **V** for a full-frame A/B. **1–6** switch views, **H** hides the toolbar, and scrolling adjusts the field of view.
- **Play marble** returns to the normal chase camera. Roll with WASD; select **UV Magic · Views** to return. The game runs locally in its offline test mode; remote fonts, relay, and persistence endpoints are not used. For strict storage isolation, use a fresh browser profile like the benchmark does.
- Run `npm run lab:bench` on Linux with hardware-accelerated Chromium, WebGL 2 and `EXT_disjoint_timer_query_webgl2`. Set `CHROMIUM_PATH` if needed. Run `python3 lab/contrast.py` (Pillow) afterwards. View `/report` on the lab server for lossless comparisons, the data table and JSON. Captures stay in ignored `artifacts/wg/measurements/`. These files are separate from the main Vite demo and its source archive.

## White Oak · private art overlay

These are six private **Tripo Studio** generations: White Oak, Gate of Dawn, Grand Orrery, Meridian Gate, Solstice Dial and Prism Garden. To reproduce the bake, put the uncompressed, single-mesh GLB exports with 4K PBR maps in `artifacts/tripo/masters/` as `oak.glb`, `dawn.glb`, `orrery.glb`, `gate.glb`, `dial.glb` and `prism.glb` respectively. From the repository root:

```sh
uv run lab/atelier/tripo.py  # offline processing after installing the Python dependencies
npm run lab:art             # reuse the bake on subsequent runs
```

The Python step simplifies the masters without welding UV seams, resamples their maps, and writes the showcase GLB to `rider/art/`, near PBR GLBs to `artifacts/tripo/game/` and near/far buffers plus 2K sheets to `artifacts/tripo/out/`. Neither command submits paid jobs. `lab:art` checks the snapshot inventory, builds a separate WGPP v4 overlay and starts `http://127.0.0.1:7474/`. See `artifacts/wg/atelier/catalog.json` for the source node names, SHA-256 fingerprints and face counts. Only changed pack URLs are redirected. Original collision blocks are retained, so collision volumes approximate the new silhouettes. Shared thumbnail pages are JPEG re-encodes.

Download the six near PBR models from `/tripo-models.zip` on the local art server. The game data and Studio masters are excluded.

The scene starts at **4**. Use **Fly in** for the shield at **5**, **Split** to compare the same geometry under both shaders, or **Play marble** to return to gameplay. Views **1–3** inspect Gate of Dawn; **6–9** show the other four replacements. Because WGPP has one UV stream, White Oak uses a 1K fallback and 48 padded detail tiles from the 4K source on one 2K sheet. When the HD map is resident, the shader blends in each visible tile according to the projected texel footprint. This differs from the whole-atlas selector and circling track at `/rider/`. Both native and adaptive modes show the replacements; use the ordinary `npm run lab` server for the unmodified assets. Benchmark figures below predate this art and do not measure it.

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

## Wanderglass · live UV field trial

This is the game renderer, not the stand-alone color-map study. Starting from the private game snapshot, six-model overlay and [prepared 4K fixtures](study/README.md), run from the repository root:

```sh
uv run lab/field/pier.py       # one extra UV layout at marble height
node lab/field/bench.js        # private Chromium run, 1920×1080 High with TAA
node lab/run.js --field       # http://127.0.0.1:7476/ and /field-report
```

**Roll to gate** places the player on the approach. Hold **W**, press **V** to compare and use **UV Magic · Views** to return. The renderer uses the original near-mesh vertex order, UV0 and native HD cache. The extra pages are preloaded and sampled with their own UV attributes. A small depth-tested probe reads the game depth and scores registered surfaces at up to 8 Hz. Only the base color varies: no procedural lab relief. The game's material logic, day lighting, shadows and post-processing stay on. The 4K button loads three extra validation maps on demand, outside timing.

The test records a keyboard-driven chase, replays its camera poses and four inspection paths using the game's `G.bench`, then captures paired images including a second frozen chase. `artifacts/wg/field/field-results.json` holds per-frame queries, the recorded chase and selectors. The first pass past White Oak did not activate the original close-up charts; the ground-level pier is a deliberate second test. Not a release recommendation: extra pages are outside the cache budget, and synchronous readback can stall. No game files or saves are modified.

## White Oak · reworked horse and knight (historical 158k export)

This old profile requires the archived `maps_only` baker and matching GLB; it is not compatible with the newer 65k bake. Use the original `rider/art/white-oak.glb`, ten material plates in `artifacts/tripo/plates/`, the matching master and reworked `atelier` overlay. Do **not** rerun `tripo.py` over the repaint. With the original bake environment (including GCC and the same JPEG encoder), run:

```sh
artifacts/tripo/env/bin/python lab/field/oak.py  # or uv run lab/field/oak.py
node lab/field/bench.js --oak
node lab/run.js --oak                          # 127.0.0.1:7477 and /field-report
```

The first step reconstructs the original 4K color bake without replacing the supplied assets. It checks the delivered hero mesh, UV0 and three encoded maps before writing separate fixtures in `artifacts/wg/oak/input`. Only rerun it for a new handoff or atlas change. The server checks those hashes and the current GLB; it does not serve the master. Results go in `artifacts/wg/oak/`, separate from the gate chase.

Views **1–5**: wide, horse, knight, shield, both. **Fly in** moves the camera; **V** switches static/adaptive. The near instance uses the 157,996-triangle hero with 32-bit indices in the game renderer, bypassing the 16-bit pack limit. The far LOD and game placement are unchanged. Metalness/roughness (2K) and normals (4K) use the original UV0 throughout. Two extra sparse 2K color pages hold full-density islands. Unmoved islands carry U+2 so the probe sees the base gradients and the shader keeps the full 2K base instead of downsampling the surroundings. The two preloaded color pages cost 42.67 MiB more than static with RGBA8 mipmaps, plus 1.59 MiB of UVs. This isolates the effect of UV selection on the repaint; it does not compare new art with old art.

## White Oak · Blender HP → LP bake

This is a **separate** static prop, not an overwrite of the artist's GLB or the older `--oak` results. In `artifacts/white-oak/release/` open **WhiteOak.blend** in Blender 4.5 LTS. Read the `START HERE` text block. F12 renders the low mesh with the finished material; the source and cage are hidden. Frames 1–5 select portrait, horse, knight, shield and full statue. `WhiteOak.glb` contains only the textured low mesh. `WhiteOak-4K.zip` contains seven PNGs and `bake.json` with the source, map and package fingerprints. `details.jpg` joins two unretouched Cycles renders.

To rebuild from the repository root, supply the same private `artifacts/tripo/masters/oak.glb` and `artifacts/tripo/plates/{gold_hammered,gold_filigree,steel,horse_coat,mane,emerald_cloth,feather_plume,white_oak,emerald_gem}.jpg`. Requires Python 3.11, a C++17 compiler, and Blender's Python wheel. The Cycles bake uses the CPU; the proof renders use OptiX if available. No Tripo requests.

```sh
uv venv --python 3.11 artifacts/white-oak/venv
B=artifacts/white-oak/venv/bin/python
uv pip install --python "$B" -r lab/blender/requirements.txt
"$B" lab/blender/unwrap.py   # weld HP seams, voxel remesh, simplify, unwrap, cut folds, pack
"$B" lab/blender/project.py  # Blender selected-to-active tangent normal, pigment, AO/R/M
"$B" lab/blender/paint.py    # repair bad samples; position-based paint and detail normals
"$B" lab/blender/release.py  # pack .blend, export LP, reopen and render; prepare UV pages
```

The cage shares the low topology, with a 10–20 mm vertex offset, 55 mm maximum ray length and 8 px bake extension. The paint step uses `chart.cpp` only for UV pixel coverage and surface coordinates, **not** the ray bake. The contrast and material grain, tack, eyes, helm vents, rivets and heraldic inlay are painted relief, not separate geometry. Base color is sRGB; all other maps are linear data. Normal is tangent +Y, ORM packs occlusion, roughness, metallic. HeightDetail is a relative relief layer already present in Normal. Do not apply it twice. The atlas is portrait-weighted, not a uniform unwrap for rigging.

For the optional private in-game comparison use the existing matching game snapshot and atelier overlay. `node lab/field/bench.js --baked` writes its own measurements to `artifacts/wg/baked/`. `node lab/run.js --baked` starts **127.0.0.1:7478** with `/field-report`, `/WhiteOak.blend`, `/WhiteOak.glb`, `/WhiteOak-4K.zip`, `/bake.json`, `/details.jpg` and individual Cycles PNGs. Keys 1–5: wide, horse, knight, shield, pair. Only the near statue changes; the original far LOD and game installation stay intact. The game uses the exported Mikk tangents and fixed 4K normal/ORM (8-bit upload). Color switches among the 2K base and two preloaded sparse 2K detail pages. The extra pages cost 42.67 MiB plus UVs. The GLB itself uses 4K, not a runtime selector.

## White Oak · side-by-side 4K material viewer

Run `node lab/loupe/serve.js` from the repository root with the generated `artifacts/white-oak/loupe/` folder and the previous `release/textures/` in place. Open [the eye comparison](http://127.0.0.1:7479/?shot=eye&size=4), [visor wipe](http://127.0.0.1:7479/?shot=visor&view=wipe&size=4) or [tour](http://127.0.0.1:7479/?tour=1). The server only listens on loopback. Use `UV_LOUPE_PORT` to override the port.

A uses the full layout. B measures visible texel density and blends between full, horse and knight layouts. Presets move the camera; they do not force a layout. Both sides use the same low mesh, lights and finish unless you select **Previous 4K** to inspect the older material. Choose **UV grid** for 32-texel checks. The multiplier is the square root of the ratio of the UV areas of the center triangle, scaled by the texture dimension ratio. It is not an image-quality measurement. Allocating more pixels to one region takes pixels away from others.

The WebGL viewer uses base color, tangent normal and packed ORM on each layout, sampled before crossfading. At matching 4K resolution the panels share the body maps. Three preloaded RGB triplets cost about 768 MiB as RGBA8 with mipmaps, vs. 256 MiB for static alone. Use `?size=2` for the 192 MiB comparison (default on narrow touch screens). These estimates exclude mesh, browser image copies, framebuffers and studio lighting.

To regenerate, first finish the Blender workflow above. Reuse its original body projection; project the high mesh again in Cycles for the two portrait UVs. Positive uniform scaling and translation per island preserve the original tangent basis. The scripts write a separate output folder, without replacing the previous deliverables.

```sh
B=artifacts/white-oak/venv/bin/python
"$B" lab/loupe/atlas.py               # pack the complete UV sets
"$B" lab/loupe/atlas.py horse knight  # Cycles selected-to-active, same cage
"$B" lab/loupe/finish.py              # object-space paint and surface relief
"$B" lab/loupe/package.py             # GLB, 21 PNGs, manifest and 2K preview maps
"$B" lab/loupe/blend.py               # packed HP, LP, cage and keyed material
node lab/loupe/serve.js
# In a second terminal, using Chromium (override with CHROMIUM):
node lab/loupe/capture.js             # camera thumbnails and comparison.jpg
```

The 4K assets dialog links `WhiteOak-Loupe.blend` (frames 6 and 7: eye and visor), `WhiteOak-Variants.glb` (`KHR_materials_variants`) and `WhiteOak-Materials.zip` (seven maps per UV set, including 16-bit normals and relief). Only the browser selects layouts automatically. The engraved trim, vents, stitching and hair are material detail, not new silhouette geometry.

### White Oak · diagnosing relief

For the same pose, use **Neutral clay** (`?shot=eye&channel=clay`) to isolate the normal response without painted color, metallic, roughness or AO. **No normal map** keeps the painted material and AO but uses just interpolated mesh normals. **Surface normal** shows the resolved camera-space direction; **Tangent normal** is the raw local vector and can change color at UV cuts even with continuous lighting. **Height ×3** shows the extra relief centered at gray with display contrast, not the sculpt depth. The WebGL normal texture stores that preview in its unused alpha channel, decoded without premultiplication.

`relief.py` depth-tests front-facing paint templates against the low mesh, reconstructs Cycles normals in object space, and refits the old highlights/occlusion beneath the repainted cornea, bridle, visor and heraldry. It computes height gradients from distances in metres between samples in the same UV chart. The 16-bit `HeightDetail` PNG stores ±5 mm around 0.5. It is already folded into the tangent normal. Do not plug it into another bump or displacement node. The local `repair.jpg` records the original and corrected 4K renders, not static vs adaptive.

### White Oak · rebuilt portrait geometry (7480)

After the loupe bake above, run from the project root. This edition writes to `artifacts/white-oak/chased/`, leaving the earlier meshes and materials intact.

```sh
B=artifacts/white-oak/venv/bin/python
"$B" lab/loupe/foundry.py           # 16 separate HIGH/LOW fittings, axial cage, Cycles passes
"$B" lab/loupe/mount.py             # three complete UV sets, GLB, ZIP, 2K/4K web maps
"$B" lab/loupe/blend.py --fittings  # production scene + isolated bake scene
"$B" lab/loupe/blend.py --portraits # reopen packed project, render frames 6 and 7
node lab/loupe/serve.js --fittings   # http://127.0.0.1:7480/
# In another terminal (repair.jpg uses the private archived loupe/debug/start-*-0.png frames):
node lab/loupe/capture.js --fittings
```

The eye and tack on the portrait side, both visor plates with 36 open vents and inset liners, brow, sight frames, nasal and oak panel are new surfaces. The original statue remains underneath. The production LOW has 232,456 triangles. The second Blender scene retains the exploded fitting pairs and their 46 mm cage. The 2304² intermediate fitting sheet is separate from the statue's existing 4096² transfers. `mount.py` moves base islands by integer texels and packs filtered fitting charts into each final 4096² page. Color is sRGB, normal is tangent +Y, ORM and height are linear. This edition's 16-bit height uses `(value - 0.5) × 80 mm`: signed paint detail on the shell, projected high-minus-low distance on the fittings. Only the browser's diagnostic alpha is compressed to ±5 mm. Never reapply the height over the normal.

`comparison.jpg` isolates UV selection with the **same rebuilt mesh**. `repair.jpg` compares archived and rebuilt **adaptive** close-ups; it includes geometry, material and studio changes. **Previous 4K** in the viewer instead uses the earlier static release's mesh and UV. The density readout is hidden for that unrelated topology.
