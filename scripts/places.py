"""Extract a local index and a few regional labels from the BC Gazetteer."""
import re,csv,json
from pathlib import Path
src=Path('.work/gazetteer.csv')
if not src.exists():
    from requests import get
    r=get('https://catalogue.data.gov.bc.ca/dataset/d92224ee-03ef-4904-be53-b677d8e01ac4/resource/69738aa8-2cc0-4975-aec6-4dc2e30990bf/download/bc-gazetteer-2026-08-12.csv',timeout=60)
    r.raise_for_status();src.write_bytes(r.content)
primary='City|Town|Village|District Municipality|Community|Locality|Resort Municipality|First Nation Village'.split('|')
other='Island|Islands|Lake|Mountain|Mount|Hill|Ridge|Peak|Pass|Bay|Channel|River|Inlet|Point|Provincial Park|Landing|Beach|Valley|Harbour|Sound|Passage|Peninsula|Gulf|Strait|Cove'.split('|')
places=[]
for d in csv.DictReader(src.open()):
    if not d['LongDD'] or not d['LatDD']:continue
    lon=round(float(d['LongDD']),5);lat=round(float(d['LatDD']),5)
    if not (-128.67<=lon<=-120.94 and 47.05<=lat<=51.61):continue
    kind=re.sub(r' \(\d\)$','',d['Feature Type'])
    if kind not in primary+other:continue
    places.append([d['Official Name'],kind,lon,lat])
places.sort(key=lambda v:((primary+other).index(v[1]),v[0]))
Path('public/places.json').write_text(json.dumps(places,ensure_ascii=False,separators=(',',':')))
print(len(places),'searchable places')
keyplaces=['Duncan','Ladysmith','Lake Cowichan','Ganges','Chemainus','Crofton','Shawnigan Lake','Mill Bay',
       'Cobble Hill','Honeymoon Bay','Cowichan Bay','Saltair','Youbou','Maple Bay','Cowichan Station',
       'Fulford Harbour','Chemainus','Lake Cowichan','Paldi','Mesachie Lake','Westholme','Thetis Island','Genoa Bay','Sahtlam','Caycuse']
geo=['Saanich Inlet','Cowichan Lake','Satellite Channel','Stuart Channel','Trincomali Channel','Galiano Island','Saltspring Island','Salt Spring Island','Sansum Narrows']
regions=['Vancouver','Victoria','Nanaimo','Abbotsford','Courtenay','Squamish','Chilliwack','Port Alberni','Campbell River','Whistler','Powell River','Tofino']
labels=[]
for i,name in enumerate(regions):
    _,_,lon,lat=next(p for p in places if p[0]==name and p[1] in primary)
    labels.append([name,lon,lat,i-20])
for name in dict.fromkeys(keyplaces+geo):
    opts=[p for p in places if p[0]==name and -124.65<p[2]<-123.1 and 48.46<p[3]<49.1 and (name in geo or p[1] in primary)]
    if not opts:print('no match',name);continue
    _,kind,lon,lat=opts[0]
    rank=keyplaces.index(name) if name in keyplaces else 30+geo.index(name)
    labels.append([name,lon,lat,rank])
Path('src/map/labels.json').write_text(json.dumps(labels,ensure_ascii=False,indent=1)+'\n')
