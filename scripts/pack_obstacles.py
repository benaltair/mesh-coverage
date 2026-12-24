"""One byte per terrain cell, including a 3-bit wooded fraction.

Height is estimated from the difference between the co-registered Canadian
surface and bare-earth products. Border areas already using a surface model
must not have their full canopy height added twice.
"""
from pathlib import Path
import gzip,math
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from build_terrain import OUT,TMP,N,X0,X1,Y0,Y1
from build_cover import CACHE
DEST=Path('public/obstacles/v1')

def process(item):
    x,y=item
    terrain=np.load(TMP/f'{x}-{y}.npy')
    with np.load(CACHE/f'{x}-{y}.npz') as c:
        above,forest,urban,water=(c[key].astype('float32') for key in ('dz','tree','built','water'))
    def avg(a):
        return a.reshape(N,2,N,2).mean((1,3),dtype=np.float32)
    dz,t,b,w,g=map(avg,(above,forest,urban,water,terrain))
    # Fraction is used for attenuation. Don't multiply mixed-pixel canopy
    # height by the tree fraction a second time. Remove large edge artifacts.
    trees=np.rint(np.clip(t/100,0,1)*7)
    forestheight=np.clip(np.rint(dz/np.maximum(.68,np.sqrt(t*.01))),0,31)
    # Only tree-class cells with a measurable height use the forest model.
    trees[(t<10)|(forestheight<2)]=0
    # The highest 25 m subcell is more representative of surrounding
    # rooftops than the average of roofs and streets. Scale that height
    # down in mixed cells and never infer a rooftop from land class alone.
    peak=above.reshape(N,2,N,2).max((1,3))
    rooftops=np.where((b>=18)&(dz>=1),np.clip(np.rint(peak*np.clip(b/68,.25,1)),0,20),0)
    # Urban cells can contain street trees. Use the dominant local cover,
    # so tree penetration and terminal-building losses are not stacked.
    trees[(b>=36)&(b>t)&(rooftops>=2)]=0
    h=np.where(trees>0,forestheight,rooftops)
    encoded=(h+32*trees).astype('uint8')
    encoded[(w>45)|(g<1)]=0
    write(10,x,y,encoded)

def write(z,x,y,encoded):
    dest=DEST/str(z)
    dest.mkdir(parents=True,exist_ok=True)
    (dest/f'{x}-{y}.bin').write_bytes(gzip.compress(encoded.tobytes(),compresslevel=5,mtime=0))

def reduce(item):
    z,x,y=item
    data=np.zeros((N*2,N*2),np.uint8)
    for i in range(2):
        for j in range(2):
            f=DEST/f'{z+1}/{2*x+i}-{2*y+j}.bin'
            if f.exists():data[j*N:j*N+N,i*N:i*N+N]=np.frombuffer(gzip.decompress(f.read_bytes()),np.uint8).reshape(N,N)
    h=(data&31).astype('float32');density=(data>>5).astype('float32')
    def avg(a):return a.reshape(N,2,N,2).mean((1,3),dtype=np.float32)
    frac=avg(density)
    height=avg(h*density)/np.maximum(frac,.01)
    zone=np.where(frac<.5,avg(h*(density==0)),height)
    write(z,x,y,(np.rint(zone)+np.rint(frac)*32).astype('uint8'))
if __name__=='__main__':
    with ThreadPoolExecutor(max_workers=3) as pool:
        work=[(x,y) for x in range(X0,X1) for y in range(Y0,Y1)]
        work.sort(key=lambda p:(p[0]-160)**2+(p[1]-352)**2)
        for i,_ in enumerate(pool.map(process,work)):
            if i%80==0:print(i,flush=True)
        for z in (9,8,7):
            s=2**(z-10)
            list(pool.map(reduce,[(z,x,y) for x in range(math.floor(X0*s),math.ceil(X1*s)) for y in range(math.floor(Y0*s),math.ceil(Y1*s))]))
            print(z,'done',flush=True)
