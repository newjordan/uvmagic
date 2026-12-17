"""Model the portrait fittings in the coordinates of the existing sculpt.

All depths are actual millimetres at the scale of the ten metre statue. Each
part has a dense sculpt, a separate retopology, and a projection cage. The
master charts use the same local coordinates as the metal/stone boundaries.
"""
import numpy as np
import cv2
from atlas import OUT,WORK
from paint import raster,ramp,band
from heraldry import tree

DEST=OUT.parent/'chased'
CACHE=DEST/'work'
PLANES={'horse':(-1.6,5.94,2.),'knight':(.2,6.41,1.04/.9),'shield':(.66,5.4,1.7/.9)}
# sRGB, roughness, metalness. Never paint a reflection into the base color.
GOLD=(222,155,57,.295,.94);LIGHT=(246,193,98,.23,.96);BRONZE=(137,76,21,.4,.88)
NIELLO=(35,26,21,.48,.57);STEEL=(62,89,113,.31,.89);BLUE=(31,53,71,.36,.81)
DARK=(13,18,22,.68,.48);EMERALD=(5,116,79,.17,.26);LEATHER=(10,54,44,.45,.025)


def guide(part):
    x,y,s=PLANES[part];data=np.load(WORK/'target.npz');tri=data['pos'][data['faces']]*10
    xy=(tri[:,:,:2]-[x,y])*[1000/s,-1000/s]+450
    face,bc,_=raster(1800,xy*2,tri[:,:,2]);ok=face>=0
    z=np.zeros(face.shape,'f');z[ok]=np.sum(bc[ok]*tri[face[ok],:,2],axis=1)*1000
    return z


def wrap(x,p):return (x+p/2)%p-p/2


def ridge(x,r):return np.maximum(1-(x/r)**2,0)**1.5


def stripe(x,r,aa=.35):return band(x,0,r,min(aa,r))


def depth(image,x,y):
    return cv2.remap(image,(2*x-.5).astype('f'),(2*y-.5).astype('f'),cv2.INTER_LINEAR)


class Piece:
    def __init__(self,name,part,w,h,box,material):
        self.name,self.part=name,part
        self.w,self.h=w,h
        self.v,self.u=np.mgrid[:h+1,:w+1].astype('f');self.u/=w;self.v/=h
        x,y,a,b=box;self.x=x+(a-x)*self.u;self.y=y+(b-y)*self.v
        self.surface=np.empty((*self.x.shape,5),'f');self.surface[:]=material
        self.relief=np.zeros_like(self.x);self.holes=[];self.far=False

    def coat(self,mask,mat,raise_mm=0):
        self.surface+=mask[...,None]*(np.asarray(mat,'f')-self.surface)
        self.relief+=mask*raise_mm

    def geometry(self):
        x,y,s=PLANES[self.part]
        return np.stack((x+(self.x-450)*s*.001,y-(self.y-450)*s*.001,
                        (self.z+self.relief)*.001),axis=-1).astype('f')

    def texture(self):
        # The same contours define the material boundaries and the sculpt.
        m=self.surface.copy();metal=ramp(m[...,4],.5,.8)
        rng=np.random.default_rng(27)
        grain=rng.standard_normal(self.u.shape,dtype='f')
        brushed=cv2.GaussianBlur(grain,(11,3),3,sigmaY=.5)
        m[:,:,3]+=metal*(.051*brushed+.013*grain)
        m[:,:,:3]*=(1+metal*(.034*brushed+.01*grain))[...,None]
        return m


def eye(z):
    p=Piece('Eye • cornea and eyelids','horse',464,256,(338,325,428,383),(51,21,12,.49,0))
    x=p.x-383;y=p.y-354+.18*x+.002*x*x
    lid=np.hypot(x/32,y/15.7)+.08*abs(x/32)
    # Smooth cap fitted to the socket. Roll the edge down into the real lid.
    dome=751+.46*x-.29*y-20.6*(x/32)**2-10.4*(y/16)**2
    bed=depth(cv2.GaussianBlur(z,(0,0),6),p.x,p.y)
    p.z=bed+1.5+(dome-bed-1.5)*ramp(lid,1.36,.86)
    p.z+=5.2*ridge(lid-1.04,.23)-10*ramp(lid,1.20,1.49)
    p.coat(ramp(lid,1.12,.97),(13,8,6,.32,.01))
    p.coat(stripe(lid-1.08,.048,.02),(90,40,19,.46,0),.38)
    p.coat(stripe(lid-1.19,.145,.06),(48,18,9,.58,0))
    p.coat(ramp(lid,.984,.88),(9,7,8,.125,0))
    a=x+2.4;b=y-.65;t=np.arctan2(b,a);r=np.hypot(a,b)
    f=.43+.18*np.sin(t*67+r*.9)+.15*np.sin(t*97-r*.4)+.12*np.sin(t*19)+.09*np.cos(t*49+r*.62)+.27*np.sin(t)
    f+=.15*np.sin(7*t+1.4*np.sin(r*.74))+.1*np.sin(102*t+.45*r)
    iris=ramp(r,15.4,13.4)*ramp(lid,1,.77)
    p.coat(iris,(48,21,8,.103,0))
    p.coat(iris*np.clip(f,0,1)*ramp(r,15,11.6),(209,109,29,.099,0))
    pupil=(abs(a)/10.6)**2.5+(abs(b)/4.75)**2.5
    p.coat(iris*stripe(pupil-1.34,.21,.18),(131,68,23,.10,0))
    p.coat(iris*ramp(pupil,1.16,.87),(5,4,5,.096,0))
    p.coat(ramp(y,4,11)*stripe(lid-.928,.028,.015),(86,45,23,.115,0),.16)
    return p


def strap(z,idx,a,b,r):
    dx=b[0]-a[0];dy=b[1]-a[1];length=np.hypot(dx,dy)
    p=Piece('Tack • '+['cheek','nose','return'][idx],'horse',int(length*3.6),148,(0,0,1,1),BRONZE)
    d=p.u*length;t=(p.v*2-1)*(r+2)
    p.x=a[0]+(dx*d-dy*t)/length;p.y=a[1]+(dy*d+dx*t)/length
    edge=abs(t);end=np.minimum(d,length-d)
    under=depth(z,p.x,p.y)
    # Shape a saddle over the sculpted strap rather than imprinting the old studs.
    center=cv2.GaussianBlur(np.max(under,axis=0)[None,:],(0,0),15)[0]
    mid=np.maximum(center+6,cv2.GaussianBlur(cv2.dilate(under,np.ones((5,5),'u1')),(0,0),6)+3.8)
    p.z=mid+2.3*(1-(t/r)**2)-45*ramp(edge,r-.2,r+2)-35*ramp(end,4,0)
    p.z=np.minimum(p.z,under+63-72*np.maximum(ramp(edge,r-.5,r+2),ramp(end,4,0)))
    p.coat(ramp(edge,r-.35,r-1.85),LEATHER)
    p.coat(stripe(edge-r+1.65,1.03),GOLD,2.25*ridge(edge-r+1.65,1.25))
    for sign in [-1,1]:
        cord=t-sign*(r-4.1);stitch=np.hypot(cord/.49,wrap(d+sign*t*.23,4.8)/1.63)
        p.coat(ramp(stitch,1.7,1.1),(18,9,4,.63,0),-.37)
        p.coat(ramp(stitch,1.17,.56),(221,182,103,.43,.16),1.21)
    offset=wrap(d-6,18);cross=abs(offset)*.66+edge-5.93
    p.coat(stripe(cross,1.2),NIELLO,-.55)
    p.coat(stripe(cross,.58,.24),LIGHT,1.56*ridge(cross,.95))
    stud=np.hypot(offset,t)
    p.coat(ramp(stud,3,2.3),NIELLO,-.42)
    p.coat(ramp(stud,2.06,1.55),LIGHT,2.65*ridge(stud,2.3))
    return p


def rosette(z,idx,x,y,r):
    s=r+6
    p=Piece('Rosette • '+('temple' if idx==0 else 'bit'),'horse',288,288,(x-s,y-s,x+s,y+s),NIELLO)
    a=p.x-x;b=p.y-y;d=np.hypot(a,b);phase=np.arctan2(b,a)
    plane=(762-.15*a-.08*b) if idx==0 else (801-.45*a-.12*b)
    # Seat the underside of the settings, even where the cheek turns away.
    bed=depth(z,p.x,p.y)
    p.z=plane+(bed-8-plane)*ramp(d,r-1,r+5)
    p.coat(ramp(d,r+5,r+2),BRONZE)
    p.coat(ramp(d,r,r-1),GOLD)
    p.coat(stripe(d-r+4,2.6),BRONZE,-1.45)
    for line in (r-1.5,r-7):p.coat(stripe(d-line,.95),LIGHT,1.82*ridge(d-line,1.04))
    beads=np.hypot(wrap(phase*40/(2*np.pi),1)*5.8,d-r+4.2)
    p.coat(ramp(beads,1.88,1.39),LIGHT,3.5*ridge(beads,1.99))
    p.coat(ramp(d,r-8,r-10),NIELLO,-1.1)
    dh=abs(a)+abs(b);gem=r*.586
    p.coat(stripe(dh-gem-2.4,2.47),LIGHT,4.35*ridge(dh-gem-2.4,3.8))
    mask=ramp(dh,gem+.38,gem-.19)
    p.coat(mask,EMERALD,2.0+np.minimum((gem-dh)*1.29,10)+1.5*ridge(dh,gem))
    p.coat(mask*stripe(np.minimum(abs(abs(a)-abs(b)),abs(dh-gem*.62)),.36,.24),(75,192,126,.19,.22),.21)
    return p


def helm_depth(x,y):
    return 310+.071*(y-408)-.00321*(x-411)**2


def return_edge(p,d):
    # Terminate engraving *before* the metal rolls around the side of the
    # helmet. Otherwise the nearly vertical return stretches it into streaks.
    fade=ramp(d,7.5,10.5)
    p.relief*=fade
    p.coat(1-fade,GOLD)
    p.coat(stripe(d-8.5,.96),LIGHT,1.23*ridge(d-8.5,1.32))
    p.coat(stripe(d-6,.46,.22),BRONZE,-.28)
    return p


def visor():
    # All eighteen apertures have inner wall rings and an open boundary.
    p=Piece('Visor • perforated bevor','knight',690,420,(354,390,585,546),STEEL)
    x=p.x;y=p.y;v=y-.087*(x-394);p.y=v
    edge=np.minimum.reduce([x-354,585-x,y-390,546-y]);body=helm_depth(x,v)
    p.z=body-47*ramp(edge,6,0)
    p.coat(ramp(edge,11,8),GOLD,1.3)
    p.coat(stripe(edge-8,1.34),LIGHT,2.4*ridge(edge-8,1.7))
    p.coat(stripe(edge-12,.75),BLUE,-.65)
    for row in range(3):
        for col in range(6):
            u=390+31*col+8*(row%2);w=429+32*row
            rx,ry=8.2,9.85
            p.holes.append(((u-354)*p.w/231,(w-390)*p.h/156,rx*p.w/231,ry*p.h/156))
            d=np.hypot((x-u)/rx,(y-w)/ry)
            p.z-=11*ramp(d,1.16,.99)
            p.coat(stripe(d-1.32,.26,.04),NIELLO,-.77)
            p.coat(stripe(d-1.29,.18,.03),GOLD,3.4*ridge(d-1.29,.226))
            p.coat(stripe(d-1.22,.046,.024),LIGHT,.27)
            p.coat(ramp(d,1.11,1.04),BRONZE)
    liner=Piece('Visor • inset lining','knight',240,152,(363,402,578,520),DARK)
    liner.y-=.087*(liner.x-394)
    liner.z=helm_depth(liner.x,liner.y)-12
    return [p,liner]


def brow():
    p=Piece('Helm • chased brow','knight',752,296,(343,240,606,331),STEEL)
    x=p.x;y=p.y;b=y-285.5;p.y=y+.00055*(x-393)**2
    edge=np.minimum.reduce((y-240,331-y,x-343,606-x))
    p.z=helm_depth(x,p.y)-2.2-48*ramp(edge,5,0)
    p.coat(ramp(edge,10,7),GOLD,1.8)
    p.coat(stripe(edge-8,.95),LIGHT,1.46*ridge(edge-8,1.16))
    p.coat(stripe(edge-11.7,.61),BRONZE,-.6)
    a=wrap(x-384,54);phase=np.arctan2(b,a)
    clover=np.hypot(a,b)-12.5-4.45*np.cos(4*phase)
    weave=abs(b)-20+6*np.cos((x-384)*np.pi/27)
    for d in (clover,weave):
        p.coat(stripe(d,2.46),BLUE,-.84)
        p.coat(stripe(d,1.29),GOLD,3.5*ridge(d,1.84))
    ds=abs(a)+abs(b)
    p.coat(stripe(ds-6,1.38),LIGHT,2.67*ridge(ds-6,1.92))
    p.coat(ramp(ds,5.16,4.53),EMERALD,1.5+np.maximum(0,4.8-ds)*.85)
    p.coat(stripe(abs(b)-30,.65),GOLD,.52)
    return return_edge(p,np.minimum(x-343,606-x))


def slot():
    p=Piece('Visor • framed sight','knight',558,196,(343,325,514,392),GOLD)
    x=p.x;y=p.y;dy=y-358.5;p.y=y-.022*(x-424)
    edge=np.minimum.reduce((x-343,514-x,33.5-abs(dy)))
    r=np.hypot(np.maximum(abs(x-425)-66,0),np.maximum(abs(dy)-12,0))
    p.z=helm_depth(x,p.y)+8-50*ramp(edge,4.6,0)-15*ramp(r,9,4)
    p.coat(ramp(r,8,5),DARK)
    p.coat(stripe(r-7.1,1.7),BRONZE,1.1)
    p.coat(stripe(r-10,1.04),LIGHT,1.81*ridge(r-10,1.44))
    for sign in (-1,1):
        chain=wrap(.86*x+sign*y,7.4)
        p.coat(stripe(chain,.62)*ramp(r,6,4),(47,47,44,.57,.61),1.25*ridge(chain,1.1))
    track=abs(dy)-26.2
    p.coat(stripe(track,3.8),BRONZE,-.85)
    p.coat(stripe(abs(track)-3,.54),LIGHT,1.15)
    d=np.hypot(wrap(x-421,7.5),track)
    p.coat(ramp(d,2.1,1.56),LIGHT,3.4*ridge(d,2.16))
    return return_edge(p,np.minimum(x-343,514-x))


def nasal():
    p=Piece('Helm • fluted nasal','knight',160,844,(-19,232,19,560),GOLD)
    t=p.x;y=p.y;p.x=342-.061*(y-385)+t
    edge=np.minimum(19-abs(t),np.minimum(y-232,560-y))
    p.z=helm_depth(p.x,y)+14-.075*t*t-58*ramp(edge,4.2,0)
    p.coat(stripe(abs(t)-12,1.36),BRONZE,-1.08)
    p.coat(stripe(abs(t)-14.5,.91),LIGHT,1.42)
    line=wrap(y+abs(t)*1.1,13)
    studs=(252,328,385,468,542)
    clear=ramp(np.minimum.reduce([np.hypot(t,y-v) for v in studs]),10,12)
    p.coat(clear*stripe(t,8.2)*stripe(line,2.08),BRONZE,-1.23)
    p.coat(clear*stripe(t,7.58)*stripe(line,.78),LIGHT,1.93*ridge(line,1.24))
    for v in studs:
        d=np.hypot(t,y-v)
        p.coat(ramp(d,12,10),NIELLO,-.7)
        p.coat(ramp(d,9.25,8.3),GOLD,3+7.9*ridge(d,11))
        p.coat(stripe(d-8.7,.79),LIGHT,.88)
    return p


def enamel(z):
    # Gently crowned shield blank, ivory relief follows the heraldic drawing.
    p=Piece('Shield • carved white oak','shield',566,816,(0,120,1,730),(11,19,24,.39,.19))
    y=p.y;top=120+73*abs(2*p.u-1);bottom=730-121*abs(2*p.u-1)
    p.y=y=top+(bottom-top)*p.v
    left=np.interp(y,[120,185,305,480,625,730],[182,200,211,247,321,403])
    right=np.interp(y,[120,185,305,411,551,680,730],[638,626,620,605,569,502,474])
    p.x=x=(left+(right-left)*p.u).astype('f')
    edge=np.minimum.reduce((x-left,right-x,y-top,bottom-y)).astype('f')
    bed=depth(cv2.GaussianBlur(cv2.dilate(z,np.ones((51,51),'u1')),(0,0),42),x,y)
    p.z=np.maximum(843-.0021*(x-288)**2-.195*(y-180),bed+6)-64*ramp(edge,7,0)
    check=np.sin((x-429)*np.pi/117)*np.sin((y-411-.037*(x-430))*np.pi/127)
    p.coat(ramp(check,-.019,.019),(6,62,41,.41,.16))
    p.coat(ramp(edge,11,8),BRONZE)
    p.coat(stripe(edge-8,2.3),GOLD,4.6*ridge(edge-8,2.7))
    dist,veins=(cv2.remap(m,x,y,cv2.INTER_LINEAR) for m in tree())
    p.coat(ramp(dist,-7,-4),NIELLO,-1.35)
    p.coat(ramp(dist,-4,-2),GOLD,6.3*ramp(dist,-5,-1))
    p.coat(ramp(dist,-.6,1.3),(230,214,179,.34,.23),8.7*ramp(dist,-1,5)+3*ramp(dist,1,15))
    p.coat(ramp(dist,.5,3)*veins,BRONZE,-3.6)
    return p


def far_plate(p):
    # Fit the opposite side independently: this shell isn't symmetric. Bake
    # in local coordinates facing +Z, then rotate the entire frame at mount.
    h=p.z-helm_depth(p.x,p.y)
    y=6410-(p.y-450)*PLANES['knight'][2]
    # Terminate below the nasal, not through the facing brow / sight.
    z=279-.048*(y-6500)-1.10*(p.x-343)
    x=-19+.076*(y-6410)+.00212*(z-150)**2+.005*np.maximum(z-210,0)**2
    p.x=450+(z-200)/PLANES['knight'][2];p.z=400-x+h
    for field in ('x','y','z','surface','relief'):
        setattr(p,field,getattr(p,field)[:,::-1].copy())
    p.holes=[(p.w-u,v,a,b) for u,v,a,b in p.holes]
    p.far=True;p.name+=' • far'
    return p


def pieces():
    horse=guide('horse');yield eye(horse)
    for i,(a,b,r) in enumerate([((515,312),(370,574),15),((245,475),(372,560),14),((530,324),(569,451),11)]):
        yield strap(horse,i,a,b,r)
    yield rosette(horse,0,524,295,38);yield rosette(horse,1,369,583,39)
    yield from visor();yield brow();yield slot();yield nasal()
    yield enamel(guide('shield'))
    for p in [*visor(),brow(),slot()]:yield far_plate(p)
