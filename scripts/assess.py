"""Report spatial differences only. These are not measured link success rates."""
import json
import numpy as np
from pathlib import Path
for path in sorted(Path('.work/assessment').glob('*.json')):
    d=json.loads(path.read_text())
    r=d['r']
    w,h,x,y=[r[k] for k in ('w','h','x','y')]
    grids={k:np.zeros((h,w),np.float32) for k in ['tree','built','water','dz']}
    for tx in range(x//512,(x+w-1)//512+1):
        for ty in range(y//512,(y+h-1)//512+1):
            ox,oy=tx*512-x,ty*512-y
            with np.load(f'.work/cover-grid/{tx}-{ty}.npz') as z:
                for k,g in grids.items():
                    cl=z[k].reshape(512,2,512,2).mean((1,3))
                    a,b,c,e=max(ox,0),max(oy,0),min(ox+512,w),min(oy+512,h)
                    g[b:e,a:c]=cl[b-oy:e-oy,a-ox:c-ox]
    def data(ext='.raw'):
        arr=np.fromfile(path.with_suffix(ext),dtype=np.uint8).reshape(h,w).astype(float)
        return arr/3-135
    elev=np.fromfile(path.with_suffix('.elevation'),dtype=np.int16).reshape(h,w)
    tree,urban,water,dz=grids.values()
    land=water<20
    test=land & (elev<200)
    current=data()
    old=data('.before') if d['previous'] else None
    print(path.stem,'- bins, old>-121, old>-94, now >-121, -115, -111, -107, -100, -94, -88, -76 (percent of pixels)')
    for k,mask in [('land <200m',test),('forest',test&(tree>=65)),('built',test&(urban>=55)),('open',test&(tree<15)&(urban<15)),('water',water>=90)]:
        if mask.sum()<50:continue
        values=[(old[mask]>t).mean()*100 for t in [-121,-94]] if old is not None else []
        values.extend((current[mask]>t).mean()*100 for t in [-121,-115,-111,-107,-100,-94,-88,-76])
        print('%-11s %7d'%(k,mask.sum()),' '.join('%5.1f'%v for v in values))
