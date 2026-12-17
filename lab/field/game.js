import {LayoutSelector} from '../../src/selector.js';
import {installCamera} from '../camera.js';
import {makeProbe} from './probe.js';

const controls={dwell:.12,fade:.36,baseBias:.024,margin:.009};
const replace=(s,token,text)=>{
  if(s.indexOf(token)<0||s.indexOf(token)!==s.lastIndexOf(token))throw Error(`Wanderglass shader changed: ${token}`);
  return s.replace(token,text);
};
function variant(v,f,hero,baked){
  if(baked){
    v=replace(v,'void main()',`layout(location=6) in vec4 bakeTangent;out vec4 oakT;void main()`);
    v=replace(v,'vMat = aMat;',`oakT=bakeTangent;vMat = aMat;`);
    f=replace(f,'uniform sampler2D uTripoHD;',`in vec4 oakT;uniform sampler2D uTripoHD;`);
  }
  v=replace(v,'void main()',`layout(location=5) in vec4 trialUV;out vec4 trialCoord;void main()`);
  v=replace(v,'vMat = aMat;',`vMat = aMat;trialCoord=trialUV;`);
  f=replace(f,'uniform sampler2D uTripoHD;',`uniform sampler2D uTripoHD;
    in vec4 trialCoord;
    uniform sampler2D trialA,trialB;
    uniform vec4 trial;`);
  // The portrait trial uses the delivered material instead of estimating it
  // from color. Tangent space, roughness and metalness all stay on UV0.
  if(hero){
    f=replace(f,'uniform vec4 trial;',`uniform vec4 trial;
      uniform sampler2D oakNormal,oakORM;`);
    f=replace(f,'if (uTr.x > 0.5) {',`if (trHD && trial.z>0.) {
      trDone = true;
      vec3 orm=textureGrad(oakORM,tuv,tdx,tdy).rgb;
      rough=clamp(orm.g,.04,1.);metal=orm.b;
      vec3 ts=textureGrad(oakNormal,tuv,tdx,tdy).xyz*2.-1.;
      ${baked?`// The game bakes instance yaw into positions and normals. Match it
      // when reconstructing the exported Blender MikkTSpace frame.
      float c=cos(uTr.w),s=sin(uTr.w);
      vec3 t=vec3(c*oakT.x-s*oakT.z,oakT.y,s*oakT.x+c*oakT.z);
      T=normalize(t-nG*dot(nG,t));B=cross(nG,T)*oakT.w;
      ao*=orm.r;`:''}
      nb=T*ts.x+B*ts.y+nG*(ts.z-1.);
    } else if (uTr.x > 0.5) {`);
  }
  // Only color changes between modes. Sparse pages mark unallocated islands
  // with U+2: keep the full 2K base there, including throughout a crossfade.
  f=replace(f,'float trGlow = 0.0;',`
    if(trHD && trial.z>0. && trial.z<=2. && trialCoord.x>=0.) {
      vec4 dx=dFdx(trialCoord),dy=dFdy(trialCoord);
      if(gl_FragCoord.x>=trial.w*uScreen.x){
        if(trial.z==2.) alb=textureGrad(trialA,tuv,tdx,tdy).rgb;
        else {
          vec2 weight=trial.xy${hero?'*step(trialCoord.xz,vec2(1.5))':''};
          alb*=max(0.,1.-weight.x-weight.y);
          if(weight.x>0.)alb+=weight.x*textureGrad(trialA,trialCoord.xy,dx.xy,dy.xy).rgb;
          if(weight.y>0.)alb+=weight.y*textureGrad(trialB,trialCoord.zw,dx.zw,dy.zw).rgb;
        }
      }
    }
    float trGlow = 0.0;`);
  return [v,f];
}
async function load(file){
  const res=await fetch('/field/'+file);if(!res.ok)throw Error(file);
  if(file.endsWith('.mesh'))return res.arrayBuffer();
  if(file.endsWith('.uv'))return new Float32Array(await res.arrayBuffer());
  return createImageBitmap(await res.blob(),{colorSpaceConversion:'none'});
}
function texture(gl,image,side,linear=false){
  if(image.width!==side||image.height!==side)throw Error('Wrong map size');
  const map=gl.createTexture(),t=gl.TEXTURE_2D,old=gl.getParameter(gl.TEXTURE_BINDING_2D);
  gl.bindTexture(t,map);gl.texStorage2D(t,Math.log2(side)+1,linear?gl.RGBA8:gl.SRGB8_ALPHA8,side,side);
  gl.texSubImage2D(t,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,image);image.close();gl.generateMipmap(t);
  gl.texParameteri(t,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(t,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(t,p,gl.CLAMP_TO_EDGE);
  const an=gl.getExtension('EXT_texture_filter_anisotropic');if(an)gl.texParameterf(t,an.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(8,gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  gl.bindTexture(t,old);return map;
}
// Reuse the game's placement, padded preview cell and LOD switch. Unlike
// the smaller packed mesh these positions and normals are unquantized.
function heroMesh(t,m){
  const {mesh,count:n,triangles:tris}=m;
  if(mesh.byteLength!==(m.baked?48:32)*n+12*tris)throw Error('Invalid White Oak mesh');
  const pos=new Float32Array(mesh,0,3*n).slice(),nrm=new Float32Array(mesh,12*n,3*n);
  const uv=new Float32Array(mesh,24*n,2*n).slice(),idx=new Uint32Array(mesh,32*n,3*tris);
  const col=new Uint8Array(3*n).fill(255);
  let height=0;
  for(let i=1;i<pos.length;i+=3)height=Math.max(height,pos[i]);
  const scale=t.size[1]/height,cell=t.cell;
  for(let i=0;i<pos.length;i++)pos[i]*=scale;
  const x=t.tile*cell%2048,y=Math.floor(t.tile*cell/2048)*cell;
  for(let i=0;i<uv.length;i++)uv[i]=((i%2?y:x)+2+uv[i]*(cell-4)*.5)/2048;
  return {pos,nrm,col,uv,idx,tris};
}
export async function setup(){
  const config=window.uvField,models=Object.values(config),entries=[];
  const hero=!!config.hm_marble_statue?.hero;
  const baked=!!config.hm_marble_statue?.baked;
  await Promise.all(models.map(async m=>{
    if(m.hero)[m.mesh,m.normal,m.orm]=await Promise.all(['oak.mesh',...baked?['normal.png','orm.png']:['normal.jpg','orm.jpg']].map(load));
    [m.uv,...m.images]=await Promise.all([load(m.key+'.uv'),...m.regions.map(id=>load(id+'.png'))]);
    if(m.uv.length!==m.count*2*m.regions.length)throw Error('UV stream length');
  }));
  let mode='adaptive',fraction=0,gl,probe,elapsed=Infinity,references,lastFrame,lastSize;
  const auto=()=>mode==='adaptive'||mode==='split';
  const lab={entries,controls,probes:0,uvBytes:0,hero,
    near(t){return config[t.id]?.hero?heroMesh(t,config[t.id]):t.near;},
    get mode(){return mode;},
    setMode(value,split=.5){
      if(!['native','adaptive','reference','split'].includes(value))throw Error(value);
      if(value==='reference'&&!models.every(m=>m.ref))throw Error('Load 4K before comparison');
      if(!auto())elapsed=Infinity;
      mode=value;fraction=mode==='split'?split:0;
    },
    async loadReference(){
      references??=Promise.all(models.map(async m=>{m.ref=texture(gl,await load(m.key+'-4.png'),4096);}));
      await references;
    },
    startRoll(){
      G.tp(27,949,G.world.heightAt(27,949)+1);
      G.cam.yaw=-Math.PI/2;G.cam.pitch=.018;lab.reset();
    },
    reset(){elapsed=Infinity;for(const e of entries){e.selector=new LayoutSelector(controls);e.weights=[0,0];e.samples=0;e.scores=[];}},
    classify(name,obj,raw,context){
      const m=config[name?.split(':')[0]];
      if(!m||!obj.hd)return 0;
      gl=context;
      if(!probe)probe=makeProbe(gl);
      if(!m.maps){
        m.maps=m.images.map(im=>texture(gl,im,2048));
        if(m.hero){m.normalMap=texture(gl,m.normal,4096,true);m.ormMap=texture(gl,m.orm,baked?4096:2048,true);}
      }
      if(m.key==='oak')obj.hd={...obj.hd,k:obj.hd.k*2};
      const n=raw.pos.length/3,stride=2*m.regions.length;
      if(n<m.count||n!==m.count&&m.key!=='dial')throw Error(`LOD mismatch: ${name} ${n}`);
      // The dial gets a procedural footing after WGPP import; it is not part
      // of the source chart. Keep native sampling there.
      const uv=new Float32Array(stride*n);uv.set(m.uv);
      for(let i=m.count;i<n;i++)uv[i*stride]=-1;
      const buf=gl.createBuffer();gl.bindVertexArray(obj.mesh.vao);gl.bindBuffer(gl.ARRAY_BUFFER,buf);
      gl.bufferData(gl.ARRAY_BUFFER,uv,gl.STATIC_DRAW);gl.enableVertexAttribArray(5);
      gl.vertexAttribPointer(5,stride,gl.FLOAT,false,0,0);
      if(m.baked){
        const tangent=new Float32Array(m.mesh,32*n+12*m.triangles,4*n);
        gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER,tangent,gl.STATIC_DRAW);gl.enableVertexAttribArray(6);
        gl.vertexAttribPointer(6,4,gl.FLOAT,false,0,0);
      }
      gl.bindVertexArray(null);lab.uvBytes+=uv.byteLength;
      obj.field={obj,model:m,selector:new LayoutSelector(controls),weights:[0,0],samples:0,scores:[],frame:-1};
      entries.push(obj.field);return 0;
    },
    program(context,create,name,v,f,slots){
      if(name!=='tripo')return create(name,v,f,slots);
      const original=hero?null:create(name,v,f,slots);
      const patched=create(name,...variant(v,f,hero,baked),slots);
      const current=()=>original&&mode==='native'?original:patched;
      return {name,get p(){return current().p;},get u(){return current().u;},use(){
        const shader=current();shader.use();
        if(shader===patched){
          if(!shader.u.trial)throw Error('Trial disabled in shader');
          context.uniform1i(shader.u.trialA,20);context.uniform1i(shader.u.trialB,21);
          if(hero){context.uniform1i(shader.u.oakNormal,22);context.uniform1i(shader.u.oakORM,23);}
          context.uniform4f(shader.u.trial,0,0,0,0);
        }return this;
      }};
    },
    bind(g,u,obj,hd,frame){
      const e=obj.field;
      if(e&&hd){e.frame=frame.frameNo;e.drawn=e.weights.slice();}
      if(mode==='native'&&!hero)return;
      if(!e||!hd){g.uniform4f(u.trial,0,0,0,0);return;}
      const m=e.model,ref=mode==='reference';
      if(m.hero){
        g.activeTexture(g.TEXTURE0+22);g.bindTexture(g.TEXTURE_2D,m.normalMap);
        g.activeTexture(g.TEXTURE0+23);g.bindTexture(g.TEXTURE_2D,m.ormMap);
      }
      g.activeTexture(g.TEXTURE0+20);g.bindTexture(g.TEXTURE_2D,ref?m.ref:m.maps[0]);
      g.activeTexture(g.TEXTURE0+21);g.bindTexture(g.TEXTURE_2D,m.maps[1]||m.maps[0]);
      g.activeTexture(g.TEXTURE0);
      g.uniform4f(u.trial,e.weights[0],e.weights[1],ref?2:mode==='native'?3:1,fraction);
    },
    finish(frame,w,h){
      lastFrame=frame;lastSize=[w,h];lab.frame=frame.frameNo;
      if(!auto())return;
      const dt=Math.min(.1,frame.dt);elapsed+=dt;
      const active=entries.filter(e=>e.frame===frame.frameNo);
      const sample=elapsed>=1/8;
      if(sample && active.length){
        const pixels=probe(frame,w,h,active);lab.probes++;elapsed=0;
        for(const e of active){e.samples=0;e.scores=Array(e.model.regions.length+1).fill(0);}
        for(let i=0;i<pixels.length;i+=4){
          const e=active[pixels[i+3]-1];if(!e)continue;
          e.samples++;for(let j=0;j<e.scores.length;j++)e.scores[j]+=pixels[i+j];
        }
        for(const e of active)e.scores=e.samples>=12?e.scores.map(v=>v/(255*e.samples)):[];
      }
      for(const e of entries){
        const s=e.selector;
        s.update(dt,sample && e.frame===frame.frameNo ? e.scores : e.frame!==frame.frameNo?[]:undefined);
        const amount=id=>(s.from===id?1-s.blend:0)+(s.to===id?s.blend:0);
        e.weights=[amount(1),amount(2)];
      }
    },
    mask(key){
      const active=entries.filter(e=>e.frame===lastFrame.frameNo && e.model.key===key);
      if(!active.length)throw Error(`No resident ${key} draw`);
      return probe(lastFrame,...lastSize,active,true);
    },
    state(){return entries.filter(e=>e.frame===lab.frame).map(e=>({key:e.model.key,drawn:e.drawn,to:e.selector.to,samples:e.samples,scores:e.scores}));},
  };
  window.uvLab=lab;installCamera(lab);return lab;
}
