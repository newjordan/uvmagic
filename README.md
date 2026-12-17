# UV Magic

[![Checks](https://github.com/newjordan/uvmagic/actions/workflows/checks.yml/badge.svg)](https://github.com/newjordan/uvmagic/actions/workflows/checks.yml) · [MIT](LICENSE) · Three.js r180 · WebGL 2

**Put the texture where the camera looks.** UV Magic measures which surfaces are on screen and swaps in the UV layout that spends its texels there. The mesh stays the same.

[![UV culling sharpens a stone face in Wanderglass, the sheet drops hidden pieces and refills, then three library calls run the robot demo](docs/uvmagic.gif)](https://github.com/newjordan/uvmagic/releases/tag/film-sculptures)

*Sculptures: [Wanderglass](https://wanderglass.dev), in its own WebGL 2 renderer. Robot: the Three.js library and demo in this repository. [Watch the film (51 s)](https://github.com/newjordan/uvmagic/releases/tag/film-sculptures).*

```js
const uv = new AdaptiveUV({ layouts });      // two or three textures
uv.add(mesh);                                // one UV set per texture
uv.update(renderer, scene, camera, dt);      // each frame
```

You author the layouts; the library picks and blends them. This is a research prototype, not a published npm package. [Full setup](#use-your-own-character)

## Measured in Wanderglass

Three museum scans, drawn with ordinary texture sheets and with [UV culling](docs/uv-culling.md).

- **Half the texture memory** for the same closeup error: 5 MB of culled 512 sheets against 11 MB for an ordinary 1K sheet.
- **41 to 59% less error** in the closest view at 512, with sheets of equal size.
- **No extra drawing time.** Medians with culling on and off agree to within 0.01 ms.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/plots/memory-dark.svg">
  <img alt="Closeup image error against texture memory for three sculptures. UV culling on 512 sheets matches ordinary 1K sheets with half the memory." src="docs/plots/memory-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/plots/gpu-dark.svg">
  <img alt="GPU time to draw the sculptures with culling on and off. The medians match to 0.01 milliseconds." src="docs/plots/gpu-light.svg">
</picture>

Culling is for closeups. Once an ordinary sheet is already sharp enough, or the camera is far away, it gains nothing and can be slightly worse. [Method, distance plot and every number](docs/uv-culling.md#measurements)

## Run the demo

![UV Magic running in a browser, with a robot and its full-body texture atlas](docs/preview.jpg)

Use Node 22.12+ and a WebGL 2 browser. No cloud service, API key or external model is needed.

```sh
npm ci
npm run dev
```

Open the printed URL. Press **1** for wide, **2** for head and **3** for a hand, or **Space** for a tour. Drag to orbit, right-drag to pan, scroll or pinch to dolly, **R** to reset. Choose **Compare** on a close-up and drag the divider over the eye grid or the printing on the glove. The left side always uses the static full-body layout. The inspector shows live scores, the winning map, visible area and a UV wireframe. Its menu also lets you lock a layout.

The sample character, its three full-coverage 2048×2048 color maps and its UV sets are generated locally. The visor chart goes from 500×244 usable texels to 1524×756 in the head layout. The extra detail comes from rasterizing the same vector master at a higher density, **not** from magnifying a 2K texture. See [`demo/atlases.js`](demo/atlases.js) for the packing and [`demo/paint.js`](demo/paint.js) for the artwork.

## What changes when you zoom in?

| Camera | General map | Alternative map |
| --- | --- | --- |
| Wide | Balanced full-body coverage | No advantage once the subject is sharp |
| Face | Visor: 500 × 244 texels | Head layout: 1524 × 756 texels |
| Hand | General glove chart | More of the same 2K budget spent on the glove |

The selector uses measurements, not the shot names. A higher score is **not** a percentage improvement in image quality. Compare under a fixed camera, and budget for overlapping textures during transitions.

## UV culling in a game

The camera sees one side of a model at a time, so a closeup does not need the far side in its texture. [Wanderglass](https://wanderglass.dev) takes the idea that far with three museum scans: any number of layouts per model, each holding only the charts its view can see, enlarged to fill the sheet. In closeups that gives 2.1 to 3.3 times the texels across the surface at the same map size.

![The schematic: the camera sees the face, the probe reports which charts show, and the sheet holds only those](docs/culling.jpg)

[How it works, what it costs, and how to build the layouts](docs/uv-culling.md)

This runs in the game's own WebGL 2 renderer. The Three.js library in this repository still takes two or three layouts that each cover every face.

## Use your own character

1. Author two or three UV sets on the same topology. Use a balanced layout first. Each layout must cover every registered face, even the ones it de-emphasizes. Leave padded gutters for filtering.
2. Bake the same high-resolution source separately into each layout. Keep lighting, seams and colors consistent. Export all sets (for glTF: `TEXCOORD_0`, `TEXCOORD_1`, optionally `TEXCOORD_2`). Check that the exporter retained the extra UVs.
3. In your application, install the local package: `npm install /path/to/uvmagic three@0.180.0`. The library is plain ES modules. The example assumes you already have a Three.js scene, camera, renderer and a loaded glTF character.

```js
import * as THREE from 'three';
import { AdaptiveUV } from 'uvmagic';

const loader = new THREE.TextureLoader();
const layouts = await Promise.all(['body', 'head'].map(async name => {
  const texture = await loader.loadAsync(`/maps/${name}.png`);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false; // standalone textures applied to glTF UVs
  return { name, texture };
}));
const uv = new AdaptiveUV({ layouts, releaseUnused: true });
character.traverse(mesh => {
  if (mesh.isMesh) uv.add(mesh, mesh.name); // only register parts using these maps
});
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  // Update controls, pose and transforms before measuring.
  uv.update(renderer, scene, camera, dt);
  renderer.render(scene, camera);
});
```

`uv.add` validates `geometry.attributes.uv`, `uv1` and optionally `uv2`. It clones the material, replacing its base-color map. Use a white material tint for an untinted atlas. Mesh names are optional diagnostic regions (up to 255); they do not select maps. Each controller makes one choice for all of its meshes. Use `uv.pin(1)` to force the second map, `uv.pin(null)` to resume selection, and `uv.compare = 0.5` for a split view (`0` disables it). `uv.report` contains `scores`, visible `samples` and `regions`; `uv.selector.to` is the winning index. Stop updating and call `uv.dispose()` to restore the original materials and release the probe.

## What the camera measures

A small depth-tested pass writes one score per candidate into RGB and a region ID into alpha. It measures UV derivatives **only on visible pixels**, accounting for view angle, cropping, perspective and occlusion by opaque meshes. With derivatives measured in probe pixels, the estimated linear density is:

```text
density = sqrt(abs(det(dUV/dProbeXY)) × atlasPixels × probePixels / drawingBufferPixels)
score   = mean over visible subject samples of min(density / targetDensity, 1)
```

This area-based estimate is a heuristic, not a guarantee of optimal detail. It cannot predict the frequency content of the art or severe anisotropic stretching. Saturating the score prevents already sharp regions from dominating. A small preference for the general map breaks near ties. A challenger must clear a margin for a minimum time. The fragment shader samples each texture with its **own UVs** and fades the two colors in linear space. It never interpolates between unrelated UV coordinates. For a different renderer, `uvmagic/selector` exports `LayoutSelector` independently of Three.js.

| Constructor option | Default | Meaning |
| --- | ---: | --- |
| `probeSize` | 160 | Long edge of the measurement buffer, in pixels |
| `sampleHz` | 8 | Maximum measurement rate; call `update` every frame |
| `targetDensity` | 1 | Desired linear texels per output pixel |
| `baseBias` | 0.055 | Bonus to the first layout's mean score |
| `margin` | 0.025 | Extra improvement needed to challenge the current choice |
| `dwell` / `fade` | 0.14 / 0.24 | Confirmation and blend times in seconds |
| `releaseUnused` | false | Dispose GPU copies of previously bound, now unused textures |

The demo uses a higher density target on small screens, a 10 Hz probe while moving, and stops rendering when settled. Camera presets change transforms only.

## Costs and scope

- **Not a hard one-texture memory cap.** With `releaseUnused: true` the controller uses one atlas after settling, two during fades and possibly three during a comparison. A 2K RGBA8 map is 16 MiB before mipmaps, about 21.3 MiB with the full chain. The demo retains all three source canvases in CPU memory. Use eviction only for textures owned exclusively by this controller; re-uploading can hitch. By default the caller manages disposal.
- The probe adds a render pass and synchronous GPU readback. It is throttled but can stall. Small or thin surfaces can be missed. Profile on your target hardware before using many characters.
- Targets Three.js r180 `WebGLRenderer`, full drawing buffer, one opaque built-in Basic, Standard, Physical or Phong material per mesh. Uses `onBeforeCompile`. Raw UVs only; bake transforms into UVs. Other maps are unchanged. No custom shading hooks, alpha-cutout visibility, displacement, XR, batched meshes or multi-material tracking. Transparent objects are ignored in the probe.
- This chooses **pre-authored** layouts. It does not automatically unwrap arbitrary meshes, repack charts every frame, stream tiles from disk or recover missing source detail.

## Related work

[View-Dependent Rendering of Multiresolution Texture-Atlases](https://doi.org/10.1109/VIS.2005.112) (Buchholz & Döllner, 2005) selects atlas resolutions based on camera position and screen resolution. [Unreal's Streaming Virtual Texturing](https://dev.epicgames.com/documentation/en-us/unreal-engine/streaming-virtual-texturing-in-unreal-engine) loads visible texture tiles. [FastAtlas](https://arxiv.org/abs/2502.17712) (2025) computes visible charts and packs them on the GPU for texture-space shading. UV Magic takes a smaller, artist-directed approach: score complete, same-size alternative UV layouts for a character.

## Development and distribution

```sh
npm test                 # selection, authoring and material lifecycle tests
npx playwright install chromium  # if no system Chromium is available
npm run test:browser     # real WebGL pixel checks and desktop/mobile camera paths
npm run build            # static site in dist/, including the source download
npm run preview          # serve the static build locally
npm run source           # standalone uvmagic.zip
```

Set `CHROMIUM_PATH` to override the browser binary. The browser test can use software WebGL. To contribute, include a reproducible camera path or fixture and a focused regression test. The code and procedural artwork are [MIT licensed](LICENSE). The Tripo models are separate private assets, not covered by the code license. Neither is the Wanderglass footage in `docs/`. The sculptures are Smithsonian Open Access scans, CC0. The demo uses Three.js (MIT) and Inter (SIL OFL 1.1); their licenses ship with the static build.


## Research and private inputs

The separate `lab/` source in the [GitHub repository](https://github.com/newjordan/uvmagic) documents experiments with visible density, GPU time, and a native WebGL2 port. The lab requires separately supplied inputs. The default build and source ZIP contain only the procedural demo, library, and supporting files. The repository does not grant rights to other games or models.

[Contribution guide](CONTRIBUTING.md) · [Security policy](SECURITY.md)
