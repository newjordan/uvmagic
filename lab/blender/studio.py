"""Light the actual bake in Cycles. No screenspace overlays or render retouching."""
import sys
import bpy
import numpy as np
from mathutils import Vector
from unwrap import WORK, RELEASE, MAPS, mesh_object
from project import setup, xyz, texcoords, material, node, link, image_node


# All dimensions here are metres in Blender, with the plinth at Z=0.
SHOTS = {
    'portrait': ((-.33, -.36, 5.94), (-.27, -1, .074), 5.50, (1680, 1120)),
    'horse': ((-1.58, -.51, 5.92), (-.31, -1, .098), 1.92, (1440, 1200)),
    'knight': ((.22, -.18, 6.48), (-.52, -1, .037), 1.39, (1440, 1200)),
    'shield': ((.64, -.74, 5.4), (.1, -1, -.04), 1.98, (1260, 1440)),
    'statue': ((0, 0, 5.03), (-.11, -1, .015), 10.75, (1100, 1680)),
}


def low_only():
    data = np.load(WORK/'target.npz')
    return mesh_object('02 • LOW | White Oak', xyz(data['pos']), data['faces'], texcoords(data['uv']))


def finish_material(lp, draft=False):
    tree = material(lp, 'White Oak | 4K • MikkTSpace +Y')
    base = image_node(tree, MAPS/'WhiteOak_BaseColor.png','Base Color • sRGB',-900,450,True)
    orm = image_node(tree, MAPS/'WhiteOak_ORM.png','Occlusion • Roughness • Metal',-900,80)
    nrm = image_node(tree, MAPS/'WhiteOak_Normal.png','Baked tangent normal • 16 bit',-900,-300)
    split = node(tree,'SeparateColor','R AO    G Roughness    B Metal',-505,50)
    link(tree,orm,0,split,0)
    normal = node(tree,'NormalMap','MikkTSpace • OpenGL',-500,-300)
    normal.uv_map='UVMap'
    link(tree,nrm,0,normal,'Color')
    bs = node(tree,'BsdfPrincipled','Enamel, gilding, steel and cloth',-110,340)
    link(tree,base,0,bs,'Base Color')
    link(tree,split,1,bs,'Roughness')
    link(tree,split,2,bs,'Metallic')
    link(tree,normal,0,bs,'Normal')
    link(tree,bs,0,node(tree,'OutputMaterial','Surface',270,340),0)
    # Cycles computes its own occlusion. Export AO without multiplying the albedo twice.
    group = bpy.data.node_groups.new('glTF Material Output','ShaderNodeTree')
    group.interface.new_socket(name='Occlusion',in_out='INPUT',socket_type='NodeSocketFloat')
    ao = node(tree,'Group','glTF • AO',-120,-535)
    ao.node_tree = group
    link(tree,split,0,ao,'Occlusion')
    if not draft:
        height=image_node(tree,MAPS/'WhiteOak_HeightDetail.png','Paint relief • already in normal',-900,-710)
        height.image.use_fake_user=True
    for n in tree.nodes: n.select=False
    base.select=True;tree.nodes.active=base
    return tree


def aim(ob, target):
    ob.rotation_euler=(Vector(target)-ob.location).to_track_quat('-Z','Y').to_euler()


def rig(s):
    s.world=bpy.data.worlds.new('Indigo | studio fill')
    s.world.use_nodes=True
    bg=s.world.node_tree.nodes['Background']
    bg.inputs[0].default_value=(.15,.207,.30,1)
    bg.inputs[1].default_value=.55
    collection=bpy.data.collections.new('Studio | lights & cameras')
    s.collection.children.link(collection)
    def add(name, data):
        ob=bpy.data.objects.new(name,data);collection.objects.link(ob)
        return ob
    for name,loc,color,watts,width,height in [
        ('Key | silk',(-5.7,-5.3,10.1),(1,.855,.692),1450,4.0,3.55),
        ('Fill | skylight',(4.2,-4.7,7.7),(.57,.78,1),950,2.8,5.5),
        ('Edge | amber',(1.3,2.25,9.7),(1,.59,.27),1800,4.9,1.1),
        ('Edge | ice',(-4.8,1.8,6.8),(.47,.75,1),970,1.35,3.4),
        ('Bounce | pedestal',(-3.65,-4,1.2),(1,.78,.39),460,1.7,1.5),
        ('Strip | blade',(3.55,-.15,4.8),(1,.83,.57),490,.52,6.0),
    ]:
        light=bpy.data.lights.new(name,'AREA'); light.energy=watts;light.color=color
        light.shape='RECTANGLE';light.size=width;light.size_y=height
        ob=add(name,light);ob.location=loc;aim(ob,(0,0,5.5))
    for i,(name,(target,direction,width,size)) in enumerate(SHOTS.items()):
        camera=add(name,bpy.data.cameras.new(name));camera.data.lens=79
        camera.location=Vector(target)+Vector(direction).normalized()*width*camera.data.lens/36
        aim(camera,target)
        marker=s.timeline_markers.new(name,frame=i+1);marker.camera=camera
    # A subtly graduated backdrop seen by camera rays only. Preserve studio reflections.
    tree=s.world.node_tree
    tex=node(tree,'TexCoord','Screen',-870,-250)
    dist=node(tree,'VectorMath','Falloff',-650,-235);dist.operation='DISTANCE'
    dist.inputs[1].default_value=(.47,.53,0)
    link(tree,tex,'Window',dist,0)
    grad=node(tree,'ValToRGB','Petrol to midnight',-420,-200)
    grad.color_ramp.elements[0].color=(.035,.075,.093,1)
    grad.color_ramp.elements[1].position=.71
    grad.color_ramp.elements[1].color=(.002,.005,.012,1)
    link(tree,dist,1,grad,0)
    paper=node(tree,'Background','Backdrop',-110,-170);link(tree,grad,0,paper,0)
    ray=node(tree,'LightPath','Camera rays',-120,410)
    mix=node(tree,'MixShader','Background only',155,60)
    link(tree,ray,0,mix,0); link(tree,bg,0,mix,1);link(tree,paper,0,mix,2)
    link(tree,mix,0,tree.nodes['World Output'],0)
    s.frame_end=len(SHOTS);s.view_settings.look='AgX - Medium High Contrast';s.view_settings.exposure=-.48
    s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGB'
    s.cycles.samples=48;s.cycles.use_denoising=True;s.cycles.max_bounces=5
    s.cycles.use_adaptive_sampling=True;s.cycles.adaptive_threshold=.025
    shot(s,'portrait',1)


def shot(s,name,scale):
    w,h=SHOTS[name][3]
    s.frame_set(1+list(SHOTS).index(name));s.camera=bpy.data.objects[name]
    s.render.resolution_x=round(w*scale);s.render.resolution_y=round(h*scale)
    s.render.resolution_percentage=100


def render(s,names,scale=1):
    prefs=bpy.context.preferences.addons['cycles'].preferences
    if any(d.type=='OPTIX' for d in prefs.get_devices_for_type('OPTIX')):
        prefs.compute_device_type='OPTIX'
        for d in prefs.devices:d.use=d.type=='OPTIX'
        s.cycles.device='GPU'
    if scale<1:s.cycles.samples=8
    for name in names:
        shot(s,name,scale)
        s.render.filepath=str(((WORK if scale<1 else RELEASE)/(name+'.png')).resolve())
        assert bpy.ops.render.render(write_still=True)=={'FINISHED'}


if __name__=='__main__':
    scene=setup()
    finish_material(low_only(),True)
    rig(scene)
    render(scene,sys.argv[1:] or SHOTS,.58)
