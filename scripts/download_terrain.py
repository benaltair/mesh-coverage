"""Fetch only the needed windows of the open NRCan MRDEM, plus border infill."""
from concurrent.futures import ThreadPoolExecutor
import sys
import math
import os
from pathlib import Path
import time
import numpy as np
import rasterio as rio
from rasterio.warp import transform_bounds,transform
from rasterio.windows import Window, bounds
from rasterio.transform import Affine
from rasterio.enums import Resampling
import requests

CACHE = Path(".work/terrain")
SURFACE='--surface' in sys.argv
CAN = "https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-"+('dsm' if SURFACE else 'dtm')+".tif"
GLO = "https://copernicus-dem-90m.s3.amazonaws.com/{name}/{name}.tif"
HDR = {"User-Agent": "CowichanMeshCoverage/1.0 (+https://mesh.cowichan.org/coverage)"}
FULL = (-128.72,47.94,-120.90,51.66)
CORE = (-125.41,48.13,-122.11,49.72)
ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
           GDAL_HTTP_TIMEOUT="90", GDAL_HTTP_MAX_RETRY="2", GDAL_HTTP_RETRY_DELAY="3",
           GDAL_HTTP_MULTIPLEX="YES",GDAL_HTTP_MULTIRANGE="YES",GDAL_HTTP_USERAGENT=HDR["User-Agent"],
           GDAL_CACHEMAX=196*1024*1024)
def canada_jobs():
    with rio.Env(**ENV), rio.open(CAN) as src:
        print("Canada",src.crs,src.transform,src.block_shapes,src.nodata,flush=True)
        for scale,extent in [(1,CORE),(2,FULL)]:
            win=src.window(*transform_bounds("EPSG:4326",src.crs,*extent))
            n=2048*scale
            for y in range(math.floor(win.row_off/n)*n,math.ceil(win.row_off+win.height),n):
                for x in range(math.floor(win.col_off/n)*n,math.ceil(win.col_off+win.width),n):
                    if x<0 or y<0:continue
                    box=transform_bounds(src.crs,"EPSG:4326",*bounds(Window(x,y,n,n),src.transform))
                    if not (box[0]<extent[2] and box[1]<extent[3] and box[2]>extent[0] and box[3]>extent[1]):continue
                    yield 'surface' if SURFACE else 'ca',scale,x,y

def canada(scale,x,y,dest):
    with rio.Env(**ENV),rio.open(CAN) as src:
        w=Window(x,y,2048*scale,2048*scale)
        arr=src.read(1,window=w, out_shape=(2048,2048),resampling=Resampling.average)
        tr=src.window_transform(w)*Affine.scale(scale)
        # Store 0.5 m vertical increments, separate sentinel for no-data.
        z=np.where((arr<-250)|(~np.isfinite(arr)), -32768, np.rint(2*arr)).astype('int16')
        with rio.open(dest,'w',driver='GTiff',width=2048,height=2048,count=1,dtype='int16',crs=src.crs,transform=tr,
                      nodata=-32768,tiled=True,compress="DEFLATE",predictor=2) as f:f.write(z,1)
def copernicus(lat,lon,dest):
    name=f"Copernicus_DSM_COG_30_N{lat:02d}_00_W{-lon:03d}_00_DEM"
    resp=requests.get(GLO.format(name=name),headers=HDR,timeout=75)
    if resp.status_code==404: # ocean
        dest.with_suffix('.ocean').touch()
        return
    resp.raise_for_status(); dest.write_bytes(resp.content)
    with rio.open(dest) as t:assert t.crs.to_epsg()==4326
def do_job(job):
    dest=CACHE/('_'.join(map(str,job))+'.tif')
    if dest.exists() or dest.with_suffix('.ocean').exists():return
    tmp=dest.with_suffix('.tmp')
    for i in range(4):
        try:
            if job[0] in ['ca','surface']:canada(*job[1:],tmp)
            else:copernicus(*job[1:],tmp)
            if tmp.exists():tmp.replace(dest)
            print(dest.name,round(dest.stat().st_size/1e6,1) if dest.exists() else 'water',flush=True)
            return
        except Exception as e:
            print(job,e,flush=True)
            if i>=3:raise
            time.sleep(i*4+2)

if __name__=='__main__':
    CACHE.mkdir(parents=True,exist_ok=True)
    jobs=list(canada_jobs())
    if not SURFACE:jobs+=[('glo',lat,lon) for lat in (47,48,49) for lon in range(-126,-120) if lat==47 or lon>=-125]
    print(len(jobs),'windows',flush=True)
    with ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(do_job,jobs))
