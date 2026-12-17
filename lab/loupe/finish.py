"""White Oak: reserve fine engraving and combing for the physical material.

Coordinates are on the object, not baked in screen space. All three UVs
sample these same functions at their own texel centers.
"""
import sys
from functools import partial
import numpy as np
import cv2
from PIL import Image
from atlas import OUT, NAMES, WORK
import paint
from paint import ramp, band, channels, Detail
from relief import resolve,visibility

GOLD=[225,161,68]
BRIGHT=[253,214,133]
PATINA=[69,40,20]



def speckle(a,b,seed=42):
    # Disjoint frequencies for forging pits, scrapes and burnishing.
    grid=np.random.default_rng(seed).standard_normal((1024,1024),dtype='f')
    xy=np.column_stack((a,b)).astype('f')
    rows=np.pad(xy,((0,(-len(a))%512),(0,0))).reshape(-1,512,2)
    return cv2.remap(grid,rows,None,cv2.INTER_CUBIC,borderMode=cv2.BORDER_WRAP).ravel()[:len(a)]


def pulse(v,r,aa=.27):return band(v,0,r,aa)


def repeat(v,n):return (v+n/2)%n-n/2


def harness(d):
    x,y,z=d.u,d.v,d.z
    # Braided green leather with sunk brass wire, opposing stitches and
    # punched rosettes. A narrow bevel, not a painted lighting direction.
    visible=ramp(z,.058,.067)
    for x0,y0,x1,y1,r in [(515,312,375,548,15),(245,475,370,534,14),(530,324,569,451,11)]:
        length=np.hypot(x1-x0,y1-y0)
        along=((x-x0)*(x1-x0)+(y-y0)*(y1-y0))/length
        across=((y-y0)*(x1-x0)-(x-x0)*(y1-y0))/length
        mask=visible*ramp(along,1,12)*ramp(length-along,0,11)
        edge=abs(across)
        inside=mask*ramp(edge,r+.5,r-1)
        d.h*=1-inside
        d.dab(inside,[62,29,15],.52,.04,-.17)
        d.dab(inside*ramp(edge,r-2,r-3),[8,61,49],.46,.04,.39)
        d.dab(inside*pulse(edge-r+2.5,1.05),GOLD,.34,.91,.31)
        stitch=np.hypot((edge-r+5)/.57,repeat(along+np.sign(across)*1.4,5)/1.59)
        d.dab(inside*ramp(stitch,1.8,1.05),[14,8,6],.68,.03,-.27)
        d.dab(inside*ramp(stitch,1.14,.52),[215,182,119],.57,.11,.4)
        cell=repeat(along-6,18)
        groove=abs(cell)*.67+edge
        d.dab(inside*pulse(groove-5.7,.99)*pulse(across,r-6),PATINA,.39,.63,-.32)
        d.dab(inside*pulse(groove-5.7,.63)*pulse(across,r-6),BRIGHT,.27,.96,.53)
        boss=np.hypot(cell,across)
        d.dab(inside*ramp(boss,3.0,2.2),[10,22,13],.37,.36,-.14)
        d.dab(inside*ramp(boss,2.1,1.6),GOLD,.26,.9,.48*ramp(boss,2.2,0))
    for a,b,r in [(524,295,33),(369,583,33)]:
        u=x-a;v=y-b;rho=np.hypot(u,v);phase=np.arctan2(v,u)
        f=visible*pulse(rho-r,5.3)
        d.dab(f,pick_gold(phase),.31,.96,.09)
        d.dab(f*pulse(abs(rho-r)-4,.51),PATINA,.46,.81,-.29)
        d.dab(f*pulse(abs(rho-r)-3,.52),BRIGHT,.25,.96,.23)
        beads=np.hypot(repeat(phase*40/(np.pi*2),1)*5.2,rho-r)
        d.dab(f*ramp(beads,1.93,1.41),PATINA,.39,.72,-.19)
        d.dab(f*ramp(beads,1.53,.87),BRIGHT,.25,.97,.39*ramp(beads,1.68,0))
    d.commit()


def pick_gold(phase):
    return channels(np.array([168,97,30],'f'),np.array(GOLD,'f'),.5+.5*np.cos(phase*32))


def eye(d):
    x=d.u-383;y=d.v-354+.18*x+.002*x*x
    front=ramp(d.z,.060,.068)
    # A lacquered, domed eye with a soft limbus and real radial striations.
    lid=(x/33)**2+abs(x/36)*.18+(y/15.5)**2
    bulb=front*ramp(lid,1.27,.98)
    d.h*=1-bulb
    d.dab(front*band(lid,1.25,.28,.13),[52,24,14],.46,.01,.31)
    d.dab(front*band(lid,1.41,.055,.06),[112,57,31],.34,.02,-.18)
    # The cornea's smooth curvature is reconstructed in object space.
    d.dab(bulb,[13,8,7],.17,0,-.21+.31*ramp(lid,1.05,-.3))
    a=x+2.2;b=y-.6
    t=np.arctan2(b,a);r=np.hypot(a,b)
    spines=speckle(np.cos(t)*28+r*.21,np.sin(t)*28+r*.09)
    iris=bulb*ramp(r,15.9,13.4)*ramp(lid,1.06,.76)
    luminous=np.clip(.59+.17*np.sin(45*t+np.cos(3*r))+.33*spines+.25*np.sin(t),0,1)
    pigment=channels(np.array([62,27,11],'f'),np.array([200,111,31],'f'),luminous)
    d.dab(iris,pigment,.135,0,.014*spines)
    d.dab(iris*pulse(r-13.5,.9,.56),[66,28,12],.14,0,0)
    pupil=(np.abs(a)/10.9)**2.5+(np.abs(b)/4.56)**2.5
    d.dab(iris*ramp(pupil,2.14,1.3),[161,81,20],.16,0,.025)
    d.dab(iris*ramp(pupil,1.15,.79),[6,5,6],.127,0,.04)
    d.dab(bulb*band(lid,.89,.037,.05)*ramp(y,4,11),[132,87,50],.13,0,.076)
    # Lacquer highlights are supplied by the environment, not a white dot.
    crease=y+16.3-.008*x*x
    lash=x+.28*y+.023*crease**2+.58*np.sin(.33*x)
    length=4.25+2*np.sin(lash*1.24)
    d.dab(front*pulse(x,28,2)*pulse(crease+2,length*.52,.9)*pulse(repeat(lash,2.7),.34,.22),[30,13,7],.44,0,.09)
    d.commit()


def helm(d):
    # Engraved blued steel, warm chased-lathe borders and recessed vents.
    x,y,z=d.u,d.v,d.z
    valid=ramp(z,.008,.019)*ramp(x,346,361)*ramp(x,614,594)
    arc=y-(218+.00052*(x-393)**2)
    hem=y-545+.13*(x-432)
    upper=valid*ramp(arc,20,26)*ramp(y,331,322)
    lower=valid*ramp(y,389,403)*ramp(hem,-2,-11)
    plate=upper+lower
    d.h*=1-plate
    d.dab(plate*.96,[73,94,113],.36,.9,.05)
    # Interlaced waves and inset quatrefoils on the brow plate.
    a=repeat(x-384,54);b=y-286-.00042*(x-385)**2
    theta=np.arctan2(b,a)
    compass=np.hypot(a,b)-12.5-4.4*np.cos(4*theta)
    weave=abs(b)-20+6*np.cos((x-384)*np.pi/27)
    for v in [compass,weave]:
        d.dab(upper*pulse(v,1.8,.6),[19,26,30],.46,.66,-.33)
        d.dab(upper*pulse(v,.81,.5),GOLD,.265,.95,.44)
    d.dab(upper*pulse(abs(b)-30,.83,.44),BRIGHT,.31,.96,.19)
    d.dab(upper*pulse(abs(a)+abs(b)-5.1,1.1,.56),GOLD,.3,.91,.23)
    d.dab(upper*pulse(np.hypot(a,b),2.63,.74),[5,99,76],.18,.33,.21)
    row=np.clip(np.round((y-430+.075*(x-392))/32),0,2)
    col=np.clip(np.round((x-392-row%2*9)/31),0,5)
    u=392+31*col+(row%2)*9
    v=430+32*row-.075*(u-392)
    dist=np.hypot((x-u)*1.18,y-v)
    d.dab(lower*ramp(dist,14.,12.92),[34,38,38],.45,.78,-.17)
    d.dab(lower*pulse(dist-11.8,1.25,.57),GOLD,.28,.93,.59)
    d.dab(lower*ramp(dist,10.9,9.2),[7,9,11],.63,.08,-1.09)
    d.dab(lower*pulse(dist-8.61,.68,.55)*ramp(y-v,1,7),[82,65,39],.34,.79,.19)
    # Blacken the inner lip as well as the floor of the eye slot. The
    # projection includes a little exposed sliver of brass near x=410.
    slot=y-358+.024*(x-424)
    lip=ramp(z,.002,.009)*ramp(x,350,357)*ramp(x,498,489)
    # Keep the blackened metal continuous across both recesses. A bare
    # dielectric patch here catches a bright specular reflection at grazing.
    far=ramp(z,.002,.009)*ramp(x,320,312)*ramp(x,278,285)
    recess=lip*pulse(slot,17.3,2.35)+far*pulse(y-365-.065*(x-303),12.8,2.4)
    d.dab(recess,[12,16,21],.77,.82,-.12)
    # Fine blackened wire lining inside the slots, below the polished lip.
    for side in (-1,1):
        wire=pulse(repeat(x*.86+side*y,7.4),.64,.46)
        d.dab(recess*wire,[45,48,52],.62,.79,.115)
    rail=lip*pulse(abs(slot)-25,3.8,.93)
    d.dab(rail,[133,75,23],.35,.91,-.09)
    d.dab(rail*pulse(abs(abs(slot)-25)-2.7,.52,.47),BRIGHT,.26,.94,.22)
    studs=np.hypot(repeat(x-421,7.5),abs(slot)-25)
    d.dab(rail*ramp(studs,1.94,1.27),BRIGHT,.26,.94,.29*ramp(studs,2,0))
    # A running gold leaf down the nasal bar interrupted by the rivets.
    stem=x-335+.079*(y-385)
    bar=ramp(z,.009,.021)*ramp(y,252,263)*ramp(y,545,531)*pulse(stem,9,.8)
    for rivet in (329,385,470):bar*=ramp(abs(y-rivet),10,13)
    d.dab(bar*pulse(abs(stem)-8,.74,.43),PATINA,.43,.71,-.18)
    leaf=repeat(y+1.18*abs(stem),13)
    d.dab(bar*pulse(stem,6.6,.8)*pulse(leaf,1.7,.72),PATINA,.46,.59,-.18)
    d.dab(bar*pulse(stem,6,.8)*pulse(leaf,.68,.42),BRIGHT,.28,.92,.28)
    d.dab(bar*pulse(stem,.72,.37),BRIGHT,.27,.96,.21)
    # Twisted wire on the edge and fine engraved graduation marks.
    for f,v in [(valid,hem-6),(valid,arc+1)]:
        border=f*pulse(v,11,1.4)
        d.dab(border*pulse(abs(v)-8,.84,.52),BRIGHT,.29,.96,.22)
        d.dab(border*pulse(v,5)*pulse(repeat(x+.72*v,5.45),.64,.47),PATINA,.37,.72,-.24)
    d.commit()


def treatment(p,base,orm,*,coverage):
    color,rough,metal,h=paint.surface(p,base,orm,portrait=True,coverage=coverage)
    values=(color,rough,metal,h)
    # Restrict expensive retouching to the actual anatomical patches.
    x,y,z=p.T
    def apply(fn,where,center,width):
        if not where.any():return
        subset=[v[where] for v in values]
        fn(Detail(p[where],*subset,center,width,coverage=coverage[where]))
        for dst,src in zip(values,subset):dst[where]=src
    horse=(x<-.128)&(x>-.21)&(y>.548)&(y<.64)&(z>.054)
    apply(harness,horse,[-.16,.594],.18)
    apply(eye,horse&(x>-.184)&(x<-.162)&(y>.606)&(y<.622),[-.16,.594],.18)
    apply(helm,(x>-.002)&(x<.042)&(y>.623)&(y<.675)&(z>.002),[.02,.641],.104)
    # Grain belongs in roughness and relief too. Object-locked marks are
    # identical across UV seams and follow the prop as it turns.
    a=x+.33*z;b=y-.36*z
    steel=ramp(metal,.47,.84)*ramp(rough,.88,.66)
    gold=steel*ramp(color[:,0]-color[:,2],.05,.23)
    forged=speckle(a*2450,b*2450,2)
    pits=ramp(forged,1.16,2.14)
    scratch=speckle(a*360+b*67,(b-.14*a)*13700,7)
    scuff=ramp(scratch,1.25,2.25)*ramp(speckle(a*191,b*143,11),-.7,.7)
    polish=speckle((a+.17*b)*1670,b*7840+2.8*np.sin(115*a),21)
    rough+=steel*(.035*polish+.104*scuff+.088*pits)
    h+=steel*(.016*polish-.067*scuff-.071*pits)
    color*=1+(steel*(.024*polish-.12*pits+.11*scuff))[:,None]
    # Scale-appropriate niello chasing over the metal, sparingly patinated.
    flute=np.sin(361*a+2*np.sin(463*b))+.58*np.sin(625*b)+np.sin(177*b)
    cut=pulse(abs(flute)-1.12,.047,.046)*gold
    h-=.10*cut;rough+=.081*cut;color*=1-.213*cut[:,None]
    # Tapered chestnut hair, fanning out from the brow. Muzzle / iris and
    # metalwork have separate finishes, not the same overlaid noise.
    fur=(ramp(y,.26,.36)*ramp(color[:,0]-color[:,1],.08,.145)*
         ramp(color[:,1],.375,.231)*(1-steel)*ramp(rough,.29,.43))
    # Bend the flow around the eye socket rather than combing a straight
    # line through the cheek. Coarser locks break up the fine filaments.
    wave=.63*np.sin(92*x+31*y)+.42*np.sin(167*y-36*z)
    socket=np.exp(-((x+.173)/.012)**2-((y-.613)/.017)**2)
    flow=b-.25*a+.0027*wave+.0041*socket*np.tanh(134*(y-.613))
    fibre=speckle(821*(a+b*.25),8750*flow,27)
    strand=speckle(413*(a+b*.27),4360*flow+6.1*wave,40)
    strands=(.68*fibre+.36*strand)*fur
    color*=1+strands[:,None]*.149
    h+=.071*strands;rough+=.029*strands+.065*fur
    cloth=ramp(rough,.55,.71)*(1-steel)*ramp(color[:,1]-color[:,0],-.04,.13)
    warp=np.cos(a*42510);weft=np.cos(b*43790)
    thread=cloth*(.75*warp+.57*weft-.23*warp*weft)
    h+=.091*thread;color*=1+.10*thread[:,None];rough-=.045*thread
    return color,rough,metal,h


def build(name):
    folder=OUT/name;src=WORK if name=='body' else folder
    if not (folder/'pixel.npz').exists() or (folder/'pixel.npz').stat().st_mtime<(folder/'target.npz').stat().st_mtime:
        paint.basis(folder,src)
    mask=visibility(folder)
    paint.finish(folder,folder,passes=src,shade=partial(treatment,coverage=mask),
                 relief=partial(resolve,coverage=mask))
    with Image.open(folder/'WhiteOak_BaseColor.png') as source:
        source.resize((384,384),Image.Resampling.LANCZOS).save(folder/'atlas.jpg',quality=90)


if __name__=='__main__':
    for label in sys.argv[1:] or NAMES:
        if label not in NAMES:raise ValueError(label)
        build(label)
