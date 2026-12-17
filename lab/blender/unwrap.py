"""Remesh a static prop for projection. Discard source seams, build a fresh UV0."""
import hashlib
import sys
from pathlib import Path

import meshoptimizer
import numpy as np
import bpy
import manifold3d as solid
from scipy.sparse import coo_matrix, csgraph
from shapely import STRtree, polygons

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'atelier'))
from tripo import Master

ROOT = Path('artifacts/white-oak')
WORK = ROOT / 'work'
RELEASE = ROOT / 'release'
MAPS = RELEASE / 'textures'
SOURCE = Path('artifacts/tripo/masters/oak.glb')
SIDE = 4096


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def areas(uv, faces):
    a, b, c = uv[faces].transpose(1, 0, 2)
    e, f = b-a, c-a
    return (e[:, 0]*f[:, 1]-e[:, 1]*f[:, 0])*.5


def priority(pos):
    # Reserve headroom for the brow, bit, helm, shoulder and shield. Keep
    # texel density constant within a chart; the plinth needs much less.
    x, y, z = pos.T
    horse = np.exp(-(((x+.17)/.12)**4+((y-.59)/.10)**4+(z/.105)**4))
    knight = np.exp(-(((x-.015)/.075)**4+((y-.647)/.072)**4+(z/.09)**4))
    shield = np.exp(-(((x-.062)/.082)**4+((y-.535)/.085)**4+((z-.09)/.062)**4))
    return np.maximum.reduce([horse,knight,shield])


def main():
    for p in WORK, MAPS:
        p.mkdir(parents=True, exist_ok=True)
    m = Master(SOURCE)
    assert len(m.faces)==4996950 and sha(SOURCE)=='6184b2c0ba0ebb9ae6e8a4581c5471015ba94d93742a2c514567b5ef7a033eff'
    # Weld only exact seam duplicates. Keep HP per-loop UVs in Blender.
    p, inverse = np.unique(m.pos, axis=0, return_inverse=True)
    ids = np.ascontiguousarray(inverse.ravel()[m.faces], dtype='uint32')
    np.savez(WORK/'source.npz', pos=p, faces=ids)
    print('HP:',len(p),len(ids),flush=True)
    # Create a separate, continuous low-poly shell in Blender. Narrowband
    # remeshing fills the source's pinholes before quadric simplification.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj=mesh_object('White Oak • retopology',p*10,ids)
    bpy.context.view_layer.objects.active=obj
    obj.select_set(True)
    obj.data.remesh_voxel_size=.013
    obj.data.use_remesh_preserve_volume=True
    bpy.ops.object.voxel_remesh()
    smooth=obj.modifiers.new('Relax voxel stair-steps','SMOOTH')
    smooth.factor=.60
    smooth.iterations=2
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    me=obj.data
    me.calc_loop_triangles()
    scaled=np.empty((len(me.vertices),3),'f')
    me.vertices.foreach_get('co',scaled.ravel());scaled/=10
    tris=np.empty(len(me.loop_triangles)*3,'i')
    me.loop_triangles.foreach_get('vertices',tris)
    print('Remeshed:',len(scaled),len(tris)//3,flush=True)
    # Weight the simplification error toward the portrait band.
    measure=scaled.copy()
    measure[:,1]+=np.clip(scaled[:,1]-.48,0,.22)*.85
    dest=np.empty(tris.size,'uint32')
    n=meshoptimizer.simplify(dest,tris,measure,target_index_count=150000*3,
                             target_error=.012,options=meshoptimizer.SIMPLIFY_PRUNE)
    sel,inverse=np.unique(dest[:n],return_inverse=True)
    pos=scaled[sel]
    faces=inverse.reshape(-1,3).astype('uint32')
    clean=solid.Manifold(solid.Mesh(pos,faces))
    assert clean.status()==solid.Error.NoError
    parts=clean.decompose()
    print('shells',len(parts),sorted([t.num_tri() for t in parts])[-3:])
    raw=max(parts,key=lambda t:t.num_tri()).simplify(.00003).to_mesh()
    pos=np.array(raw.vert_properties);faces=np.array(raw.tri_verts)
    edges=np.sort(np.column_stack((faces.ravel(),np.roll(faces,1,axis=1).ravel())))
    assert np.all(np.unique(edges,axis=0,return_counts=True)[1]==2)
    np.savez(WORK/'clean.npz',pos=pos,faces=faces)
    unwrap(pos,faces)


def mesh_object(name, pos, faces, uv=None):
    mesh=bpy.data.meshes.new(name)
    mesh.vertices.add(len(pos))
    mesh.vertices.foreach_set('co',np.ascontiguousarray(pos,dtype='f').ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index',np.ascontiguousarray(faces,dtype='i').ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start',np.arange(0,faces.size,3,dtype='i'))
    mesh.polygons.foreach_set('use_smooth',np.ones(len(faces),bool))
    mesh.update(calc_edges=True)
    if uv is not None:
        layer=mesh.uv_layers.new(name='UVMap',do_init=False)
        layer.data.foreach_set('uv',np.ascontiguousarray(uv,dtype='f').ravel())
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def unwrap(pos,faces):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ob=mesh_object('White Oak LP',pos,faces)
    bpy.context.view_layer.objects.active=ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.11,island_margin=0,scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    uv=np.empty((len(faces),3,2),np.float32)
    ob.data.uv_layers.active.data.foreach_get('uv',uv.ravel())
    # Connectivity in UV space; include vertex index to separate touching cuts.
    loop=np.column_stack((faces.ravel(),uv.reshape(-1,2)))
    _,key=np.unique(loop,axis=0,return_inverse=True)
    key=key.reshape(-1,3)
    graph=coo_matrix((np.ones(key.size,'u1'),(key.ravel(),np.roll(key,1,axis=1).ravel())))
    k,ids=csgraph.connected_components(graph,directed=False)
    chart=ids[key[:,0]]
    area=areas(uv.reshape(-1,2),np.arange(faces.size).reshape(-1,3))
    print('UV',k,abs(area).sum(),np.percentile(area,[0,.1,1,50,100]),sum(area==0))
    np.savez(WORK/'unpacked.npz',pos=pos,faces=faces,uv=uv,chart=chart)
    pack(pos,faces,uv,chart)


def intersections(uv):
    # Strict separating-axis test: shared edges/points are not intersections.
    a=uv.astype('d')*SIDE
    x,y=STRtree(polygons(a)).query(polygons(a))
    keep=x<y
    x,y=x[keep],y[keep]
    for reverse in (False,True):
        for k in range(3):
            i,j=(y,x) if reverse else (x,y)
            e=a[i,(k+1)%3]-a[i,k]
            keep=np.cross(e[:,None],a[j]-a[i,k,None,:]).max(axis=1)>1.e-7
            x,y=x[keep],y[keep]
    return x,y


def pack(pos,faces,uv,chart):
    # Cut the smaller side of each folded projection, then re-pack. Prefer
    # faces responsible for several overlaps to avoid unnecessary seams.
    x,y=intersections(uv)
    same=chart[x]==chart[y]
    x,y=x[same],y[same]
    count=np.bincount(np.r_[x,y],minlength=len(faces))
    a,b,c=uv.transpose(1,0,2)
    area=np.cross(b-a,c-a)/2
    rank=count+1/(1+SIDE**2*area)
    cuts=np.unique(np.where(rank[x]>rank[y],x,y))
    chart[cuts]=np.arange(len(cuts))+chart.max()+1
    _,chart=np.unique(chart,return_inverse=True)
    print('Projection cuts:',len(cuts))

    pts=pos[faces].mean(axis=1)
    factor=np.where(pts[:,1]<.26,.45,.86)+1.65*priority(pts)
    sizes=np.sqrt(np.bincount(chart,factor**2)/np.maximum(1,np.bincount(chart)))
    # Small isolated facets still need a few sample centers.
    sizes=np.maximum(sizes,np.sqrt((12/SIDE**2)/np.bincount(chart,area)))
    lo=np.full((len(sizes),2),np.inf);hi=-lo
    np.minimum.at(lo,chart,uv.min(1));np.maximum.at(hi,chart,uv.max(1))
    # Center every island in the same UDIM before packing. This is an
    # additive gutter in pre-normalized UV space, per side.
    uv=(uv-(lo+hi)[chart,None,:]*.5)*sizes[chart,None,None]+.5
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ob=mesh_object('White Oak LP',pos,faces,uv)
    bpy.context.view_layer.objects.active=ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=False,shape_method='AABB',margin_method='ADD',margin=.00113)
    bpy.ops.object.mode_set(mode='OBJECT')
    uv=np.empty((len(faces),3,2),np.float32)
    ob.data.uv_layers.active.data.foreach_get('uv',uv.ravel())
    uv=uv*(1-10/SIDE)+5/SIDE
    a,b,c=uv.transpose(1,0,2)
    area=np.cross(b-a,c-a)/2
    assert np.isfinite(uv).all() and np.all((uv>0)&(uv<1)) and (area>0).all()
    x,y=intersections(uv)
    print('Strict overlaps:',len(x))
    assert not len(x)
    detail=priority(pts)>.75
    print('Coverage',area.sum(),'texels in portrait zones',int(area[detail].sum()*SIDE**2),'UV range',uv.min(),uv.max())
    np.savez(WORK/'target.npz',pos=pos,faces=faces,uv=uv,chart=chart,density=sizes[chart])


if __name__=='__main__':
    main()
