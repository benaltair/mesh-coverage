"""Align surface elevations and class fractions with the 25 m working DEM."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import rasterio as rio
from rasterio.warp import reproject, transform_bounds
from rasterio.transform import Affine
from rasterio.enums import Resampling
from rasterio.windows import Window,from_bounds
from build_terrain import EDGE,TMP,X0,Y0,X1,Y1

CACHE=Path('.work/cover-grid')
CACHE.mkdir(parents=True,exist_ok=True)

def sources(patterns):
    for pattern in patterns:
        for name in sorted(Path('.work').glob(pattern)):
            with rio.open(name) as src:
                yield name,transform_bounds(src.crs,"EPSG:3857",*src.bounds,densify_pts=32)
SURFACE=list(sources(['terrain/surface_2_*.tif','terrain/surface_1_*.tif']))
CLASSES=list(sources(['cover/N*.tif']))
def process(job):
    x,y=job
    dest=CACHE/f'{x}-{y}.npz'
    if dest.exists():return
    size=2*EDGE/1024;n=1024
    tr=Affine(size/n,0,-EDGE+x*size,0,-size/n,EDGE-y*size)
    box=rio.transform.array_bounds(n,n,tr)
    def relevant(b):
        return b[0]<box[2] and b[2]>box[0] and b[1]<box[3] and b[3]>box[1]
    dem=np.load(TMP/f'{x}-{y}.npy').astype('float32')*.5
    surface=np.zeros((n,n),np.float32)
    fractions=np.zeros((3,n,n),np.uint8)
    with rio.Env(GDAL_CACHEMAX=130*1024*1024):
        for file,b in SURFACE:
            if not relevant(b):continue
            with rio.open(file) as src:
                ds=np.full_like(surface,-32768)
                reproject(source=rio.band(src,1),destination=ds,dst_transform=tr,dst_crs='EPSG:3857',dst_nodata=-32768,resampling=Resampling.bilinear)
                np.copyto(surface,ds*.5,where=ds>-200)
        for file,b in CLASSES:
            if not relevant(b):continue
            with rio.open(file) as src:
                win=from_bounds(*transform_bounds('EPSG:3857',src.crs,*box),src.transform)
                win=Window(int(np.floor(win.col_off))-2,int(np.floor(win.row_off))-2,int(win.width)+6,int(win.height)+6)
                cls=src.read(1,window=win,boundless=True,fill_value=0)
                mask=np.stack([(cls==c).astype('uint8')*100 for c in (10,50,80)])
                mix=np.zeros_like(fractions)
                reproject(source=mask,destination=mix,src_transform=src.window_transform(win),src_crs=src.crs,
                          dst_transform=tr,dst_crs='EPSG:3857',resampling=Resampling.average)
                fractions=np.minimum(fractions+mix,100)
    # Subtract the two compatible height surfaces. Retain the fractions
    # independently so vegetation is never added again to the border DSM.
    height=np.rint(np.clip(surface-dem,0,55)).astype('uint8')
    height[(dem<.25)|(fractions[2]>=60)]=0
    with dest.with_suffix('.part').open('wb') as f:
        np.savez_compressed(f,dz=height,tree=fractions[0],built=fractions[1],water=fractions[2])
    dest.with_suffix('.part').replace(dest)

if __name__=='__main__':
    assert len(SURFACE)>=47 and len(CLASSES)>=8,(len(SURFACE),len(CLASSES))
    jobs=[(x,y) for x in range(X0,X1) for y in range(Y0,Y1)]
    jobs.sort(key=lambda p:(p[0]-160)**2+(p[1]-352)**2)
    with ThreadPoolExecutor(max_workers=2) as pool:
        for i,_ in enumerate(pool.map(process,jobs)):
            if i%20==0:print('Surface tiles',i+1,flush=True)
