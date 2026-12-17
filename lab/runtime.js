import { environmentGLSL, uploadSurfaces, textureBytes } from '../src/environment.js';
import { installCamera } from './camera.js';
import { riderDetail } from './atelier/sheet.js';

function classify(name = '') {
  if (!name) return 0;
  const id = name.split(':')[0];
  if (window.uvArt && id === 'hm_marble_statue') return 5;
  if (window.uvArt && id === 'mo_marble_giant') return 0;
  if (id === 'ar_arc_triomphe') return window.uvArt ? 1 : 4;
  if (/^(pg_ur_ziggurat|pg_pharos|mo_desert_colossus|nt_rock_arch|nt_cairn|aw_forest_shrine)$/.test(id)) return 1;
  if (/marble|_statue$|^mo_(dragon_fountain|sun_dial|star_gate)$/.test(id)) return 2;
  if (/^tr_(oak|pine|snag)|^aw_hollow_log/.test(id)) return 3;
  return 0;
}

function before(shader, marker, code) {
  const at = shader.lastIndexOf(marker);
  if (at < 0) throw Error(`Missing shader marker: ${marker}`);
  return shader.slice(0,at) + code + '\n' + shader.slice(at);
}

// Cut at the existing material stage, ahead of lighting, snow and wetness.
// Keep the native pass, masks and HD-map cache. Never touch shadows or depth.
function adapt(name, vert, frag) {
  const tree = name==='tree';
  frag = before(frag,'void main()',environmentGLSL+`
    uniform float uUVSplit;
    ${tree ? 'in vec3 vUVRest;' : ''}`);
  const right = 'gl_FragCoord.x >= uUVSplit*uScreen.x';
  if (tree) {
    vert = before(vert,'void main()', 'out vec3 vUVRest;');
    vert = before(vert,'if (uHitN > 0', 'vUVRest = iPos.xyz + p;');
    frag = before(frag,'treeCut(n, leafId, leafM);',`
      vec3 uvDx = dFdx(vUVRest), uvDy = dFdy(vUVRest);
    `);
    frag = before(frag,'vec3 c = litLeanSurface(albedo',`
      if (uBark > 0.5 && uBark < 1.5 && leaf < 0.5 && vUv.z > -0.5 && ${right}) {
        vec3 uvSlope = vec3(0.0);
        uvMagicSurface(vUVRest,uvDx,uvDy,normalize(vN),2.0,0.0,1.0-snow,albedo,uvSlope,rough);
        n = normalize(n+uvSlope);
      }
    `);
  } else if (name==='tripo') {
    if (window.uvArt) frag = before(frag,'float trGlow = 0.0;',`
      if (trHD && uTrW.w == 5.0 && ${right}) {
        ${riderDetail(window.uvTiles)}
      }
    `);
    frag = before(frag,'trGlow = kGlow;',`
      if (uTrW.w > 0.5 && uTrW.w < 5.0 && ${right}) {
        float layer = uTrW.w==4.0 ? 0.0 : uTrW.w-1.0;
        float density = trHD ? uvMagicDensity(tdx*uTr.z, tdy*uTr.z) : 0.0;
        float wood = max(1.0-smoothstep(0.18,0.68,kLeaf),1.0-smoothstep(-1.2,0.0,vWp.y-uTrO.y));
        float weight = layer > 1.5 ? wood : (1.0-kMetal);
        if (layer == 1.0) weight = 1.17*(1.0-0.65*kMetal);
        vec3 pos = vWp-uTrO;
        uvMagicSurface(pos,dp1,dp2,nG,layer,density,weight,alb,nb,rough);
        if (uTrW.w == 4.0) {
          vec3 along = vec3(-sin(uTr.w),0.0,cos(uTr.w));
          vec3 face = vec3(along.z,0.0,-along.x);
          vec2 plane = vec2(dot(pos,along),pos.y+30.0);
          vec2 gradX = vec2(dot(dp1,along),dp1.y), gradY = vec2(dot(dp2,along),dp2.y);
          float front = smoothstep(0.85,0.985,abs(dot(face,nG)));
          // Reserve the bas-relief panels and the attic. A flat facet on a
          // carved figure is not a brick just because it faces the street.
          float pillar = abs(plane.x);
          float carving = (1.0-smoothstep(7.5,8.9,abs(pillar-20.1)))
              * smoothstep(8.1,9.3,plane.y);
          front *= (1.0-carving)*(1.0-smoothstep(30.0,31.0,plane.y));
          // Only the vertical plane of the piers, not the figure group.
          if (front>0.0 && abs(plane.x)>8.5 && abs(plane.x)<31.7) {
            float course = floor(plane.y/0.83);
            vec2 tile = vec2(plane.x/1.87+mod(course,2.0)*0.5,plane.y/0.83);
            vec2 edge = abs(fract(tile+0.5)-0.5)*vec2(1.87,0.83);
            float fw = max(length(gradX),length(gradY));
            float seam = smoothstep(0.52,0.68,abs(plane.y-6.79)) * (1.0-smoothstep(0.004,0.016+fw,min(edge.x,edge.y)))
              * front*(1.0-smoothstep(0.017,0.04,fw))*(1.0-smoothstep(14.3,15.3,abs(dot(face,pos))));
            alb *= 1.0-0.41*seam;
            nb -= (edge.x < edge.y ? along : vec3(0,1,0))*seam*0.28;
            uvMagicFrieze(vec2(plane.x,plane.y-6.2)/1.18,gradX/1.18,gradY/1.18,
                           along,vec3(0,1,0),front,alb,nb,rough);
          }
        }
      }
    `);
  } else {
    frag = before(frag,'float snow = vPrm.z * (1.0 - hoop)',`
      if ((mason>0.5 || conc>0.5 || lib==92 || lib==93) && pin==0 && ${right}) {
        uvMagicSurface(vWp,dp1,dp2,nG,0.0,0.0,0.81,alb,nb,rough);
      }
    `);
  }
  return [vert,frag];
}

export async function setup() {
  let bytes = new Uint8Array(await (await fetch('/tiles.rgba')).arrayBuffer());
  let surface, mode = 'adaptive', split = .5;
  const bound = new Set();
  const lab = {
    classify, textureBytes,
    get mode() { return mode; },
    get programs() { return [...bound]; },
    setMode(next, fraction=.5) {
      if (!['native','adaptive','split'].includes(next)) throw Error('Bad display mode');
      mode = next;
      split = fraction;
    },
    program(gl,create,name,v,f,slots) {
      const original = create(name,v,f,slots);
      if (!['prop','tripo','tree'].includes(name)) return original;
      if (!surface) {
        surface = uploadSurfaces(gl,bytes,23);
        surface.bind();
        bytes = null;
      }
      const enhanced = create(name,...adapt(name,v,f),slots);
      const active = () => mode==='native' ? original : enhanced;
      let last;
      return {
        name,
        get p() { return active().p; },
        get u() { return active().u; },
        use() {
          const shader = active();
          shader.use();
          if (shader===enhanced) {
            const wipe = mode==='split' ? split : 0;
            if (last === undefined) {
              if (!shader.u.uUVSurfaces || !shader.u.uUVSplit) throw Error(`Inactive UV layer: ${name}`);
              gl.uniform1i(shader.u.uUVSurfaces,surface.unit);
              bound.add(name);
            }
            if (last !== wipe) gl.uniform1f(shader.u.uUVSplit,wipe);
            last = wipe;
          }
          return this;
        },
      };
    },
  };
  window.uvLab = lab;
  installCamera(lab);
  return lab;
}
