import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AdaptiveUV } from '../src/three.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { course,setting } from './course.js';

const $=q=>document.querySelector(q);
const renderer=new T.WebGLRenderer({canvas:$('#view'),antialias:true,powerPreference:'high-performance'});
renderer.toneMapping=T.ACESFilmicToneMapping;
renderer.toneMappingExposure=.87;
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
const scene=new T.Scene(),camera=new T.PerspectiveCamera(32,1,1.5,17000);
const orbit=new OrbitControls(camera,renderer.domElement);
orbit.minDistance=63;orbit.maxDistance=6600;orbit.zoomToCursor=true;orbit.enableDamping=true;orbit.dampingFactor=.12;
const room=new RoomEnvironment(),pmrem=new T.PMREMGenerator(renderer);
scene.environment=pmrem.fromScene(room,.03).texture;scene.environmentIntensity=.45;
room.dispose();pmrem.dispose();
function sun(color,intensity,x,y,z) {
  const l=new T.DirectionalLight(color,intensity);l.position.set(x,y,z);l.target.position.y=390;scene.add(l,l.target);return l;
}
const key=sun(0xffeed3,2.35,-1000,1850,1400);
key.castShadow=true;key.shadow.normalBias=1;key.shadow.bias=-.00015;
key.shadow.mapSize.set(2048,2048);
Object.assign(key.shadow.camera,{top:950,bottom:-950,left:-890,right:890,near:1,far:4400});key.shadow.camera.updateProjectionMatrix();
sun(0xffd885,3.6,850,1430,-1100);sun(0x96deff,1.55,-400,700,-1250);
scene.add(new T.HemisphereLight(0xd7e7ff,0x927553,.39));
setting(scene);
const track=course(scene);
const modelURL=new URL('./art/white-oak.glb',import.meta.url);
async function start() {
  const {scene:statue,parser}=await new GLTFLoader().loadAsync(modelURL.href);
  // Load the actual Tripo derivative. Each variant specifies its own colour
  // map and TEXCOORD. Normal and metal/roughness maps stay on the master UVs.
  const ext='KHR_materials_variants';
  const variants=parser.json.extensions[ext].variants;
  const mappings=parser.json.meshes[0].primitives[0].extensions[ext].mappings;
  const layouts=await Promise.all(variants.map(async ({name},i)=>{
    const {material}=mappings.find(m=>m.variants.includes(i));
    const map=parser.json.materials[material].pbrMetallicRoughness.baseColorTexture;
    if ((map.texCoord??0)!==i) throw Error('White Oak: atlas / UV mismatch');
    const texture=await parser.getDependency('texture',map.index);
    texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=6;
    return {name,texture};
  }));
  const magic=new AdaptiveUV({layouts,probeSize:128,sampleHz:8,dwell:.12,fade:.36,baseBias:.024,margin:.009,targetDensity:1.18,releaseUnused:true});
  statue.scale.setScalar(100);statue.position.set(12,-200,0);
  statue.traverse(mesh=>{
    if(!mesh.isMesh)return;
    mesh.castShadow=mesh.receiveShadow=true;
    magic.add(mesh,'White Oak');
  });
  scene.add(statue);
  $('#save').onclick=()=>{
    const link=document.createElement('a');
    link.href=modelURL.href;link.download='white-oak.glb';link.click();
  };
  // Framing commands set a camera destination only. The occlusion pass is the
  // sole source of scores for atlas selection and the live readout.
  const shots=[
    [[0,398,0],2030,1320,-.32,.14],[[97,610,117],315,247,-.035,.04],
    [[43,763,13],128,123,-.37,.085],[[-217,677,4],393,427,-.39,.03],[[0,328,0],2490,1870,.69,.28],
    [[-9,858,0],1010,1020,-.25,.035],
    [[-48,1049,-20],630,430,-.22,-.07],
  ];
  const vec=a=>new T.Vector3(...a);
  let active=0,motion=null,travel=false,ride=false,tourTime=0,angle=-1.65,paused=false;
  const smallMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const all=[...document.querySelectorAll('[data-shot]')].sort((a,b)=>a.dataset.shot-b.dataset.shot);
  function stop(){travel=ride=false;motion=null;$('#ride').ariaPressed='false';$('#tour').ariaPressed='false';}
  function visit(i,instant=false) {
    active=i;
    const [aim,h,w,az,el]=shots[i],target=vec(aim);
    // Keep the top of the plume and tip clear of the mobile readout.
    const portrait=camera.aspect<.9;
    const distance=Math.max(portrait ? h*1.22 : h,w/camera.aspect)/2/Math.tan(camera.fov*Math.PI/360);
    const to=target.clone().add(new T.Vector3().setFromSphericalCoords(distance,Math.PI/2-el,az));
    motion={from:camera.position.clone(),start:orbit.target.clone(),to,target,t:0};
    if(instant||smallMotion){camera.position.copy(to);orbit.target.copy(target);orbit.update();motion=null;}
    all.forEach((el,j)=>el.ariaPressed=String(i===j));
  }
  function size(){
    const w=innerWidth,h=innerHeight;
    renderer.setPixelRatio(Math.min(1.5,devicePixelRatio));renderer.setSize(w,h,false);
    camera.aspect=w/h;camera.updateProjectionMatrix();
    if(!ride)visit(active,true);
  }
  addEventListener('resize',size);size();
  orbit.addEventListener('start',()=>{stop();for(const el of all)el.ariaPressed='false';});
  all.forEach((el,i)=>el.onclick=()=>{stop();visit(i);});
  $('#ride').onclick=()=>{const was=ride;stop();if(was)visit(0);else{ride=true;$('#ride').ariaPressed='true';all.forEach(el=>el.ariaPressed='false');}};
  $('#pause').onclick=()=>{paused=!paused;$('#pause').ariaPressed=String(paused);$('#pause').textContent=paused?'Roll':'Pause';};
  const sequence=[0,5,6,2,1,3,4];
  $('#tour').onclick=()=>{const was=travel;stop();if(!was){travel=true;tourTime=0;visit(0);$('#tour').ariaPressed='true';}};
  const split=$('#cut input');
  split.oninput=()=>{magic.compare=Number(split.value)/100;$('#cut').style.setProperty('--split',split.value+'%');};
  $('#compare').onclick=()=>{
    const on=$('#cut').hidden;$('#cut').hidden=!on;$('#compare').ariaPressed=String(on);
    if(on)split.oninput();else magic.compare=0;
  };
  $('#full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
  addEventListener('keydown',e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||e.repeat)return;
    if(/^[1-7]$/.test(e.key))all[Number(e.key)-1].click();
    else if(e.key===' '){e.preventDefault();$('#tour').click();}
    else if(e.code==='KeyH')$('main').hidden=!$('main').hidden;
    else if(e.code==='KeyV')$('#compare').click();
    else if(e.code==='KeyR')$('#ride').click();
    else if(e.code==='KeyP') $('#pause').click();
  });
  const preview=$('#atlas').getContext('2d');let shown=-1,previous,last=performance.now();
  function draw(now){
    const dt=Math.max(0,Math.min((now-last)/1000,.08));last=now;
    if(!paused) angle+=dt*(.297+.091*Math.cos(angle));
    track.move(angle);
    if(travel){const k=Math.floor(tourTime/5.4);tourTime+=dt;if(k!==Math.floor(tourTime/5.4))visit(sequence[(k+1)%sequence.length]);}
    if(ride){
      const eye=track.position(angle-.24).multiply(new T.Vector3(2.04,1,2.04));eye.y+=293;
      const follow=smallMotion ? 1 : 1-Math.exp(-6*dt);
      camera.position.lerp(eye,follow);
      // Keep the marble in frame on a narrow screen, even during the climb.
      const aim=track.position(angle);
      const lead=track.position(angle+.15*Math.min(1,camera.aspect));
      aim.x=lead.x;aim.z=lead.z;aim.y+=77;
      orbit.target.lerp(aim,follow);
    }else if(motion){
      motion.t=Math.min(1,motion.t+dt/1.58);
      const k=motion.t**2*(3-2*motion.t);
      camera.position.lerpVectors(motion.from,motion.to,k);orbit.target.lerpVectors(motion.start,motion.target,k);
      if(k===1)motion=null;
    }
    orbit.update();
    const report=magic.update(renderer,scene,camera,dt);
    renderer.render(scene,camera);
    const fresh=report!==previous;previous=report;
    if (fresh && report?.samples) $('aside').dataset.scores=report.scores.map(n=>n.toFixed(3)).join(',');
    const id=magic.selector.to;
    if(shown!==id){
      shown=id;preview.drawImage(layouts[id].texture.image,0,0,188,188);
      $('aside strong').textContent=layouts[id].name;
    }
    if(fresh) $('aside span').textContent=report?.samples ? `${Math.round(100*report.scores[id])}% density met` : 'Out of view';
    requestAnimationFrame(draw);
  }
  $('#load').hidden=true;$('main').hidden=false;requestAnimationFrame(draw);
}
start().catch(err=>{$('#load').textContent=err.message;console.error(err);});
