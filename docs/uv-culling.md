# UV culling

A texture normally covers the whole model. Up close, the camera only sees part of the model, so most of the texture is not used.

UV culling makes a separate texture for each view, such as the front, the back or the face. Pieces of the texture that cannot be seen from that view are left out. The other pieces are made bigger to use the free space, so they have more pixels and look sharper.

We built this in [Wanderglass](https://wanderglass.dev), a WebGL 2 game, with three Smithsonian scans that are free to use (CC0): *Kneeling Winged Monster*, and *Old Arrow Maker* and *Helen Ruthven Waterston* by Edmonia Lewis.

![The same closeup with and without UV culling](culling-game.jpg)

*Both sides use 1K textures. The left side uses the texture of the whole statue. The right side uses the face texture.*

## What is stored

Each model has one mesh and one set of UVs. A layout is one arrangement of the texture pieces. Pieces are only moved and scaled between layouts, so a layout needs four numbers per piece:

```text
scale, offsetX, offsetY, present
pageUV = fullUV * scale + offset
```

`present` says whether the piece is in that layout. Each layout also has its own color and relief images. The mesh, UVs and tangents are stored once.

The statues have 107 to 110 pieces and 8 or 9 layouts each: `full`, `front`, `left`, `back`, `right`, and closeups such as `face`, `wing`, `hands` and `braid`. These are some of the layouts for the Winged Monster:

| Layout | Pieces included, of 110 | Typical piece size |
| --- | ---: | ---: |
| full | 110 | 1.00x |
| front | 82 | 1.38x |
| back | 63 | 1.41x |
| face | 28 | 2.10x |
| wing | 22 | 2.35x |

## How the game picks a layout

1. About 8 times a second, the game draws the visible statues into a small hidden image, 128 pixels wide. Each pixel records which texture piece is there and how many texture pixels it gets from the full layout.
2. The game uses that image to score every layout. The score is the average of `min(texture pixels per screen pixel, 1)` over the visible pixels. Adding layouts does not add any drawing.
3. If another layout scores higher by a set amount twice in a row, the game loads its images and then fades to it over 0.36 seconds.
4. The full layout always stays loaded. If the camera turns quickly and sees a piece that is missing from the current layout, the game uses the full layout for that piece. It looks blurrier until the next layout loads.

## Benefits and costs

This is how many more texture pixels the visible surface gets along each side, compared with the full layout at the same texture size:

| Closeup | Texture pixels |
| --- | ---: |
| Winged Monster, face | 2.1x |
| Helen Waterston, lace | 2.3x |
| Winged Monster, wing | 2.5x |
| Old Arrow Maker, father | 3.3x |

- **Memory:** up close, two textures are loaded: the full one and the one for that view. At 1K, with color and relief, they use 21 MB. One 2K texture uses 43 MB. Compared with that 2K texture, the error is about the same on the Winged Monster and higher on the two marble statues.
- **Speed:** drawing takes the same GPU time with UV culling on or off. Checking what the camera sees takes extra time. See the [test results](#test-results).
- **Download:** each layout has its own images. All 26 layouts at 4K are 167 MB. They are downloaded when needed.
- **Limits:** UV culling cannot add detail that is not in the source. The views are chosen when the textures are made. It has only been used on models that do not move or bend. It has not been tested on phones.

## Test results

Tested on 17 December 2026 with an RTX 3090 and Chromium on Linux at 1920x1080, in a development version of the game with the statues added.

### Memory

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="plots/memory-dark.svg">
  <img alt="Error in a closeup plotted against texture memory" src="plots/memory-light.svg">
</picture>

| Statue | Texture size | Normal: memory | Normal: error | UV culling: memory | UV culling: error |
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

The camera is close to the face, at 0.3 times the statue's height. Memory includes color and relief textures with mipmaps, uncompressed. For UV culling it also includes the full texture that stays loaded.

**Error** is how different the picture is from the same picture drawn with a normal 4K texture. It is the RMS difference over the statue's pixels, on a scale of 0 to 255. We froze the game and averaged 12 frames for each picture. UV culling used whichever layout the game picked.

This comparison slightly favors normal textures, because the 4K reference is a normal texture. UV culling textures are resampled, so they never match it exactly. This is part of the reason the marble statues stop improving at larger sizes.

### Distance

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="plots/distance-dark.svg">
  <img alt="Error plotted against camera distance, for 512 and 1K textures" src="plots/distance-light.svg">
</picture>

As the camera moves away, the difference gets smaller, and at some point the game switches back to the full layout. With 1K textures on the marble statues, UV culling did not help beyond about 0.75 times the statue's height, and was sometimes slightly worse.

### Drawing time

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="plots/gpu-dark.svg">
  <img alt="GPU time to draw the statues, with and without UV culling" src="plots/gpu-light.svg">
</picture>

Checking what the camera sees is not included in this plot. It runs about 8 times a second. In most views the median was 0.04 to 0.09 ms, but every view had some checks that took 2 to 8 ms, and for Helen Waterston most took over 1 ms. Other programs were using the GPU at the time, which may be the cause. Measure it on your own hardware.

### What was not tested

We only tested three still models on one fast desktop GPU. We did not test phones or slower GPUs.

All the numbers are in [`plots/wanderglass.json`](plots/wanderglass.json). [`measure.js`](plots/measure.js) and [`probe.js`](plots/probe.js) ran the tests, and [`plot.js`](plots/plot.js) draws the plots. The test scripts need the development version of the game, which is not in this repository.

## Checking that it works

Compare the pictures, not only the scores. We had a bug where the game picked and loaded the right layout but kept drawing the full one, and all the numbers still looked correct. To check, hold the camera still, wait for the fade to finish, and make sure the picture is different from the one drawn with the full layout.
