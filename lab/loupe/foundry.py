"""Build separate portrait sculpts and lower-density production meshes.
Explode matched pairs before Cycles baking: no neighbouring pieces in a ray.
"""
import json
import time
import cv2
import bpy
import numpy as np
from scipy.spatial import Delaunay
from chase import pieces,CACHE
from atlas import project,sha
from unwrap import mesh_object
from project import node,material,link,texcoords

SIZE=2304
OFFSET=.046
# Average retopo spacing measured in master chart samples. Edge loops are
# inserted explicitly at metal rolls, eyelets and the sight's reveal.
STEP=[7,10,10,10,7,7,14,21,12,10,8,8,14,21,12,10]


def shelf(rects,side):
    rects=np.asarray(rects,dtype='i');rows=[];bottom=0;origin=np.empty_like(rects)
    for i in np.argsort(-rects[:,1],kind='stable'):
        w,h=map(int,rects[i]);assert w<=side
        for row in rows:
            if row[0]+w<=side:break
        else:
            if bottom+h>side:raise ValueError(f'Atlas exceeds {side} at {bottom+h}')
            row=[0,bottom];rows.append(row);bottom+=h
        origin[i]=row;row[0]+=w
    return origin


def grid(piece,step):
    w,h=piece.w,piece.h
    def axis(length):
        if step==1:return np.arange(length+1,dtype='f')
        # Resolve the transition from the almost vertical skirt to the
        # plate. A coarse triangle spanning both reverses the baked normal.
        rim=([0,3,6,9,12,15,18,22,27,33] if piece.part!='horse'
             and not piece.name.endswith('lining') else [0,3,6,10])
        spacing=np.linspace(rim[-1],length-rim[-1],round((length-2*rim[-1])/step)+1)
        return np.r_[rim[:-1],spacing,length-np.array(rim[-2::-1])].astype('f')
    xx=axis(w);yy=axis(h);mx,my=np.meshgrid(xx,yy)
    coords=np.column_stack((mx.ravel(),my.ravel()))
    if not piece.holes:
        i=np.arange(len(coords),dtype='i').reshape(mx.shape)[:-1,:-1].ravel();n=len(xx)
        tri=np.vstack((np.column_stack((i,i+n,i+1)),np.column_stack((i+1,i+n,i+n+1))))
    else:
        # Cut the apertures in parameter space; concentric loops allow a
        # genuine rolled lip and inner wall instead of black painted disks.
        loops=[];keep=np.ones(len(coords),bool);ang=np.arange(96 if step==1 else 24)*np.pi*2/(96 if step==1 else 24)
        for x,y,rx,ry in piece.holes:
            radius=np.hypot((coords[:,0]-x)/rx,(coords[:,1]-y)/ry)
            keep&=radius>(1.035 if step==1 else 1.52)
            for r in ([1.] if step==1 else [1.,1.115,1.24,1.39]):
                loops.append(np.column_stack((x+rx*r*np.cos(ang),y+ry*r*np.sin(ang))))
        coords=np.concatenate([coords[keep],*loops]).astype('f')
        tri=Delaunay(coords).simplices[:,::-1].copy();center=coords[tri].mean(1);keep=np.ones(len(tri),bool)
        for x,y,rx,ry in piece.holes:
            keep&=np.hypot((center[:,0]-x)/rx,(center[:,1]-y)/ry)>.993
        tri=tri[keep]
    def sample(img):
        if step==1 and not piece.holes:return img.reshape(-1,3)
        # OpenCV's remap has a 32767-pixel row limit.
        xy=np.pad(coords,((0,(-len(coords))%512),(0,0))).reshape(-1,512,2)
        return cv2.remap(img,xy,None,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).reshape(-1,3)[:len(coords)]
    points=sample(piece.geometry())
    if step>1:
        # Fit broad forms, leaving small engravings for the normal bake.
        strength=.38 if piece.part!='shield' else .26
        smooth=cv2.GaussianBlur(piece.relief,(0,0),step*strength)
        points[:,2]+=sample(np.repeat((smooth-piece.relief)[:,:,None],3,2))[:,0]*.001
    uv=coords/np.array([w,h],'f')
    a,b,c=uv[tri].transpose(1,0,2);assert (np.cross(b-a,c-a)<0).all()
    return points,tri.astype('i'),uv


def blender_coords(p):return np.ascontiguousarray(p[:,[0,2,1]]*np.array([1,-1,1],'f'))


def mounted(p,m,vector=False):
    if not m['far']:return p
    q=p[:,[2,1,0]].copy();q[:,0]*=-1
    if not vector:q[:,0]+=.4
    return q


def build():
    CACHE.mkdir(parents=True,exist_ok=True)
    parts=list(pieces());offset=shelf([[o.w+28,o.h+28] for o in parts],SIZE)+14
    meta=[]
    for i,o in enumerate(parts):
        row=dict(name=o.name,part=o.part,far=o.far,size=[o.w,o.h],origin=offset[i].tolist())
        for detail,step in [('HIGH',1),('LOW',STEP[i])]:
            pos,faces,uv=grid(o,step)
            row[detail]=len(faces)
            np.savez(CACHE/f'{i}-{detail}.npz',pos=pos,faces=faces,uv=uv)
        np.save(CACHE/f'{i}-paint.npy',o.texture().astype('f2'))
        meta.append(row);print(o.name,row['HIGH'],row['LOW'],flush=True)
    (CACHE/'parts.json').write_text(json.dumps(meta,indent=2))
    return meta


def combined(meta,detail):
    xyz=[];idx=[];uv=[];count=0
    for i,m in enumerate(meta):
        d=np.load(CACHE/f'{i}-{detail}.npz');p=d['pos'];p[:,0]+=4*i
        xyz.append(p);idx.append(d['faces']+count);count+=len(p)
        uv.append(((d['uv']*m['size']+m['origin'])/SIZE).astype('f'))
    return np.concatenate(xyz),np.concatenate(idx),np.concatenate(uv)


def tangent(mesh):
    mesh.calc_tangents(uvmap='UVMap')
    ids=np.empty(len(mesh.loops),'i');mesh.loops.foreach_get('vertex_index',ids)
    sign=np.empty(len(ids),'f');mesh.loops.foreach_get('bitangent_sign',sign)
    arr=np.empty((len(ids),3),'f');mesh.loops.foreach_get('tangent',arr.ravel())
    nrm=np.empty((len(mesh.vertices),3),'f');mesh.vertices.foreach_get('normal',nrm.ravel())
    _,unique=np.unique(ids,return_index=True)
    assert np.all(np.abs(arr[unique][ids]-arr)<.001) and (sign==1).all()
    def inverse(v):return np.ascontiguousarray(v[:,[0,2,1]]*np.array([1,1,-1],'f'))
    t=inverse(arr[unique]);n=inverse(nrm)
    assert np.allclose(np.linalg.norm(t,axis=1),1,atol=1.e-5)
    return n,np.column_stack((t,sign[unique]))


def projection(s,meta):
    s.render.bake.max_ray_distance=.092;s.render.bake.margin=8
    hi,faces,uv=combined(meta,'HIGH')
    hp=mesh_object('Sculpt | exploded',blender_coords(hi),faces,texcoords(uv[faces]))
    p,idx,uv=combined(meta,'LOW');xyz=blender_coords(p)
    lp=mesh_object('Retopology | exploded',xyz,idx,texcoords(uv[idx]))

    xyz[:,1]-=OFFSET
    cage=mesh_object('Axial cage | 46 mm',xyz,idx);cage.hide_render=True;cage.hide_set(True)
    cage.display_type='WIRE';s.render.bake.cage_object=cage
    hp.select_set(True);lp.select_set(True);bpy.context.view_layer.objects.active=lp
    high=material(hp,'Sculpt | AO and signed hit depth')
    geom=node(high,'NewGeometry','Point on high mesh',-770,180)
    split=node(high,'SeparateXYZ','Coordinates',-500,200);link(high,geom,'Position',split,'Vector')
    neg=node(high,'Math','Model depth',-280,160);neg.operation='MULTIPLY';neg.inputs[1].default_value=-1;link(high,split,1,neg,0)
    ao=node(high,'AmbientOcclusion','Recesses • 12 mm',-480,450);ao.inputs['Distance'].default_value=.012
    ao.samples=16;ao.only_local=True
    pack=node(high,'CombineColor','R: ambient G: depth B: coverage',0,250);pack.inputs[2].default_value=1
    link(high,ao,'AO',pack,0);link(high,neg,0,pack,1)
    emit=node(high,'Emission','Unlit',220,250);link(high,pack,0,emit,0)
    link(high,emit,0,node(high,'OutputMaterial','Surface',470,250),0)
    tree=material(lp,'LOW | projection');dest=node(tree,'TexImage','Bake',0,0);tree.nodes.active=dest
    link(tree,node(tree,'BsdfPrincipled','Low',100,-400),0,node(tree,'OutputMaterial','Output',350,0),0)
    return lp,cage,dest


def bake(meta):
    s=project.setup();lp,cage,dest=projection(s,meta)
    normal,tan=tangent(lp.data);np.savez(CACHE/'frame.npz',normal=normal,tangent=tan)
    info={'engine':s.render.engine,'blender':bpy.app.version_string,'cage_m':OFFSET,'max_ray_m':.092,
          'resolution':SIZE,'ao_samples':16,'ao_distance_m':.012,'parts':meta}
    for key,kind in [('normal','NORMAL'),('contact','EMIT')]:
        im=bpy.data.images.new(key,SIZE,SIZE,alpha=True,float_buffer=True,is_data=True);dest.image=im
        then=time.monotonic()
        status=bpy.ops.object.bake(type=kind,use_selected_to_active=True,use_cage=True,cage_object=cage.name,
            max_ray_distance=.092,normal_space='TANGENT',normal_r='POS_X',normal_g='POS_Y',normal_b='POS_Z',
            margin_type='EXTEND',margin=8,use_clear=True,target='IMAGE_TEXTURES',uv_layer='UVMap')
        assert status=={'FINISHED'}
        pixels=np.empty((SIZE,SIZE,4),'f');im.pixels.foreach_get(pixels.ravel());rgb=pixels[::-1,:,:3].copy()
        assert np.isfinite(rgb).all() and rgb.std()>.05
        path=CACHE/f'{key}.npy';np.save(path,rgb)
        info[key]={'sha256':sha(path),'seconds':round(time.monotonic()-then,3)}
        print(key,info[key],flush=True);dest.image=None;bpy.data.images.remove(im)
    (CACHE/'cast.json').write_text(json.dumps(info,indent=2))


if __name__=='__main__':
    bake(build())
