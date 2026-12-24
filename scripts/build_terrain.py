"""Export aligned terrain and shaded relief for the public web client.

Pyramid z10 x=146..167 y=340..359. Each 512-pixel tile is ~50 m/cell at
Duncan. Use 30 m source ground in the core, a 60 m overview in the outer
region and lower-resolution Copernicus infill beyond Canadian coverage.
"""
import gzip
import math
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import sys
import numpy as np
import rasterio as rio
from rasterio.warp import reproject, transform_bounds
from rasterio.enums import Resampling
from rasterio.transform import Affine,from_bounds
from PIL import Image
from scipy.ndimage import gaussian_filter
from download_terrain import CACHE

EDGE=20037508.342789244
OUT=Path('public/terrain/v1')
TMP=Path('.work/grid')
X0,Y0,X1,Y1=146,340,168,360
N=512

def sources():
    for pat,scale in [('glo_*.tif',1),('ca_2_*.tif',0.5),('ca_1_*.tif',0.5)]:
        for name in sorted(CACHE.glob(pat)):
            with rio.open(name) as src:
                yield name,scale,transform_bounds(src.crs,"EPSG:3857",*src.bounds,densify_pts=32)

def derive(x,y,z,grid):
    """Multi-scale oblique illumination. The extra border keeps derivatives continuous."""
    name=OUT/f'{z}/{x}-{y}'
    name.parent.mkdir(parents=True,exist_ok=True)
    zmetres=2*EDGE/(N*2**z)/math.cosh((1-2*(y+.5)/2**z)*math.pi)
    core=grid[8:-8,8:-8]
    if 7<=z<=10 and '--shade' not in sys.argv:
        encoding(name,core)
    # Fade the relief only at the outer edge of the regional overview.
    # Outside the model, the vector basemap continues to provide context.
    opacity=1
    if z<7:
        s=N*2**(z-10)
        a=np.arange(N)+.5
        dx=np.minimum(x*N+a-X0*s,X1*s-x*N-a)
        dy=np.minimum(y*N+a-Y0*s,Y1*s-y*N-a)
        frac=np.clip(np.minimum(dx[None,:],dy[:,None])/(s*1.5),0,1)
        opacity=frac*frac*(3-2*frac)
    shade_overlay(name,grid,zmetres,opacity)
    if '--shade' in sys.argv:return
    background(name,grid,zmetres,core,opacity)

def shade_overlay(name,grid,spacing,opacity):
    """Directional light over the signal layer. Transparent on level terrain."""
    smooth=gaussian_filter(grid,1.35)
    low=gaussian_filter(grid,3.2)
    dy,dx=np.gradient(.65*grid+.35*smooth,spacing)
    weights=(.78*dx+.59*dy)+.42*(grid-low)/spacing
    light=np.tanh(weights*2.8)
    dark=np.clip(-light+.13*(np.abs(dx)+np.abs(dy)),0,1)
    glaze=np.clip(light,0,1)
    # Transparent quantized two-ink hillshade with a restrained highlight.
    rgba=np.empty((*light.shape,4),dtype=np.uint8)
    rgba[:,:,:3]=np.where((light>0)[:,:,None],[212,240,226],[0,10,23])
    rgba[:,:,3]=(np.rint((145*dark+68*glaze)/8)*8).clip(0,184).astype(np.uint8)
    rgba[8:-8,8:-8,3]=(rgba[8:-8,8:-8,3]*opacity).astype(np.uint8)
    out=Image.fromarray(rgba[8:-8,8:-8])
    out.save(name.with_suffix('.shade.webp'),lossless=True,method=2)

def encoding(name,core):
    dem=np.rint(core).astype('<i2')
    # Paeth-style planar prediction compresses slopes and leaves the wire format simple.
    diff=dem.copy()
    diff[1:]-=diff[:-1].copy()
    diff[:,1:]-=diff[:,:-1].copy()
    # Zigzag and split byte planes. Browser reverses both operations exactly.
    zig=((diff<<1)^(diff>>15)).astype('uint16')
    raw=(zig & 255).astype('uint8').tobytes()+(zig>>8).astype('uint8').tobytes()
    name.with_suffix('.bin').write_bytes(gzip.compress(raw,compresslevel=6,mtime=0))
def background(name,grid,zmetres,core,opacity):
    def illumination(arr,power):
        dy,dx=np.gradient(arr,zmetres/power)
        slope=dx**2+dy**2
        light=(.6*dy+.80*dx+.53)/np.sqrt(1.28*(1+slope))
        return light-.47, np.sqrt(slope)
    light,sl=illumination(gaussian_filter(grid,.56),2.5)
    contour,_=illumination(gaussian_filter(grid,2.3),3.1)
    v=(light*.64+contour*.36)[8:-8,8:-8]
    v+=.11*np.minimum(1,sl[8:-8,8:-8])
    t=np.clip((core-100)/900,0,1)
    base=np.array([23.,42.,35.],dtype=np.float32)
    highlight=np.array([96.,110.,102.],dtype=np.float32)
    shade=base+t[:,:,None]*[12.,4.,10.]+v[:,:,None]*np.where(v[:,:,None]>0,highlight,[24.,34.,26.])
    shade[core<.55]=[3,27,42]
    image=Image.fromarray(np.clip(shade,4,175).astype(np.uint8))
    if not np.isscalar(opacity): image.putalpha(Image.fromarray((opacity*255).astype(np.uint8)))
    image.save(name.with_suffix('.webp'),quality=84,method=3)

def tile(job):
    x,y=job
    dst=TMP/f'{x}-{y}.npy'
    if dst.exists():return
    size=2*EDGE/1024
    n=N*2
    tr=Affine(size/n,0,-EDGE+x*size,0,-size/n,EDGE-y*size)
    left,bottom,right,top=rio.transform.array_bounds(n,n,tr)
    values=np.full((n,n),-32768,dtype=np.float32)
    with rio.Env(GDAL_CACHEMAX=160*1024*1024):
        for file,scale,(w,s,e,b) in SOURCE:
            if w>=right or s>=top or e<=left or b<=bottom: continue
            with rio.open(file) as src:
                data=np.full_like(values,-32768)
                reproject(source=rio.band(src,1),destination=data,dst_transform=tr,
                          dst_crs="EPSG:3857",dst_nodata=-32768,resampling=Resampling.bilinear)
                np.copyto(values,data*scale,where=data>-200)
    if np.any(values<-200):
        val=(values<-200).mean()
        if val>.01:print('ocean or missing',x,y,round(val,3),flush=True)
    values=np.clip(values,0,5000)
    tmp=dst.with_suffix('.partial')
    with tmp.open('wb') as f:np.save(f,np.rint(values*2).astype('<i2'))
    tmp.replace(dst)

def process(job):
    z,x,y=job
    k=2**(11-z)
    if z==11 and not (310<=x<331 and 695<=y<711):return
    if (OUT/f'{z}/{x}-{y}.webp').exists() and '--force' not in sys.argv and '--shade' not in sys.argv:return
    x0=(x*N-8)*k;y0=(y*N-8)*k
    w=(N+16)*k
    # Average aligned blocks from the projected 25 m grid without materializing the mosaic.
    n=N*2
    result=np.zeros((N+16,N+16),np.float32)
    for i in range(max(X0,x0//n),min(X1,(x0+w-1)//n+1)):
        for j in range(max(Y0,y0//n),min(Y1,(y0+w-1)//n+1)):
            src=np.load(TMP/f'{i}-{j}.npy',mmap_mode='r')
            l=max(i*n,x0); r=min((i+1)*n,x0+w)
            t=max(j*n,y0); b=min((j+1)*n,y0+w)
            cut=src[t-j*n:b-j*n,l-i*n:r-i*n]
            a=cut.reshape((b-t)//k,k,(r-l)//k,k).mean((1,3),dtype=np.float32)*.5
            result[(t-y0)//k:(b-y0)//k,(l-x0)//k:(r-x0)//k]=a
    derive(x,y,z,result)

if __name__=='__main__':
    TMP.mkdir(parents=True,exist_ok=True);OUT.mkdir(parents=True,exist_ok=True)
    SOURCE=list(sources())
    assert len(SOURCE)>=58, 'Run download_terrain.py first'
    jobs=[(x,y) for x in range(X0,X1) for y in range(Y0,Y1)]
    jobs.sort(key=lambda p:(p[0]-160)**2+(p[1]-352)**2)
    with ThreadPoolExecutor(max_workers=3) as pool:
        for i,_ in enumerate(pool.map(tile,jobs)):
            if i%40==0:print('Reprojected',i+1,flush=True)
        for z in [9,8,7,6,5,4,10,11]:
            ratio=2**(z-10)
            tasks=[(z,x,y) for x in range(math.floor(X0*ratio),math.ceil(X1*ratio))
                   for y in range(math.floor(Y0*ratio),math.ceil(Y1*ratio))]
            list(pool.map(process,tasks));print('Level',z,'done',flush=True)
