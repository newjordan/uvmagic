import { BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, PlaneGeometry,
  Matrix4, Euler, Vector3, Quaternion, LatheGeometry, Vector2 } from 'three';
import { charts } from './materials.js';

const pi = Math.PI, tau = 2*pi, up = new Vector3(0,1,0);
// One vertex/index stream and one shared material per level. The near and far
// meshes are built from the same measured profiles, not decimated across seams.
class Workshop {
  constructor(far) {
    this.far = far;
    this.positions = []; this.normals = []; this.uv = []; this.indices = [];
    this.local = new Matrix4();
  }
  frame(pos,rotation,fn) {
    const save = this.local;
    this.local = save.clone().multiply(new Matrix4().makeRotationFromEuler(new Euler(...rotation)).setPosition(...pos));
    fn(); this.local = save;
  }
  add(g,material,pos,rotation=[0,0,0],flip=false) {
    if (rotation.isQuaternion) g.applyQuaternion(rotation); else g.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(...rotation)));
    g.translate(...pos).applyMatrix4(this.local);
    const base = this.positions.length/3, {position,normal,uv} = g.attributes;
    const [x,y,w,h] = charts[material];
    for(let i=0;i<position.count;i++) {
      this.positions.push(position.getX(i),position.getY(i),position.getZ(i));
      this.normals.push(normal.getX(i),normal.getY(i),normal.getZ(i));
      // Three offsets a sphere's duplicated pole by half a segment.
      const u=Math.max(0,Math.min(1,uv.getX(i))),v=Math.max(0,Math.min(1,uv.getY(i)));
      this.uv.push((x+w*(flip?1-u:u))/2048,(y+h*(1-v))/2048);
    }
    const index=g.index.array;
    for(let k=0;k<index.length;k+=3) {
      const a=index[k], b=index[k+1], c=index[k+2];
      this.indices.push(base+a,base+b,base+c);
    }
    g.dispose();
  }
  box(m,p,w,h,d,r) { this.add(new BoxGeometry(w,h,d),m,p,r); }
  ball(m,p,r,n=16,scale=[1,1,1]) {
    const seg = this.far ? Math.max(5,Math.ceil(n/3)) : n;
    this.add(new SphereGeometry(r,seg,Math.ceil(seg*.58)).scale(...scale),m,p);
  }
  drum(m,p,r,h,top=r,n=32) {
    this.add(new CylinderGeometry(top,r,h,this.far?Math.max(6,Math.ceil(n*.38)):n,1,m==='laurel'),m,p);
  }
  rod(m,a,b,r,n=8,tip=r) {
    const v = new Vector3(...b).sub(new Vector3(...a));
    const mid = a.map((q,i)=>(q+b[i])/2);
    this.add(new CylinderGeometry(tip,r,v.length(),this.far?4:n),m,mid,new Quaternion().setFromUnitVectors(up,v.normalize()));
  }
  ring(m,p,r,t,rot=[pi/2,0,0],n=48) {
    this.add(new TorusGeometry(r,t,this.far?3:6,this.far?Math.ceil(n*.43):n),m,p,rot);
  }
  turned(m,profile,seg=36) {
    this.add(new LatheGeometry(profile.map(([x,y])=>new Vector2(x,y)),this.far?12:seg),m,[0,0,0]);
  }
  // y-up, bottom aligned, native dimensions retained for culling and contacts.
  fit(size,architectural) {
    const lo=[Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity);
    this.positions.forEach((v,i)=>{const c=i%3;lo[c]=Math.min(lo[c],v);hi[c]=Math.max(hi[c],v);});
    const scale=size.map((s,c)=>s/(hi[c]-lo[c]));
    if(!architectural) scale[0]=scale[2]=Math.min(scale[0],scale[2]);
    for(let i=0;i<this.positions.length;i+=3) {
      for(let c=0;c<3;c++) {
        this.positions[i+c]=(this.positions[i+c]-(c===1?lo[c]:(hi[c]+lo[c])/2))*scale[c];
        this.normals[i+c]/=scale[c];
      }
    }
    return this;
  }
}

// A gilded radial clasp. A dozen separate bevels catch the moving sun.
function sun(w,x,y,z,r,petals=12) {
  w.frame([x,y,z],[0,0,0],()=>{
    w.ball('teal',[0,0,0],r*.72,14,[1,1,.18]);
    w.ring('brass',[0,0,.1*r],r*.68,r*.07,[0,0,0],24);
    if(!w.far) for(let i=0;i<petals;i++) w.frame([0,0,0],[0,0,i*tau/petals],()=>{
      w.rod(i%2?'ivory':'brass',[0,.23*r,.14*r],[0,(i%2?.72:1)*r,.14*r],r*.105,5,.005*r);
    });
    w.ball('jade',[0,0,.21*r],r*.28,12,[1,1,.61]);
  });
}
function panel(w,x,y,z,width,height,m,flip=false) {
  const trim = Math.min(.39,height*.055);
  w.box('teal',[x,y,z],width+trim*3.2,height+trim*3.2,.38);
  if (!w.far) for(const s of [-1,1]) {
    w.box('brass',[x+s*(width+trim)*.5,y,z+.23],trim,height+trim*2,.23);
    w.box('brass',[x,y+s*(height+trim)*.5,z+.23],width,trim,.23);
    w.box('ivory',[x,y+s*(height*.5+trim*1.7),z+.19],width+4*trim,trim*.65,.35);
  }
  w.add(new PlaneGeometry(width,height),m,[x,y,z+.224],undefined,flip);
}
function arcade(w) {
  // x spans the road here. Turn the entire facade onto the game's local Z.
  const span=8.6, spring=28, depth=26.4;
  w.frame([0,0,0],[0,pi/2,0],()=>{
    for (const sign of [-1,1]) {
      const x=sign*19.5;
      w.box('stone',[x,22,0],21.8,44,depth);
      for (const [y,h,p,m] of [[.8,1.6,1,'stone'],[2.1,1,.66,'ivory'],[3.9,2.6,.29,'stone'],[5.61,.82,.72,'ivory'],[6.38,.71,.33,'teal'],[7.05,.62,.85,'ivory'],[26.5,1,.59,'stone'],[27.55,1.1,1.05,'ivory'],[28.4,.57,.54,'teal'],[29,.57,.96,'ivory']]) {
        if(w.far && h<.8)continue;
        w.box(m,[x+sign*p/2,y,0],21.8+p,h,depth+2*p);
      }
      for (const side of [-1,1]) {
        w.frame([sign*30.4,0,side*6.3],[0,sign*pi/2,0],()=>{
          panel(w,0,16.8,.06,10,16,'dawn',side>0);
        });
      }
    }
    // Vault: segmented voussoirs, recessed soffit and a flat spandrel above.
    const count=w.far?13:29;
    for(let i=0;i<count;i++) {
      const a=(i+.5)*pi/count, c=Math.cos(a), s=Math.sin(a);
      const width=2*Math.tan(pi/(2*count));
      w.frame([0,spring,0],[0,0,a-pi/2],()=>{
        w.box(i%2?'stone':'ivory',[0,span+1,0],width*(span+.8),2,depth+.4);
        for (const side of [-1,1]) {
          w.box(i===count>>1?'brass':'ivory',[0,span+1.15,side*13.55],width*(span+1.05)*.96,2.4,1.2);
          if(!w.far) w.box('brass',[0,span+.2,side*14.23],width*span,.29,.2);
        }
      });
      const x=span*c, h=spring+span*s+1.1;
      w.box('stone',[x,(h+44)/2,0],span*pi/count*s+.22,44-h,depth-.15);
    }
    for (const [y,h,d,m] of [[42.2,4,0,'stone'],[44.4,.85,.75,'ivory'],[46.6,3.55,.25,'teal'],[48.68,.7,1,'brass'],[49.59,1.2,1.58,'stone'],[50.67,1,2.55,'ivory'],[51.45,.6,1.4,'teal'],[54.8,6,.1,'stone'],[57.9,.6,.87,'brass'],[58.7,1,1.28,'ivory'],[59.55,.9,.58,'stone']]) {
      w.box(m,[0,y,0],60.8+d,h,depth+2*d);
    }
    for (const face of [0,pi]) w.frame([0,0,0],[0,face,0],()=>{
      for (const sign of [-1,1]) {
        const x=sign*19.5;
        panel(w,x,16.9,13.48,12.2,17.95,'dawn',sign<0);
        panel(w,x,35.3,13.48,17.8,7.86,'horses',sign<0);
        w.box('stone',[x,4.04,14],14.8,3.65,2.62);
        panel(w,x,4.1,15.24,11.95,2.52,'laurel');
        for(const edge of [-1,1]) {
          const x1=x+edge*8.62;
          w.box('ivory',[x1,16.94,13.54],2.64,19,1);
          if(!w.far) {
            for(let n=-2;n<=2;n++)w.box('stone',[x1+n*.46,16.85,14.1],.34,16,.23);
            for(const y of [7.85,25.72]) {
              w.box('brass',[x1,y,14.05],3.04,.34,1.03);
              w.box('ivory',[x1,y-.35,14.1],3.32,.38,1.34);
            }
          }
        }
        if (!w.far) panel(w,x,6.38,13.52,20,.72,'laurel');
      }
      for(let i=-2;i<=2;i++)panel(w,i*11.8,46.61,13.58,11.29,2.93,'laurel',i<0);
      for(let i=-5;i<=5;i++) {
        w.box('ivory',[i*5.36,54.71,13.44],4.96,5.35,.63);
        if(!w.far) sun(w,i*5.36,54.7,13.84,2,8);
      }
      if(!w.far) for(let n=-23;n<=23;n++)w.box('ivory',[1.29*n,49.51,14.83],.84,1.16,1.12);
      sun(w,0,39.91,14.07,3.2,16);
    });
  });
}

function base(w,r) {
  w.turned('stone',[[0,0],[r,0],[r,.31],[.93*r,.49],[.93*r,.74],[.88*r,.9],[.88*r,1.34],[.91*r,1.51],[.91*r,1.73],[.75*r,1.93],[0,1.93]],48);
  w.drum('teal',[0,1.12,0],.89*r,.58,.89*r,48);
  for(const y of [.72,1.48,1.84]) w.ring('brass',[0,y,0],(y===1.84?.83:.912)*r,.075);
  if(!w.far) for(let i=0;i<16;i++) w.frame([0,1.12,0],[0,i*tau/16,0],()=>{
    w.box('brass',[0,0,.9*r],.31,.31,.1,[0,0,pi/4]);
    w.ball('jade',[0,0,.9*r+.1],.085,6);
  });
}
function orrery(w,high) {
  base(w,3.72);
  const y=5.44;
  w.turned('brass',[[0,1.9],[1.75,1.9],[1.5,2.25],[.9,2.55],[.76,3.27],[0,3.27]]);
  w.drum('teal',[0,2.17,0],1.62,.17,1.52);
  w.ball('sky',[0,y,0],2.35,48);
  for(let i=0;i<3;i++) {
    const radius=2.65+i*.48;
    w.frame([0,y,0],[.21+i*.82,i*1.05,(high?.26:-.25)+i*1.2],()=>{
      w.ring(i===1?'ivory':'brass',[0,0,0],radius,.10,[0,0,0],56);
      if(!w.far) {
        w.ring('brass',[0,0,0],radius+.15,.028,[0,0,0],64);
        for(let n=0;n<36;n++) w.frame([0,0,0],[0,0,n*tau/36],()=>{
          w.box(n%3===0?'teal':'brass',[0,radius+.12,0],.042,n%3===0?.38:.21,.072);
        });
      }
      const t=i*1.51+.38;
      w.ball(i===1?'ivory':'jade',[radius*Math.cos(t),radius*Math.sin(t),0],i===1?.32:.235,14);
    });
  }
  for(let i=0;i<(high?4:3);i++) w.frame([0,0,0],[0,i*tau/(high?4:3)+.55,0],()=>{
    w.rod('teal',[2.45,1.8,0],[3.09,4.95,0],.35,9,.13);
    w.rod('brass',[3.09,4.94,0],[2.25,5.44,0],.15,8,.06);
    w.ball('brass',[3.09,4.94,0],.24,10);
  });
  if(high) {
    w.ring('brass',[0,y,0],2.36,.045,[pi/2,0,.16]);
    w.ball('ivory',[0,8.8,0],.205,12);
  }
}
function dial(w) {
  base(w,3);
  w.turned('ivory',[[0,1.88],[1.75,1.88],[1.5,2.22],[1.16,2.31],[1,3.3],[2.4,3.64],[2.7,3.89],[0,3.89]]);
  w.drum('teal',[0,3.95,0],2.68,.16);
  w.ring('brass',[0,4,0],2.71,.1);
  w.ring('brass',[0,4.04,0],1.68,.05);
  for(let i=0;i<24;i++)w.frame([0,0,0],[0,i*tau/24,0],()=>{
    w.box('ivory',[2.14,4.04,0],i%3===0?.86:.49,.084,.081);
    if(!w.far&&i%2===0)w.rod('brass',[1.45,2.12,0],[1.14,3.38,0],.08);
  });
  w.rod('brass',[-.91,4,0],[1.65,6.39,0],.57,6,.024);
  w.ring('brass',[0,4.18,0],1.63,.1,[.38,0,0]);
  w.ball('jade',[.29,5.12,.12],.24);
}
function gate(w) {
  base(w,2.26);
  for(const s of [-1,1]) {
    w.rod('stone',[s*1.48,1.84,0],[s*2.15,4.22,0],.53,8,.27);
    w.ball('brass',[s*2.15,4.22,0],.44);
  }
  for (const [r,t,m] of [[2.53,.4,'teal'],[2.1,.09,'brass'],[2.93,.1,'ivory'],[3.12,.038,'brass']]) {
    w.ring(m,[0,5.56,0],r,t,[0,0,0],64);
  }
  for(let i=0;i<16;i++) w.frame([0,5.56,0],[0,0,tau*i/16],()=>{
    w.box('brass',[2.55,0,0],.63,.63,.64,[0,0,pi/4]);
    for (const s of [-1,1]) w.ball('jade',[2.55,0,s*.37],.235,9);
    if(i%4===0)w.rod('ivory',[2.87,0,0],[3.64,0,0],.28,7,.015);
  });
}
function crystals(w) {
  base(w,2);
  for(let i=0;i<9;i++) {
    const h=i===0?8:2.12+((i*71)%19)*.18, r=i===0?.96:.36;
    w.frame([0,1.86,0],[0,i*2.4,0],()=>w.frame([i?1:0,0,0],[0,0,i?-.17:0],()=>{
      w.drum(i%3?'jade':'azure',[0,h*.39,0],r*.68,h*.78,r,6);
      w.drum(i%3?'azure':'jade',[0,h*.89,0],r,h*.22,0,6);
      for(const y of [.21,.76])w.drum('brass',[0,h*y,0],r*(.77+y*.35),.105,r*(.77+y*.35),6);
      if(!w.far) for(let j=0;j<6;j++)w.frame([0,0,0],[0,tau*j/6,0],()=>{
        w.rod('brass',[0,0,r*.68],[0,h*.78,r],.026,4);
      });
    }));
  }
}
export const designs = {
  ar_arc_triomphe:['The gate of dawn',arcade], mo_marble_giant:['The grand orrery',w=>orrery(w,true)],
  mo_sun_dial:['Solstice dial',dial], mo_star_gate:['Meridian gate',gate],
  nt_crystal_spire:['Prism garden',crystals],
};
export function model(meta,far) {
  const w = new Workshop(far);
  designs[meta.id][1](w);
  return w.fit(meta.size,meta.id.startsWith('ar_'));
}
