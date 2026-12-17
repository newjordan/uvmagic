# UV Magic · matched color-map study

Private, loopback only. This experiment uses existing files, not the game or any cloud jobs. From the repository root, install the project dependencies with `npm ci` and supply the private `oak`, `dial` and `dawn` GLBs described in [the lab notes](../README.md). Use Python via `uv`, FFmpeg with VP9, and a hardware WebGL 2 Chromium supporting disjoint timer queries (`CHROMIUM_PATH` overrides `/usr/bin/chromium`).

```sh
uv run lab/study/prepare.py
node lab/study/bench.js
node lab/study/serve.js
```

Open http://127.0.0.1:7475/ (`UV_STUDY_PORT` to override). Once measured, only the last command is needed. `artifacts/study/input/` holds the derived fixtures; `artifacts/study/report/` contains the PNGs, replay previews, summary `results.json` and raw per-subject JSON. The report server allows only its viewer and measured outputs. These private artifacts are ignored by Git and excluded from the demo ZIP.

- One general 2048² page and one subject-specific 2048² page per experiment. The second has a 1024² fallback and full-density UV islands. White Oak uses its existing heraldry packing; the gold control uses the same mesh and source but gives the globe its own opportunity for detail. Island priority is set at bake time. The density selector has no per-shot instructions.
- Isolate unlit base color: same simplified mesh, perspective, UV0, texture filtering and opaque coverage. All PNGs derive from one decode of the original 4K color map. The metrics are comparisons to a render, not a claim of perceptual equivalence. PSNR = 10 log10(255² / RGB MSE); MAE gain = 100 × (1 − adaptive MAE / static MAE). Only nontransparent pixels count. Repeated static draws and all alpha masks are checked.
- Modes S/A/P/R = static, adaptive with eviction, adaptive preloaded and 4K reference. Eight balanced paths per mode, 216 fixed steps per path. Initial uploads and shader warmup are excluded; new uploads during a switch count. GPU elapsed includes any pipeline idle time inside the query. `submit` is synchronous CPU-side elapsed in ms, not FPS. Map residency is checked using Three's texture counts. Byte counts are estimates, not measured total VRAM. Separate capture passes cannot contaminate the timers.
- The untimed replay records every second frame in a downscaled WebM. For each changing blend weight the previous and new weights are rendered at the **same current pose**. The resulting full-foreground average absolute RGB change measures the contribution of the blend only. Hard cuts compare both endpoints at the first changing frame of each fade. Neither metric measures the perceived impact of upload stalls. Preloaded and eviction decisions must agree on every frame.
