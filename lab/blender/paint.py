"""Position-aware hand-placed ornaments and material finishing on Cycles passes."""
import ctypes
import subprocess
import json
from pathlib import Path
import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt
from PIL import Image,ImageDraw
from unwrap import WORK, MAPS, SIDE
from heraldry import tree


def raster(side,xy,depth=None):
    src=Path(__file__).with_name('chart.cpp'); so=WORK/'chart.so'
    if not so.exists() or so.stat().st_mtime<src.stat().st_mtime:
        subprocess.run(['c++','-std=c++17','-O3','-shared','-fPIC',str(src),'-o',str(so)],check=True)
    fn=ctypes.CDLL(str(so)).raster
    fn.argtypes=[ctypes.c_int,ctypes.c_int]+[ctypes.c_void_p]*4
    faces=np.full((side,side),-1,'i'); weights=np.empty((side,side,3),'f')
    xy=np.ascontiguousarray(xy,'f')
    if depth is not None: depth=np.ascontiguousarray(depth,'f')
    overlaps=fn(side,len(xy),xy.ctypes.data,None if depth is None else depth.ctypes.data,faces.ctypes.data,weights.ctypes.data)
    return faces,weights,overlaps


def orthos():
    d=np.load(WORK/'target.npz');p=d['pos'][d['faces']];uv=d['uv']
    rgb=np.load(WORK/'Pigment.npy').astype('f')
    for name,org,w in [('horse',[-.16,.594],.18),('knight',[.02,.641],.104),('shield',[.066,.54],.17)]:
        n=900
        xy=(p[:,:,:2]-org)*[n/w,-n/w]+n/2
        ids,wt,_=raster(n,xy,p[:,:,2]);mask=ids>=0
        tex=((uv[ids[mask]]*wt[mask][:,:,None]).sum(1)*SIDE).astype(int)
        out=np.full((n,n,3),30,'uint8');out[mask]=np.clip(rgb[tex[:,1],tex[:,0]]*280,0,255)
        im=Image.fromarray(out); draw=ImageDraw.Draw(im,'RGBA')
        for u in range(0,n,100):
            draw.line([u,0,u,n],fill=(255,255,255,65));draw.line([0,u,n,u],fill=(255,255,255,65))
            for x,y in [(u+2,1),(1,u+2)]:draw.text((x,y),str(u),fill='white',stroke_width=1,stroke_fill='black')
        im.save(WORK/f'guide-{name}.jpg',quality=94)


def basis(work=WORK,passes=WORK):
    d=np.load(work/'target.npz');uv=d['uv'];p=d['pos'][d['faces']]
    face,bary,overlaps=raster(SIDE,uv*SIDE)
    good=face>=0
    y,x=np.nonzero(good);ids=face[good]
    pos=(p[ids]*bary[good][:,:,None]).sum(1)
    np.savez(work/'pixel.npz',x=x.astype('i'),y=y.astype('i'),ids=ids,pos=pos)
    rgb=np.load(passes/'Pigment.npy')[good]
    missed=rgb.sum(1)==0
    normal=np.load(passes/'Normal.npy')[good]
    quality={'covered':len(x),'misses':int(missed.sum()),'overlaps_at_pixel_centers':overlaps,
        'inverted_projections':int((normal[:,2]<.5).sum()),'islands':int(d['chart'].max()+1)}
    print(quality,'evaluated before repair',flush=True)
    print('invalid project positions',np.percentile(pos[missed],(5,50,95),axis=0) if missed.any() else 'none')
    (work/'coverage.json').write_text(json.dumps(quality,indent=2)+'\n')


def ramp(t,lo,hi):
    v=np.clip((t-lo)/(hi-lo),0,1)
    return v*v*(3-2*v)


def band(t,center,width,aa=1.45):
    return ramp(abs(t-center),width+aa,width-aa)


def blend(a,b,w):
    return a+(b-a)*w


def channels(a,b,w):
    return blend(a,b,w[:,None])


def plate(name,uv):
    path=Path('artifacts/tripo/plates')/(name+'.jpg')
    im=cv2.imread(str(path))
    # Sample the height-bearing part only; the HP provides the large forms.
    l=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY).astype('f')/255
    l=cv2.resize(l,(1024,1024),interpolation=cv2.INTER_AREA)
    l=(l-cv2.GaussianBlur(l,(0,0),12))/max(.05,l.std())
    l=np.clip(l,-2,2)
    def read(a,b):
        ab=np.column_stack((a,b))*1024
        pad=(-len(a))%512
        out=cv2.remap(l,np.pad(ab,((0,pad),(0,0))).reshape(-1,512,2),None,cv2.INTER_LINEAR,borderMode=cv2.BORDER_WRAP)
        return out.ravel()[:len(a)]
    return read(*uv)


class Detail:
    """Paint in calibrated orthographic coordinates rather than UV islands."""
    def __init__(self,pos,color,rough,metal,height,center,width,angle=0,size=900,*,coverage=None):
        a=pos[:,0]-center[0];b=pos[:,1]-center[1];c=pos[:,2]-(center[2] if len(center)==3 else 0)
        u=(a*np.cos(angle)+c*np.sin(angle))*size/width+size/2
        v=-b*size/width+size/2
        depth=c*np.cos(angle)-a*np.sin(angle)
        self.sel=(u>0)&(u<size)&(v>0)&(v<size)
        if angle:self.sel&=depth>0
        self.u,self.v,self.z=u[self.sel],v[self.sel],depth[self.sel]
        self.dest=color,rough,metal,height
        self.coverage=None if coverage is None else coverage[self.sel]
        self.rgb,self.r,self.m,self.h=[a[self.sel] for a in self.dest]

    def paint(self,im):
        xy=np.column_stack((self.u,self.v))
        pad=(-len(xy))%512
        return cv2.remap(im,np.pad(xy,((0,pad),(0,0))).reshape(-1,512,2),None,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).ravel()[:len(xy)]

    def dab(self,mask,rgb,r,m,h):
        if rgb is not None:
            self.rgb=channels(self.rgb,np.asarray(rgb,'f')/255,mask)
        if r is not None:self.r=blend(self.r,r,mask)
        if m is not None:self.m=blend(self.m,m,mask)
        self.h+=mask*h

    def commit(self):
        for target,src in zip(self.dest,[self.rgb,self.r,self.m,self.h]):
            if self.coverage is not None:
                w=self.coverage[:,None] if src.ndim==2 else self.coverage
                src=blend(target[self.sel],src,w)
            target[self.sel]=src

    def jewel(self,x,y,r,zone):
        a,b=(self.u-x)/r,(self.v-y)/r
        d=abs(a)+abs(b)
        self.dab(zone*band(d,1.18,.23,.08),[70,40,12],.39,.83,-.28)
        self.dab(zone*band(d,1.15,.13,.07),[253,205,93],.21,.96,.39)
        facets=np.where(abs(a)>abs(b),np.where(a>0,.54,.92),np.where(b>0,1.26,.68))
        lift=27*band(d,.62,.05,.07)
        gem=np.column_stack((11+lift,164*facets+lift,97*facets+lift))
        self.dab(zone*ramp(d,1.02,.91),gem,.19,.24,1.08*np.maximum(0,1-d))
        star=np.minimum(abs(abs(a)-abs(b)),abs(np.maximum(abs(a),abs(b))-.42))
        self.dab(zone*band(star,0,.027,.035)*ramp(d,.92,.78),[100,240,167],.19,.18,.18)

    def nail(self,x,y,r,zone):
        d=np.hypot(self.u-x,self.v-y)/r
        self.dab(zone*ramp(d,1.45,1),[49,28,10],.45,.62,-.26)
        self.dab(zone*ramp(d,1,.62),[243,192,90],.23,.97,.84*np.maximum(0,1-d*d))

    def rein(self,x,y,xx,yy,r,zone):
        a,b=self.u-x,self.v-y
        length=np.hypot(xx-x,yy-y)
        u=((xx-x)*a+(yy-y)*b)/length
        v=((xx-x)*b-(yy-y)*a)/length
        mask=zone*ramp(u,0,11)*ramp(length-u,0,11)
        self.dab(mask*band(v,0,r+1),[56,27,13],.48,.04,-.20)
        self.dab(mask*band(v,0,r-1.5),[220,155,54],.31,.87,.21)
        self.dab(mask*band(v,0,r-5),[12,74,46],.38,.35,-.20)
        d=abs((u+abs(v)*.86)%18-9)
        self.dab(mask*band(v,0,r-4)*band(d,0,2.35),[248,192,78],.23,.95,.44)
        self.dab(mask*band(abs(v),r-3,1.35),[255,217,131],.25,.94,.24)


def horse(brush):
    d=brush;x,y,z=d.u,d.v,d.z
    front=ramp(z,.052,.065)
    d.rein(515,312,375,548,15,front)
    d.rein(245,475,370,534,14,front)
    d.rein(530,324,569,451,11,front)
    d.jewel(524,295,23,front)
    for x1,y1 in [(525,259),(562,295),(486,295),(525,331)]:d.nail(x1,y1,5,front)
    for x1,y1,mask,angle in [(383,354,front,-.18),(292,359,ramp(z,.048,.034),.38)]:
        # Almond lid, limbal ring, radial amber iris and horizontal pupil.
        a=x-x1; b=y-y1-angle*a+.002*a*a
        lid=(a/34)**2+(b/17)**2+.25*abs(a/34)
        d.dab(mask*band(lid,1.8,.9,.36),[60,26,15],.49,0,.12)
        d.dab(mask*band(lid,1.37,.31,.13)*ramp(b,2,12),[139,68,31],.48,0,.22)
        d.dab(mask*ramp(lid,1.25,.96),[13,7,6],.32,0,-.45)
        rad=np.hypot(a,b);filaments=np.cos(22*np.arctan2(b,a))
        light=.69+.31*np.sin(b*.2)+.14*filaments
        iris=np.column_stack((104*light+14,52*light+9,15*light+6))
        d.dab(mask*ramp(lid,1,.72)*ramp(rad,16,13),iris,.16,0,.94*ramp(lid,1,0))
        d.dab(mask*ramp(np.hypot(a/13,b/5),1.3,.75),[9,6,6],.12,0,.17)
        d.dab(mask*ramp(np.hypot(a+7,b+7),5,2),[232,213,156],.1,0,.18)
        d.dab(mask*ramp(np.hypot(a-11,b+4),3,1),[144,145,130],.13,0,.08)
    # Struck bronze rosette around the bit ring.
    rho=np.hypot(x-369,y-583);theta=np.arctan2(y-583,x-369)
    d.dab(front*ramp(rho,36,33),[58,30,12],.48,.37,-.22)
    d.dab(front*band(rho,29,4),[232,167,61],.28,.95,.65)
    d.dab(front*band(rho,21,4)*band(np.sin(theta*6),0,.58,.22),[229,153,46],.31,.9,.48)
    d.jewel(369,583,13,front)
    nostril=np.hypot((x-229)/25,(y-601+.36*(x-229))/32)
    d.dab(front*ramp(nostril,1.07,.33),[25,12,10],.58,0,-.42)
    d.commit()


def brow(d):
    x,y,z=d.u,d.v,d.z
    front=ramp(z,.017,.025)
    # Faceted forehead cabochon, repousse band and a matching nose boss.
    a=(x-403-.12*(y-208))/82;b=(y-208)/73
    dist=abs(a)+abs(b)
    d.dab(front*band(dist,1.30,.18,.05),[234,176,71],.28,.94,.17)
    d.dab(front*band(dist,1.44,.033,.035),[99,55,18],.48,.69,-.29)
    d.dab(front*band(dist,1.33,.073,.04)*band(np.sin(np.arctan2(a,b)*19),0,.51,.18),[84,41,12],.41,.78,-.36)
    d.jewel(403,208,72,front)
    for i,j in [(402,95),(298,211),(503,211),(419,317)]:d.nail(i,j,6,front)
    arc=y-434-.0032*(x-409)**2
    strap=ramp(z,.042,.045)*band(x,410,95,10)
    d.dab(strap*band(arc,0,11),[7,77,47],.31,.41,-.28)
    d.dab(strap*band(abs(arc),13,2.4),[249,191,87],.29,.95,.44)
    d.dab(strap*band(arc,0,11)*band((abs(x-409)+.78*abs(arc))%21,10,3),[227,164,66],.27,.9,.43)
    d.jewel(412,435,22,front)
    d.commit()


def breast(d):
    x,y,z=d.u,d.v,d.z
    # The long rein curves down and recedes towards the gauntlet.
    path=np.interp(x,[172,212,289,371,466,554,636],[477,508,538,556,561,549,521])
    offset=(y-path).astype('f')
    rein=ramp(z,.023,.040)*ramp(x,164,186)*ramp(x,620,568)
    d.dab(rein*band(offset,0,8),[13,81,66],.35,.33,-.21)
    d.dab(rein*band(abs(offset),9.3,1.7),[243,190,82],.24,.96,.34)
    d.dab(rein*band(offset,0,8.6)*band((x+.82*abs(offset))%14,7,2.3),[239,180,72],.32,.9,.4)
    for u,v,r in [(147,680,38),(237,696,17),(332,696,20),(410,709,19),(472,728,17)]:
        d.jewel(u,v,r,ramp(z,.01,.03))
    d.commit()


def helm(d):
    x,y,z=d.u,d.v,d.z
    face=ramp(z,.012,.022)
    # Crown edge with a pair of incised keylines and a repeating brass crest.
    arc=y-(218+.00052*(x-393)**2)
    trim=ramp(x,308,350)*ramp(x,646,606)*ramp(z,.002,.016)
    d.dab(trim*band(arc,0,21,2),[177,115,43],.33,.9,.11)
    d.dab(trim*band(abs(arc),16,2.5),[250,196,91],.25,.94,.43)
    crest=abs((x-14)%43-21.5)+abs(arc)*1.55
    d.dab(trim*band(arc,0,13)*band(crest,18,2.7),[63,36,14],.45,.63,-.28)
    for i in range(6):
        a=379+43*i
        d.nail(a,218+.00052*(a-393)**2,6.35,trim)
    steel=face*ramp(x,346,381)*ramp(x,622,580)
    top=steel*ramp(y,240,258)*ramp(y,338,322)
    bottom=steel*ramp(y,390,410)*ramp(y,549-.13*(x-430),527-.13*(x-430))
    # Chased lozenges on the temple. The breathing holes are recessed texture
    # details, not geometry or cut-throughs in the low-poly silhouette.
    damask=np.minimum(abs((x+y*.91)%79-39.5),abs((x-y*.91)%79-39.5))
    d.dab((top+bottom)*band(damask,0,2.25),[187,148,83],.38,.81,-.15)
    for i in range(6):
        for j in range(3):
            u=392+i*31+(j%2)*9
            v=430+32*j-0.075*(u-392)
            radial=np.hypot((x-u)/8,(y-v)/10)
            d.dab(bottom*ramp(radial,1.45,.98),[189,161,108],.37,.76,.29)
            d.dab(bottom*ramp(radial,1.08,.66),[20,17,15],.65,.06,-.84)
    for u,v in [(346,223),(344,329),(337,385),(331,470),(325,556),(603,506),(612,390),(613,286)]:
        d.nail(u,v,8.2,ramp(z,.005,.018))
    d.jewel(347,224,14,face)
    gap=band(y+.022*(x-425),359,12,2)*ramp(x,350,361)*ramp(x,498,486)*face
    d.dab(gap,[9,8,7],.67,.04,-.51)
    d.dab(band(y+.022*(x-425),359,17,2)*band(x,423,72,4)*face*(1-gap),[73,40,15],.39,.83,-.15)
    pin=ramp(z,.03,.037)*ramp(z,.062,.05)
    d.jewel(465,661,29,pin)
    for i in range(8):
        a=i*np.pi/4
        d.nail(465+43*np.cos(a),661+43*np.sin(a),5.4,pin)
    d.commit()


def visor(d):
    x,y,z=d.u,d.v,d.z
    face=ramp(z,.005,.010)
    # The other visor panel foreshortens across the front of the great helm.
    half=face*ramp(x,221,252)*ramp(x,418,399)
    lower=ramp(y,332,350)*ramp(y,523+.27*(x-233),506+.27*(x-233))*half
    upper=ramp(y,135,153)*ramp(y,250,228)*half
    d.dab((upper+lower)*.8,[102,115,126],.41,.91,0)
    lattice=np.minimum(abs((x+y*.69)%59-29.5),abs((x-y*.69)%59-29.5))
    d.dab((upper+lower)*band(lattice,0,2),[170,139,74],.35,.83,-.13)
    for i in range(5):
        for j in range(3):
            a=264+i*27+(j%2)*8
            b=372+j*36+.15*(a-260)
            dist=np.hypot((x-a)/7,(y-b)/11)
            d.dab(lower*ramp(dist,1.47,.96),[179,148,94],.33,.81,.21)
            d.dab(lower*ramp(dist,1.08,.71),[14,11,9],.64,.03,-.99)
    d.dab(half*band(y,288,11),[12,10,8],.68,.06,-.4)
    d.dab(half*band(abs(y-288),22,3),[220,156,57],.27,.96,.29)
    cross=x-(431-.086*(y-166))
    trim=face*band(y,350,205,16)
    d.dab(trim*band(cross,0,15)*.78,[194,132,47],.34,.94,.1)
    d.dab(trim*band(abs(cross),16,2.7),[244,190,78],.27,.92,.4)
    d.dab(half*band(y,109+.00055*(x-400)**2,16)*band(abs((x-9)%38-19)+abs(y-112)*1.33,16,2.7),[91,49,19],.4,.67,-.25)
    for u,v in [(276,119),(315,115),(354,111),(393,110),(425,215),(398,491)]:d.nail(u,v,7.3,face)
    d.commit()


def shield(d,*,portrait=False):
    x,y,z=d.u,d.v,d.z
    front=ramp(z,.049,.064)
    # Replace the soft source emblem with individually drawn oak lobes,
    # tapered branches, roots, chased veining, and an inset gilt keyline.
    dist,veins=map(d.paint,tree())
    field=front*ramp(np.hypot((x-433)/201,(y-385)/295),1.03,.95)
    check=np.sin((x-429)*np.pi/117)*np.sin((y-411-.037*(x-430))*np.pi/127)
    ground=channels(np.array([12,19,23],'f'),np.array([6,68,41],'f'),ramp(check,-.028,.028))
    ground*=1+.061*np.sin(x*.97+y*.39)[:,None]*np.cos(y*.93)[:,None]
    if portrait:
        d.h*=1-field
    d.dab(field,ground,.44,.16,0)
    d.dab(front*ramp(dist,-7,-4),[26,13,7],.47,.43,-.38)
    d.dab(front*ramp(dist,-4,-1),[201,145,56],.27,.91,.57)
    d.dab(front*ramp(dist,-.5,1.4),[230,215,180],.38,.23,.75*ramp(dist,-2,6))
    d.dab(front*ramp(dist,0,3)*veins,[138,90,31],.3,.74,-.47)
    if portrait:
        # Match the enamel bevel and cut veins to the new contours rather
        # than layering the old, differently shaped HP tree underneath.
        d.h+=front*(.82*ramp(dist,-2,3)+.32*ramp(dist,0,15)
                    -.26*band(dist,-4,1.5,1)-.29*veins*ramp(dist,0,3))
    # Heraldic rope border inset from the shield's gathered corners.
    paths=[[(428,84),(296,117),(176,157),(190,307),(228,482),(301,626),(382,721),(447,798)],
           [(428,84),(531,115),(644,174),(640,292),(625,411),(589,553),(529,679),(447,798)]]
    for pts in paths:
        best=np.full_like(x,1e3);along=np.zeros_like(x);length=0
        for (a,b),(c,e) in zip(pts,pts[1:]):
            l=np.hypot(c-a,e-b);k=np.clip(((x-a)*(c-a)+(y-b)*(e-b))/l**2,0,1)
            dst=np.hypot(x-a-(c-a)*k,y-b-(e-b)*k)
            along=np.where(dst<best,length+k*l,along);best=np.minimum(best,dst);length+=l
        phase=(along+best*.88)%28
        d.dab(front*ramp(best,12,8),[109,62,22],.37,.9,-.22)
        d.dab(front*band(phase,13,5,2)*ramp(best,10,7),[247,192,84],.23,.98,.39)
        d.dab(front*band(best,11,1.65),[233,174,67],.26,.96,.29)
    d.jewel(430,93,31,front);d.jewel(445,759,30,front)
    d.commit()


def surface(p,base,orm,*,portrait=False,coverage=None):
    # Keep pigment separate from shadow and scene lighting. Metal is a
    # material ID, not just a threshold on the painted luminance.
    x,y,z=p.T
    R,G,B=base.T;_,r,m=orm.T
    gold=ramp(R-B,.12,.38)*ramp(G-R*.57,.003,.104)*ramp(R,.33,.53)
    green=ramp(G-R,.01,.15)*ramp(G-B,.006,.14)
    gem=green*ramp(G,.34,.57)
    copper=ramp(R-G,.06,.19)*ramp(.62*R-G,-.014,.055)*ramp(y,.25,.28)
    crest=ramp(y,.664,.712)*ramp(x,-.024,.012)
    # The source shader labels blond hair and the muzzle as metallic.
    # Limit each finish to the right part, rather than trusting that mask.
    hair_zone=np.maximum.reduce([
        band(x,-.084,.058,.012)*band(y,.608,.064,.013),
        band(x,.161,.095,.018)*band(y,.36,.08,.025),
        ramp(x,-.124,-.166)*band(y,.404,.06,.021),
        band(y,.288,.021,.011)])
    mane=ramp(B,.15,.28)*ramp(R,.50,.72)*ramp(R-G,.06,.17)*hair_zone*(1-crest)
    muzzle=band(x,-.195,.028,.01)*band(y,.557,.014,.004)*ramp(G,.45,.27)
    copper=np.maximum(copper,muzzle)
    oak=ramp(B,.37,.54)*ramp(z,.038,.066)*ramp(y,.425,.463)*ramp(y,.637,.595)*band(x,.057,.085,.012)
    plate_id=ramp(m,.23,.64)*(1-copper*.86)*(1-mane)*(1-crest)*(1-oak)*(1-green)
    steel=plate_id*(1-gold)
    yellow=np.maximum(plate_id*gold,gold*(1-mane)*(1-crest)*(1-oak)*(1-gem))
    armor=band(x,.020,.020,.008)*band(y,.646,.023,.006)*band(z,.008,.024,.006)*ramp(R,.12,.26)
    yellow=np.maximum(yellow,armor*ramp(R-B,.18,.35)*ramp(G-B,.08,.20))
    steel=np.maximum(steel,armor*(1-yellow))
    steel=np.maximum(steel,ramp(B,.15,.27)*ramp(R-B,.23,.12)*ramp(R,.15,.33)*(1-crest)*(1-green)*(1-oak)*(1-copper))
    steel*=(1-mane)*(1-muzzle)
    yellow*=(1-mane)*(1-muzzle)
    metal=np.maximum(steel,yellow)*.94+.1*gem
    coat=copper*(1-metal)*(1-crest)*(1-mane)
    cloth=ramp(y,.27,.33)*(1-crest)*(1-mane)*(1-oak)*(1-coat)*(1-gem)*(1-metal)
    color=base.copy()
    def stain(mask,rgb,strength):
        color[:]=channels(color,np.array(rgb,'f')/255,strength*mask)
    stain(steel,[105,120,136],.76);stain(yellow,[210,143,43],.58)
    stain(coat,[95,35,14],.46);stain(mane,[206,139,62],.54)
    stain(muzzle,[68,38,29],.56)
    stain(gem,[6,176,105],.52);stain(oak,[244,226,192],.41)
    stain(cloth*(1-green),[19,26,32],.45);stain(green*(1-gem),[8,98,55],.52)
    rough=np.clip(.62+.25*(r-.28)-.32*metal-.31*gem+.12*cloth-.12*coat-.1*mane,.17,.89)
    rough=blend(rough,.51,coat);rough=blend(rough,.46,mane)
    height=.06*yellow+.06*gem+.13*oak
    # Material grain anchored in object space, so seams don't rotate it.
    def engrave(mask,name,u,v,dye,gloss,depth):
        # The loupe has its own fibre, chasing and weave. Don't emboss the
        # illumination in the old reference photos over those materials.
        if portrait:
            if name in ('horse_coat','mane','steel','gold_filigree','feather_plume'):return
            dye*=.5 if name=='emerald_cloth' else .33
            gloss*=.4;depth*=.25
        active=mask>.005
        relief=plate(name,(u[active],v[active]))*mask[active]
        color[active]*=1+dye*relief[:,None]
        rough[active]-=gloss*relief
        height[active]+=depth*relief
    a=x+.29*z; b=y-.31*z
    engrave(yellow,'gold_hammered',a*11,b*11,.056,.050,.065)
    engrave(yellow,'gold_filigree',a*4.2,b*4.2,.13,.058,.157)
    engrave(steel,'steel',a*6,b*6,.11,.063,.072)
    engrave(coat,'horse_coat',a*3.6,b*4.1,.24,.10,.18)
    engrave(mane,'mane',(-a+b*.19)*4.1,(b-.14*a)*3.2,.31,.088,.24)
    engrave(cloth,'emerald_cloth',a*9.6,b*9.6,.17,.05,.11)
    engrave(crest,'feather_plume',a*5.1,b*4.3,.145,.025,.076)
    engrave(oak,'white_oak',a*5,b*2.3,.068,.033,.072)
    engrave(gem,'emerald_gem',a*6,b*6,.24,.038,.18)
    # Combed strands over the mane and fine, shorter strokes on the flank.
    # Stochastic, finite fibres instead of periodic stripes. Vary length and
    # direction through the locks, keeping the short fur finer and less glossy.
    seed=np.random.default_rng(482)
    grain=seed.standard_normal((1024,1024),dtype='f')
    def comb(mask,along,across):
        active=mask>.01
        ab=np.column_stack((along[active],across[active])).astype('f')
        padded=np.pad(ab,((0,(-len(ab))%512),(0,0))).reshape(-1,512,2)
        value=cv2.remap(grain,padded,None,cv2.INTER_CUBIC,borderMode=cv2.BORDER_WRAP)
        out=np.zeros_like(a)
        out[active]=np.clip(value.ravel()[:len(ab)],-2,2)*mask[active]
        return out
    wave=np.sin(86*b+2*np.sin(28*a))+np.sin(61*a+11*b)*2
    fibre=comb(mane,(a-b)*74,(a*.84+b)*1500+wave*7)
    hair=comb(coat,(a-b*.32)*317,(a*.37+b)*2400+wave*3)
    quill=comb(crest,(a+b)*94,(b-a*.22)*1090+np.sin(26*a)*23)
    if portrait:
        fibre*=.44;hair*=.12;quill*=.55
    height+=.12*fibre+.084*hair+.13*quill
    color*=1+(.145*fibre+.082*hair+.132*quill)[:,None]
    rough-=.042*fibre+.044*hair+.035*quill
    values=p,color,rough,metal,height
    horse(Detail(*values,[-.16,.594],.18,coverage=coverage))
    brow(Detail(*values,[-.16,.594,.049],.143,1.28,800))
    breast(Detail(*values,[-.088,.580,.012],.227,.15,800))
    visor(Detail(*values,[.02,.641,.008],.071,.76,800))
    helm(Detail(*values,[.02,.641],.104,coverage=coverage))
    shield(Detail(*values,[.066,.54],.17,coverage=coverage),portrait=portrait)
    return color,rough,metal,height


def finish(work=WORK,maps=MAPS,*,passes=WORK,shade=surface,relief=None):
    pix=np.load(work/'pixel.npz');x=pix['x'];y=pix['y'];p=pix['pos']
    def read(key):return np.load(passes/(key+'.npy'),mmap_mode='r')[y,x].astype('f')
    base,orm,nrm=map(read,['Pigment','ORM','Normal'])
    # Repair missed rays and backfacing hits only, not the rest of the bake.
    # Prefer samples from the same chart (normal tangent basis).
    bad=(orm.max(1)==0)|(nrm[:,2]<.5)
    print('Repair:',bad.sum(),'of',len(x),flush=True)
    valid=np.full((SIDE,SIDE),-1,'i');valid[y[~bad],x[~bad]]=np.where(~bad)[0]
    chart=np.load(work/'target.npz')['chart'][pix['ids']]
    xx,yy=np.meshgrid(np.arange(-9,10),np.arange(-9,10))
    order=np.argsort((xx**2+yy**2).ravel())
    index=valid[np.clip(y[bad,None]+yy.ravel()[order],0,SIDE-1),np.clip(x[bad,None]+xx.ravel()[order],0,SIDE-1)]
    same=(index>=0)&(chart[index]==chart[bad,None])
    from scipy.spatial import cKDTree
    nearest=index[np.arange(bad.sum()),np.where(same.any(1),same.argmax(1),(index>=0).argmax(1))]
    fallback=~same.any(1)
    if fallback.any():
        print('Object-space color repair, neutral tangent:',fallback.sum())
        ok=np.where(~bad)[0]
        nearest[fallback]=ok[cKDTree(p[ok]).query(p[bad][fallback])[1]]
    for a in base,orm,nrm:a[bad]=a[nearest]
    nrm[np.where(bad)[0][~same.any(1)]]=[.5,.5,1]
    assert not ((orm.max(1)==0)|(nrm[:,2]<.5)).any()
    report=json.loads((work/'coverage.json').read_text())
    report.update(repaired=int(bad.sum()),neutral_tangent=int(fallback.sum()),remaining_invalid=0)
    (work/'coverage.json').write_text(json.dumps(report,indent=2)+'\n')
    # Closest-surface extension across all empty texels, including mip gutters.
    valid[y,x]=np.arange(len(x))
    iy,ix=distance_transform_edt(valid<0,return_distances=False,return_indices=True)
    lut=valid[iy,ix];assert lut.min()>=0
    def write(name,value,bits=8):
        q=np.uint8 if bits==8 else np.uint16
        full=(np.clip(value,0,1)*np.iinfo(q).max+.5).astype(q)[lut]
        if full.ndim==3:full=full[:,:,::-1]
        assert cv2.imwrite(str(maps/f'{name}.png'),full,[cv2.IMWRITE_PNG_COMPRESSION,3])
    color,rough,metal,height=shade(p,base,orm)
    ao=cv2.bilateralFilter(orm[:,0][lut],7,.11,2.8)[y,x]
    if relief is not None:
        n,ao,encoded=relief(work,pix['ids'],p,x,y,chart,valid,height,nrm,ao)
    else:
        # Original static release: RNM over the Cycles geometric normal.
        h=height[lut]
        dx=cv2.Sobel(h,cv2.CV_32F,1,0,scale=-1/8)[y,x]
        dy=cv2.Sobel(h,cv2.CV_32F,0,1,scale=1/8)[y,x]
        t=nrm*2-1;t[:,2]+=1
        u=np.column_stack((-dx,-dy,np.ones_like(dy)))
        n=t*((t*u).sum(1)/t[:,2])[:,None]-u
        n[:,2]=np.maximum(n[:,2],.06)
        n/=np.linalg.norm(n,axis=1,keepdims=True)
        encoded=.5+.34*height
    assert np.isfinite(n).all()
    rough=np.clip(rough,.095,.92);metal=np.clip(metal,0,.995)
    write('WhiteOak_BaseColor',color)
    write('WhiteOak_Normal',n*.5+.5,16)
    write('WhiteOak_ORM',np.column_stack((ao,rough,metal)))
    write('WhiteOak_AO',ao);write('WhiteOak_Roughness',rough);write('WhiteOak_Metallic',metal)
    write('WhiteOak_HeightDetail',encoded,16)
    print('Wrote 4K maps in',maps)


if __name__=='__main__':
    basis()
    finish()
