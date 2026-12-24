"""Retrieve only the WorldCover windows intersecting the prediction footprint."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import math
import time
import rasterio as rio
from rasterio.windows import from_bounds, Window, intersection
from rasterio.warp import transform_bounds
from rasterio.enums import Resampling
from download_terrain import ENV
URL='https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{}W{:03d}_Map.tif'
CACHE=Path('.work/cover')
W,S,E,N=-128.69,47.03,-120.92,51.63

def extract(job):
    lat,west=job
    url=URL.format(lat,west)
    dest=CACHE/f'N{lat}W{west}.tif'
    if dest.exists():return
    for attempt in range(3):
        try:
            with rio.Env(**ENV), rio.open(url) as src:
                win=intersection(from_bounds(W,S,E,N,src.transform),Window(0,0,src.width,src.height))
                # Keep exact class samples for forest / building fractions.
                x0=math.floor(win.col_off); y0=math.floor(win.row_off)
                win=Window(x0,y0,math.ceil(win.col_off+win.width)-x0,math.ceil(win.row_off+win.height)-y0)
                profile=dict(driver='GTiff',width=int(win.width),height=int(win.height),count=1,
                             dtype='uint8',compress='DEFLATE',crs=src.crs,nodata=0,
                             transform=src.window_transform(win),tiled=True,blockxsize=512,blockysize=512)
                tmp=dest.with_suffix('.tmp')
                with rio.open(tmp,'w',**profile) as out:
                    for j in range(0,int(win.height),2048):
                        h=min(2048,int(win.height)-j)
                        data=src.read(1,window=Window(x0,y0+j,win.width,h))
                        out.write(data,1,window=Window(0,j,win.width,h))
                tmp.replace(dest)
                print(dest,'MB',round(dest.stat().st_size/1e6,2),flush=True)
                return
        except Exception as exc:
            if '404' in str(exc) and west==129 and lat==45:
                print('ocean',job,flush=True);return
            print('retry',job,str(exc)[:160],flush=True)
            if attempt==2:raise
            time.sleep(4)
if __name__=='__main__':
    CACHE.mkdir(parents=True,exist_ok=True)
    jobs=[(lat,w) for lat in (48,51,45) for w in (126,123,129)]
    with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(extract,jobs))
