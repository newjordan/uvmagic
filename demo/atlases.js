import { CanvasTexture, Float32BufferAttribute, SRGBColorSpace } from 'three';
import { paint } from './paint.js';

// Author coordinates in 1/16ths, top-left origin. Each cell is 128 texels.
// Every atlas contains every island; mirrored parts reuse the same paint.
export const layouts = [
  {
    name: 'Full body', charts: {
      display: [0, 0, 4, 2], brow: [0, 2, 4, 3], dome: [4, 0, 4, 3],
      helmet: [4, 3, 4, 3], ear: [0, 5, 2, 2], shell: [2, 5, 2, 2],
      chest: [8, 0, 5, 5], side: [13, 0, 3, 5], pack: [8, 5, 5, 5],
      shoulder: [13, 5, 3, 3], arm: [13, 8, 3, 3],
      glove: [4, 6, 2, 2], cuff: [6, 6, 2, 2],
      palm: [0, 7, 2, 2], wrist: [2, 7, 2, 2],
      thigh: [4, 8, 4, 4], knee: [0, 9, 4, 4], boot: [0, 13, 4, 3],
      sole: [4, 12, 4, 4], shin: [8, 10, 5, 6], trim: [13, 11, 3, 5],
    },
  },
  {
    name: 'Head', charts: {
      display: [0, 0, 12, 6], brow: [0, 6, 9, 6], dome: [9, 6, 7, 5],
      helmet: [0, 12, 6, 4], ear: [12, 0, 4, 4], shell: [12, 4, 4, 2],
      chest: [6, 12, 3, 3], side: [9, 11, 2, 3], pack: [11, 11, 3, 3],
      shoulder: [14, 11, 2, 2], arm: [14, 13, 2, 1],
      glove: [6, 15, 1, 1], cuff: [7, 15, 1, 1],
      palm: [8, 15, 1, 1], wrist: [15, 15, 1, 1],
      thigh: [9, 14, 2, 2], knee: [11, 14, 2, 2], boot: [13, 14, 2, 1],
      sole: [13, 15, 1, 1], shin: [14, 15, 1, 1], trim: [15, 14, 1, 1],
    },
  },
  {
    name: 'Hands', charts: {
      glove: [0, 0, 7, 7], cuff: [7, 0, 6, 7], palm: [0, 7, 5, 5], wrist: [5, 7, 5, 5],
      display: [10, 7, 4, 2], brow: [10, 9, 4, 3], dome: [13, 0, 3, 2],
      helmet: [13, 2, 3, 2], ear: [14, 7, 2, 2], shell: [14, 9, 2, 2],
      chest: [0, 12, 4, 4], side: [4, 12, 2, 4], pack: [6, 12, 3, 4],
      shoulder: [13, 4, 3, 3], arm: [14, 11, 2, 3],
      thigh: [9, 12, 2, 2], knee: [9, 14, 2, 2], boot: [11, 12, 3, 2],
      sole: [11, 14, 2, 2], shin: [13, 14, 2, 2], trim: [15, 14, 1, 2],
    },
  },
];

const size = 2048;
const pad = 6;

export function rect([x, y, w, h]) {
  const grid = size / 16;
  return [x * grid + pad, y * grid + pad, w * grid - 2 * pad, h * grid - 2 * pad];
}

export function bake() {
  for (const layout of layouts) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#171b20';
    ctx.fillRect(0, 0, size, size);
    for (const [key, chart] of Object.entries(layout.charts)) {
      const [x, y, w, h] = rect(chart);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(w / 1000, h / 1000);
      ctx.beginPath();
      ctx.rect(0, 0, 1000, 1000);
      ctx.clip();
      paint(ctx, key);
      ctx.restore();
      // Bleed the outermost pixel, including corners, into the mip gutters.
      ctx.drawImage(canvas, x, y, w, 1, x, y - pad, w, pad);
      ctx.drawImage(canvas, x, y + h - 1, w, 1, x, y + h, w, pad);
      ctx.drawImage(canvas, x, y - pad, 1, h + 2 * pad, x - pad, y - pad, pad, h + 2 * pad);
      ctx.drawImage(canvas, x + w - 1, y - pad, 1, h + 2 * pad, x + w, y - pad, pad, h + 2 * pad);
    }
    layout.texture = new CanvasTexture(canvas);
    layout.texture.colorSpace = SRGBColorSpace;
    layout.texture.anisotropy = 4;
    layout.texture.name = layout.name;
  }
  return layouts;
}

// RoundedBoxGeometry has six non-indexed, evenly sized face groups. For a
// cylinder the three groups are side, top, bottom. No per-frame UV edits.
export function unwrap(geometry, charts) {
  const source = geometry.attributes.uv;
  layouts.forEach((layout, index) => {
    const uv = new Float32Array(source.count * 2);
    geometry.groups.forEach(({ start, count }, face) => {
      const [x, y, w, h] = rect(layout.charts[charts[face]]);
      for (let i = start; i < start + count; i++) {
        uv[2 * i] = (x + source.getX(i) * w) / size;
        uv[2 * i + 1] = 1 - (y + (1 - source.getY(i)) * h) / size;
      }
    });
    geometry.setAttribute(`uv${index || ''}`, new Float32BufferAttribute(uv, 2));
  });
}
