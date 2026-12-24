"""Independent great-circle profile checks on the 25 m projected grids."""
import json,sys
from pathlib import Path
from functools import lru_cache
import numpy as np
from math import pi,cos,log10,sqrt
R=6371008.8
@lru_cache(maxsize=24)
def grids(x,y):
    h=np.load(f'.work/grid/{x}-{y}.npy').astype(np.float32)*.5
    with np.load(f'.work/cover-grid/{x}-{y}.npz') as c:
        return np.stack([h,c["dz"],c["tree"],c["built"],c["water"]])
def sample(lon,lat):
    scale=1024*1024
    x=(lon/360+.5)*scale-.5
    y=(1-np.arcsinh(np.tan(np.radians(lat)))/pi)/2*scale-.5
    out=np.zeros((5,len(x)))
    for i in [0,1]:
        for j in [0,1]:
            a=np.floor(x).astype(int)+i
            b=np.floor(y).astype(int)+j
            tile=a//1024*1024+b//1024
            for k in np.unique(tile):
                mask=tile==k
                p=grids(k//1024,k%1024)
                w=(1-abs(a[mask]-x[mask]))*(1-abs(b[mask]-y[mask]))
                out[:,mask]+=w*p[:,b[mask]%1024,a[mask]%1024]
    return out
def xyz(p):
    lon,lat=np.radians(p)
    return np.array([np.cos(lon)*np.cos(lat),np.sin(lon)*np.cos(lat),np.sin(lat)])
def profile(a,b):
    u,v=xyz(a),xyz(b)
    omega=np.arccos(np.dot(u,v))
    d=omega*R
    f=np.linspace(0,1,round(d/25)+1)
    x,y,z= (np.outer(u,np.sin(omega*(1-f)))+np.outer(v,np.sin(omega*f)))/np.sin(omega)
    lon,lat=np.degrees(np.arctan2(y,x)),np.degrees(np.arcsin(z))
    g,h,t,c,w=sample(lon,lat)
    return d,f,g,h,t,c,w
def details(a,b,rx=4):
    d,f,g,h,t,c,w=profile(a,b)
    bulge=d**2*f*(1-f)/(2*R*4/3)
    fresnel=np.sqrt(.3298*d*f*(1-f))
    ray=(g[0]+4)*(1-f)+(g[-1]+rx)*f-bulge
    def measure(ground):
        mask=(f>0)&(f<1)
        v=np.full(len(f),-np.inf)
        v[mask]=sqrt(2)*(ground[mask]-ray[mask])/fresnel[mask]
        k=v.argmax()
        j=0 if v[k]<-.78 else 6.9+20*log10(v[k]-.1+sqrt((v[k]-.1)**2+1))
        return [round(d*f[k]*.001,2),round(ray[k]-ground[k],1).item(),round(j,1)]
    return dict(km=round(d/1e3,2),ground_m=np.round(g[[0,-1]],1).tolist(),above_m=np.round(h[[0,-1]],1).tolist(),
                forest=np.round(t[[0,-1]]).tolist(),direct=measure(g),surface=measure(g+h),crossing_metres=round(np.sum(ray<g+h)*25),
                near_ground=round(np.sum((ray-g<15)&(f>.01)&(f<.99))*25))
if __name__=='__main__':
    sites=json.loads(Path(sys.argv[1] if len(sys.argv)>1 else '.work/site-live.json').read_text())['sites']
    lookup=lambda text:next((s['lon'],s['lat']) for s in sites if text.lower() in s['name'].lower())
    origin=lookup('prevost')
    print('Columns for direct and surface: obstacle position in km, clearance in m, estimated knife edge loss in dB')
    for name in ['Tolmie Reservoir','Ladner','UBCV//Totem','VE7UBC NORTH','Brenton','Duncan North']:
        print(name,details(origin,lookup(name)))
    for name,loc in {'Duncan':(-123.70806,48.77861),'Lake Cowichan':(-124.05639,48.82583),'Maple Bay':(-123.6136,48.81473),'Ganges':(-123.50047,48.85451),'Gulf':(-123.63,48.95)}.items():
        print(name,details(origin,loc,1.5))
