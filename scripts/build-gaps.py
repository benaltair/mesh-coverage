"""Build a small, place-based index of populated cells. No RF predictions here."""
from pathlib import Path
import gzip
import json
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from scipy.spatial import cKDTree
from scipy.ndimage import maximum_filter

CACHE = Path('.work')
WORLD = 512 * 2**10
EARTH = 40075016.68557849
KINDS = ('City','Town','Village','District Municipality','Resort Municipality',
         'First Nation Village','Community','Locality')

def project(lon, lat):
    return np.column_stack(((lon+180)/360*WORLD,
                            (1-np.arcsinh(np.tan(np.radians(lat)))/np.pi)*WORLD/2))

def population():
    # Only read the BC window. Constrained WorldPop 2024, units per cell.
    with rasterio.open(CACHE/'can-pop-2024.tif') as src:
        assert src.crs.to_epsg()==4326
        window=from_bounds(-128.67,47.045,-120.94,51.615,src.transform).round_offsets().round_lengths()
        values=src.read(1,window=window)
        r,c=np.where((values>=.25)&(values<100000)&np.isfinite(values))
        lon,lat=src.window_transform(window)*(c+.5,r+.5)
        xy=np.floor(project(lon,lat)).astype(np.int32)
        pop=values[r,c]
    ids=(xy[:,0]//512)*1024+xy[:,1]//512
    built=np.zeros(len(xy),dtype=np.float32)
    dry=np.zeros(len(xy),dtype=bool)
    for key in np.unique(ids):
        a,b=divmod(int(key),1024)
        with np.load(CACHE/'cover-grid'/f'{a}-{b}.npz') as tiles:
            def grid(name):return tiles[name].reshape(512,2,512,2).mean(axis=(1,3))
            water=grid('water')
            buildings=maximum_filter(grid('built'),size=3)
        q=np.flatnonzero(ids==key)
        u,v=xy[q].T%512
        dry[q]=water[v,u]<30
        built[q]=buildings[v,u]
    keep=dry&(built>=8)
    return xy[keep],pop[keep],built[keep]

def main():
    points,weight,built=population()
    names=[row for row in json.loads(Path('public/places.json').read_text()) if row[1] in KINDS]
    centers=project(*np.array([row[2:] for row in names]).T)
    town_tree=cKDTree(centers)
    people=cKDTree(points+.5)
    print(len(points),'developed residential cells near',len(names),'places')
    rows=[]
    def candidate(xy,name,rank):
        scale=EARTH/WORLD/np.cosh(np.pi*(1-2*xy[1]/WORLD))
        closest=people.query_ball_point(xy,650/scale)
        if not closest:return
        # A dry, developed representative location near the place centre.
        i=min(closest,key=lambda j:np.linalg.norm(points[j]+.5-xy)-min(1,built[j]/60)*.9)
        u,v=points[i]
        cells=people.query_ball_point(points[i]+.5,400/scale)
        pop=weight[cells].sum()
        if len(cells)<8 or pop<(65 if rank<2 else 300):return
        offsets=points[cells]-points[i]
        assert np.max(np.abs(offsets))<=15
        sample=sorted(set(int((x+15)*32+y+15) for x,y in offsets))
        if len(sample)<8:return
        rows.append((rank,-float(pop),name,int(u),int(v),sample))
    for (name,kind,*_),xy in zip(names,centers):
        candidate(xy,name,0 if kind in KINDS[:5] else 1)

    # Large cities need more than a single marker. Search for other
    # populated blocks, with a higher minimum outside named centres.
    boxes=points//32
    base=boxes[:,0]*20000+boxes[:,1]
    keys,index=np.unique(base,return_inverse=True)
    total=np.bincount(index,weights=weight)
    x=np.bincount(index,weights=(points[:,0]+.5)*weight)/total
    y=np.bincount(index,weights=(points[:,1]+.5)*weight)/total
    for j in np.flatnonzero(total>=300):
        xy=np.array([x[j],y[j]])
        d,town=town_tree.query(xy)
        if d<=180:candidate(xy,names[town][0],2)

    # Reserve space for named communities before filling larger cities.
    chosen=[]
    for rank,_,name,x,y,samples in sorted(rows):
        separation=19 if rank<2 else 32
        if any((x-u)**2+(y-v)**2<separation**2 for _,u,v,_ in chosen):continue
        chosen.append([name,x,y,samples])
    data=json.dumps(chosen,ensure_ascii=False,separators=(',',':')).encode()
    payload=gzip.compress(data,compresslevel=9,mtime=0)
    Path('src/model/settlements.bin').write_bytes(payload)
    print(len(chosen),'candidate areas,',sum(len(c[-1]) for c in chosen),'sample cells,',len(payload),'bytes')

if __name__=='__main__':
    main()
