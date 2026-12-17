"""Blender Cycles, selected high to active low, with a topology-matched cage."""
import json
import time
import numpy as np
import bpy
from PIL import Image

from unwrap import Master, SOURCE, WORK, SIDE, mesh_object, sha

SCALE=10.0
MAX_RAY=.055
MARGIN=8


def xyz(p):
    return np.ascontiguousarray(p[:,[0,2,1]]*[SCALE,-SCALE,SCALE], dtype='f')


def texcoords(uv):
    uv=uv.copy()
    uv[...,1]=1-uv[...,1]
    return uv


def material(obj,name):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    mat.node_tree.nodes.clear()
    obj.data.materials.append(mat)
    return mat.node_tree


def node(tree,kind,name,x,y):
    n=tree.nodes.new('ShaderNode'+kind)
    n.label=n.name=name
    n.location=x,y
    return n


def image_node(tree,path,name,x,y,color=False):
    n=node(tree,'TexImage',name,x,y)
    n.image=bpy.data.images.load(str(path.resolve()),check_existing=True)
    n.image.colorspace_settings.name='sRGB' if color else 'Non-Color'
    n.extension='EXTEND'
    return n


def link(tree,a,key,b,socket):
    tree.links.new(a.outputs[key],b.inputs[socket])


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    s.render.engine='CYCLES'
    s.cycles.samples=1
    s.cycles.use_denoising=False
    s.cycles.use_adaptive_sampling=False
    s.cycles.device='CPU'
    s.render.threads_mode='FIXED';s.render.threads=24
    s.render.bake.use_selected_to_active=True
    s.render.bake.target='IMAGE_TEXTURES'
    s.render.bake.margin_type='EXTEND'
    s.render.bake.margin=MARGIN
    s.render.bake.use_clear=True
    s.render.bake.use_cage=True
    s.render.bake.max_ray_distance=MAX_RAY
    s.render.bake.normal_space='TANGENT'
    return s


def objects(s):
    master=Master(SOURCE)
    source=np.load(WORK/'source.npz'); target=np.load(WORK/'target.npz')
    p=source['pos']; faces=source['faces']
    assert np.array_equal(p[faces],master.pos[master.faces])
    hp=mesh_object('01 • HIGH | Tripo sculpt',xyz(p),faces,texcoords(master.uv[master.faces]))
    p=xyz(target['pos']); faces=target['faces']
    lp=mesh_object('02 • LOW | White Oak',p,faces,texcoords(target['uv']))
    # Preserve correspondence, reducing the offset along tight folds. A
    # smoothed average edge length follows the local retopology density.
    normal=np.empty_like(p);lp.data.vertices.foreach_get('normal',normal.ravel())
    i=faces.ravel();j=np.roll(faces,1,axis=1).ravel()
    length=np.linalg.norm(p[i]-p[j],axis=1)
    r=np.bincount(i,length)/np.bincount(i)
    r=np.clip(.43*r,.010,.020)
    cage=mesh_object('03 • CAGE | 10–20 mm',p+normal*r[:,None],faces)
    s.render.bake.cage_object=cage
    cage.display_type='WIRE';cage.hide_render=True;cage.hide_set(True)
    hp['source_sha256']=sha(SOURCE)
    lp['projection']='Cycles • Selected to Active • tangent +X +Y +Z • 8px extend'
    hp.select_set(True);lp.select_set(True)
    bpy.context.view_layer.objects.active=lp
    return hp,lp,cage


def high_material(hp,destination=WORK):
    master=Master(SOURCE)
    for key,file in [('baseColorTexture','pigment'),('metallicRoughnessTexture','properties')]:
        master.image(key).save(destination/f'{file}.png',compress_level=1)
    tree=material(hp,'HP • color and ray traced AO / roughness / metalness')
    p=image_node(tree,destination/'pigment.png','Sculpt pigment',-850,400,True)
    mr=image_node(tree,destination/'properties.png','Sculpt material',-850,-130)
    split=node(tree,'SeparateColor','Source channels',-490,-200)
    link(tree,mr,0,split,0)
    ao=node(tree,'AmbientOcclusion','Contact occlusion • 15 cm',-480,60)
    ao.samples=32;ao.only_local=True;ao.inputs['Distance'].default_value=.15
    pack=node(tree,'CombineColor','R AO • G roughness • B metal',-210,-70)
    link(tree,ao,'AO',pack,0);link(tree,split,1,pack,1);link(tree,split,2,pack,2)
    emit=node(tree,'Emission','Unlit projection',60,260)
    out=node(tree,'OutputMaterial','Output',320,260)
    link(tree,emit,0,out,0);link(tree,p,0,emit,0)
    return tree,p,pack,emit


def transfer(s,hp,lp,destination=WORK):
    high,pigment,orm,emit=high_material(hp,destination)
    tree=material(lp,'LP • projection target')
    active=node(tree,'TexImage','Selected to active',-400,0)
    tree.nodes.active=active
    bs=node(tree,'BsdfPrincipled','Low',-40,0)
    link(tree,bs,0,node(tree,'OutputMaterial','Output',260,0),0)
    report={'version':bpy.app.version_string,'engine':s.render.engine,'source':hp['source_sha256'],
            'high_triangles':len(hp.data.polygons),'low_triangles':len(lp.data.polygons),
            'cage':s.render.bake.cage_object.name,'ray_m':MAX_RAY,'margin':MARGIN,'side':SIDE,'passes':{}}
    for label,kind,branch in [('Normal','NORMAL',pigment),('Pigment','EMIT',pigment),('ORM','EMIT',orm)]:
        link(high,branch,0,emit,0)
        im=bpy.data.images.new(label,SIDE,SIDE,alpha=True,float_buffer=True,is_data=True)
        active.image=im
        started=time.monotonic()
        print('Projecting',label,flush=True)
        result=bpy.ops.object.bake(type=kind,use_selected_to_active=True,use_cage=True,
            cage_object=s.render.bake.cage_object.name,max_ray_distance=MAX_RAY,
            normal_space='TANGENT',normal_r='POS_X',normal_g='POS_Y',normal_b='POS_Z',
            margin_type='EXTEND',margin=MARGIN,use_clear=True,target='IMAGE_TEXTURES',uv_layer='UVMap')
        assert result=={'FINISHED'}
        data=np.empty((SIDE,SIDE,4),'f');im.pixels.foreach_get(data.ravel())
        assert np.isfinite(data).all()
        pix=data[::-1,:,:3].copy()
        if label=='Pigment':
            # The float emission target contains linear-light RGB.
            pix=np.where(pix<.0031308,pix*12.92,1.055*np.maximum(pix,0)**(1/2.4)-.055)
        pix=np.clip(pix,0,1)
        out=destination/f'{label}.npy'
        np.save(out,pix.astype('f2'))
        thumb=Image.fromarray((pix*255+.5).astype('uint8'))
        thumb.thumbnail((720,720));thumb.save(destination/f'{label}.png')
        report['passes'][label]={'kind':kind,'seconds':round(time.monotonic()-started,2),
               'sha256':sha(out),'range':[float(pix.min()),float(pix.max())]}
        print(label,report['passes'][label],flush=True)
        assert pix.std()>.02
        active.image=None;bpy.data.images.remove(im)
    link(high,pigment,0,emit,0)
    report['ao_samples']=32
    report['ao_distance_m']=.15
    (destination/'projection.json').write_text(json.dumps(report,indent=2)+'\n')


if __name__=='__main__':
    scene=setup()
    hi,lo,cage=objects(scene)
    transfer(scene,hi,lo)
