// One 2K page and one UV stream, even when a Tripo face spans two tiles.
// Inset coordinates stay in the source 4K pixel grid. Explicit gradients
// ignore discontinuities in the page table when filtering across borders.
export function riderDetail(tiles) {
  return `
    const int table[324] = int[324](${tiles.join(',')});
    vec2 src = clamp(tuv * 8192.0, vec2(0.0), vec2(4095.99));
    ivec2 cell = ivec2(src / 228.0);
    int slot = table[cell.x + 18 * cell.y];
    float weight = 1.0 - smoothstep(0.52,1.45,uvMagicDensity(tdx*2048.0,tdy*2048.0));
    if (slot >= 0 && weight > 0.0) {
      vec2 local = src - vec2(cell) * 228.0;
      vec2 offset = vec2(slot % 8,slot / 8) * 256.0 + 14.0;
      vec3 fine = textureGrad(uTripoHD,(offset+local)/2048.0,tdx*4.0,tdy*4.0).rgb;
      alb = mix(alb,fine,weight);
    }
  `;
}
