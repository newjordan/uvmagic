// Deterministic periodic material masters. Bake at build time, not in the frame loop.
export const SIDE = 512;
export const LAYERS = ['limestone', 'marble', 'bark', 'grain', 'frieze'];
const clamp = t => Math.max(0, Math.min(t, 1));
const smooth = t => (t = clamp(t), t*t*(3-2*t));
const mix = (a,b,w) => a+(b-a)*w;
const fract = x => x - Math.floor(x);

function hash(x, y, seed) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Periodic value noise. The lattice wraps, not the derivatives of the UVs.
function noise(u, v, nx, ny, seed) {
  const x = fract(u)*nx, y = fract(v)*ny, i = x|0, j = y|0;
  const a = (i+1)%nx, b = (j+1)%ny, t = smooth(x-i);
  return mix(mix(hash(i,j,seed),hash(a,j,seed),t),
             mix(hash(i,b,seed),hash(a,b,seed),t),smooth(y-j))-.5;
}

// Return height in texels, signed luminance variation, and mineral/cavity mask.
export function surface(layer, u, v) {
  const a = noise(u,v,5,5,3), b = noise(u,v,13,13,9);
  const c = noise(u,v,39,39,7), d = noise(u,v,111,111,4), e = noise(u,v,256,256,5);
  const grit = d*.52 + e*.48;
  const p = u+.065*a+.019*b+.006*c+.002*d, q = v+.051*b+.008*c+.003*e;
  if (layer === 0) {
    // Shell limestone: eroded beds, mineral inclusions, chipped hairline fissures.
    const bed = noise(p,q,7,32,11), grain = noise(p,q,56,103,17);
    const flaw = Math.abs(noise(p,q,5,7,19)+.19*b+.045*grit);
    const fault = (1-smooth(flaw*42))*smooth((c*.69+a+.02)*3);
    const pits = smooth((grain*.76+grit*.52-.194)*7);
    const body = bed*.48+grain*.31+grit*.63+c*.29;
    return [body*1.04-fault*1.8-pits*.68, body*.42-fault*.38-pits*.31+a*.12, pits+fault];
  }
  if (layer === 1) {
    // Two deformed vein fields at different angles and widths.
    const warp = a*.22+b*.073+c*.019+d*.006;
    const line = Math.abs(fract(u*2+v*3+warp*4+.5)-.5);
    const line2 = Math.abs(noise(p,q,9,11,13)+c*.16+grit*.023);
    const vein = (.56*(1-smooth(line*28))+.27*(1-smooth(line*6)))*smooth(.68+1.4*b)
      +.47*(1-smooth(line2*47))*smooth(.34+2*a);
    const cloud = noise(p,q,7,10,42)+b*.5+c*.2;
    return [grit*.29+cloud*.21-vein*.48, cloud*.28+grit*.25-vein*.8, vein];
  }
  if (layer === 2) {
    // Axially stretched cork, splitting plates and fine vertical fibres.
    const x = u+noise(u,v,6,4,12)*.058+noise(u,v,19,12,27)*.019+c*.008+grit*.004;
    const cork = noise(x,q,29,5,10), vein = noise(x,q,76,13,37);
    const groove = 1-smooth((cork+.24+vein*.22)*6);
    const split = 1-smooth((Math.abs(vein)-.006)*20);
    const fibre = noise(x,v,173,21,52);
    const body = cork*.92+vein*.44+fibre*.45+grit*.35;
    return [body*3.6-groove*2.1-split*.8, body*.74-groove*.33-split*.24, groove+.68*split];
  }
  if (layer === 4) {
    // Carved repeating guilloche. A separate chart for long, narrow mouldings
    // that would otherwise get a sliver of the landmark's source texture.
    const x = fract(u+.5)-.5, y = fract(v)-.5, r = Math.hypot(x,y);
    const angle = Math.atan2(y,x);
    const bevel = (distance, width) => 1-smooth((Math.abs(distance)-width*.45)/(width*.55));
    const wave = Math.cos(u*Math.PI*2)*.262;
    const rope = Math.max(bevel(y-wave,.051),bevel(y+wave,.051));
    const cut = Math.max(bevel(y-wave,.067),bevel(y+wave,.067));
    const stem = Math.max(bevel(y-wave,.015),bevel(y+wave,.015));
    const floret = bevel(r-.103,.075)*(.3+.7*Math.pow(Math.cos(angle*5),2));
    const band = bevel(Math.abs(y)-.364,.041) + bevel(Math.abs(y)-.44,.019);
    const pearl = bevel(Math.hypot(fract(u*8+.5)-.5,(Math.abs(y)-.364)*8),.214);
    const flower = floret + bevel(r,.05) + bevel(r-.19,.012);
    const recess = 1-smooth((Math.abs(y)-.292)*28);
    const high = rope*.72+stem*.27+flower*.82+band*.54+pearl*.32;
    const dark = (cut-rope)*.48+recess*.49+bevel(Math.abs(y)-.414,.013)*.43;
    return [high*8-dark*5+grit*.42, high*.68-dark*.93+grit*.16, dark];
  }
  const pore = smooth((grit*.6+c*.59-.18)*9);
  const speck = noise(u,v,436,436,2);
  const s = .52*grit+.21*c+.39*speck;
  return [s*.81-pore*.66, s*.54-pore*.44, pore];
}

export function bakeSurfaces() {
  const size = SIDE*SIDE, out = new Uint8Array(size*LAYERS.length*4);
  const heights = new Float32Array(size);
  const byte = v => Math.round(clamp(v)*255);
  for (let l=0; l<LAYERS.length; l++) {
    for (let i=0; i<size; i++) {
      const [h, albedo, mask] = surface(l, (i%SIDE)/SIDE, (i/SIDE|0)/SIDE);
      const k = (size*l+i)*4;
      heights[i] = h;
      out[k+2] = byte(.5 + albedo*.72);
      out[k+3] = byte(mask);
    }
    // Wrapped central differences. Store *slopes*, so averaging mip levels
    // attenuates the relief without having to normalize a filtered normal.
    for (let i=0; i<size; i++) {
      const k = (size*l+i)*4;
      const dx = heights[i%SIDE ? i-1 : i+SIDE-1] - heights[(i+1)%SIDE ? i+1 : i+1-SIDE];
      const dy = heights[(i+size-SIDE)%size] - heights[(i+SIDE)%size];
      out[k] = byte(.5+dx*.25);
      out[k+1] = byte(.5+dy*.25);
    }
  }
  return out;
}
