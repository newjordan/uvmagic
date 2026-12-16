import { SIDE, LAYERS } from './surfaces.js';

// One shared array for the scene. No per-instance state, framebuffer or readback.
export const textureBytes = LAYERS.length * 4 * (4*SIDE*SIDE-1)/3;
export function uploadSurfaces(gl, bytes, unit) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== SIDE*SIDE*4*LAYERS.length) {
    throw new RangeError('Invalid surface data');
  }
  if (!Number.isInteger(unit) || unit < 0 || unit >= gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS)) {
    throw new RangeError('Invalid texture unit');
  }
  const active = gl.getParameter(gl.ACTIVE_TEXTURE);
  const target = gl.TEXTURE_2D_ARRAY, texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+unit);
  const previous = gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY);
  try {
    gl.bindTexture(target,texture);
    gl.texStorage3D(target,1+Math.log2(SIDE),gl.RGBA8,SIDE,SIDE,LAYERS.length);
    gl.texSubImage3D(target,0,0,0,0,SIDE,SIDE,LAYERS.length,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
    gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.generateMipmap(target);
  } finally {
    gl.bindTexture(target,previous);
    gl.activeTexture(active);
  }
  return {
    texture, unit,
    bind() {
      const last = gl.getParameter(gl.ACTIVE_TEXTURE);
      gl.activeTexture(gl.TEXTURE0+unit);
      gl.bindTexture(target,texture);
      gl.activeTexture(last);
    },
    dispose() { gl.deleteTexture(texture); },
  };
}

/** WebGL 2 fragment include. Positions in metres; supply derivatives before divergent branches. */
export const environmentGLSL = /* glsl */`
uniform highp sampler2DArray uUVSurfaces;

// Flattened derivatives give the local texel footprint. Use a geometric mean
// rather than a camera-to-object distance: only the near side of a giant
// should get fine detail, and changing FOV or resolution must affect the result.
float uvMagicDensity(vec2 dx, vec2 dy) {
  return sqrt(abs(dx.x*dy.y - dx.y*dy.x));
}

// Mix the gradient (not the UVs) in the same basis as the input normal.
// Axes near zero contribute nothing, so a facade takes just one projection.
void uvMagicBand(vec3 p, vec3 dx, vec3 dy, vec3 w, float layer, float strength,
                 inout vec3 slope, inout vec2 tint) {
  vec4 s;
  if (w.x > 0.0) {
    s = textureGrad(uUVSurfaces, vec3(p.zy,layer), dx.zy, dy.zy);
    slope.zy += (s.rg-0.5)*(w.x*strength);
    tint += (s.ba-vec2(0.5,0.0))*(w.x*strength);
  }
  if (w.y > 0.0) {
    s = textureGrad(uUVSurfaces, vec3(p.xz,layer), dx.xz, dy.xz);
    slope.xz += (s.rg-0.5)*(w.y*strength);
    tint += (s.ba-vec2(0.5,0.0))*(w.y*strength);
  }
  if (w.z > 0.0) {
    s = textureGrad(uUVSurfaces, vec3(p.xy,layer), dx.xy, dy.xy);
    slope.xy += (s.rg-0.5)*(w.z*strength);
    tint += (s.ba-vec2(0.5,0.0))*(w.z*strength);
  }
}

// layer: 0 limestone, 1 veined marble, 2 bark. Density is source texels per
// pixel; supply zero if the mesh has no native texture. Geometry stays put.
void uvMagicSurface(vec3 p, vec3 dx, vec3 dy, vec3 normal, float layer,
                    float density, float gain, inout vec3 color,
                    inout vec3 bump, inout float roughness) {
  float footprint = max(dot(dx,dx),dot(dy,dy));
  // Even a dense map may contain baked lighting but no surface relief.
  float need = mix(1.0,0.58,smoothstep(0.33,1.35,density));
  float macro = gain*need*(1.0-smoothstep(0.000196,0.0016,footprint));
  if (macro < 0.002) return;
  vec3 w = normal*normal;
  w = max(w*w-0.012,vec3(0.0));
  w /= max(dot(w,vec3(1)),1e-6);
  vec3 slope = vec3(0.0);
  vec2 tint = vec2(0.0);
  float scale = layer>1.5 ? 0.56 : (layer>0.5 ? 0.23 : 0.26);
  // Low-frequency, object-anchored domain warp breaks up repeated fossils
  // across long facades. Keep it gentle so unwarped gradients remain useful.
  vec3 flow = sin(p.yzx*1.57 + p.zxy*0.69) + 0.57*sin(p.zxy*2.47 - p*0.75);
  vec3 master = p + flow*(layer>1.5 ? 0.019 : 0.107);
  uvMagicBand(master*scale,dx*scale,dy*scale,w,layer,macro,slope,tint);
  float fine = macro*(1.0-smoothstep(0.00000225,0.000064,footprint));
  if (fine > 0.002) {
    // A second physical UV layout, not a magnified copy of the macro image.
    float frequency = layer>1.5 ? 3.13 : 2.23;
    uvMagicBand(p*frequency,dx*frequency,dy*frequency,w,
                layer>1.5 ? 2.0 : 3.0,fine*(layer>1.5 ? 0.42 : 0.76),slope,tint);
  }
  float stone = 1.0-step(1.5,layer);
  vec3 stain = mix(vec3(0.10,0.17,0.24),vec3(0.19,0.13,0.065),stone);
  color *= max(vec3(0.21),vec3(1.0+1.27*tint.x)-stain*tint.y);
  bump += (slope - normal*dot(normal,slope)) * (layer>1.5 ? 1.22 : 1.52);
  roughness = clamp(roughness + tint.y*0.19 - tint.x*0.22,0.04,1.0);
}

// Optional artist-placed detail chart. uv.y spans a single moulding, uv.x
// repeats along its length. The gate uses the actual size of the carved motif.
void uvMagicFrieze(vec2 uv, vec2 dx, vec2 dy, vec3 along, vec3 up, float weight,
                   inout vec3 color, inout vec3 bump, inout float roughness) {
  float fade = weight * (1.0-smoothstep(0.010,0.026,max(length(dx),length(dy))));
  fade *= 1.0-smoothstep(0.45,0.5,abs(uv.y-0.5));
  if (fade < 0.002) return;
  vec4 texel = textureGrad(uUVSurfaces, vec3(uv,4.0), dx,dy);
  color *= max(vec3(0.18),vec3(1.0) + vec3(1.08,0.91,0.66)*(texel.b-0.5)*fade*1.72);
  bump += ((texel.x-0.5)*along+(texel.y-0.5)*up)*(1.74*fade);
  roughness = clamp(roughness+(texel.a-0.5)*fade*0.19,0.04,1.0);
}
`;
