"""Editable companion to the WebGL loupe. Never save over the source bake."""
import json
import math
import sys
import numpy as np
from atlas import NAMES, OUT, WORK, sha
import bpy
from project import link, node, image_node, texcoords
from studio import aim
from unwrap import RELEASE,mesh_object

PAGES=[0,1,2,2,0,1,2]


def add_fittings(scene,lp,root,info):
    from foundry import CACHE, SIZE, mounted, blender_coords, projection
    import cv2
    from atlas import exported
    base=exported();count=len(base.pos)
    maps={name:np.fromfile(root/name/'uv.bin','f').reshape(-1,2) for name in NAMES}
    parts=info['fittings']['parts']
    group=bpy.data.collections.new('04 • LOW | Portrait fittings');scene.collection.children.link(group)
    for i,m in enumerate(parts):
        d=np.load(CACHE/f'{i}-LOW.npz');pos=mounted(d['pos'],m);faces=d['faces']
        obj=mesh_object(m['name'],blender_coords(pos),faces)
        for col in list(obj.users_collection):col.objects.unlink(obj)
        group.objects.link(obj);obj.data.materials.append(lp.active_material)
        for j,name in enumerate(NAMES):
            layer=obj.data.uv_layers.new(name=name.title() if j else 'UVMap',do_init=False)
            layer.data.foreach_set('uv',texcoords(maps[name][count+faces]).ravel())
        obj.data.uv_layers.active_index=0;obj.data.uv_layers[0].active_render=True
        count+=len(pos)
    assert count==info['vertices']
    assert len(lp.data.polygons)+sum(len(o.data.polygons) for o in group.objects)==info['triangles']
    # Retain the actual exploded bake set, not a cage over the mounted
    # assembly where one part could accidentally project onto another.
    bake=bpy.data.scenes.new('02 | Fittings • isolated projection')
    bpy.context.window.scene=bake
    bake.render.engine='CYCLES';bake.cycles.bake_type='NORMAL';bake.cycles.samples=1
    bake.render.bake.use_cage=True;bake.render.bake.use_selected_to_active=True
    bake.render.bake.margin_type='EXTEND';bake.render.bake.normal_space='TANGENT'
    low,cage,target=projection(bake,parts)
    assert len(low.data.polygons)==len(cage.data.polygons)==sum(m['LOW'] for m in parts)
    # Put the raw positive-Y bake in an independent 16-bit destination.
    path=CACHE/'Fittings_Normal.png';n=np.load(CACHE/'normal.npy')
    assert cv2.imwrite(str(path),np.rint(n[:,:,::-1].clip(0,1)*65535).astype('u2'))
    target.image=bpy.data.images.load(str(path.resolve()));target.image.colorspace_settings.name='Non-Color'
    target.image.pack();target.image.filepath_raw=target.image.packed_files[0].filepath='//Fittings_Normal.png'
    assert tuple(target.image.size)==(SIZE,SIZE)
    target.select=True;low.active_material.node_tree.nodes.active=target
    bpy.context.window.scene=scene
    return {name:uv[base.faces] for name,uv in maps.items()}


def build(fittings=False):
    root=OUT.parent/'chased' if fittings else OUT
    info=json.loads((root/'manifest.json').read_text())
    source=RELEASE/'WhiteOak.blend'
    assert sha(source)==json.loads((RELEASE/'bake.json').read_text())['sha256'][source.name]
    bpy.ops.wm.open_mainfile(filepath=str(source.resolve()),load_ui=False)
    s=bpy.context.scene
    hp,lp,cage=sorted((ob for ob in s.objects if ob.type=='MESH'),key=lambda ob:ob.name)
    assert s.render.bake.cage_object==cage and hp.hide_render and not lp.hide_render
    tree=lp.active_material.node_tree
    lp.active_material.name='White Oak | UV Magic • three 4K layouts'
    raw=tree.nodes['Raw HP normal • rebake here']
    for n in list(tree.nodes):
        if n!=raw:tree.nodes.remove(n)
    for im in list(bpy.data.images):
        if im.name.startswith('WhiteOak_') and im.users<=int(im.use_fake_user):bpy.data.images.remove(im)
    raw.location=(-1140,-830)
    orig=np.load(WORK/'target.npz')
    loops=np.empty(len(lp.data.loops),'i');lp.data.loops.foreach_get('vertex_index',loops)
    assert np.array_equal(loops,orig['faces'].ravel())
    if fittings:
        mounted=add_fittings(s,lp,root,info)
        # Retain the original HIGH bake coordinates separately from the
        # shifted production UVs so the raw target can still be inspected.
        lp.data.uv_layers[0].name='Source'
    shaders=[]
    for i,name in enumerate(NAMES):
        coord=mounted[name] if fittings else np.load(OUT/name/'target.npz')['uv']
        uv=lp.data.uv_layers.new(name=name.title() if i else 'UVMap',do_init=False) if i or fittings else lp.data.uv_layers[0]
        if i or fittings:uv.data.foreach_set('uv',texcoords(coord).ravel())
        y=1150-i*1270
        mapping=node(tree,'UVMap',name.title()+' UV',-1190,y);mapping.uv_map=uv.name
        def image(key,dy):
            tex=image_node(tree,root/name/f'WhiteOak_{key}.png',f'{name} • {key}',-935,y+dy,key=='BaseColor')
            im=tex.image;im.name=f'{name}_{key}.png';im.pack()
            im.filepath_raw=f'//{name}/WhiteOak_{key}.png';im.packed_files[0].filepath=im.filepath_raw
            link(tree,mapping,0,tex,'Vector')
            return tex
        base,orm,nrm=image('BaseColor',400),image('ORM',0),image('Normal',-400)
        split=node(tree,'SeparateColor',name+' • R AO, G roughness, B metal',-561,y)
        normal=node(tree,'NormalMap',name+' • MikkTSpace +Y',-561,y-400);normal.uv_map=uv.name
        link(tree,orm,0,split,0);link(tree,nrm,0,normal,'Color')
        bs=node(tree,'BsdfPrincipled',name+' • 4K',-285,y+340)
        link(tree,base,0,bs,'Base Color');link(tree,split,1,bs,'Roughness');link(tree,split,2,bs,'Metallic')
        link(tree,normal,0,bs,'Normal');shaders.append(bs)
    lp.data.uv_layers.active_index=int(fittings);lp.data.uv_layers['UVMap'].active_render=True
    layout=node(tree,'Value','Layout: 0 Full • 1 Horse • 2 Knight',60,1660);layout.width=240
    for frame,page in enumerate(PAGES,1):
        layout.outputs[0].default_value=page
        layout.outputs[0].keyframe_insert('default_value',frame=frame)
    last=shaders[0]
    for i in (1,2):
        switch=node(tree,'Math',NAMES[i]+' active',120+i*250,1510-i*220);switch.operation='GREATER_THAN'
        link(tree,layout,0,switch,0);switch.inputs[1].default_value=i-.5
        mix=node(tree,'MixShader',NAMES[i]+' switch',130+i*250,750-i*370)
        link(tree,switch,0,mix,0);link(tree,last,0,mix,1);link(tree,shaders[i],0,mix,2);last=mix
    link(tree,last,0,node(tree,'OutputMaterial','Surface',900,0),0)
    for n in tree.nodes:n.select=False
    tree.nodes.active=raw;raw.select=True
    lp['detail']='Three UV layouts. Frames 6 and 7: iris and visor. See START HERE.'
    s.name='White Oak | UV Magic';s.frame_end=len(PAGES)
    for frame,name,point,span,az,el in [(6,'Eye',(-1.684,-.733,6.133),.443,-.18,.065),(7,'Visor',(.155,-.285,6.49),.335,-.26,.029)]:
        cam=bpy.data.objects.new(name,bpy.data.cameras.new(name));s.camera.users_collection[0].objects.link(cam)
        cam.data.lens=18/math.tan(math.radians(12));cam.data.clip_start=.007
        direction=[math.cos(el)*math.sin(az),-math.cos(el)*math.cos(az),math.sin(el)]
        cam.location=np.array(point)+np.array(direction)*span*cam.data.lens/36
        aim(cam,point);s.timeline_markers.new(name,frame=frame).camera=cam
    s.render.resolution_x=s.render.resolution_y=1440
    s.frame_set(6);s.camera=bpy.data.objects['Eye'];s.render.filepath='//renders/Loupe_'
    notes=next(t for t in bpy.data.texts if t.name.startswith('START HERE'))
    notes.clear();notes.write('''WHITE OAK   |   UV Magic • Blender 4.5 LTS

F12 renders LOW only. Frame 6 horse eye, 7 visor, 1 pair, 2 horse,
3 knight, 4 shield, 5 full. The Layout value node follows these stills:
0 = UVMap (full), 1 = Horse, 2 = Knight. Edit the value at the current
frame to compare UVs without moving the camera. This is a keyed preview;
live camera-dependent selection runs in the WebGL demo.

Each UV has its own 4096 x 4096 base color (sRGB), tangent +Y normal
(16-bit linear, including relief) and packed ORM (linear). Cycles lights
occlusion itself; G is roughness, B is metallic. Do not add bump again.
The original 4,996,950 triangle HIGH and matched cage are hidden.
Work on a copy. Use lab/loupe/atlas.py and finish.py for the base.
''')
    if fittings:
        notes.write(f'''
Production: {info['triangles']:,} LOW triangles including {len(info['fittings']['parts'])} separate fittings.
UVMap, Horse, Knight are the finished sets. Source on the base LOW is
the pre-pack UV of the original raw normal node, not a fourth material.

Switch scenes to 02 for the fitting HIGH, LOW and 46 mm axial cage.
The parts are separated by 4 m for projection, before mounting. Frame
selected to see the full set. Selected-to-active NORMAL, +X +Y +Z,
92 mm ray, 8 px extend. Bake into Fittings_Normal, NOT finished maps.
EMIT = R occlusion / G local depth (m) / B hit. Use a float target.
lab/loupe/foundry.py bakes these pairs, mount.py assembles the three
4K UVs. The height in the ZIP is signed residual detail, not a second
normal or displacement input. The reverse visor is rotated at mount.
''')
        notes.write('\n'.join(f'{4*i:2d} m: {m["name"]}' for i,m in enumerate(info['fittings']['parts'])))
    bpy.context.preferences.filepaths.save_version=0
    dest=root/'WhiteOak-Loupe.blend'
    assert bpy.ops.wm.save_as_mainfile(filepath=str(dest.resolve()),compress=True,relative_remap=False)=={'FINISHED'}


def portraits():
    from PIL import Image
    root=OUT.parent/'chased'
    bpy.ops.wm.open_mainfile(filepath=str((root/'WhiteOak-Loupe.blend').resolve()),load_ui=False)
    s=bpy.context.scene
    assert all(im.packed_file for im in bpy.data.images if im.source=='FILE')
    s.cycles.samples=16;s.render.use_persistent_data=True
    s.render.image_settings.file_format='PNG'
    plate=Image.new('RGB',(2880,1440))
    for frame in [6,7]:
        s.frame_set(frame)
        path=root/'work'/f'cycles-{frame}.png';s.render.filepath=str(path.resolve())
        assert bpy.ops.render.render(write_still=True)=={'FINISHED'}
        with Image.open(path) as im:plate.paste(im,((frame-6)*1440,0))
    plate.save(root/'cycles.jpg',quality=97,subsampling=0)


if __name__=='__main__':
    if '--portraits' in sys.argv:portraits()
    else:build('--fittings' in sys.argv)
