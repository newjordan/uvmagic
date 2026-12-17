import * as T from 'three';
import { AdaptiveUV, LayoutSelector } from '/src/three.js';

// Fixed camera paths, normalized to the Tripo meshes. No shot or feature
// information is passed to the runtime selector. The two Oak paths share a mesh.
const paths = {
  shield: [[.06,.545,.077], [-.035,.04,1], .174],
  dial: [[0,.702,.235], [-.18,.78,.62], .27],
  dawn: [[0,.818,.125], [.07,.03,1], .205],
  gold: [[-.006,.078,.105], [0,-.5,1], .092],
};
const width=1920, height=1080, frames=216, dt=1/60;
const poses = { 8:'wide', 48:'approach', 72:'blend', 108:'close' };
const settings = {probeSize:128,sampleHz:8,dwell:.12,fade:.36,baseBias:.024,margin:.009,targetDensity:1.18};
// Two balanced Williams squares. P is the identical adaptive shader with both
// textures uploaded before frame zero; A evicts after a fade as in the demo.
const orders = ['SARP','APSR','PRAS','RSPA','PRAS','SARP','RSPA','APSR'];
const adaptive = mode=>mode==='A'||mode==='P';
const check = (ok,msg)=>{ if(!ok) throw Error(msg); };
const vec = xyz=>new T.Vector3(...xyz);
const renderer = new T.WebGLRenderer({alpha:true,antialias:false,powerPreference:'high-performance'});
renderer.setSize(width,height);
renderer.setClearColor(0,0);
const gl=renderer.getContext(), timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
const device={gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),width,height};
check(timer && !/swiftshader|llvmpipe|software/i.test(device.gpu),'Hardware GPU with timer queries required');
check(gl.drawingBufferWidth===width && gl.drawingBufferHeight===height,'Incorrect framebuffer');
const camera=new T.PerspectiveCamera(32,width/height,.003,8);
const scene=new T.Scene();
function cameraAt(id,i) {
  const [target,eye,span] = paths[id];
  const k=T.MathUtils.smoothstep(Math.min(i-12,180-i)/60,0,1);
  const aim=vec([0,.5,0]).lerp(vec(target),k);
  const direction=vec(id==='dial' ? [-.25,.49,1] : [-.17,.08,1]).normalize().lerp(vec(eye).normalize(),k).normalize();
  const distance=1.38*(span/1.38)**k/(2*Math.tan(camera.fov*Math.PI/360));
  camera.position.copy(aim).addScaledVector(direction,distance);
  camera.lookAt(aim);
}
async function load(f) {
  const loader=new T.TextureLoader();
  const maps=await Promise.all([`${f.key}-2`,`${f.id}-feature`,`${f.key}-4`].map(async (name,i)=>{
    const map=await loader.loadAsync(`/input/${name}.png`);
    check(map.image.width===(i===2?4096:2048) && map.image.width===map.image.height, 'Map size');
    map.flipY=false; map.colorSpace=T.SRGBColorSpace; map.anisotropy=4;
    return map;
  }));
  const raw=await (await fetch(`/input/${f.id}.bin`)).arrayBuffer();
  const geometry=new T.BufferGeometry(); let offset=0;
  for (const [name,size] of [['position',3],['uv',2],['uv1',2]]) {
    const values=new Float32Array(raw,offset,f.vertices*size); offset+=values.byteLength;
    geometry.setAttribute(name,new T.BufferAttribute(values,size));
  }
  const indices=new Uint32Array(raw,offset);
  check(indices.length===3*f.triangles && indices.every(v=>v<f.vertices),'Mesh indices');
  geometry.setIndex(new T.BufferAttribute(indices,1));
  const basic=map=>new T.MeshBasicMaterial({map,side:T.DoubleSide});
  const mesh=new T.Mesh(geometry,basic(maps[0]));
  const modes={S:mesh.material,R:basic(maps[2])};
  const magic=new AdaptiveUV({...settings,releaseUnused:true,layouts:maps.slice(0,2).map(texture=>({texture}))});
  magic.add(mesh); modes.A=mesh.material; modes.P=mesh.material;
  scene.add(mesh);
  return {maps,mesh,modes,magic};
}

// Weight of the feature map, including the reverse leg of each crossfade.
function weight(s) {return s.from+(s.to-s.from)*s.blend;}
async function finish(queries){
  gl.flush(); const deadline=performance.now()+10000;
  while(!gl.getQueryParameter(queries.at(-1),gl.QUERY_RESULT_AVAILABLE)) {
    check(performance.now()<deadline,'GPU timer timeout');
    await new Promise(r=>setTimeout(r,3));
  }
  check(!gl.getParameter(timer.GPU_DISJOINT_EXT),'Disjoint GPU timer');
  return queries.map(q=>{
    const ns=gl.getQueryParameter(q,gl.QUERY_RESULT); gl.deleteQuery(q);
    check(ns>0 && Number.isFinite(ns),'Invalid GPU result');return ns/1e6;
  });
}
function pixels(target){gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,target);}
// At the current pose only, compare today's blend with the previous frame's
// blend. Subtracting the actual previous frame would also measure camera motion.
function jump(a,b){
  let sum=0,count=0;
  const hist=new Uint32Array(256);
  for(let p=0;p<a.length;p+=4) if(a[p+3]){
    const r=Math.abs(a[p]-b[p]),g=Math.abs(a[p+1]-b[p+1]),blue=Math.abs(a[p+2]-b[p+2]);
    sum+=r+g+blue;count++;hist[Math.max(r,g,blue)]++;
  }
  check(count>0,'Empty change mask');
  let n=0,p99=0;while((n+=hist[p99])<count*.99)p99++;
  return {mae:sum/(3*count),p99};
}

export async function measure(f) {
  const {maps,mesh,modes,magic}=await load(f);
  const begin=(mode,replay=false)=>{
    mesh.material=modes[mode]; cameraAt(f.id,0);
    magic.releaseUnused=!replay && mode!=='P';
    if(mode==='P')renderer.initTexture(maps[1]);
    if(adaptive(mode)) {
      magic.selector=new LayoutSelector(settings);
      magic.elapsed=Infinity;magic.update(renderer,scene,camera,dt);
    }
    for(let j=0;j<6;j++)renderer.render(scene,camera);
    // Start each recorded path with a resident general map and no history.
    if(adaptive(mode)) {magic.selector=new LayoutSelector(settings);magic.elapsed=Infinity;}
  };
  const draw=(mode)=>{
    if(adaptive(mode))magic.update(renderer,scene,camera,dt);
    renderer.render(scene,camera);
  };
  const trials=[];let track;
  for (const order of orders) for(const mode of order){
    begin(mode);
    const queries=Array.from({length:frames},()=>gl.createQuery());
    const states=[],submit=[];
    gl.getParameter(timer.GPU_DISJOINT_EXT);
    for(let i=0;i<frames;i++) {
      cameraAt(f.id,i);
      const before=magic.report;
      gl.beginQuery(timer.TIME_ELAPSED_EXT,queries[i]);
      const t=performance.now();draw(mode);submit.push(performance.now()-t);
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      if(adaptive(mode)) {
        const s=magic.selector;
        states.push({to:s.to,mix:weight(s),probe:magic.report!==before,maps:magic.bound.size,
          textures:renderer.info.memory.textures,scores:magic.report.scores});
      }
    }
    const gpu=await finish(queries);
    trials.push({order,mode,gpu,submit,residentTextures:renderer.info.memory.textures});
    if(adaptive(mode)) {
      if(!track){check(mode==='A','Eviction baseline must run first');track=states;}
      check(states.every((s,i)=>s.mix===track[i].mix && s.to===track[i].to),'Non-repeatable transition');
      check(states.every(s=>s.maps>=1 && s.maps<=2 && s.textures===(mode==='P'?3:s.maps+1)),'Unexpected adaptive texture residency');
    }
    for(const map of maps)map.dispose();
  }
  // Independent, untimed replay for lossless stills, drift checks and motion.
  // Keep both maps available here for the counterfactual same-pose draws only.
  const captures={},video=[],changes=[];
  const thumb=document.createElement('canvas');thumb.width=768;thumb.height=432;
  const ctx=thumb.getContext('2d');
  const a=new Uint8Array(width*height*4),b=new Uint8Array(a.length);
  const png=()=>gl.canvas.toDataURL('image/png').split(',')[1];
  function alternate(mix){
    const u=magic.uniforms;
    u.magicFrom.value=0;u.magicTo.value=1;u.magicBlend.value=mix;
    u.magicMapA.value=maps[0];u.magicMapB.value=maps[1];
    renderer.render(scene,camera);pixels(b);
  }
  for(const mode of ['S','R','A']) {
    begin(mode,true);
    for(let i=0;i<frames;i++) {
      if(mode!=='A' && !poses[i])continue;
      cameraAt(f.id,i); draw(mode);
      if(poses[i]){
        const key=poses[i];captures[`${key}-${mode}`]=png();
        if(mode==='S') {draw(mode);check(captures[`${key}-S`]===png(),'Repeat draw drift');}
      }
      if(mode!=='A')continue;
      check(track[i].mix===weight(magic.selector),'Replay selection mismatch');
      if(i%2===0){
        ctx.fillStyle='#11191b';ctx.fillRect(0,0,thumb.width,thumb.height);
        ctx.drawImage(gl.canvas,0,0,thumb.width,thumb.height);
        video.push(thumb.toDataURL('image/jpeg',.95).split(',')[1]);
      }
      if(i>0 && track[i].mix!==track[i-1].mix) {
        pixels(a);alternate(track[i-1].mix);
        const delta={i,...jump(a,b)};
        if(track[i-1].mix===0 || track[i-1].mix===1){
          a.set(b);alternate(1-track[i-1].mix);delta.cut=jump(a,b);
        }
        changes.push(delta);
      }
    }
  }
  check(gl.getError()===gl.NO_ERROR,'WebGL error');
  const probe=[magic.feedback.target.width,magic.feedback.target.height];
  magic.dispose();mesh.geometry.dispose();scene.remove(mesh);
  modes.S.dispose();modes.R.dispose();for(const m of maps)m.dispose();
  check(renderer.info.memory.textures===0,'Texture leak');
  return {device,settings,frames,dt,orders,poses,probe,path:paths[f.id],track,trials,changes,captures,video};
}
