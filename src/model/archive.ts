import catalog from './catalog.json' with { type: 'json' }
import {coordKey, plan, type Field} from './field.ts'
import {merc, present, distance, RANGE, TX, type Site, type LL, type Region} from './geo.ts'

interface Manifest {id:string;origins?:number[];levels:Record<string,{pages:number[]}>}
const index:Manifest=catalog
const known=new Set(index.origins)
const levels=new Map(Object.entries(index.levels).map(([z,level])=>[Number(z),new Set(level.pages)]))
export const nativeKey=(site:Site)=>{
  const [x,y]=merc(site.lon,site.lat,10)
  // Non-standard heights must never reuse the four-metre prediction.
  const height=site.height??TX
  return coordKey(Math.floor(x),Math.floor(y))+(height===TX?0:height*4294967296)
}
type FetchPage=(path:string)=>Promise<Uint8Array>
interface Runs {data:Uint8Array; x:number; y:number}
export interface Dense {data:Uint8Array; x:number; y:number; w:number; h:number}
interface Cell {sites:Site[]; pages:Runs[]; patch?:Dense}

// A view holds short, non-empty scanlines shared by all repeaters in the
// same terrain cell. It never allocates a screen-sized bitmap per site.
export class ViewField {
  spec:ReturnType<typeof plan>
  ground:Int16Array
  pixels:Uint8Array
  cells=new Map<number,Cell>()
  active?:Set<number>
  changed=true
  constructor(r:Region,sites:Site[]){
    this.spec=plan(r,sites)
    this.ground=new Int16Array(r.w*r.h)
    this.pixels=new Uint8Array(r.w*r.h)
    for(const l of this.spec.layers) {
      const key=nativeKey(l.site)
      const c:Cell=this.cells.get(key)??{sites:[],pages:[]}
      c.sites.push(l.site);this.cells.set(key,c)
    }
  }
  update(sites:Site[]){
    // An ID can have several position intervals in the same viewport.
    const key=(s:Site)=>s.id+':'+(s.from??s.first)
    const byInterval=new Map(sites.map(s=>[key(s),s]))
    for(const cell of this.cells.values())
      cell.sites=cell.sites.map(s=>byInterval.get(key(s))!)
    for(const layer of this.spec.layers)layer.site=byInterval.get(key(layer.site))!
  }
  required(force=false){
    const missing:Array<[number,Site]>=[]
    for(const [key,cell] of this.cells)if(force||!known.has(key))missing.push([key,cell.sites[0]])
    return missing
  }
  insert(bytes:Uint8Array,tx:number,ty:number){
    const {r}=this.spec
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    for(let pos=0;pos<bytes.byteLength;){
      const key=view.getUint32(pos,true),length=view.getUint32(pos+4,true)
      pos+=8
      if(length>196608||pos+length>bytes.byteLength)throw Error('Invalid propagation data')
      const cell=this.cells.get(key)
      if(cell)cell.pages.push({x:tx*256-r.x,y:ty*256-r.y,data:bytes.subarray(pos,pos+length)})
      pos+=length
    }
  }
  add(key:number,field:Field){
    const l=field.spec.layers[0]
    const {x,y,w,h}=l
    const patch={x,y,w,h,data:field.all.slice(l.ptr,l.ptr+w*h)}
    this.cells.get(key)!.patch=patch
    return patch
  }
  combine(time:number,only:string|null){
    const {r}=this.spec
    const active=new Set<number>()
    for(const [key,cell] of this.cells)
      if(cell.sites.some(s=>(!only||s.id===only)&&present(s,time)))active.add(key)
    const keep=!!this.active&&[...this.active].every(key=>active.has(key))
    this.changed=!keep||this.active?.size!==active.size
    if(!keep)this.pixels.fill(0)
    for(const key of active){
      if(keep&&this.active!.has(key))continue
      const {pages,patch}=this.cells.get(key)!
      for(const page of pages)merge(page,r,this.pixels)
      if(patch)for(let j=0;j<patch.h;j++){
        const offset=(patch.y+j)*r.w+patch.x
        const start=j*patch.w
        for(let i=0;i<patch.w;i++){
          const n=patch.data[start+i]
          if(n>this.pixels[offset+i])this.pixels[offset+i]=n
        }
      }
    }
    this.active=active
    return this.pixels
  }
  sample(point:LL,time:number,only:string|null){
    const {r,m}=this.spec,[fx,fy]=merc(...point,r.z)
    const x=Math.floor(fx)-r.x,y=Math.floor(fy)-r.y,index=x+r.w*y
    if(x<0||x>=r.w||y<0||y>=r.h)return null
    const paths:{site:Site;power:number;distance:number}[]=[]
    for(const {sites,pages,patch} of this.cells.values()){
      if(!pages.length&&!patch)continue
      let n=0
      if(patch){
        const i=x-patch.x,j=y-patch.y
        if(i>=0&&i<patch.w&&j>=0&&j<patch.h)n=patch.data[i+j*patch.w]
      }else for(const page of pages){
        const i=x-page.x,j=y-page.y
        if(i<0||j<0||i>=256||j>=256)continue
        n=cellValue(page.data,i,j);break
      }
      if(!n)continue
      for(const site of sites){
        if((only&&site.id!==only)||!present(site,time))continue
        const d=distance(point,[site.lon,site.lat])
        if(d<=RANGE)paths.push({site,power:n/3-135,distance:d})
      }
    }
    paths.sort((a,b)=>b.power-a.power||a.distance-b.distance||a.site.id.localeCompare(b.site.id))
    return {elevation:this.ground[index],metres:m,winner:paths[0]?.site??null,power:paths[0]?.power??null,index,paths}
  }
}
function merge(page:Runs,r:Region,pixels:Uint8Array){
  const {data,x,y}=page
  for(let p=0;p<data.length;){
    const dx=x+data[p],dy=y+data[p+1],length=data[p+2]+1
    p+=3
    if(dy>=r.h)break
    if(dy>=0&&dx<r.w&&dx+length>0){
      const offset=dy*r.w+dx
      const stop=Math.min(length,r.w-dx)
      for(let i=Math.max(0,-dx);i<stop;i++){
        const n=data[p+i]
        if(n>pixels[offset+i])pixels[offset+i]=n
      }
    }
    p+=length
  }
}
function cellValue(data:Uint8Array,x:number,y:number){
  for(let i=0;i<data.length;){
    const start=data[i],row=data[i+1],length=data[i+2]+1
    if(row>y)break
    if(y===row&&x>=start&&x<start+length)return data[i+3+x-start]
    i+=length+3
  }
  return 0
}

export class Archives {
  fetch:FetchPage
  size=0
  cache=new Map<string,Uint8Array>()
  constructor(read:FetchPage){this.fetch=read}
  async get(path:string){
    const known=this.cache.get(path)
    if(known){
      this.cache.delete(path)
      this.cache.set(path,known)
      return known
    }
    const page=await this.fetch(path)
    this.cache.set(path,page)
    this.size+=page.byteLength
    while(this.size>24*1024*1024&&this.cache.size>1){
      const first=this.cache.keys().next().value!
      this.size-=this.cache.get(first)!.byteLength
      this.cache.delete(first)
    }
    return page
  }
  async inflate(field:ViewField,valid:()=>boolean){
    const {r}=field.spec,level=levels.get(r.z)
    if(!level||!field.cells.size)return
    const q:Array<[number,number]>=[]
    for(let x=Math.floor(r.x/256);x*256<r.x+r.w;x++){
      for(let y=Math.floor(r.y/256);y*256<r.y+r.h;y++)
        if(level.has(coordKey(x,y)))q.push([x,y])
    }
    const run=async()=>{
      while(q.length&&valid()){
        const [x,y]=q.pop()!
        const bytes=await this.get('/coverage/paths/'+index.id+'/'+r.z+'/'+x+'-'+y+'.bin')
        if(!valid())return
        field.insert(bytes,x,y)
      }
    }
    const results=await Promise.allSettled(Array.from({length:Math.min(q.length,6)},run))
    if(results.some(item=>item.status==='rejected'))throw Error('Missing propagation tile')
  }
}

export async function decompress(bytes:ArrayBuffer){
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}
