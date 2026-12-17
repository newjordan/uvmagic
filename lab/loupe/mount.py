"""Assemble the caged portrait fittings and the original LOW in three 4K pages.

The base chart translations are *integer pixels*: no resampling the existing
Cycles transfers. Only the fittings need a new bake. Resolve those in their
own padded charts, before downfiltering or extending to the final gutters.
"""
import json
from types import SimpleNamespace
import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from atlas import OUT, NAMES, SIDE, sha, exported, intersections
from chase import DEST, CACHE
from foundry import SIZE, shelf, combined, mounted
from paint import raster
from package import package

# Relative to the master casting. All maps of a piece use the same rectangle.
BASE_SCALE=.28
RANGE_MM=40


def unit(v):
    return v / np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1.e-9)


def charts(cast):
    for key in ['normal','contact']:
        assert sha(CACHE/f'{key}.npy')==cast[key]['sha256']
    meta=cast['parts']
    p,tri,uv=combined(meta,'LOW')
    frame=np.load(CACHE/'frame.npz')
    face,bc,overlap=raster(SIZE,uv[tri]*SIZE)
    good=face>=0
    normal=np.load(CACHE/'normal.npy')*2-1
    contact=np.load(CACHE/'contact.npy')
    misses=int(np.sum(contact[good,2]<.5))
    assert not misses and not overlap
    # Depth in the axial cage, projected onto the local shading normal.
    # This is the residual, not the absolute Z or a new displacement pass.
    info=dict(covered=int(good.sum()),misses=misses,overlaps=overlap,
              inverted=int(np.sum(normal[good,2]<0)))
    ids=tri[face[good]]
    def sample(v):return (bc[good]*v[ids]).sum(axis=1)
    residual=np.zeros_like(face,'f')
    residual[good]=(contact[good,1]-sample(p[:,2]))*1000*sample(frame['normal'][:,2])
    info['peak_mm']=float(abs(residual).max())
    assert info['peak_mm']<RANGE_MM
    cast['coverage']=info
    print('Fittings:',info,flush=True)
    result=[]
    for i,m in enumerate(meta):
        x,y=m['origin'];w,h=m['size'];s=np.s_[y:y+h,x:x+w]
        # Material was authored at sculpt vertices. Sample at texel centers.
        paint=np.load(CACHE/f'{i}-paint.npy').astype('f')
        a=(paint[:-1]+paint[1:])*.5
        a=(a[:,:-1]+a[:,1:])*.5
        n=normal[s].copy();ok=good[s];bad=ok&(n[:,:,2]<0)
        # Opposite-facing hits on very steep engraved bevels: borrow only
        # adjacent valid directions from this fitting. Never cross islands.
        if bad.any():
            iy,ix=distance_transform_edt(~ok|bad,return_distances=False,return_indices=True)
            n[bad]=n[iy[bad],ix[bad]]
        n[:,:,2]=np.maximum(n[:,:,2],.08)
        mat=np.dstack((a[:,:,:3]/255,contact[s][:,:,0],a[:,:,3:5],unit(n),residual[s]))
        if not ok.all():
            # Extend the rims, not black empty pixels, into the vent holes.
            iy,ix=distance_transform_edt(~ok,return_distances=False,return_indices=True)
            mat=mat[iy,ix]
        assert np.isfinite(mat).all()
        result.append(mat)
    return result


def assemble(base,meta):
    pos=[base.pos];tri=[base.faces];count=len(base.pos)
    frame=np.load(CACHE/'frame.npz');normal=frame['normal'];tangent=frame['tangent']
    for i,m in enumerate(meta):
        d=np.load(CACHE/f'{i}-LOW.npz')
        pos.append(mounted(d['pos'],m));tri.append(d['faces']+count)
        start=count-len(base.pos);k=slice(start,start+len(pos[-1]))
        normal[k]=mounted(normal[k],m,True);tangent[k,:3]=mounted(tangent[k,:3],m,True)
        count+=len(pos[-1])
    geom=SimpleNamespace(pos=np.concatenate(pos),faces=np.concatenate(tri).astype('<u4'),
                         normal=np.concatenate([base.normal,normal]),
                         tangent=np.concatenate([base.tangent,tangent]),uv=np.empty((count,2),'f'))
    assert np.allclose(np.linalg.norm(geom.tangent[:,:3],axis=1),1,atol=1.e-5)
    assert np.max(abs((geom.tangent[:,:3]*geom.normal).sum(1)))<1.e-5
    assert (abs(geom.tangent[:,3])==1).all()
    with (DEST/'geometry.bin').open('wb') as stream:
        for data in [geom.pos,geom.normal,geom.tangent,geom.faces]:data.tofile(stream)
    return geom


def pack_page(name,base,meta):
    source=OUT/name
    chart=np.load(source/'target.npz')['chart']
    xy=np.fromfile(source/'uv.bin','f').reshape(-1,2)*SIDE
    ids=np.full(len(xy),-1,'i');ids[base.faces]=chart[:,None]
    assert (ids>=0).all() and (ids[base.faces]==chart[:,None]).all()
    n=int(chart.max())+1
    lo=np.full((n,2),np.inf);hi=-lo
    np.minimum.at(lo,ids,xy);np.maximum.at(hi,ids,xy)
    lo=np.floor(lo).astype('i');size=np.ceil(hi).astype('i')-lo
    assert (size>0).all()
    def gain(m):
        if name=='knight' and m['far']:return .64
        if name=='knight' and m['part']=='shield':return 1
        return 1 if m['part']==name else BASE_SCALE
    scale=[gain(m) for m in meta]
    boxes=np.rint(np.array([m['size'] for m in meta])*np.array(scale)[:,None]).astype('i')
    origins=shelf(np.concatenate([size+6,boxes+16]),SIDE)
    shift=origins[:n]+3-lo
    coords=[xy+shift[ids]];regions=[]
    for i,((x,y),(w,h)) in enumerate(zip(origins[n:]+8,boxes)):
        uv=np.load(CACHE/f'{i}-LOW.npz')['uv']
        coords.append(uv*[w,h]+[x,y]);regions.append((int(x),int(y),int(w),int(h)))
    return (np.concatenate(coords)/SIDE).astype('f'),shift[chart],regions


def shrink(mat,w,h):
    if mat.shape[:2]==(h,w):return mat.copy()
    tex=mat.copy();rgb=tex[:,:,:3]
    rgb[:]=np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
    # Area filtering in linear light; normals in vector space. Convert some
    # lost micro-normal variance to roughness on the smaller charts.
    tex=np.stack([cv2.resize(a,(w,h),interpolation=cv2.INTER_AREA) for a in tex.transpose(2,0,1)],axis=-1)
    rgb=tex[:,:,:3];rgb[:]=np.where(rgb<=.0031308,rgb*12.92,1.055*rgb**(1/2.4)-.055)
    n=tex[:,:,6:9];variance=np.maximum(0,1-np.linalg.norm(n,axis=2))
    tex[:,:,4]=(tex[:,:,4]**4+.08*variance)**.25
    n[:]=unit(n)
    return tex


def emit(name,base,geom,meta,fittings):
    folder=DEST/name;folder.mkdir(exist_ok=True)
    uv,delta,regions=pack_page(name,base,meta)
    assert uv.shape==geom.uv.shape and 0<uv.min()<uv.max()<1
    # The new pieces use +U to the right and +V up (opposite the original
    # charts). Validate both windings; do not flip either normal channel.
    triangles=uv[geom.faces];a,b,c=triangles.transpose(1,0,2)
    areas=np.cross(b-a,c-a)
    assert (areas*geom.tangent[geom.faces[:,0],3]<0).all()
    oriented=triangles.copy();oriented[areas<0]=oriented[areas<0,::-1]
    assert not len(intersections(oriented)[0])
    uv.tofile(folder/'uv.bin')
    face,bc,overlaps=raster(SIDE,triangles*SIDE);del bc
    assert overlaps==0
    y,x=np.nonzero((face>=0)&(face<len(base.faces)))
    dx,dy=delta[face[y,x]].T
    ox=x-dx;oy=y-dy
    assert min(ox.min(),oy.min())>=0 and max(ox.max(),oy.max())<SIDE
    info=dict(covered=int((face>=0).sum()),overlaps_at_pixel_centers=overlaps,intersections=0,
              base=json.loads((OUT/name/'coverage.json').read_text()),fittings=regions)
    (folder/'coverage.json').write_text(json.dumps(info,indent=2))
    print(name,info['covered'],'texels,',overlaps,'overlaps',flush=True)
    iy,ix=distance_transform_edt(face<0,return_distances=False,return_indices=True)
    tiles=[shrink(mat,w,h) for mat,(_,_,w,h) in zip(fittings,regions)]
    def write(key,im):
        assert cv2.imwrite(str(folder/f'WhiteOak_{key}.png'),im,[cv2.IMWRITE_PNG_COMPRESSION,2])
    for key,channels,bits in [('BaseColor',[2,1,0],8),('ORM',[5,4,3],8),('Normal',[8,7,6],16),('HeightDetail',9,16)]:
        prev=cv2.imread(str(OUT/name/f'WhiteOak_{key}.png'),cv2.IMREAD_UNCHANGED)
        assert prev.dtype.itemsize*8==bits and prev.shape[:2]==(SIDE,SIDE)
        image=np.zeros_like(prev);data=prev[oy,ox]
        if key=='HeightDetail':data=np.rint(32767.5+(data.astype('f')-32767.5)*5/RANGE_MM)
        image[y,x]=data;del data,prev
        for tile,(u,v,w,h) in zip(tiles,regions):
            src=tile[:,:,channels]
            if key=='Normal':src=.5+src*.5
            if key=='HeightDetail':src=.5+src/(2*RANGE_MM)
            image[v:v+h,u:u+w]=np.rint(src.clip(0,1)*(2**bits-1))
        img=image[iy,ix]
        if key=='Normal':assert img[:,:,0].min()>=32767
        write(key,img)
        if key=='ORM':
            for i,k in enumerate(['Metallic','Roughness','AO']):write(k,img[:,:,i])
    with Image.open(folder/'WhiteOak_BaseColor.png') as im:
        im.resize((384,384),Image.Resampling.LANCZOS).save(folder/'atlas.jpg',quality=90)


def build():
    cast=json.loads((CACHE/'cast.json').read_text());parts=cast['parts']
    fittings=charts(cast);base=exported();geom=assemble(base,parts)
    for name in NAMES:emit(name,base,geom,parts,fittings)
    package(geom,DEST,cast,RANGE_MM)


if __name__=='__main__':build()
