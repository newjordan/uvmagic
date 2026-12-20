# UV Magic

[![Checks](https://github.com/newjordan/uvmagic/actions/workflows/checks.yml/badge.svg)](https://github.com/newjordan/uvmagic/actions/workflows/checks.yml) · [MITNC-1.0](LICENSE) · Three.js r180 · WebGL 2

UV Magic changes a 3D model's texture based on what the camera can see.

You make two or three textures for the same model. Each one gives more pixels to a different part, such as the face or the hands. When the camera moves in on the face, UV Magic switches to the face texture, so the face looks sharper. The mesh does not change.

[![A stone statue's face with and without UV culling, a diagram of how the texture is rearranged, and the code to use the library](docs/uvmagic.gif)](https://github.com/newjordan/uvmagic/releases/tag/film-sculptures)

The statues are in [Wanderglass](https://wanderglass.dev), a browser game with its own version of this system. The robot is the demo in this repository. [Watch the video (51 s)](https://github.com/newjordan/uvmagic/releases/tag/film-sculptures)

```js
const uv = new AdaptiveUV({ layouts });      // two or three textures
uv.add(mesh);                                // one UV set per texture
uv.update(renderer, scene, camera, dt);      // each frame
```

This is a research prototype for Three.js. It is not on npm. [Setup instructions](#use-your-own-character)

## Test results

We tested three statues in Wanderglass with [UV culling](docs/uv-culling.md) on and off. UV culling removes the texture pieces the camera cannot see and makes the other pieces bigger.

- Up close, two 512 textures with UV culling (5 MB) had slightly less error than one normal 1K texture (11 MB).
- Up close, with 512 textures in both cases, UV culling had 41 to 59% less error.
- Drawing the statues took the same time with UV culling on or off.

Error means how different the picture is from one drawn with a 4K texture.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/plots/memory-dark.svg">
  <img alt="Error in a closeup plotted against texture memory, for three statues, with and without UV culling" src="docs/plots/memory-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/plots/gpu-dark.svg">
  <img alt="GPU time to draw the statues, with and without UV culling" src="docs/plots/gpu-light.svg">
</picture>

UV culling helps when the camera is close. When the camera is far away, or the normal texture is already sharp enough, it does not help and can look slightly worse. [All results and how we tested](docs/uv-culling.md#test-results)

## Run the demo

![The demo in a browser, showing the robot and its texture](docs/preview.jpg)

You need Node 22.12+ and a browser with WebGL 2.

```sh
npm ci
npm run dev
```

Open the URL it prints. Press **1** for the full body, **2** for the head, **3** for a hand, or **Space** for a tour. Drag to orbit, right-drag to pan, scroll or pinch to zoom, and press **R** to reset.

To compare, zoom in, choose **Compare** and drag the divider. The left side always uses the full-body texture. The panel shows the score for each texture, which one is in use, how much of each part is visible, and the UV wireframe. You can also lock one texture from its menu.

The robot and its three 2048×2048 textures are generated in your browser. In the full-body texture the visor is 500×244 pixels. In the head texture it is 1524×756. The larger version is drawn again from the original vector art, so it has more detail. [`demo/atlases.js`](demo/atlases.js) arranges the textures and [`demo/paint.js`](demo/paint.js) draws them.

## UV culling in a game

The library in this repository uses two or three textures, and each one includes the whole model. The version in [Wanderglass](https://wanderglass.dev) goes further. A model can have any number of textures, and each one only includes the pieces visible from one view. Up close, this gives 2.1 to 3.3 times as many texture pixels along each side of the surface, at the same texture size.

![Diagram: the camera looks at the statue's face, and the texture only has the pieces it can see](docs/culling.jpg)

[How UV culling works](docs/uv-culling.md)

## Use your own character

1. Make two or three UV sets for the same mesh. Put the general one first. Every UV set must include every face of the mesh. Leave some padding between pieces.
2. Bake the same high-resolution source into a texture for each UV set. Keep lighting, seams and colors the same in all of them. Export all sets (for glTF: `TEXCOORD_0`, `TEXCOORD_1`, optionally `TEXCOORD_2`). Check that the exporter kept the extra UV sets.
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

`uv.add` validates `geometry.attributes.uv`, `uv1` and optionally `uv2`. It copies the material and replaces its base-color map. Use a white material tint for an untinted atlas. Mesh names are optional (up to 255). They only label the report and do not affect which texture is used. Each `AdaptiveUV` uses one texture choice for all of its meshes. Use `uv.pin(1)` to force the second map, `uv.pin(null)` to go back to automatic, and `uv.compare = 0.5` for a split view (`0` disables it). `uv.report` contains `scores`, visible `samples` and `regions`; `uv.selector.to` is the index of the chosen texture. Stop updating and call `uv.dispose()` to restore the original materials and release the probe.

## How it picks a texture

About 8 times a second, UV Magic draws the model into a small hidden image. For each pixel of the model in that image, it works out how many texture pixels each texture would give it. Parts that are hidden or off screen are not counted.

```text
density = sqrt(abs(det(dUV/dProbeXY)) × atlasPixels × probePixels / drawingBufferPixels)
score   = average over visible pixels of min(density / targetDensity, 1)
```

The texture with the highest score is used. Each pixel's score stops at 1, because extra texture pixels beyond that do not show on screen. The first texture gets a small bonus, so it is used when scores are close. Another texture must score higher by a set amount for a short time before UV Magic switches to it. It then fades from one texture to the other, reading each with its own UVs.

The score is an estimate. It does not know how detailed the artwork is, and it can be wrong on heavily stretched surfaces. A higher score does not mean the picture is better by that percentage.

To use the selection code with another renderer, import `LayoutSelector` from `uvmagic/selector`.

| Constructor option | Default | Meaning |
| --- | ---: | --- |
| `probeSize` | 160 | Longest side of the small image used for checking, in pixels |
| `sampleHz` | 8 | Most checks per second. Call `update` every frame anyway |
| `targetDensity` | 1 | Texture pixels wanted per screen pixel, along one side |
| `baseBias` | 0.055 | Points added to the first texture's score |
| `margin` | 0.025 | How much better another texture must score before switching |
| `dwell` / `fade` | 0.14 / 0.24 | Seconds to wait before switching, and seconds to fade |
| `releaseUnused` | false | Free GPU memory for textures not in use |

The demo checks 10 times a second while the camera moves, asks for more detail on small screens, and stops drawing when nothing changes.

## Costs and limits

- **Memory:** with `releaseUnused: true`, one texture is in GPU memory most of the time, two during a fade, and up to three in compare mode. A 2K RGBA8 texture is 16 MiB, or about 21.3 MiB with mipmaps. The demo also keeps its three source images in normal memory. Only use `releaseUnused` for textures nothing else uses. Loading one back onto the GPU can cause a short stutter. By default, your code frees the textures.
- **Speed:** each check is an extra draw and a read back from the GPU, which can cause a stall. Very small or thin parts can be missed. Test on your target hardware before using it on many characters.
- **Support:** Three.js r180 `WebGLRenderer`, drawing to the full canvas, with one opaque Basic, Standard, Physical or Phong material per mesh. It uses `onBeforeCompile`. Texture transforms must be baked into the UVs. Only the base-color map changes. It does not support custom shader hooks, alpha cutouts, displacement, XR, batched meshes or several materials on one mesh. Transparent objects are ignored when checking what is visible.
- **You make the textures.** UV Magic does not unwrap meshes, rearrange textures while running, stream tiles from disk, or add detail that is missing from the source.

## Related work

- [View-Dependent Rendering of Multiresolution Texture-Atlases](https://doi.org/10.1109/VIS.2005.112) (Buchholz & Döllner, 2005) picks texture resolution from the camera position and screen resolution.
- [Unreal's Streaming Virtual Texturing](https://dev.epicgames.com/documentation/en-us/unreal-engine/streaming-virtual-texturing-in-unreal-engine) loads only the texture tiles that are visible.
- [FastAtlas](https://arxiv.org/abs/2502.17712) (2025) finds the visible texture pieces and packs them on the GPU.

UV Magic picks between complete textures that an artist made in advance.

## Development and distribution

```sh
npm test                 # selection, authoring and material lifecycle tests
npx playwright install chromium  # if no system Chromium is available
npm run test:browser     # real WebGL pixel checks and desktop/mobile camera paths
npm run build            # static site in dist/, including the source download
npm run preview          # serve the static build locally
npm run source           # standalone uvmagic.zip
```

Set `CHROMIUM_PATH` to override the browser binary. The browser test can use software WebGL. If you contribute, include a camera path or test scene that shows the change, and a test for it. The code and procedural artwork are licensed under [MITNC-1.0](LICENSE). The Tripo models are separate private assets, not covered by the code license. Neither is the Wanderglass footage in `docs/`. The sculptures are Smithsonian Open Access scans, CC0. The demo uses Three.js (MIT) and Inter (SIL OFL 1.1); their licenses ship with the static build.

## Research and private inputs

The separate `lab/` source in the [GitHub repository](https://github.com/newjordan/uvmagic) has experiments that measure texture detail and GPU time, and a WebGL 2 version for the game. It needs files that are not in this repository. The default build and source ZIP contain only the procedural demo, library, and supporting files. The repository does not grant rights to other games or models.

[Contribution guide](CONTRIBUTING.md) · [Security policy](SECURITY.md)
