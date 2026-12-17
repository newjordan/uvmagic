import * as T from 'three';
const tau=Math.PI*2;
// A banked continuous rail. It climbs behind the sculpture and drops low on
// the near side so the whole group and the marble remain visible from the front.
export function course(scene) {
  const gold=new T.MeshStandardMaterial({color:0xe9ad4e,metalness:.79,roughness:.26});
  const dark=new T.MeshStandardMaterial({color:0x0b332c,metalness:.71,roughness:.34});
  const glow=new T.MeshBasicMaterial({color:0x73f6be});
  const add=(geo,mat)=>{const m=new T.Mesh(geo,mat);scene.add(m);return m;};
  const path=(t,r=0,h=0)=>new T.Vector3((600+r)*Math.sin(t),185-370*Math.cos(t)+36*Math.sin(2*t)+h+.17*r,(521+r)*Math.cos(t));
  function rail(r,h,size,material) {
    const c = new T.CatmullRomCurve3(Array.from({length:96},(_,i)=>path(tau*i/96,r,h)),true);
    add(new T.TubeGeometry(c,256,size,8,true),material);
  }
  rail(0,-10,24,dark);
  for(const s of [-1,1]) {
    rail(17*s,10,6,gold);rail(29*s,18,2.2,gold);rail(29*s,21,1.1,glow);
  }
  const ties=new T.InstancedMesh(new T.BoxGeometry(5,7,69),gold,72);
  for(let i=0;i<72;i++) {
    const t=i*tau/72;
    ties.setMatrixAt(i,new T.Matrix4().makeRotationY(t).setPosition(path(t,0,2)));
  }
  scene.add(ties);
  const marble=add(new T.SphereGeometry(25,48,32),new T.MeshPhysicalMaterial({color:0x0edb9c,roughness:.18,metalness:.57,clearcoat:1,emissive:0x01341c}));
  for(const a of [0,.8,1.62]) {
    const inlay=new T.Mesh(new T.TorusGeometry(25,.94,8,64),gold);inlay.rotation.y=a;marble.add(inlay);
  }
  const cradle=(t)=>path(t,0,36);
  return {
    position:cradle,
    move(t){marble.position.copy(cradle(t));marble.rotation.set(t*13,t*4,-t*20);},
  };
}
export function setting(scene) {
  const sky=new T.Mesh(new T.SphereGeometry(8300,48,24),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 v;void main(){vec3 d=normalize(v);float u=1.-abs(d.y+.01);
    vec3 c=mix(vec3(.0007,.003,.007),vec3(.004,.028,.031),pow(u,4.));
    c+=vec3(.009,.042,.028)*pow(max(0.,dot(d,normalize(vec3(.42,.12,-1.)))),12.);
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    }`}));scene.add(sky);
  const add=(geo,mat,y)=>{const mesh=new T.Mesh(geo,mat);mesh.position.y=y;mesh.receiveShadow=true;scene.add(mesh);return mesh;};
  const floor=new T.ShaderMaterial({
    vertexShader:`varying vec2 p;void main(){p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 p;void main(){float r=length(p);float s=smoothstep(700.,3300.,r);
    gl_FragColor=vec4(mix(vec3(.003,.012,.014),vec3(.005,.029,.032),s),1.);
    #include <colorspace_fragment>
    }`});
  const brass=new T.MeshStandardMaterial({color:0xb8853b,metalness:.82,roughness:.31});
  const obsidian=new T.MeshStandardMaterial({color:0x09231d,metalness:.58,roughness:.33});
  for(const [top,bottom,h,y,m] of [[93,109,28,-198,brass],[113,159,31,-222,obsidian],[158,166,8,-241,brass],[168,222,47,-268,obsidian],[225,239,13,-298,brass],[250,291,40,-324,obsidian],[315,345,17,-351,brass],[3800,3800,30,-379,floor]]) {
    add(new T.CylinderGeometry(top,bottom,h,96),m,y);
  }
  for(const r of [390,413,817,831,1194]) add(new T.TorusGeometry(r,1.8,6,128),brass,-362).rotation.x=Math.PI/2;
  const verts=[];
  for(let i=0;i<1900;i++) {
    const u=T.MathUtils.seededRandom()*tau,r=1300+T.MathUtils.seededRandom()*2000;
    verts.push(r*Math.cos(u),T.MathUtils.seededRandom()*2450-345,r*Math.sin(u));
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  scene.add(new T.Points(g,new T.PointsMaterial({color:0xffe3a5,size:4,transparent:true,opacity:.69,depthWrite:false})));
}
