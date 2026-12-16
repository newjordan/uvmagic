// Three supplies uv unconditionally, but only declares additional sets for
// built-in maps that use them. The two-layout variant aliases the third set.
function attributes(count) {
  return `
    #ifndef USE_UV1
      attribute vec2 uv1;
    #endif
    ${count === 3 ? `
    #ifndef USE_UV2
      attribute vec2 uv2;
    #endif` : ''}
    vec2 magicUV(int index) {
      if (index == 0) return uv;
      ${count === 3 ? 'if (index == 2) return uv2;' : ''}
      return uv1;
    }
  `;
}

export function feedbackVertex(count) {
  return `
    #include <common>
    #include <morphtarget_pars_vertex>
    #include <skinning_pars_vertex>
    #include <logdepthbuf_pars_vertex>
    ${attributes(count)}
    varying vec2 coord0, coord1, coord2;
    void main() {
      coord0 = magicUV(0);
      coord1 = magicUV(1);
      coord2 = magicUV(2);
      #include <morphinstance_vertex>
      #include <skinbase_vertex>
      #include <begin_vertex>
      #include <morphtarget_vertex>
      #include <skinning_vertex>
      #include <project_vertex>
      #include <logdepthbuf_vertex>
    }
  `;
}

export const feedbackFragment = `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec2 coord0, coord1, coord2;
  uniform float regionID;
  uniform vec3 densityScale;

  float density(vec2 coord) {
    // Area of this probe pixel in UV space. Convert to a linear density
    // (the geometric mean of the two footprint axes) before scoring.
    return sqrt(abs(determinant(mat2(dFdx(coord), dFdy(coord)))));
  }
  void main() {
    #include <logdepthbuf_fragment>
    vec3 ratios = vec3(density(coord0), density(coord1), density(coord2));
    gl_FragColor = vec4(min(vec3(1.0), ratios * densityScale), regionID / 255.0);
  }
`;

// Sample both sets *before* blending. Interpolating UVs instead would travel
// across unrelated islands. sRGB textures are decoded to linear RGB by WebGL.
export function patchColor(shader, uniforms, count) {
  Object.assign(shader.uniforms, uniforms);
  const varyings = 'varying vec2 magicA, magicB, magicBase;\n';
  shader.vertexShader = attributes(count) + varyings + `
    uniform int magicFrom, magicTo;
  ` + shader.vertexShader.replace('#include <uv_vertex>', `
    #include <uv_vertex>
    magicA = magicUV(magicFrom);
    magicB = magicUV(magicTo);
    magicBase = uv;
  `);
  shader.fragmentShader = varyings + `
    uniform sampler2D magicMapA, magicMapB, magicReference;
    uniform float magicBlend, magicSplit;
  ` + shader.fragmentShader.replace('#include <map_fragment>', `
    vec4 albedo = texture2D(magicMapA, magicA);
    if (magicBlend > 0.0) {
      albedo = mix(albedo, texture2D(magicMapB, magicB), magicBlend);
    }
    if (magicSplit > 0.0) {
      vec4 original = texture2D(magicReference, magicBase);
      albedo = mix(original, albedo, step(magicSplit, gl_FragCoord.x));
    }
    diffuseColor *= albedo;
  `);
}
