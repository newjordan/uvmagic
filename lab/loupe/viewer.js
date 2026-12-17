import * as T from 'three';
import {Feedback} from './feedback.js';
import {LayoutSelector} from './selector.js';
import {asset,loadMap,makeMaterial,studio} from './material.js';

const $=id=>document.getElementById(id);
const stage=$('stage'),canvas=$('view'),load=$('load');
const params=new URLSearchParams(location.search);
const names=['body','horse','knight'],labels=['Full statue','Horse','Knight'];
// Target in metres, span across the shorter screen axis, azimuth, elevation.
const shots=[
  ['all','Full view',[0,5.02,0],11.1,-.16,.026],
  ['horse','Horse',[-1.63,6.025,.62],1.27,-.29,.094],
  ['eye','Eye',[-1.684,6.133,.733],.443,-.18,.065],
  ['helm','Knight',[.183,6.491,.211],.716,-.56,.072],
  ['visor','Visor',[.155,6.49,.285],.335,-.26,.029],
  ['shield','Shield',[.596,5.405,.75],1.786,-.01,-.08],
  ['pair','Rider',[-.55,5.951,.39],3.48,-.185,.064],
];
let renderer,mesh,info,feedback,scene,camera,turnLight,selector,left,right,entries,previous;
let stacked=false,wipe=false,cut=.5,selected=1,transition=null,tour=false,hold=0,last=0,probeAt=0,dirty=true;
let base,layouts,report,width,height,frameW,frameH,needsProbe=true;
const pose={target:new T.Vector3(),span:1,az:0,el:0};
const min=.13,max=18;
const clamp=T.MathUtils.clamp,lerp=T.MathUtils.lerp;
const cache=new Map();
const ray=new T.Raycaster();

function release(maps){
  for(const map of maps){map.dispose();map.image.close();}
}
function discardUnused(keep){
  for(const [key,row] of cache){
    if(keep.includes(row))continue;
    cache.delete(key);release([row.albedo,row.normal,row.orm]);
  }
}
async function page(mode,index){
  const key=mode+':'+index;
  if(cache.has(key))return cache.get(key);
  const maps=[];
  try{
    if(mode==='old'&&previous&&!previous.hasAttribute('uv')){
      const uv=new Float32Array(await asset('legacy/uv.bin'));
      previous.setAttribute('uv',new T.BufferAttribute(uv,2));
    }
    const n=names[index];
    const paths=['BaseColor','Normal','ORM'].map(c=>mode==='old'?`legacy/${c}.png`:mode==='2'?`small/${n}/${c}.png`:
      `${n}/${c==='Normal'?'normal8':'WhiteOak_'+c}.png`);
    const side=mode==='2'?2048:4096;
    for(const [i,path] of paths.entries()){
      const t=await loadMap(path,i===0);maps.push(t);
      if(t.image.width!==side||t.image.height!==side)throw Error(`Incorrect texture: ${path}`);
      renderer.initTexture(t);
    }
    const [albedo,normal,orm]=maps;
    const row={index,side,albedo,normal,orm,texture:albedo};
    cache.set(key,row);return row;
  }catch(e){release(maps);throw e;}
}
async function materials(){
  const fixed=$('base'),adaptive=$('adaptive'),progress=load.querySelector('progress');
  fixed.disabled=adaptive.disabled=true;
  load.hidden=progress.hidden=false;$('fallback').hidden=true;
  async function prepare(){
    // The previous comparison used to request and decode twelve 4K maps
    // at once. Stage uploads and share the body set across equal panels.
    progress.value=4;
    const rows=[];
    for(const [mode,i] of [[fixed.value,0],...names.map((_,i)=>[adaptive.value,i])]){
      load.querySelector('div').textContent=`Loading ${mode==='old'?'previous':labels[i]} · ${mode==='2'?'2K':'4K'}`;
      rows.push(await page(mode,i));progress.value+=24;
    }
    [base,...layouts]=rows;discardUnused(rows);
  }
  try{
    try{await prepare();}
    catch(e){
      discardUnused([]);
      if(fixed.value==='2'&&adaptive.value==='2')throw e;
      console.warn('Using 2K after material failure:',e);
      fixed.value=adaptive.value='2';
      await prepare();
    }
  }catch(e){discardUnused([]);throw e;}
  finally{
    fixed.disabled=adaptive.disabled=false;
  }
  $('fixedPage').src=$('base').value==='old'?'/legacy-atlas.jpg':'/body/atlas.jpg';
  feedback?.dispose();feedback=new Feedback(layouts,192,1.38);
  feedback.regions.push('White Oak');
  selector=new LayoutSelector({dwell:.09,fade:.36,baseBias:.027,margin:.012});
  left??=makeMaterial(base);right??=makeMaterial(layouts[0]);
  load.hidden=true;probeAt=0;dirty=true;
}
function resize(){
  const w=stage.clientWidth,h=stage.clientHeight;
  stacked=!wipe&&matchMedia('(max-aspect-ratio:4/5)').matches;
  const scale=Math.min(devicePixelRatio,2,Math.sqrt(5000000/(w*h)));
  width=Math.max(2,2*Math.floor(w*scale/2));height=Math.max(2,2*Math.floor(h*scale/2));
  frameW=wipe||stacked?width:width/2;frameH=stacked?height/2:height;
  renderer.setSize(width,height,false);probeAt=0;dirty=true;
}
function mode(on){
  wipe=on;stage.classList.toggle('wipe',on);
  $('wipeView').setAttribute('aria-pressed',on);$('pairView').setAttribute('aria-pressed',!on);
  resize();
}
function place(){
  const {target,span,az,el}=pose;
  camera.aspect=frameW/frameH;
  const h=span/Math.min(1,camera.aspect);
  const radius=h/(2*Math.tan(camera.fov*Math.PI/360));
  camera.position.setFromSphericalCoords(radius,Math.PI/2-el,az).add(target);
  camera.lookAt(target);camera.updateProjectionMatrix();camera.updateMatrixWorld();
  $('zoomLevel').value=1000*Math.log(max/span)/Math.log(max/min);
}
function visit(i,duration=.76){
  selected=i;const [,,xyz,span,az,el]=shots[i];
  const from={...pose,target:pose.target.clone()};
  from.az=az+Math.atan2(Math.sin(from.az-az),Math.cos(from.az-az));
  transition={from,target:new T.Vector3(...xyz),span,az,el,time:0,duration};
  for(const [j,b] of Array.from($('shots').children).entries())b.setAttribute('aria-pressed',i===j);
  $('shots').children[i]?.scrollIntoView({inline:'nearest',block:'nearest',behavior:'smooth'});
  hold=0;dirty=true;
}
function play(on){
  if(tour&&!on)transition=null;
  tour=on;$('tour').setAttribute('aria-pressed',on);
  $('tour').querySelector('use').setAttribute('href',on?'#pause':'#play');
  $('tour').querySelector('span').textContent=on?'Pause tour':'Play tour';
  if(on&&selected!==0)visit(0,1.5);
}
function manual(){if(tour)play(false);transition=null;dirty=true;}
function update(dt){
  if(transition){
    const t=transition,f=t.from;
    t.time+=dt;
    const k=T.MathUtils.smootherstep(t.time,0,Math.max(t.duration,.00001));
    // Ease out from macro shots when crossing the gap between the heads.
    const travel=f.target.distanceTo(t.target);
    pose.span=lerp(f.span,t.span,k)+Math.max(0,travel-Math.max(f.span,t.span))*4*k*(1-k);
    pose.target.lerpVectors(f.target,t.target,k);
    pose.az=lerp(f.az,t.az,k);pose.el=lerp(f.el,t.el,k);
    if(t.time>=t.duration)transition=null;dirty=true;
  }else if(tour){
    hold+=dt;pose.az+=dt*.048;dirty=true;
    if(hold>2.45)visit((selected+1)%shots.length,2.25);
  }
}
function pick(x=0,y=0){
  ray.setFromCamera({x,y},camera);return ray.intersectObject(mesh,false)[0];
}
function density(){
  const hit=pick();
  const unrelated=previous&&$('base').value==='old';
  $('density').hidden=!hit||unrelated;
  if(!hit||unrelated)return;
  const {a,b,c}=hit.face;
  function footprint(index){
    const t=mesh.geometry.attributes['uv'+(index||'')];
    return Math.abs((t.getX(b)-t.getX(a))*(t.getY(c)-t.getY(a))-(t.getY(b)-t.getY(a))*(t.getX(c)-t.getX(a)));
  }
  const ratio=Math.sqrt(footprint(selector.to)/footprint(0))*layouts[0].side/base.side;
  if(!Number.isFinite(ratio)){$('density').hidden=true;return;}
  $('density').querySelector('strong').textContent=ratio.toFixed(2)+'×';
}
function paint(){
  const {from,to,blend}=selector;
  const channel=$('channel').selectedIndex;
  left.setPage(base,base,0,channel);right.setPage(layouts[from],layouts[to],blend,channel);
  renderer.setScissorTest(true);
  function draw(mat,x,y,start=x,w=frameW){
    const geometry=mesh.geometry;
    if(mat===left&&previous&&$('base').value==='old')mesh.geometry=previous;
    renderer.setViewport(x,y,frameW,frameH);renderer.setScissor(start,y,w,frameH);mesh.material=mat;renderer.render(scene,camera);
    mesh.geometry=geometry;
  }
  if(wipe){const edge=Math.round(width*cut);draw(left,0,0,0,edge);draw(right,0,0,edge,width-edge);}
  else if(stacked){draw(left,0,frameH);draw(right,0,0);}
  else{draw(left,0,0);draw(right,frameW,0);}
  renderer.setScissorTest(false);renderer.setViewport(0,0,width,height);
  if($('layout').textContent!==labels[to]){
    $('layout').textContent=labels[to];$('page').src=`/${names[to]}/atlas.jpg`;
  }
  dirty=false;
}
function frame(time){
  requestAnimationFrame(frame);
  const dt=Math.min(.08,(time-last)/1000);last=time;
  if(!load.hidden)return;
  update(dt);
  if(dirty){place();needsProbe=true;}
  if(!needsProbe)return;
  let scores;
  const probe=time>=probeAt;
  if(probe){
    report=feedback.read(renderer,scene,camera,entries,frameW,frameH);
    scores=report.samples?report.scores:[];probeAt=time+108;
  }
  const wasFading=selector.to!==selector.from;
  selector.update(dt,scores);
  if(probe){
    density();dirty=true;
    needsProbe=selector.candidate!==null||selector.from!==selector.to;
  }
  if(dirty||wasFading||selector.to!==selector.from)paint();
}
function controls(){
  const pointers=new Map();let lastPinch=0;
  function zoom(s){manual();pose.span=clamp(s,min,max);}
  canvas.onwheel=e=>{e.preventDefault();zoom(pose.span*Math.exp(clamp(e.deltaY*.00125,-.42,.42)));};
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onpointerdown=e=>{manual();canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);};
  canvas.onlostpointercapture=e=>{pointers.delete(e.pointerId);lastPinch=0;};
  canvas.onpointermove=e=>{
    const prev=pointers.get(e.pointerId);if(!prev)return;
    pointers.set(e.pointerId,e);dirty=true;
    if(pointers.size>1){
      const [a,b]=pointers.values(),distance=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
      if(lastPinch&&distance)zoom(pose.span*lastPinch/distance);lastPinch=distance;return;
    }
    const dx=e.clientX-prev.clientX,dy=e.clientY-prev.clientY;
    if(e.shiftKey||e.buttons===2){
      const size=Math.min(frameW,frameH)*canvas.clientWidth/width;
      pose.target.add(new T.Vector3(-dx,dy,0).multiplyScalar(pose.span/size).applyQuaternion(camera.quaternion));
    }else{pose.az-=dx*.007;pose.el=clamp(pose.el+dy*.006,-1.49,1.49);}
  };
  canvas.ondblclick=e=>{
    let u=e.offsetX/canvas.clientWidth,v=e.offsetY/canvas.clientHeight;
    if(!wipe){if(stacked)v=v*2%1;else u=u*2%1;}
    const hit=pick(2*u-1,1-2*v);if(hit){manual();pose.target.copy(hit.point);zoom(pose.span*.49);}
  };
  function setCut(value){
    cut=clamp(value,.035,.965);stage.style.setProperty('--cut',`${cut*100}%`);
    $('handle').setAttribute('aria-valuenow',Math.round(cut*100));dirty=true;
  }
  const move=e=>{const rect=stage.getBoundingClientRect();setCut((e.clientX-rect.left)/rect.width);};
  $('handle').onkeydown=e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();setCut(cut+(e.key==='ArrowLeft'?-.025:.025));}
  };
  $('divider').onpointerdown=e=>{if(wipe){$('divider').setPointerCapture(e.pointerId);move(e);}};
  $('divider').onpointermove=e=>{if($('divider').hasPointerCapture(e.pointerId))move(e);};
  $('pairView').onclick=()=>mode(false);$('wipeView').onclick=()=>mode(true);
  $('zoomLevel').oninput=e=>zoom(max*(min/max)**(e.target.value/1000));
  $('light').oninput=e=>{turnLight(+e.target.value*Math.PI/180);dirty=true;};
  $('channel').onchange=()=>{dirty=true;};
  $('base').onchange=$('adaptive').onchange=()=>materials().catch(fail);
  $('home').onclick=()=>{play(false);visit(selected,.48);$('light').value=0;turnLight(0);setCut(.5);};
  $('tour').onclick=()=>play(!tour);
  $('expand').hidden=!document.fullscreenEnabled;
  $('expand').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.();
  shots.forEach(([id,label],i)=>{
    const b=document.createElement('button');b.innerHTML=`<img src="/shots/${id}.jpg" alt=""><span>${label}</span>`;
    b.title=`${i+1} · ${label}`;b.onclick=()=>{play(false);visit(i);};$('shots').append(b);
  });
  addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||document.querySelector('dialog[open]')||['INPUT','SELECT'].includes(e.target.tagName))return;
    if(e.key>='1'&&e.key<='7')$('shots').children[Number(e.key)-1].click();
    if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();play(!tour);}
    if(e.code==='KeyW')mode(!wipe);if(e.code==='KeyR')$('home').click();if(e.code==='KeyF')$('expand').click();
  });
  new ResizeObserver(resize).observe(stage);
}
function fail(e){
  load.hidden=false;load.querySelector('progress').hidden=true;
  load.querySelector('div').textContent=`Unable to load 3D materials: ${e.message}`;
  $('fallback').hidden=false;console.error(e);
}
async function main(){
  const channels=['lit','color','normal','roughness','metal','ao','grid','surface','height','clay','smooth'];
  $('channel').selectedIndex=Math.max(0,channels.indexOf(params.get('channel')));
  const size=params.get('size')??(matchMedia('(pointer:coarse) and (max-width:760px)').matches?'2':'4');
  if(size==='2')$('base').value=$('adaptive').value='2';
  if(params.get('base')==='old')$('base').value='old';
  const initial=shots.findIndex(([id])=>id===params.get('shot'));
  const autoplay=params.get('tour')==='1';
  renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
  canvas.addEventListener('webglcontextlost',()=>fail(Error('WebGL context lost')));
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
  camera=new T.PerspectiveCamera(24,1,.007,160);scene=new T.Scene();turnLight=studio(renderer,scene);
  const [manifest,geo,...uvs]=await Promise.all([asset('manifest.json','json'),asset('geometry.bin'),...names.map(n=>asset(`${n}/uv.bin`))]);
  info=manifest;const n=info.vertices;
  if(geo.byteLength!==40*n+12*info.triangles)throw Error('Mesh mismatch');
  const geometry=new T.BufferGeometry();
  for(const [a,d,offset] of [['position',3,0],['normal',3,12],['tangent',4,24]])geometry.setAttribute(a,new T.BufferAttribute(new Float32Array(geo,n*offset,n*d),d));
  names.forEach((_,i)=>geometry.setAttribute('uv'+(i||''),new T.BufferAttribute(new Float32Array(uvs[i]),2)));
  geometry.setIndex(new T.BufferAttribute(new Uint32Array(geo,n*40),1));
  $('triangles').textContent=info.triangles.toLocaleString('en-US');
  if(info.fittings){
    // The old static bake predates both the re-pack and the extra geometry.
    // Use its original UV and index range; never put it on the new fittings.
    previous=new T.BufferGeometry();
    for(const k of ['position','normal','tangent'])previous.setAttribute(k,geometry.attributes[k]);
    previous.setIndex(geometry.index);previous.setDrawRange(0,info.layouts.body.bake.low_triangles*3);
    $('rebake').hidden=false;
    const proof=document.createElement('a');proof.href='/cycles.jpg';proof.target='_blank';proof.rel='noopener';
    proof.innerHTML='Blender Cycles renders <span>JPG ↗</span>';$('assets').append(proof);
  }
  await materials();
  mesh=new T.Mesh(geometry,right);scene.add(mesh);entries=new Map([[mesh,{region:1}]]);
  controls();mode(params.get('view')==='wipe');visit(autoplay?0:initial<0?2:initial,0);update(.01);place();paint();
  if(autoplay)play(true);
  window.loupe={state:()=>({page:names[selector.to],scores:report?.scores,samples:report?.samples,settled:load.hidden&&!transition&&!dirty&&!needsProbe,shot:selected,triangles:info.triangles,frameW,frameH,stacked,wipe,tour})};
  requestAnimationFrame(frame);
}
$('about').onclick=()=>$('info').showModal();$('get').onclick=()=>$('assets').showModal();
for(const button of document.querySelectorAll('.close'))button.onclick=()=>button.parentElement.close();
main().catch(fail);
