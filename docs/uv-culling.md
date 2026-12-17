# UV culling by camera

A texture sheet normally holds the whole model. Up close, most of it is out of sight: the back, the far side, everything outside the frame. UV culling gives each view its own layout of the same UVs. Charts the view cannot see are left out, and the rest grow to fill the sheet.

It was built in [Wanderglass](https://wanderglass.dev), a WebGL 2 game, on three Smithsonian scans released as CC0: *Kneeling Winged Monster*, and Edmonia Lewis's *Old Arrow Maker* and *Helen Ruthven Waterston*.

![The same closeup twice, from 1K maps: soft on the left, crisp on the right](culling-game.jpg)

*The same closeup from 1K maps. Left: the full layout. Right: the `face` layout.*

## The data

A model has one mesh, one unwrap and any number of layouts. A chart only moves and scales between layouts, so a layout is one row per chart:

```text
scale, offsetX, offsetY, present
pageUV = fullUV * scale + offset
```

Adding a view costs that row and its images. The mesh, its UVs and its tangents are stored once. The scans have 107 to 110 charts and 8 or 9 layouts each: `full`, `front`, `left`, `back`, `right`, and closeups such as `face`, `wing`, `hands` and `braid`.

| Guardian layout | Charts kept, of 110 | Typical chart scale |
| --- | ---: | ---: |
| full | 110 | 1.00 |
| front | 82 | 1.38 |
| back | 63 | 1.41 |
| face | 28 | 2.10 |
| wing | 22 | 2.35 |

## The choice

1. About 8 times a second the models in view are drawn into a buffer 128 pixels across. Each pixel records which chart it sees and how many texels of the full layout it has.
2. From that one readback the CPU scores every layout: the mean over visible pixels of `min(texels per pixel, 1)`. More layouts need no more drawing.
3. The best must win by a margin, twice running. Its maps are fetched, and only then is it faded in over 0.36 s.
4. The full layout stays loaded. It covers any chart the current layout leaves out, so a fast camera turn shows a softer surface, never a hole.

## What it gives and what it costs

Linear texels across the visible surface, against the full layout at the same map size (middle value over the probe's pixels):

| Closeup | Gain |
| --- | ---: |
| Guardian, face | 2.1x |
| Waterston, lace | 2.3x |
| Guardian, wing | 2.5x |
| Arrow Maker, father | 3.3x |

- **Memory.** Two sheets are loaded in a closeup, the full one and the view's. Two 1K sheets of color and relief take 21 MB uncompressed, half of one 2K sheet. By texel count that is about as much detail in these closeups; by picture error it matches 2K on the limestone and falls short of it on the marbles.
- **Speed.** Drawing takes the same GPU time with culling on or off. The probe is extra: see [Measurements](#measurements).
- **Download.** Every layout is another set of images: 26 layouts at 4K come to 167 MB, fetched as needed.
- **Limits.** A layout cannot add detail the source lacks. Views are chosen when the model is baked. Static models only, so far. Not tested on phones.

## Measurements

RTX 3090, Chromium on Linux, 1920x1080, 17 December 2026, in a development build of the game with the sculptures added.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="plots/memory-dark.svg">
  <img alt="Closeup image error against texture memory for three sculptures. UV culling on 512 sheets matches ordinary 1K sheets with half the memory." src="plots/memory-light.svg">
</picture>

| Sculpture | Sheet | Ordinary: memory | error | Culled: memory | error |
| --- | ---: | ---: | ---: | ---: | ---: |
| Winged Monster | 512 | 2.7 MB | 13.14 | 5.3 MB | 7.70 |
| Winged Monster | 1024 | 10.7 MB | 8.10 | 21.3 MB | 3.89 |
| Winged Monster | 2048 | 42.7 MB | 3.63 | 85.3 MB | 2.68 |
| Old Arrow Maker | 512 | 2.7 MB | 2.52 | 5.3 MB | 1.12 |
| Old Arrow Maker | 1024 | 10.7 MB | 1.23 | 21.3 MB | 0.83 |
| Old Arrow Maker | 2048 | 42.7 MB | 0.53 | 85.3 MB | 0.70 |
| Helen Waterston | 512 | 2.7 MB | 1.40 | 5.3 MB | 0.57 |
| Helen Waterston | 1024 | 10.7 MB | 0.68 | 21.3 MB | 0.49 |
| Helen Waterston | 2048 | 42.7 MB | 0.33 | 85.3 MB | 0.48 |

**Error** is the RMS difference, in 8-bit levels, over the sculpture's own pixels. Time is frozen, 12 frames are averaged, and each setting is compared with the ordinary sheet at 4K. That reference favors ordinary sheets: a culled sheet is resampled, so it can never match exactly, which is part of why the marbles stop improving. Culled values use the layout the probe picked. The camera is 0.3 statue heights from the face. Memory is uncompressed color and relief with mipmaps, and counts the fallback sheet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="plots/distance-dark.svg">
  <img alt="Image error against camera distance at 512 and 1K. Culling helps most in closeups and the lines meet as the camera backs away." src="plots/distance-light.svg">
</picture>

Backing away, the difference shrinks until the probe goes back to the ordinary sheet. On the marbles at 1K, culling is no better beyond about 0.75 statue heights, and at times slightly worse.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="plots/gpu-dark.svg">
  <img alt="GPU time to draw the sculptures with culling on and off. The medians match to 0.01 milliseconds." src="plots/gpu-light.svg">
</picture>

**The probe** runs about 8 times a second. In most views its median was 0.04 to 0.09 ms, but every view had some probes of 2 to 8 ms, and for Helen Waterston most took over 1 ms. Other programs were using the GPU during those runs, which may explain it. Measure it on your own hardware.

These are three static models on one fast desktop GPU. Phones and weaker GPUs are untested. All values are in [`plots/wanderglass.json`](plots/wanderglass.json); [`measure.js`](plots/measure.js) and [`probe.js`](plots/probe.js) took them and [`plot.js`](plots/plot.js) draws the plots. The measuring scripts need the game's development build, which is not in this repository.

## Checking it

Compare pictures, not scores. The selector can pick the right layout, load it and fade it in while the shader goes on drawing the full one, and every number still looks right. Hold the camera, let the choice settle, and require that the pixels differ from the full layout's.
