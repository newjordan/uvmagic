"""Assemble the private, editable bake file and the low-only runtime export."""
import json
from zipfile import ZipFile

import bpy
import cv2
import numpy as np
from PIL import Image

from project import setup, objects, high_material, image_node
from runtime import MODEL, exported, pages
from studio import SHOTS, rig, render, finish_material
from unwrap import RELEASE, WORK, MAPS, SIDE, sha, intersections

BLEND = RELEASE/'WhiteOak.blend'

PACK = RELEASE/'WhiteOak-4K.zip'


def seams(mesh):
    # Mark actual UV cuts so the retopology remains editable in Blender.
    inds=np.empty(len(mesh.loops),'i')
    mesh.loops.foreach_get('edge_index',inds)
    corners=np.empty_like(inds)
    mesh.loops.foreach_get('vertex_index',corners)
    uv=np.empty((len(inds),2),'f')
    mesh.uv_layers.active.data.foreach_get('uv',uv.ravel())
    pair=np.argsort(inds).reshape(-1,2)
    assert np.array_equal(inds[pair],np.arange(len(mesh.edges))[:,None].repeat(2,axis=1))
    nxt=np.roll(np.arange(len(inds)).reshape(-1,3),-1,axis=1).ravel()
    a,b=pair.T
    assert np.array_equal(corners[a],corners[nxt[b]])
    split=(uv[a]!=uv[nxt[b]]).any(1)|(uv[b]!=uv[nxt[a]]).any(1)
    mesh.edges.foreach_set('use_seam',split)
    return int(split.sum())


def assemble():
    report=json.loads((WORK/'projection.json').read_text())
    assert all(sha(WORK/(k+'.npy'))==v['sha256'] for k,v in report['passes'].items())
    report['sampling']=json.loads((WORK/'coverage.json').read_text())
    report['sampling']['strict_intersections']=len(intersections(np.load(WORK/'target.npz')['uv'])[0])
    assert report['sampling']['strict_intersections']==0
    s=setup()
    hp,lp,cage=objects(s)
    assert hp['source_sha256']==report['source']
    assert len(hp.data.polygons)==report['high_triangles']
    assert len(lp.data.polygons)==report['low_triangles']==len(cage.data.polygons)
    report['seam_edges']=seams(lp.data)
    high_material(hp)
    hp.select_set(False);hp.hide_render=True;hp.hide_set(True)
    low=finish_material(lp)
    lp['baked_from']=report['source']
    lp['texture_size']=SIDE
    lp['detail']='Hand-placed paint and relief over Cycles HP projection; UVMap is fixed for normal + ORM.'
    assert bpy.ops.export_scene.gltf(filepath=str(MODEL.resolve()),use_selection=True,
        export_format='GLB',export_tangents=True,export_extras=True,
        export_animations=False,export_image_format='AUTO')=={'FINISHED'}
    exported(repair=True)
    # Keep the actual geometric pass in the file for inspection / rebaking.
    # Never leave a finished texture selected as a bake destination.
    geom=np.load(WORK/'Normal.npy').astype('f')
    path=WORK/'Cycles_Geometry.png'
    assert cv2.imwrite(str(path),(geom[...,::-1]*65535+.5).astype('uint16'))
    raw=image_node(low,path,'Raw HP normal • rebake here',-1330,-300)
    low.nodes.active=raw
    s.cycles.bake_type='NORMAL'
    s.name='White Oak • Cycles'
    rig(s)
    s.render.filepath='//renders/WhiteOak_'
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            view=area.spaces.active
            view.region_3d.view_perspective='CAMERA'
            view.overlay.show_overlays=False
            view.shading.color_type='MATERIAL'
            view.region_3d.view_camera_zoom=12
    notes=bpy.data.texts.new('START HERE • White Oak')
    notes.write(f'''WHITE OAK   |   Cycles / 4.5 LTS

Only LOW renders. F12 for the portrait. Frames 2/3/4/5: horse, helm,
shield and full statue. Use 1100 x 1680 for frame 5. Packed maps.

01 HIGH   {report['high_triangles']:,} triangles, original Tripo positions and loop UVs.
02 LOW    {report['low_triangles']:,} triangles, new remeshed and simplified static shell.
03 CAGE   One-to-one with LOW. 10–20 mm offset, 55 mm maximum ray.

The finished normal includes the additional carved / painted detail.
The unconnected Cycles_Geometry node is the raw selected-to-active normal.
For another geometric bake, work on a copy: show HIGH, enable its camera
icon, select HIGH then shift-select LOW (active). Select the unconnected
raw image node. Keep CAGE assigned, selected-to-active, tangent +X +Y +Z,
8 px extend. The source EMIT node routes pigment or packed AO/R/M for the
other two passes. Re-run lab/blender/paint.py on the saved raw passes for
projection repairs, ornamentation, material grain and final detail normals.

Base Color is sRGB. Data textures are Non-Color. R = AO, G = roughness,
B = metallic. Cycles evaluates occlusion via lighting; AO is exported for
glTF. HeightDetail is relative microrelief, not displacement of the whole
statue. Do not add it to the normal a second time. Static prop, not rigged.
''')
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.file.pack_all()
    for im in bpy.data.images:
        if im.source=='FILE':
            assert im.packed_file, im.name
            # Do not retain machine-specific paths in the portable project.
            im.filepath_raw='//textures/'+im.name
            im.packed_files[0].filepath=im.filepath_raw
    assert bpy.ops.wm.save_as_mainfile(filepath=str(BLEND.resolve()),compress=True)=={'FINISHED'}
    report['maps']={file.name:sha(file) for file in sorted(MAPS.glob('WhiteOak_*.png'))}
    report['sha256']={file.name:sha(file) for file in [BLEND,MODEL]}
    report['finish']='Base Color sRGB. ORM linear: AO, roughness, metalness. OpenGL +Y tangent normal, 16-bit. HeightDetail is relative paint relief.'
    (RELEASE/'bake.json').write_text(json.dumps(report,indent=2)+'\n')
    with ZipFile(PACK,'w') as z:
        for name in report['maps']:z.write(MAPS/name,'textures/'+name)
        z.write(RELEASE/'bake.json','bake.json')
    print('Saved private White Oak package',flush=True)


def proofs():
    # Render the saved asset, not the preview setup or the high-poly source.
    bpy.ops.wm.open_mainfile(filepath=str(BLEND.resolve()),load_ui=False)
    s=bpy.context.scene
    hp,lp,cage=sorted((ob for ob in s.objects if ob.type=='MESH'),key=lambda ob:ob.name)
    assert s.render.bake.cage_object==cage and hp.hide_render and cage.hide_render and not lp.hide_render
    assert all(im.packed_file and im.size[:]==(SIDE,SIDE) for im in bpy.data.images if im.source=='FILE')
    render(s,SHOTS)
    out=Image.new('RGB',(2880,1200))
    for i,name in enumerate(['horse','knight']):
        with Image.open(RELEASE/(name+'.png')) as im:out.paste(im,(1440*i,0))
    out.save(RELEASE/'details.jpg',quality=97,subsampling=0)


if __name__=='__main__':
    assemble()
    proofs()
    pages()
