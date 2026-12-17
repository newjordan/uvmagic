"""Consume Blender's actual low-only GLB, including its split loop vertices."""
import json
import struct
from types import SimpleNamespace

import numpy as np
from PIL import Image

from unwrap import ROOT, WORK, RELEASE, MAPS, SIDE, SOURCE, sha
import tripo

FIELD = ROOT/'input'
MODEL = RELEASE/'WhiteOak.glb'


def exported(repair=False):
    data=bytearray(MODEL.read_bytes())
    magic,version,size,n,kind=struct.unpack_from('<4s4I',data)
    assert (magic,version,size,kind)==(b'glTF',2,len(data),0x4e4f534a)
    doc=json.loads(data[20:20+n])
    assert doc['nodes'][0]['extras']['baked_from']==sha(SOURCE)
    primitive,=doc['meshes'][0]['primitives']
    material,=doc['materials']
    pbr=material['pbrMetallicRoughness']
    assert material['occlusionTexture']==pbr['metallicRoughnessTexture']
    for field,name in [(pbr['baseColorTexture'],'BaseColor'),(material['normalTexture'],'Normal'),
                       (pbr['metallicRoughnessTexture'],'ORM')]:
        image=doc['images'][doc['textures'][field['index']]['source']]
        view=doc['bufferViews'][image['bufferView']]
        start=n+28+view.get('byteOffset',0)
        assert data[start:start+view['byteLength']]==(MAPS/f'WhiteOak_{name}.png').read_bytes()

    def read(key):
        idx=primitive['indices'] if key=='indices' else primitive['attributes'][key]
        acc=doc['accessors'][idx];view=doc['bufferViews'][acc['bufferView']]
        shape={'VEC3':3,'VEC2':2,'VEC4':4,'SCALAR':1}[acc['type']]
        dtype={5126:'<f4',5125:'<u4',5123:'<u2'}[acc['componentType']]
        assert 'byteStride' not in view
        offset=n+28+view.get('byteOffset',0)+acc.get('byteOffset',0)
        return np.frombuffer(data,dtype,count=acc['count']*shape,offset=offset).reshape(-1,shape)

    pos,normal,uv,tan,idx=map(read,['POSITION','NORMAL','TEXCOORD_0','TANGENT','indices'])
    faces=idx.reshape(-1,3).astype('<u4')
    assert len(pos)==len(normal)==len(uv)==len(tan) and faces.max()<len(pos)
    assert all(np.isfinite(a).all() for a in [pos,normal,uv,tan])
    assert np.allclose(np.linalg.norm(normal,axis=1),1,atol=1e-6)
    assert 0<uv.min()<uv.max()<1
    if repair:
        # The exporter can return zero tangents on tiny slivers, even with
        # valid UV area. Reconstruct dP/du there and orthonormalize against
        # the exported smooth normals. Preserve Mikk's original handedness.
        t=tan[:,:3].astype('d');norm=normal.astype('d')
        bad=np.linalg.norm(t,axis=1)<1.e-6
        if bad.any():
            tri=faces[bad[faces].any(1)]
            a,b,c=np.moveaxis(pos[tri].astype('d'),1,0)
            u,v,w=np.moveaxis(uv[tri].astype('d'),1,0)
            gradient=(b-a)*(w-u)[:,1:]-(c-a)*(v-u)[:,1:]
            assert (np.cross(v-u,w-u)>0).all()
            for i in np.flatnonzero(bad):
                options=gradient[(tri==i).any(1)]
                t[i]=options[np.linalg.norm(np.cross(options,norm[i]),axis=1).argmax()]
        t-=norm*((norm*t).sum(1)/(norm*norm).sum(1))[:,None]
        tan[:,:3]=t/np.linalg.norm(t,axis=1)[:,None]
        print('dP/du fallbacks:',int(bad.sum()))
    assert np.allclose(np.linalg.norm(tan[:,:3],axis=1),1,atol=1e-6)
    assert np.abs((tan[:,:3]*normal).sum(1)).max()<1.e-6 and (abs(tan[:,3])==1).all()
    if repair:MODEL.write_bytes(data)
    return SimpleNamespace(pos=pos,normal=normal,uv=uv,tangent=tan,faces=faces)


def pages():
    FIELD.mkdir(exist_ok=True)
    report=json.loads((RELEASE/'bake.json').read_text())
    assert report['sha256'][MODEL.name]==sha(MODEL)
    mesh=exported()
    assert len(mesh.faces)==report['low_triangles']
    with Image.open(MAPS/'WhiteOak_BaseColor.png') as im:
        image=im.convert('RGB')
    image.resize((2048,2048),Image.Resampling.LANCZOS).save(FIELD/'oak-2.png',compress_level=1)
    (FIELD/'oak.mesh').write_bytes(b''.join(a.tobytes() for a in
        [mesh.pos,mesh.normal,mesh.uv,mesh.faces,mesh.tangent]))
    labels=tripo.groups(mesh,np.arange(len(mesh.pos)))
    data=np.column_stack((mesh.pos/10,mesh.uv*SIDE))
    lo=np.full((labels.max()+1,5),np.inf);hi=-lo
    np.minimum.at(lo,labels,data);np.maximum.at(hi,labels,data)
    centers=(lo[:,:3]+hi[:,:3])*.5
    def score(center,radius):return np.sum(((centers-center)/radius)**2,axis=1)
    regions={
        'horse':score([-.164,.598,.049],[.106,.102,.068]),
        'knight':np.minimum(score([.020,.650,.016],[.068,.082,.057]),
                            score([.061,.543,.085],[.071,.077,.038])),
    }
    layouts=[]
    for name,priority in regions.items():
        page,coords=tripo.pack_charts(image,mesh.uv,labels,lo[:,3:],hi[:,3:],priority,sparse=True)
        moved=coords[:,0]<=1
        assert moved.any() and (moved[mesh.faces]==moved[mesh.faces[:,0:1]]).all()
        page.save(FIELD/(name+'.png'),compress_level=1)
        print(name,int(moved.sum()),'full-density vertices of',len(labels))
        layouts.append(coords)
    np.column_stack(layouts).astype('<f4').tofile(FIELD/'oak.uv')
    files={name:FIELD/name for name in ('oak.mesh','oak.uv','oak-2.png','horse.png','knight.png')}
    files.update({'oak-4.png':MAPS/'WhiteOak_BaseColor.png','normal.png':MAPS/'WhiteOak_Normal.png',
                  'orm.png':MAPS/'WhiteOak_ORM.png'})
    manifest=dict(source=report['source'],hero=sha(MODEL),baked=True,regions=list(regions),count=len(mesh.pos),
                  triangles=len(mesh.faces),hashes={name:sha(file) for name,file in files.items()})
    (FIELD/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')


if __name__=='__main__':
    pages()
