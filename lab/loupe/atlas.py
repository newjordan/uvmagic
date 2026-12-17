"""Whole-chart, no-rotation 4K pages, rebaked from the White Oak sculpt."""
from pathlib import Path
import sys
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'blender'))
import project
from unwrap import WORK, SIDE, ROOT, intersections, sha
from runtime import exported
import tripo

OUT=ROOT/'loupe'
NAMES=('body','horse','knight')


def weights(pos, name):
    def spot(center,radii):
        return np.exp(-np.sum(((pos-center)/radii)**2,axis=1))
    if name=='horse':
        return (spot([-.17,.61,.07],[.047,.044,.035])
                +.56*spot([-.18,.563,.071],[.042,.03,.031])
                +.28*spot([-.112,.608,.051],[.062,.07,.052]))
    return (spot([.016,.648,.019],[.031,.037,.031])
            +.28*spot([.057,.547,.079],[.067,.082,.039])
            +.17*spot([.043,.704,.009],[.056,.047,.054]))


def pack(mesh,chart,name):
    # Never introduce seams or rotate a tangent basis. Rank by a blend of
    # peak and mean paint demand to avoid spending a sheet on an outlier.
    xy=mesh.uv*SIDE
    lo=np.full((chart.max()+1,2),np.inf);hi=-lo
    np.minimum.at(lo,chart,xy);np.maximum.at(hi,chart,xy)
    peak=np.zeros(len(lo));w=weights(mesh.pos/10,name)
    np.maximum.at(peak,chart,w)
    demand=.73*np.bincount(chart,w)/np.bincount(chart)+.27*peak
    pad=np.where(demand>.04,7,3)
    def boxes(gain):
        scale=.58+demand*gain
        sizes=np.ceil((hi-lo)*scale[:,None]).astype(int)+2*pad[:,None]
        return sizes,scale
    # Largest first, then first fit into horizontal shelves. Bisection
    # maximizes zoom, including both margins in each rectangle's budget.
    def fit(gain):
        sizes,scale=boxes(gain)
        if sizes.max()>SIDE or np.prod(sizes,axis=1).sum()>SIDE**2:return None
        origin=np.empty_like(lo);shelves=[];y=0
        for i in np.argsort(-sizes[:,1],kind='stable'):
            width,height=map(int,sizes[i])
            for shelf in shelves:
                if shelf[0]+width<=SIDE:break
            else:
                if y+height>SIDE:return None
                shelf=[0,y];shelves.append(shelf);y+=height
            origin[i]=shelf;shelf[0]+=width
        return origin+pad[:,None],scale
    low,high=0.,14.
    for _ in range(10):
        gain=(low+high)/2
        if fit(gain) is None:high=gain
        else:low=gain
    origin,scale=fit(low)
    uv=((origin[chart]+(xy-lo[chart])*scale[chart,None])/SIDE).astype('f')
    assert np.all((uv>0)&(uv<1))
    a,b,c=uv[mesh.faces].transpose(1,0,2)
    areas=np.cross(b-a,c-a)*.5
    assert (areas>0).all() and not len(intersections(uv[mesh.faces])[0])
    print(name,'peak linear gain',round(scale.max(),2),'coverage',round(float(areas.sum()),3))
    for k,pt in [('eye',[-.1734,.6132,.072]),('bit',[-.176,.567,.077]),('helm',[.018,.649,.028]),('shield',[.066,.54,.077])]:
        ix=np.linalg.norm(mesh.pos/10-pt,axis=1)<.014
        print(k,np.percentile(scale[chart[ix]],[20,50,90]).round(2))
    return uv,scale


def prepare():
    mesh=exported()
    chart=tripo.groups(mesh,np.arange(len(mesh.pos)))
    raw=np.load(WORK/'target.npz')
    assert np.array_equal(raw['pos'][raw['faces']]*10,mesh.pos[mesh.faces])
    assert np.max(abs(raw['uv']-mesh.uv[mesh.faces]))<1e-6
    for name in NAMES:
        folder=OUT/name;folder.mkdir(exist_ok=True,parents=True)
        if name=='body':
            uv,scale=mesh.uv,np.ones(chart.max()+1)
        else:uv,scale=pack(mesh,chart,name)
        labels=chart[mesh.faces]
        assert np.all(labels==labels[:,:1])
        np.savez(folder/'target.npz',pos=raw['pos'],faces=raw['faces'],uv=uv[mesh.faces],
                 chart=labels[:,0],density=scale[labels[:,0]].astype('f'))
        uv.tofile(folder/'uv.bin')
    (OUT/'geometry.bin').write_bytes(b''.join(a.tobytes() for a in
        [mesh.pos,mesh.normal,mesh.tangent,mesh.faces]))


def bake(name):
    folder=OUT/name
    scene=project.setup()
    hp,lp,_=project.objects(scene)
    target=np.load(folder/'target.npz')
    lp.data.uv_layers.active.data.foreach_set('uv',project.texcoords(target['uv']).ravel())
    lp.data.update()
    # Only the destination changes. Write passes away from the previous test.
    project.transfer(scene,hp,lp,destination=folder)


if __name__=='__main__':
    if len(sys.argv)==1:prepare()
    else:
        for item in sys.argv[1:]:
            if item not in NAMES[1:]:raise ValueError(item)
            bake(item)
