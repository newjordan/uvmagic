# UV culling by camera

A texture sheet normally holds the whole model. Up close, most of it is out of sight: the back, the far side, everything outside the frame. UV culling gives each view its own layout of the same UVs. Charts the view cannot see are left out, and the rest grow to fill the sheet.

It is running in Wanderglass, a WebGL 2 game, on three Smithsonian scans released as CC0: *Kneeling Winged Monster*, and Edmonia Lewis's *Old Arrow Maker* and *Helen Ruthven Waterston*.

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

- **Memory.** Two sheets are loaded in a closeup, the full one and the view's. Two 1K sheets of color and relief take 21 MB uncompressed, half of one 2K sheet, with slightly more detail in these closeups.
- **Speed.** Drawing all three takes about 0.3 ms of GPU time at 1080p on an RTX 3090, the same with culling on or off. The probe is extra.
- **Download.** Every layout is another set of images: 26 layouts at 4K come to 167 MB, fetched as needed.
- **Limits.** A layout cannot add detail the source lacks. Views are chosen when the model is baked. Static models only, so far. Not tested on phones.

## Checking it

Compare pictures, not scores. The selector can pick the right layout, load it and fade it in while the shader goes on drawing the full one, and every number still looks right. Hold the camera, let the choice settle, and require that the pixels differ from the full layout's.
