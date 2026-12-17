import * as T from 'three';

// A studio reflection rig: broad diffuse ceiling and narrow softboxes which
// make small changes in normals, scratches and polish visible while orbiting.
export function studio(renderer,scene){
  const rig=new T.Scene();
  rig.background=new T.Color(.17,.21,.25);
  function box(x,y,z,w,h,r,g,b){
    const card=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(r,g,b),side:T.DoubleSide}));
    card.position.set(x,y,z);card.lookAt(0,0,0);rig.add(card);
  }
  box(-4,4,3,3,5,5.5,4.75,3.96); box(3,1,4,1,6,1.98,2.42,3.26);
  box(-4,0,-2,1,7,5,7,8);box(2,5,-3,7,3,6,4.3,2.6);
  box(-1,-5,2,7,2,.89,.78,.57);box(2,1,-4,4,5,.03,.04,.04);
  // Small strip softbox reflected in the cornea. No highlights in albedo.
  box(-2.7,.55,4.2,.4,.64,12,11,10);
  const pmrem=new T.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(rig,.028,.1,50).texture;
  pmrem.dispose();rig.children.forEach(o=>{o.geometry.dispose();o.material.dispose();});
  scene.environmentIntensity=.9;
  const group=new T.Group();scene.add(group);
  for(const [pos,tint,strength] of [[[-3,4,3],0xffe3c1,1.98],[[3,1,1],0xc2dfff,.76],[[1,3,-4],0xffc683,3.1],[[-3,1,-2],0xb7e4fa,1.34]]){
    const light=new T.DirectionalLight(tint,strength);light.position.fromArray(pos);group.add(light);
  }
  return rotation=>{group.rotation.y=rotation;scene.environmentRotation.y=rotation;};
}

// A transfer can fail after headers arrive. Retry the body read too, without
// reusing a partial cache entry, and identify the failed file if it persists.
export async function asset(path,kind='arrayBuffer'){
  for(let attempt=0;attempt<3;attempt++){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),15000);
    try{
      const r=await fetch(path,{signal:controller.signal,cache:'no-store'});
      if(!r.ok)throw Object.assign(Error(`HTTP ${r.status}`),{status:r.status});
      return await r[kind]();
    }catch(e){
      if(attempt===2||e.status===404||e.status===403)throw Error(`${path}: ${e.message}`,{cause:e});
    }finally{clearTimeout(timer);}
    await new Promise(resolve=>setTimeout(resolve,200*(attempt+1)));
  }
}

export async function loadMap(path,srgb){
  const blob=await asset(path,'blob');
  const image=await createImageBitmap(blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'});
  const texture=new T.Texture(image);texture.flipY=false;texture.anisotropy=8;
  texture.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;texture.needsUpdate=true;
  return texture;
}

// All UV changes are positive axis scales + translation per island. Thus
// all three Cycles tangent maps can share the exported MikkTSpace frame.
export function makeMaterial(seed){
  const mat=new T.MeshStandardMaterial({normalMap:seed.normal,roughness:1,metalness:1});
  const u={};
  for(const name of ['pages','albedoA','albedoB','normalA','normalB','ormA','ormB','mixUV','channel','tiles'])u[name]={value:0};
  u.pages.value=new T.Vector2();
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,u);
    const varyings='varying vec2 chartA,chartB;\n';
    shader.vertexShader=varyings+`
      attribute vec2 uv1,uv2;uniform vec2 pages;
      vec2 coords(float id){return id<.5?uv:id<1.5?uv1:uv2;}
    `+shader.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
      chartA=coords(pages.x);chartB=coords(pages.y);`);
    shader.fragmentShader=varyings+`
      uniform sampler2D albedoA,albedoB,normalA,normalB,ormA,ormB;
      uniform float mixUV,tiles;uniform int channel;
      vec3 maps(sampler2D a,sampler2D b){
        vec3 p=texture2D(a,chartA).rgb;
        if(mixUV>0.)p=mix(p,texture2D(b,chartB).rgb,mixUV);
        return p;
      }
      vec3 grid(vec2 coord){
        vec2 cell=coord*tiles;vec2 st=fract(cell);
        float d=mod(floor(cell.x)+floor(cell.y),2.);
        vec2 edge=abs(st-.5)/max(fwidth(cell),vec2(.0001));
        float mask=1.-smoothstep(.0,1.,min(edge.x,edge.y));
        return mix(mix(vec3(.057,.126,.14),vec3(.23,.47,.43),d),vec3(.75,1.,.9),mask*.47);
      }
    `+shader.fragmentShader
      .replace('#include <map_fragment>',`vec3 pigment=maps(albedoA,albedoB);
        vec3 dataMap=maps(ormA,ormB);
        vec4 encoded=texture2D(normalA,chartA);
        if(mixUV>0.)encoded=mix(encoded,texture2D(normalB,chartB),mixUV);
        vec3 ts=normalize(encoded.xyz*2.-1.);
        if(channel==9){pigment=vec3(.32);dataMap=vec3(1.,.52,0.);}
        if(channel==10)ts=vec3(0.,0.,1.);
        diffuseColor.rgb*=pigment;`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=dataMap.g;')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=dataMap.b;')
      .replace('#include <normal_fragment_maps>','normal=normalize(tbn*ts);')
      .replace('#include <aomap_fragment>',`reflectedLight.indirectDiffuse*=dataMap.r;
        reflectedLight.indirectSpecular*=mix(dataMap.r,1.,.15);`)
      .replace('#include <tonemapping_fragment>',`if(channel==0||channel==9||channel==10){
          #include <tonemapping_fragment>
        } else if(channel==1)gl_FragColor.rgb=pigment;
        else if(channel==2)gl_FragColor.rgb=sRGBTransferEOTF(vec4(.5*ts+.5,1.)).rgb;
        else if(channel==6)gl_FragColor.rgb=mix(grid(chartA),grid(chartB),mixUV);
        else if(channel==7)gl_FragColor.rgb=sRGBTransferEOTF(vec4(.5*normal+.5,1.)).rgb;
        else if(channel==8)gl_FragColor.rgb=sRGBTransferEOTF(vec4(vec3(clamp(.5+(encoded.a-.5)*3.,0.,1.)),1.)).rgb;
        else gl_FragColor.rgb=sRGBTransferEOTF(vec4(vec3(channel==3?dataMap.g:channel==4?dataMap.b:dataMap.r),1.)).rgb;`);
  };
  // Distinct materials on the two draws keep the renderer's uniform caches
  // independent. Blend samples, never coordinates on the packed sheet.
  mat.setPage=(a,b,weight,channel)=>{
    mat.normalMap=a.normal;u.tiles.value=a.side/32;
    u.pages.value.set(a.index,b.index);u.mixUV.value=weight;u.channel.value=channel;
    for(const field of ['albedo','normal','orm']){
      u[field+'A'].value=a[field];u[field+'B'].value=b[field];
    }
  };
  return mat;
}
