import * as T from 'three';
import { layouts, island } from './atlas.js';

// All measurements are in the drawing's elevation. Z is depth, not a billboard:
// the two flanks, tack, crest, cloth folds and shield have separate surfaces.
const pi=Math.PI, tau=2*pi, V=T.Vector3;
export const finish={
  bronze: ['bronze',0xd6aa8a,.54,.36], coal:['plain',0x23181a,.46,.33],
  flax:['plain',0xe8b762,.46,.32], honey:['plain',0xcc8431,.55,.36], pearl:['plain',0xffdf9b,.34,.38],
  steel:['steel',0xf6fcff,.72,.31], dark:['steel',0x858888,.68,.32],
  gold:['plain',0xffb942,.81,.23], pale:['plain',0xffdc80,.72,.23],
  black:['plain',0x02110f,.36,.32], jade:['plain',0x03804e,.56,.23],
  light:['plain',0x72ffcf,.2,.2,0x00d590], ivory:['plain',0xf1fffa,.44,.17],
  fabric:['silk',0xffffff,.23,.46], oak:['oak',0xffffff,.28,.39],
  enamel:['enamel',0xffffff,.51,.19,0x182625],
  orb:['gold',0xfff8dd,.90,.19],
};
const xyz=([x,y,z])=>new V(x-425,1050-y,z);
const at=(a,b,t)=>a.map((v,i)=>v*(1-t)+b[i]*t);
const curve=pts=>new T.CatmullRomCurve3(pts.map(xyz),false,'catmullrom',.47);
const unit=v=>v.clone().normalize();

export function sculpt(detail=2) {
  const fine=detail===2, near=detail>0;
  const pieces=new Map();
  function add(m,g) {
    if(!pieces.has(m)) pieces.set(m,{p:[],n:[],uv:[],idx:[]});
    const {p,n,uv,idx}=pieces.get(m), base=p.length/3;
    const {position,normal,uv:tex}=g.attributes;
    for(let i=0;i<position.count;i++) {
      p.push(position.getX(i),position.getY(i),position.getZ(i));
      n.push(normal.getX(i),normal.getY(i),normal.getZ(i));
      uv.push(T.MathUtils.clamp(tex.getX(i),0,1),T.MathUtils.clamp(tex.getY(i),0,1));
    }
    if(g.index)for(const index of g.index.array)idx.push(base+index);
    else for(let i=0;i<position.count;i++)idx.push(base+i);
    g.dispose();
  }
  const resolution=n=>fine?n:Math.max(5,Math.ceil(n*(near?.45:.26)));
  function ell(m,p,r,angle=0,n=20) {
    const a=resolution(n),b=Math.max(4,Math.floor(a*.66));
    const g=new T.SphereGeometry(1,a,b).scale(...r).rotateZ(-angle);
    add(m,g.translate(...xyz(p).toArray()));
  }
  function gem(p,r,m='jade') {
    const point=xyz(p);
    add(m,new T.OctahedronGeometry(r).scale(.84,1.16,.62).translate(point.x,point.y,point.z));
  }
  function loop(m,p,r,t,ax=1,ay=1,vertical=false) {
    const g=new T.TorusGeometry(r,t,fine?8:4,resolution(52)).scale(ax,ay,1);
    if (!vertical)g.rotateX(pi/2);
    add(m,g.translate(...xyz(p).toArray()));
  }
  function tube(m,ps,r,segments=6,sides=6) {
    const n=fine?segments:Math.max(ps.length-1,Math.floor(segments*(near?.55:.28)));
    add(m,new T.TubeGeometry(curve(ps),n,r,fine?sides:near?4:3));
  }
  function surface(m,nu,nv,fn,tex=(u,v)=>[u,1-v]) {
    const pos=[],uv=[],idx=[];
    for(let j=0;j<=nv;j++)for(let i=0;i<=nu;i++) {
      const u=i/nu,v=j/nv, a=j*(nu+1)+i;
      pos.push(...fn(u,v).toArray());uv.push(...tex(u,v));
      if(i&&j)idx.push(a-nu-2,a-1,a,a-nu-2,a,a-nu-1);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
    add(m,g);
  }
  // Tapered, oval cross-sections transported along a spline. Radii are specified
  // independently in elevation and in depth to keep the draft horse broad.
  function loft(m,ps,n=16,sides=12,flutes=0) {
    const path=curve(ps),radii=new T.CatmullRomCurve3(ps.map(p=>new V(p[3],p[4]??p[3],0)),false,'catmullrom',.36);
    let axis=new V(0,0,1),side,center,radius;
    surface(m,resolution(sides),Math.max(ps.length-1,resolution(n)),(u,v)=>{
      if(u===0) {
        const tangent=path.getTangent(v);
        side=unit(axis.clone().cross(tangent));axis=unit(tangent.clone().cross(side));
        center=path.getPoint(v);radius=radii.getPoint(v);
      }
      const a=u*tau, ripple=1+flutes*Math.cos(7*a+2*v);
      return center.clone().addScaledVector(side,Math.cos(a)*Math.max(.08,radius.x)*ripple)
        .addScaledVector(axis,Math.sin(a)*Math.max(.08,radius.y)*ripple);
    });
  }
  function pathTrim(m,fn,t,r,n=30) {
    const row=Array.from({length:n+1},(_,i)=>fn(i/n,t));
    tube(m,row,r,n,6);
  }
  function jewel(p,r) {
    const [x,y,z]=p,sign=z<0?-1:1;
    gem(p,r,'gold');gem([x,y,z+sign*r*.27],r*.73,'black');gem([x,y,z+sign*r*.49],r*.56);
  }

  // Golden marble, seam rings, a chased band with alternating radiant keys.
  ell('orb',[425,1050,0],[200,200,200],0,112);
  for(const s of [-1,1]) for(const [dy,t] of [[19,3],[24,1.4],[92,.8],[97,.7]]) {
    loop('gold',[425,1050+s*dy,0],Math.sqrt(40000-dy*dy),t);
  }
  loop('black',[425,1050,0],189,12,1,1);
  const polar=(a,y,r)=>[425+r*Math.sin(a),1050+y,r*Math.cos(a)];
  for(let i=0;i<12;i++) {
    const a=tau*i/12;
    for(const s of [-1,1]) {
      tube('pale',[polar(a+s*.084,0,203),polar(a,s*17,203),polar(a-s*.084,0,203)],2.1,4);
      if(near)for(let j=1;j<5;j++)tube(j%2?'gold':'jade',[-1,0,1].map(b=>polar(a+s*(.04*j+.04*(1-Math.abs(b))),b*16,202)),1.9,3);
    }
    ell('jade',polar(a,0,203),[10,12,10],0,10);
  }

  const body=(ps,n,sides)=>loft('bronze',ps.map(([x,y,r,w])=>[x,y,0,r,w]),n,sides);
  // Barrel, chest, arching neck, heavy hindquarters.
  body([[157,470,3],[202,475,96,83],[287,501,131,112],[403,552,94,100],[503,575,106,103],[590,572,87,74],[626,579,3]],44,36);
  body([[166,279,3],[206,279,49,58],[262,302,67,69],[279,359,89,77],[260,425,99,98],[256,489,94,104],[271,539,49,56],[288,555,1]],38,30);
  for(const s of [-1,1]) {
    ell('bronze',[241,509,s*67],[86,66,57],-.54,26);
    ell('bronze',[529,582,s*59],[91,97,57],.36,28);
    const d=s>0?0:-69, z=s*69;
    loft('bronze',[[517+d*.6,558,z,52],[528+d*.66,617,z,63,56],[494+d,658,z,43],[542+d,721,z,33],[519+d,750,z,22],[478+d,808,z,21],[469+d,844,z,13]],30,18);
    ell('bronze',[532+d,723,z],[34,26,28],.42);
    const fx=s>0?0:-59,fy=s>0?0:-80;
    loft('bronze',[[258,472,z,41],[253,534+fy*.49,z,51],[225,562+fy*.7,z,41],[152+fx,553+fy,z,26],[137+fx,569+fy,z,24],[143+fx,616+fy,z,17],[165+fx,666+fy,z,20]],28,18);
    const feet=[[[476+d,783,z],[464+d,848,z],[452+d,878,z]],[[143+fx,602+fy,z],[168+fx,673+fy,z],[193+fx,707+fy,z]]];
    for(const [start,ankle,end] of feet) {
      loft('gold',[[...at(ankle,end,-.3),19],[...ankle,26],[...end,34],[...at(ankle,end,1.08),32],[...at(ankle,end,1.09),.1]],12,18);
      loft('flax',[[...start,15],[...at(start,ankle,.55),34],[...ankle,32],[...at(start,ankle,1.13),17]],14,16,.1);
      if(near) for(let j=0;j<(fine?12:6);j++){
        const a=j*tau/(fine?12:6);
        loft(j%3?'flax':'pearl',[0,.33,.68,.92,1.23].map(t=>{
          const [x,y,z]=at(start,ankle,t),r=11+Math.sin(2*t)*25;
          return [x+r*Math.cos(a)+8*Math.sin(6*t+j),y,z+r*Math.sin(a),t>1?.1:9];
        }),12,6);
      }
    }
  }
  // Horse head, muzzle, ears, cheek, recessed eyes and nose.
  body([[219,258,1],[195,277,48,45],[165,307,43,44],[146,340,31,32],[132,369,29,30],[127,396,13,14],[127,400,.1]],30,24);
  ell('bronze',[192,315,0],[44,45,53],-.18);
  ell('coal',[131,382,0],[23,17,29],.47);
  ell('bronze',[128,372,0],[24,19,33],.48);
  for(const s of [-1,1]) {
    loft('bronze',[[192,273,s*28,12],[177,248,s*33,14,9],[158,213,s*42,.2]],14,10);
    loft('honey',[[182,263,s*42,2],[174,245,s*43,6,2],[160,218,s*44,.2]],10,6);
    ell('coal',[163,302,s*44],[12,8.5,6],-.22);ell('black',[163,301,s*48],[8,6.5,4]);
    ell('ivory',[160,299,s*52],[1.5,1.5,1.5],0,8);
    ell('coal',[118,373,s*26],[5,8,4],.39);
    tube('honey',[[149,299,s*43],[161,291,s*48],[180,294,s*50]],3.4,10);
    tube('gold',[[114,336,s*12],[138,342,s*32],[164,357,s*34]],4.3,8);
    tube('gold',[[151,365,s*36],[184,314,s*53],[204,277,s*51],[225,349,s*48]],5.4,17);
    loop('gold',[153,365,s*38],11,2.6,1,1,true);
    jewel([202,277,s*56],14);
    tube('gold',[[153,367,s*43],[230,407,s*102],[341,417,s*103],[427,385,s*56]],3.4,30);
    if(fine)tube('jade',[[153,367,s*46],[230,407,s*105],[341,417,s*106],[427,385,s*59]],1.1,32);
  }
  loft('ivory',[[134,348,0,4],[142,316,0,9,14],[165,270,0,10,22],[190,258,0,1]],17,10);
  for(const s of [-1,1])tube('gold',[[123,322,0],[140,282,s*16],[167,269,s*38],[203,277,s*56]],4.2,14);
  jewel([145,278,13],13);

  // Locks deliberately separate and tapered: real silhouette detail at grazing angles.
  function lock(m,path,r,phase) {
    loft(m,path.map(([x,y,z],i)=>[x,y,z,i===path.length-1?.15:r*(.74+.3*Math.sin(i*1.52+phase))]),fine?32:16,8,.075);
    if(fine) tube(m==='honey'?'flax':'pale',path.map(([x,y,z],i)=>[x,y-2,z+Math.sign(z)*r*(i===path.length-1?0:.6)]),r*.085,28,4);
  }
  for(const s of [-1,1])for(let j=0;j<(fine?23:near?10:5);j++) {
    const k=j/(fine?23:near?10:5);
    const x=195+155*Math.sin(k*1.42),y=234+145*k*k,z=s*(13+(j%4)*9);
    lock(['flax','honey','flax','pearl'][j%4],[[x-11,y+9,z],[x+16,y-11,z*1.2],[x+42-k*23,y,z*1.5],[x+66-k*31,y+23,z*1.4],[x+72-k*39,y+58,z+31*s],[x+91-k*61,y+72+10*Math.cos(j),z+25*s]],fine?12:18,j);
  }
  for(let j=0;j<(fine?27:near?12:6);j++) {
    const a=tau*j/(fine?27:near?12:6),z=52*Math.sin(a),d=55*Math.cos(a);
    lock(['flax','honey','pearl','flax'][j%4],[[585,555,z*.4],[648,545+d*.51,z*.65],[701+d*.63,583,z],[697+d,643,z*1.2],[708+d,690,z],[692+d,754+16*Math.sin(j),z*.92],[668+d*.54,789+35*Math.cos(j),z*.65],[690+d*.75,830+12*Math.sin(j),z*.47]],fine?20:28,j);
  }
  // Checked caparison, raised gold borders, and the branching breast collar.
  for(const s of [-1,1]) {
    const cloth=(u,v)=>[352+171*u+(u-.42)*93*v,421+29*u+40*u*u+v*(141+28*Math.sin(pi*u)-7*u),s*(75+58*Math.sin(v*1.94)+4*Math.cos(u*24+v))];
    surface('fabric',resolution(36),resolution(17),(u,v)=>xyz(cloth(u,v)));
    for(const t of [0,1]) {
      pathTrim('gold',cloth,t,5);pathTrim('gold',(v,u)=>cloth(u,v),t,5);
      if(near)pathTrim('pale',cloth,t?.94:.06,1.7);
    }
    jewel(cloth(.6,1),17);
    const collar=(u,v)=>[158+196*u,458-28*Math.sin(pi*u)+34*v+17*u,s*(49+86*Math.sin(u*2.31))];
    surface('steel',resolution(24),4,(u,v)=>xyz(collar(u,v)));
    for(const t of [0,1])pathTrim('gold',collar,t,4);
    if(near)for(let j=0;j<6;j++)jewel(collar((j+.35)/6,.74),12);
  }
  // Chest clasp, nose plate and handed geometric inlay.
  for(const s of [-1,1]){
    tube('gold',[[154,476,0],[156,470,s*32],[169,465,s*64]],5,10);
    if(near) {
      tube('jade',[[122,323,s*6],[140,284,s*20],[167,274,s*38],[201,282,s*55]],3.4,14);
      const throat=[[205,274,s*58],[219,308,s*58],[220,336,s*48],[194,357,s*34]];
      tube('gold',throat,3.4,16);
      for(let i=0;i<7;i++) {
        const t=i/7, p=at([152,365,s*39],[204,277,s*56],t);
        ell('pale',p,[2,2,2],0,6);
      }
    }
  }
  ell('gold',[151,476,0],[14,36,32],0,22);
  ell('jade',[139,476,0],[8,26,21],0,18);
  // Rider. A fitted great helm in dark etched silver, brass hems, no insignia on its face.
  loft('fabric',[[425,440,0,44,54],[422,387,0,40,42],[441,319,0,51,61],[454,285,0,42,58],[465,281,0,3]],22,22);
  ell('dark',[452,286,0],[32,33,35]);
  const helm= new T.CylinderGeometry(31,34,70,resolution(52),6);
  add('steel',helm.translate(37,808,0));
  for(const [x,y,r] of [[462,210,31],[462,231,32],[462,244,33],[462,273,34]])loop('gold',[x,y,0],r,1.8,1,1);
  for (const s of [-1,1]) {
    const visor=(t,y)=>[462-(31.25+.043*(y-207))*Math.cos(t),y,s*(31.25+.043*(y-207))*Math.sin(t)];
    tube('black',[0,.45,.92,1.58].map(t=>visor(t,237)),4.8,26,10);
    tube('pale',[0,.45,.92,1.58].map(t=>visor(t,232)),1.5,18);
    jewel([465,236,s*35],8);
    if(near) for(let i=0;i<6;i++)for(const y of [217,265])ell('pale',visor(.15+i*.51,y),[1.85,1.85,1.85],0,7);
    if(fine) for(let i=0;i<6;i++)tube('coal',[visor(.31+i*.138,249),visor(.31+i*.138,257)],.97,2,4);
    // Articulated leg plates and boots.
    loft('steel',[[432,415,s*48,31],[416,439,s*93,34],[386,477,s*150,26],[399,506,s*154,23],[394,563,s*155,17],[382,605,s*155,15]],22,16);
    ell('dark',[387,483,s*151],[24,25,23]);jewel([388,483,s*173],15);
    ell('dark',[372,608,s*154],[41,14,19],.14);
    tube('gold',[[335,611,s*160],[361,619,s*171],[408,626,s*165]],3,9);
    for(const y of [513,570,582])loop('gold',[y===513?398:390,y,s*155],y===513?22:17,2);
    tube('gold',[[370,466,s*129],[359,553,s*154],[362,607,s*169],[384,627,s*153]],2.7,16);
    ell('steel',[430,311,s*54],[34,30,28]);
    jewel([428,300,s*78],12);
  }
  // Folded cloak. Each surface sample has a real depth; hem follows the cloth.
  const cape=(u,v)=>[446+348*u+23*Math.sin(v*15)*u,275+33*u+v*(144+73*u)+23*Math.sin(8*u+v*3)*u+13*Math.sin(13*u+v*4)*u,
    2+66*Math.cos(v*3)+u*(43*Math.sin(17*v+6*u)+28*Math.sin(9*v-6*u))];
  surface('fabric',resolution(70),resolution(42),(u,v)=>xyz(cape(u,v)));
  for(const t of [0,1]) {
    pathTrim('gold',cape,t,4,42);pathTrim('pale',cape,t?.956:.044,1.3,42);
    pathTrim('gold',(v,u)=>cape(u,v),t,3.8,30);
  }
  tube('gold',[[389,381,2],[403,390,45],[459,386,42],[465,386,-33],[402,386,-46],[389,381,2]],6,20);
  // Feathers, layered from ebony through ivory to malachite. Thin sweeping spines.
  ell('gold',[479,202,0],[20,13,19]);
  for(let j=0;j<(near?11:6);j++) {
    const a=j*2.4,k=j/(near?10:5),z=48*Math.sin(a)+(j===6?30:0),x=533+138*k;
    const ps=[[476,204,0],[484+10*k,155,z*.43],[493+68*k,112+26*k+34*Math.cos(a),z],
      [x-24,116+73*k+34*Math.cos(a),z*1.23],[x,151+91*k+34*Math.cos(a),z*1.27]];
    const mat=['black','jade','pearl','black','jade','black','pearl','jade','black','pearl','jade'][j];
    loft(mat,ps.map((p,i)=>[...p,[5,14,19,15,.12][i],[5,5,6,5,.12][i]]),24,10,.07);
    if (near) {
      const feather=curve(ps);
      tube('pale',ps.map(([x,y,z],i)=>[x,y,z+(i===4?0:5.5)]),1,24,5);
      if(fine)for(let n=1;n<14;n++) {
        const f=n/16,p=feather.getPoint(f),q=feather.getPoint(f+.11),t=feather.getTangent(f);
        for(const side of [-1,1]) {
          const span=side*Math.sin(f*pi)*15.7;
          tube(mat==='black'?'dark':mat,[[p.x+425,1050-p.y,p.z+5],[q.x+425+t.y*span,1050-q.y+t.x*span,q.z+2]],1.35,2,4);
        }
      }
    }
  }
  // Gauntlet, high ceremonial crystal, gilded oak sprays.
  loft('steel',[[422,311,-37,26],[388,281,-36,21],[355,243,-32,18],[343,210,-25,13]],19,16);
  ell('dark',[388,276,-34],[24,23,23]);
  for(let i=0;i<4;i++)ell('gold',[345+12*i,219+15*i,-28],[18+i,4,19+i],-.6);
  for(let i=0;i<4;i++) ell('steel',[339,195+i*7,-23],[18,6.2,17],-.14,14);
  tube('black',[[340,145,-24],[340,240,-24]],7,2,10);
  jewel([340,239,-24],13);
  // The two faces of the ceremonial sword share one painting, mirrored
  // in depth. Use elevation rather than row index for continuous linework.
  const edge=[[.12,-240],[13,-188],[16,-34],[20,104],[23,131],[34,156],[.12,176]];
  for (const s of [-1,1]) {
    for(const sign of [-1,1]) {
      const row=v=>edge[Math.round(v*(edge.length-1))];
      surface('enamel',1,edge.length-1,(u,v)=>{
        const [w,y]=row(v);
        return xyz([340+s*w*u,y,-24+sign*9*(1-u)*Math.min(1,w/13)]);
      },(u,v)=>[.5+s*u*.5,(176-row(v)[1])/416]);
    }
    if(near) tube('light',[[340,-188,-24+s*9],[340,148,-24+s*9]],1.25,4);
    tube('gold',edge.map(([w,y])=>[340+s*w,y,-24]),1.85,24);
    for(const y of [-32,134]) {
      const z=-24+s*10,r=y===134?18:13;
      gem([340,y,z],r,'gold');gem([340,y,z+s*4],r*.74,'black');gem([340,y,z+s*7],r*.6);
    }
    tube('pale',[[340,181,-24],[366+(s-1)*26,153,-24],[340+52*s,147,-24],[340+80*s,124,-24]],4.5,14);
    for(let i=0;i<5;i++) {
      const x=340+s*(17+i*12),y=169-6*i;
      loft('gold',[[x,y,-24,2],[x+s*9,y-17,-24,7,4],[x+s*9,y-36+i*3,-24,.1]],11,7);
      loft('pale',[[x,y,-24,1],[x+s*14,y-1,-24,5,3],[x+s*26,y+1,-24,.1]],9,6);
    }
  }
  gem([340,169,-24],23,'gold');
  for(const s of [-1,1]) {
    gem([340,169,-24+s*11],16,'black');gem([340,169,-24+s*15],13);
    gem([340,167,-24+s*22],4,'light');
  }
  loft('dark',[[437,316,42,24],[478,350,74,18],[500,385,91,16]],12,14);
  // Convex heater shield. Keep the tree's trunk straight rather than pinching
  // the emblem to a point when the outer edge tapers toward the bottom.
  const face=(u,v)=>{
    const a=2*u-1;
    return [521+a*75*(1-.935*v**2.95),289+219*v+Math.abs(a)*30*(1-v),145+26*(1-a*a)*(1-.52*v)];
  };
  surface('oak',resolution(38),resolution(42),(u,v)=>xyz(face(u,v)),(u,v)=>{
    const [x,y]=face(u,v);return [(x-445)/152,1-Math.min(1,Math.max(0,(y-298)/195))];
  });
  for(const t of [0,1]) {
    const outer=(v,u)=>face(u,v);
    for(const fn of [face,outer]) {
      pathTrim('gold',fn,t,6.6,28);
      if(near)pathTrim('pale',fn,t?.947:.053,1.6,28);
    }
    if(near)for(let n=1;n<12;n++) {
      const [x,y,z]=face(t,n/13);ell('pale',[x,y,z+6],[2.9,2.9,2.9],0,7);
    }
  }
  for(const [u,v] of [[.5,.012],[.5,.96],[.01,.008],[.99,.008]]) {
    const [x,y,z]=face(u,v);jewel([x,y,z+6],u===.5?14:9);
  }
  return pieces;
}

export function geometry(key,{p,n,uv,idx},sets=layouts) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(n,3));
  g.setIndex(idx);
  sets.forEach((layout,i)=>{
    const [x,y,w,h]=island(layout,finish[key][0]);
    const data=new Float32Array(uv.length);
    for(let k=0;k<uv.length;k+=2) {
      data[k]=(x+uv[k]*w)/2048;data[k+1]=1-(y+(1-uv[k+1])*h)/2048;
    }
    g.setAttribute(`uv${i||''}`,new T.BufferAttribute(data,2));
  });
  return g;
}
