"""Deliver a portable GLB with all material variants and true 4K artist sheets."""
import json
import struct
import zipfile
import cv2
import numpy as np
from PIL import Image
from atlas import NAMES, OUT, WORK, exported, sha
from unwrap import MAPS


def glb(m,root=OUT):
    views=[];accessors=[];images=[];textures=[];materials=[];chunks=bytearray()
    def store(raw):
        chunks.extend(bytes(-len(chunks)%4))
        views.append(dict(buffer=0,byteOffset=len(chunks),byteLength=len(raw)))
        chunks.extend(raw)
        return len(views)-1
    def array(value,dims,bounds=False):
        item=dict(bufferView=store(value.tobytes()),componentType=5126 if dims>1 else 5125,
                  type=f'VEC{dims}' if dims>1 else 'SCALAR',count=value.size//dims)
        if bounds:item.update(min=value.min(0).tolist(),max=value.max(0).tolist())
        accessors.append(item)
        return len(accessors)-1
    attrs=dict(POSITION=array(m.pos,3,True),NORMAL=array(m.normal,3),TANGENT=array(m.tangent,4))
    variants='KHR_materials_variants'
    names=['Full statue','Horse portrait','Knight portrait']
    for i,name in enumerate(NAMES):
        def bitmap(key):
            raw=(root/name/f'WhiteOak_{key}.png').read_bytes()
            images.append(dict(name=name+'_'+key,bufferView=store(raw),mimeType='image/png'))
            textures.append(dict(source=len(images)-1))
            return dict(index=len(textures)-1,texCoord=i)
        uv=np.fromfile(root/name/'uv.bin',dtype='<f4').reshape(-1,2)
        assert uv.shape==m.uv.shape
        attrs[f'TEXCOORD_{i}']=array(uv,2)
        base=bitmap('BaseColor');orm=bitmap('ORM');normal=bitmap('Normal')
        materials.append(dict(name=names[i],normalTexture=normal,occlusionTexture=orm,
                              pbrMetallicRoughness=dict(baseColorTexture=base,metallicRoughnessTexture=orm)))
    primitive=dict(attributes=attrs,indices=array(m.faces,1),material=0,
                   extensions={variants:dict(mappings=[dict(material=i,variants=[i]) for i in range(3)])})
    doc=dict(asset=dict(version='2.0',generator='UV Magic / White Oak / Blender Cycles'),scene=0,
             scenes=[dict(nodes=[0])],nodes=[dict(mesh=0,name='White Oak')],meshes=[dict(primitives=[primitive])],
             extensionsUsed=[variants],extensions={variants:dict(variants=[dict(name=x) for x in names])},
             images=images,textures=textures,materials=materials,accessors=accessors,bufferViews=views,
             buffers=[dict(byteLength=len(chunks))])
    js=json.dumps(doc,separators=(',',':')).encode();js+=b' '*(-len(js)%4)
    with (root/'WhiteOak-Variants.glb').open('wb') as stream:
        stream.write(struct.pack('<4s4I',b'glTF',2,28+len(js)+len(chunks),len(js),0x4e4f534a))
        stream.write(js);stream.write(struct.pack('<II',len(chunks),0x004e4942));stream.write(chunks)


def web_normal(folder, dest, *, legacy=False, range_mm=5):
    # The viewer never reapplies height. Its preview rides in the unused
    # alpha of the normal, not a fourth resident texture or a GLB channel.
    normal=cv2.imread(str(folder/'WhiteOak_Normal.png'),cv2.IMREAD_UNCHANGED)
    height=cv2.imread(str(folder/'WhiteOak_HeightDetail.png'),cv2.IMREAD_UNCHANGED)
    assert normal.dtype==height.dtype==np.uint16
    h=height.astype('f')/65535
    if legacy:h=.5+(h-.5)*(.125/.34)
    else:h=np.clip(.5+(h-.5)*range_mm/5,0,1)
    def save(path,n,alpha):
        rgba=np.dstack((n,np.rint(alpha*255).astype('uint8')))
        assert cv2.imwrite(str(path),rgba,[cv2.IMWRITE_PNG_COMPRESSION,2])
    save(dest,np.rint(normal.astype('f')/257).astype('uint8'),h)
    if legacy:return
    n=cv2.resize(normal.astype('f')/32767.5-1,(2048,2048),interpolation=cv2.INTER_AREA)
    n/=np.maximum(np.linalg.norm(n,axis=2,keepdims=True),1e-7)
    save(folder/'Normal-2k.png',np.rint((n+1)*127.5).astype('uint8'),
         cv2.resize(h,(2048,2048),interpolation=cv2.INTER_AREA))


def downsample(folder, key):
    # Integrate each 2x2 footprint in linear space.
    path=folder/f'WhiteOak_{key}.png'
    src=cv2.imread(str(path),cv2.IMREAD_UNCHANGED)
    assert src.shape==(4096,4096,3)
    if key=='BaseColor':
        c=np.arange(256,dtype='f')/255
        linear=np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
        src=linear[src]
    result=cv2.resize(src,(2048,2048),interpolation=cv2.INTER_AREA)
    if key=='BaseColor':
        result=np.where(result<=.0031308,result*12.92,1.055*result**(1/2.4)-.055)
    if key!='ORM':result=np.rint(np.clip(result,0,1)*255).astype('uint8')
    assert cv2.imwrite(str(folder/f'{key}-2k.png'),result,[cv2.IMWRITE_PNG_COMPRESSION,2])


def package(m=None,root=OUT,cast=None,range_mm=5):
    if m is None:m=exported()
    glb(m,root)
    report={'vertices':len(m.pos),'triangles':len(m.faces),'side':4096,'layouts':{},
        'base':'sRGB','normal':'OpenGL +Y tangent, 16 bit','ORM':'Linear R occlusion, G roughness, B metallic',
        'height':'Signed paint relief only; linear 0.5 neutral, +/- 5 mm. Already in Normal. Do not apply twice.',
        'finish':'Reconciled sculpt and occlusion with the new inlay. Physical surface gradients, same-chart neighbours only.',
        'usage':'Body, horse and knight use TEXCOORD_0, 1 and 2, respectively, in WhiteOak-Variants.glb.'}
    if cast:
        report.update(fittings=cast,high_triangles=4996950+sum(p['HIGH'] for p in cast['parts']),
            height=f'Signed detail in mm = (value - 0.5) * {2*range_mm}. Paint relief on base; projected HP minus LOW along smooth normal on fittings. Included in Normal; not displacement.',
            finish='Whole-chart integer translations of the Cycles transfers. New fittings baked as isolated HIGH / LOW pairs. Reversed hits replaced from same part before vector filtering.')
    with zipfile.ZipFile(root/'WhiteOak-Materials.zip','w') as pack:
        for i,name in enumerate(NAMES):
            d=root/name
            projection=json.loads(((OUT/name if i else WORK)/'projection.json').read_text())
            files={}
            for path in sorted(d.glob('WhiteOak_*.png')):
                with Image.open(path) as im:assert im.size==(4096,4096)
                files[path.name]=sha(path);pack.write(path,name+'/'+path.name)
            assert len(files)==7
            report['layouts'][name]=dict(uv=i,files=files,bake=projection,coverage=json.loads((d/'coverage.json').read_text()))
        info=json.dumps(report,indent=2)+'\n'
        pack.writestr('manifest.json',info);(root/'manifest.json').write_text(info)
    # A real 2K comparator (all three maps) and the previous Blender bake.
    for name in NAMES:
        for key in ['BaseColor','ORM']:downsample(root/name,key)
        web_normal(root/name,root/name/'normal8.png',range_mm=range_mm)
    if not cast:
        with Image.open(MAPS/'WhiteOak_BaseColor.png') as im:
            im.resize((384,384),Image.Resampling.LANCZOS).save(root/'legacy-atlas.jpg',quality=90)
        web_normal(MAPS,root/'legacy-normal.png',legacy=True)
    print('Exported',report['triangles'],'triangles; 3 complete 4K UV variants')


if __name__=='__main__':package()
