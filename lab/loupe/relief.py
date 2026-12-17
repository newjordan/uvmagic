"""Resolve the Cycles projection and new relief in the same physical frame.

A texture pixel is not a unit of height. Neighbour distances come from the
actual triangle and chart sample positions, in the common metre-scale mesh.
"""
import numpy as np
import cv2
from paint import ramp,raster
from heraldry import tree

METRES_PER_UNIT=.00125
BLOCK=200000


def dot(a,b):return np.einsum('ij,ij->i',a,b)


def unit(a):return a/np.sqrt(np.maximum(dot(a,a),1e-14))[:,None]


def frames(work,ids,x,y):
    # Reconstruct exactly the split-vertex, interpolated TBN used by the
    # viewer. Signs already include Blender's V-up / glTF V-down conversion.
    data=np.memmap(work.parent/'geometry.bin','f',mode='r')
    uv=np.fromfile(work/'uv.bin','f').reshape(-1,2);n=len(uv)
    tri=data[10*n:].view('uint32').reshape(-1,3)
    normal=data[3*n:6*n].reshape(-1,3);tan=data[6*n:10*n].reshape(-1,4)
    bitan=np.cross(normal,tan[:,:3])*tan[:,3:]
    origin,b,c=(uv[tri]*4096).transpose(1,0,2)
    b-=origin;c-=origin;det=np.cross(b,c)
    assert (det>0).all()
    for start in range(0,len(ids),BLOCK):
        k=slice(start,start+BLOCK);f=ids[k];v=tri[f]
        d=np.column_stack((x[k],y[k])).astype('f')+.5-origin[f]
        u=np.cross(d,c[f])/det[f];w=np.cross(b[f],d)/det[f]
        bc=np.column_stack((1-u-w,u,w))
        def sample(a):return unit(np.einsum('ij,ijk->ik',bc,a[v]))
        yield k,sample(tan[:,:3]),sample(bitan),sample(normal)


def gradient(k,xy,ids,chart,pos,height,t,b):
    # Least-squares surface gradient. Do NOT differentiate dilation pixels,
    # across a UV cut, or across two sides of a folded projection.
    x,y=xy;xx=x[k];yy=y[k];p=pos[k];h=height[k];island=chart[k]
    aa,ab,bb,ah,bh=[np.zeros(len(p),'f') for _ in range(5)]
    for i,j in ((0,-1),(0,1),(-1,0),(1,0),(-1,1),(1,1),(-1,-1),(1,-1)):
        q=ids[yy+j,xx+i]
        keep=(q>=0)&(chart[q]==island)
        delta=(pos[q]-p)*10
        a=dot(delta,t);b1=dot(delta,b);dh=(height[q]-h)*METRES_PER_UNIT
        # Weight by distance, not by the chart's orientation/stretch.
        weight=keep/(np.maximum(dot(delta,delta),1e-12)*(i*i+j*j))
        aa+=weight*a*a;ab+=weight*a*b1;bb+=weight*b1*b1
        ah+=weight*a*dh;bh+=weight*b1*dh
    aa+=.025;bb+=.025
    det=aa*bb-ab*ab
    gx=(bb*ah-ab*bh)/det;gy=(aa*bh-ab*ah)/det
    return gx[:,None]*t+gy[:,None]*b


def soften(u,v,normal,weight,sigma):
    # Filter actual object normals, never the discontinuous tangent RGB.
    # Normalize coverage so empty space doesn't pull toward the silhouette.
    x=np.clip(np.rint(u).astype('i'),0,899);y=np.clip(np.rint(v).astype('i'),0,899)
    pixels=y*900+x
    def blur(values):
        grid=np.bincount(pixels,values,minlength=900**2).reshape(900,900).astype('f')
        return cv2.GaussianBlur(grid,(0,0),sigma)[y,x]
    return unit(np.column_stack([blur(axis*weight) for axis in normal.T]))


def visibility(work):
    # Z-test the front-on templates against the actual unwrapped LOW. A
    # depth threshold alone had painted straight through the thin shield.
    target=np.load(work/'target.npz');pix=np.load(work/'pixel.npz')
    tri=target['pos'][target['faces']];p=pix['pos']
    side=3072;origin=np.array([-.255,.335],'f');scale=side/.45
    xy=(tri[:,:,:2]-origin)*scale
    face,bary,_=raster(side,xy,tri[:,:,2]);ok=face>=0
    depth=np.full((side,side),-1,'f')
    depth[ok]=dot(bary[ok],tri[face[ok],:,2])
    x,y=np.floor((p[:,:2]-origin)*scale).astype('i').T
    outside=(x<0)|(x>=side)|(y<0)|(y>=side)
    gap=depth[y.clip(0,side-1),x.clip(0,side-1)]-p[:,2]
    weight=ramp(gap,.0023,.00035)
    weight[outside]=1
    return weight


def refinish(pos,projected,ao,coverage):
    # Local paint planes match the templates in paint.py / finish.py. The
    # old sculpt's studs, oak and eyelids do not match the repaint. Retain
    # large forms; replace *both* the underlying relief and its occlusion.
    X,Y,Z=pos.T
    def panel(cx,cy,width,min_z):
        k=np.where((abs(X-cx)<width*.5)&(abs(Y-cy)<width*.5)&(Z>min_z))[0]
        return k,450+(X[k]-cx)*(900/width),450-(Y[k]-cy)*(900/width),Z[k]
    def replace(k,mask,n,visibility):
        mask=mask*coverage[k]
        f=mask[:,None]
        projected[k]=unit(projected[k]*(1-f)+unit(n)*f)
        ao[k]+=mask*(visibility-ao[k])
    def slope(a,b):return np.column_stack((a,b,np.ones_like(a)))

    k,u,v,z=panel(.066,.54,.17,.043)
    # A curved enamel ground, bounded inside the actual metal frame. The
    # original relief was a different tree with different leaves and roots.
    left=np.interp(v,[100,165,307,482,626,721,798],[428,176,190,228,301,382,447])
    right=np.interp(v,[100,174,292,411,553,679,798],[428,644,640,625,589,529,447])
    edge=np.minimum(u-left,right-u).astype('f')
    field=ramp(edge,11,37)*ramp(z,.046,.057)*ramp(v,104,153)*ramp(v,747,682)
    dist,_=tree()
    contour=dist[np.clip(np.rint(v).astype(int),0,899),np.clip(np.rint(u).astype(int),0,899)]
    cavity=ramp(contour,-12,-5)*ramp(contour,0,-4)
    replace(k,field,slope((u-302)*.00198,-.00038*(v-166)),.978-.24*cavity)

    k,u,v,z=panel(-.16,.594,.18,.049)
    face=ramp(z,.052,.065)
    # Preserve the contour of the straps but not the sculpted rivets
    # underneath the new wirework. Fit the broader cheek around the eye.
    straps=np.zeros_like(u)
    for x,y,a,b,r in [(515,312,375,548,15),(245,475,370,534,14),(530,324,569,451,11)]:
        dx=a-x;dy=b-y;l=np.hypot(dx,dy)
        along=((u-x)*dx+(v-y)*dy)/l;across=((v-y)*dx-(u-x)*dy)/l
        straps=np.maximum(straps,ramp(abs(across),r+3,r-4)*ramp(along,0,11)*ramp(l-along,0,11))
    coat=ramp(u,196,247)*ramp(u,721,534)*ramp(v,276,331)*ramp(v,590,497)
    smooth=soften(u,v,projected[k],face*ramp(projected[k,2],.12,.64),10)
    replace(k,face*np.maximum(straps*.92,coat*.33),smooth,.948)
    a=(u-383)/33;b=(v-354+.18*(u-383)+.002*(u-383)**2)/15.5
    lid=a*a+abs(a)*.165+b*b
    bulb=ramp(z,.060,.068)*ramp(lid,1.35,.88)
    replace(k,bulb,slope(-.25+.53*a-.09*b,-.063-.58*b),.958)

    k,u,v,z=panel(.02,.641,.104,.002)
    face=ramp(z,.008,.019)*ramp(u,344,362)*ramp(u,612,586)
    upper=ramp(v,239,260)*ramp(v,333,319)
    lower=ramp(v,390,408)*ramp(v+.13*(u-432),545,527)
    # Refinish the two chased plates on the cylinder, preserving the raised
    # rim and silhouette. Smooth out the old dents behind the new vents.
    nx=(u-432)*.0048
    replace(k,face*(upper+lower)*.89,slope(nx,.08-.00055*(v-350)),.971)
    slot=ramp(abs(v-358+.024*(u-424)),19,13)*ramp(u,350,361)*ramp(u,498,488)*ramp(z,.003,.01)
    replace(k,slot,slope(nx,np.zeros_like(nx)),.29)


def resolve(work,ids,pos,x,y,chart,valid,height,raw,ao,*,coverage):
    # Decode HP into a common space before removing stale sculpt detail.
    projected=np.empty_like(raw)
    for k,T,B,N in frames(work,ids,x,y):
        a,b,c=(raw[k]*2-1).T
        projected[k]=unit(T*a[:,None]+B*b[:,None]+N*c[:,None])
    refinish(pos,projected,ao,coverage)
    # The encoded height is exactly the layer used below, not another bump
    # pass. 0.5 = neutral, full range = +/- 4 paint units (+/- 5 mm).
    encoded=.5+.125*height
    assert encoded.min()>0 and encoded.max()<1
    result=np.empty_like(raw)
    for k,T,B,N in frames(work,ids,x,y):
        # The interpolated frame need not be orthogonal. Work in an
        # orthonormal tangent plane, then solve back to the renderer's TBN.
        tx=unit(T-N*dot(T,N)[:,None]);ty=np.cross(N,tx)
        g=gradient(k,(x,y),valid,chart,pos,height,tx,ty)
        # Soft bevel for undersampled edges and subpixel ornamentation.
        g/=np.sqrt(1+dot(g,g)/.52)[:,None]
        hp=projected[k]
        hp=unit(hp+N*np.maximum(.10-dot(hp,N),0)[:,None])
        # Parallel-transport the painted slope onto the projected HP normal.
        g-=(hp+N)*(dot(g,hp)/(1+dot(hp,N)))[:,None]
        target=hp-g
        col0=np.cross(B,N);col1=np.cross(N,T);col2=np.cross(T,B)
        sign=np.sign(dot(col2,N))
        vec=np.column_stack((dot(target,col0),dot(target,col1),dot(target,col2)))*sign[:,None]
        vec[:,2]=np.maximum(vec[:,2],.06)
        result[k]=unit(vec)
    return result,ao,encoded
