import { degrees, merc, RANGE, RX, scaleAt, TX, present, type LL, type Site, type Bounds } from './geo.ts'

export type { Region } from './geo.ts'
import type { Region } from './geo.ts'
export interface Pitch { x:number; y:number; w:number; h:number; z:number; m:number }
interface Tile {x:number; y:number; z:number; grid:Int16Array}
type ReadTile = (z:number,x:number,y:number)=>Promise<Int16Array>
export interface Radio {
  memory: WebAssembly.Memory
  __heap_base: WebAssembly.Global
  scan: (...params: number[])=>void
  unpack: (...params: number[])=>number
  merge: (...params: number[])=>void
  loss: (m:number)=>number
  knife: (v:number)=>number
  foliage: (metres:number)=>number
  terminal: (roof:number,rx:number)=>number
  shrink: (...params:number[])=>void
}
export async function radio(module: ArrayBuffer){
  const obj=new WebAssembly.Instance(await WebAssembly.compile(new Uint8Array(module)),{})
  return obj.exports as unknown as Radio
}

export const SIZE=512
export function decode(raw:Uint8Array):Int16Array {
  const n=SIZE*SIZE
  if(raw.length!==2*n) throw Error('Incomplete elevation data')
  const output=new Int16Array(n)
  for(let i=0;i<n;i++){
    const v=raw[i]|raw[n+i]<<8
    output[i]=((v>>>1)^-(v&1))+(i%SIZE?output[i-1]:0)
  }
  for(let i=SIZE;i<n;i++) output[i]+=output[i-SIZE]
  return output
}

export async function unzip(bytes:ArrayBuffer) {
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return decode(new Uint8Array(await new Response(stream).arrayBuffer()))
}

export function regionFor(bounds:Bounds,z:number,padding=.085,minPadding=0):Region {
  const [l,t]=merc(bounds[0],bounds[3],z),[r,b]=merc(bounds[2],bounds[1],z)
  const dx=Math.max(minPadding,(r-l)*padding),dy=Math.max(minPadding,(b-t)*padding)
  const x=Math.max(146*SIZE*2**(z-10),Math.floor(l-dx)),y=Math.max(340*SIZE*2**(z-10),Math.floor(t-dy))
  const w=Math.min(168*SIZE*2**(z-10),Math.ceil(r+dx))-x,h=Math.min(360*SIZE*2**(z-10),Math.ceil(b+dy))-y
  return {x,y,w,h,z}
}
export function chooseZoom(bounds:Bounds,zoom:number,budget:number){
  let z=Math.min(10,Math.max(7,Math.floor(zoom-.32)))
  while(z>7){
    const {w,h}=regionFor(bounds,z)
    if(w*h<=budget)break
    z--
  }
  return z
}
export function corners(r:Region):[LL,LL,LL,LL] {
  return [degrees(r.x,r.y,r.z),degrees(r.x+r.w,r.y,r.z),degrees(r.x+r.w,r.y+r.h,r.z),degrees(r.x,r.y+r.h,r.z)]
}
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n))

export class Obstacles {
  cache=new Map<string,Uint8Array>()
  read:(z:number,x:number,y:number)=>Promise<Uint8Array>
  capacity:number
  constructor(read:(z:number,x:number,y:number)=>Promise<Uint8Array>,capacity=36){
    this.read=read;this.capacity=capacity
  }
  async fill(r:Region, target:Uint8Array, current:()=>boolean) {
    const a=2**(r.z-10),load:Array<[number,number]>=[]
    for(let x=Math.floor(r.x/SIZE);x*SIZE<r.x+r.w;x++)
      for(let y=Math.floor(r.y/SIZE);y*SIZE<r.y+r.h;y++)
        if(x>=Math.floor(146*a)&&x<168*a&&y>=Math.floor(340*a)&&y<360*a)load.push([x,y])
    const run=async()=>{
      while(load.length&&current()){
        const [x,y]=load.pop()!
        const k=r.z+'/'+x+'-'+y
        const tile=this.cache.get(k)??await this.read(r.z,x,y)
        if(!current())return
        if(tile.length!==SIZE*SIZE)throw Error('Incomplete obstruction data')
        this.cache.delete(k);this.cache.set(k,tile)
        if(this.cache.size>this.capacity)this.cache.delete(this.cache.keys().next().value!)
        const dx=x*SIZE-r.x,dy=y*SIZE-r.y
        const l=Math.max(0,-dx),right=Math.min(SIZE,r.w-dx)
        for(let j=Math.max(0,-dy);j<Math.min(SIZE,r.h-dy);j++)
          target.set(tile.subarray(j*SIZE+l,j*SIZE+right),(dy+j)*r.w+dx+l)
      }
    }
    const all=await Promise.allSettled(Array.from({length:Math.min(load.length,6)},run))
    if(all.some(it=>it.status==='rejected'))throw Error('Missing obstacle tile')
  }
}

export class Tiles {
  cache=new Map<string,Int16Array>()
  read:ReadTile
  capacity:number
  constructor(read:ReadTile,capacity=50) { this.read=read; this.capacity=capacity }
  async get(x:number,y:number,z:number):Promise<Tile> {
    const k=z+'/'+x+'-'+y
    let grid=this.cache.get(k)
    if(!grid) grid=await this.read(z,x,y)
    this.cache.delete(k)
    this.cache.set(k,grid)
    if(this.cache.size>this.capacity)this.cache.delete(this.cache.keys().next().value!)
    return {x,y,z,grid}
  }
  async fill(r:Region, grid:Int16Array, current:()=>boolean) {
    const q:Array<[number,number]>=[]
    const a=2**(r.z-10)
    for(let x=Math.floor(r.x/SIZE);x*SIZE<r.x+r.w;x++){
      for(let y=Math.floor(r.y/SIZE);y*SIZE<r.y+r.h;y++){
        if(x>=Math.floor(146*a)&&x<168*a&&y>=Math.floor(340*a)&&y<360*a)q.push([x,y])
      }
    }
    const cx=r.x+r.w/2,cy=r.y+r.h/2
    q.sort(([x,y],[u,v])=>Math.hypot((u+.5)*SIZE-cx,(v+.5)*SIZE-cy)-Math.hypot((x+.5)*SIZE-cx,(y+.5)*SIZE-cy))
    const fill=async()=>{
      while(q.length&&current()){
        const [tx,ty]=q.pop()!
        const {grid:tile}=await this.get(tx,ty,r.z)
        if(!current()) return
        const x0=tx*SIZE-r.x,y0=ty*SIZE-r.y
        const left=Math.max(0,-x0),right=Math.min(SIZE,r.w-x0)
        for(let i=Math.max(0,-y0);i<Math.min(SIZE,r.h-y0);i++)
          grid.set(tile.subarray(i*SIZE+left,i*SIZE+right),(i+y0)*r.w+x0+left)
      }
    }
    const fills=await Promise.allSettled(Array.from({length:Math.min(q.length,8)},fill))
    if(fills.some(result=>result.status==='rejected'))throw Error('Missing elevation tile')
  }
}

export interface Layer {site:Site; tx:number; ty:number; x:number; y:number; w:number; h:number; ptr:number}
export const cellPitch=(y:number,z:number)=>scaleAt(degrees(0,y+.5,z)[1],z)
export const coordKey=(x:number,y:number)=>((x&65535)*65536+(y&65535))>>>0
export function plan(r:Region,sites:Site[]) {
  const {x,y,w,h,z}=r
  const m=scaleAt(degrees(x+w/2,y+h/2,z)[1],z)

  const layers:Layer[]=[]
  let minX=x,minY=y,maxX=x+w,maxY=y+h,bytes=0
  for(const site of sites){
    const [fx,fy]=merc(site.lon,site.lat,z)
    const tx=Math.floor(fx),ty=Math.floor(fy)
    const reach=Math.ceil(RANGE/cellPitch(ty,z))+1
    if(Math.hypot(tx-clamp(tx,x,x+w-1),ty-clamp(ty,y,y+h-1))>reach)continue
    const x0=Math.max(0,tx-reach-x),y0=Math.max(0,ty-reach-y)
    const x1=Math.min(w,tx+reach+1-x),y1=Math.min(h,ty+reach+1-y)
    if(x1<=x0||y1<=y0)continue
    minX=Math.min(tx,minX);minY=Math.min(ty,minY)
    maxX=Math.max(tx+1,maxX);maxY=Math.max(ty+1,maxY)
    layers.push({site,tx,ty,x:x0,y:y0,w:x1-x0,h:y1-y0,ptr:bytes})
    bytes+=(x1-x0)*(y1-y0)
  }
  const dem={x:minX-5,y:minY-5,w:maxX-minX+10,h:maxY-minY+10,z}
  return {r,dem,m,layers,bytes,total:bytes+dem.w*dem.h*3+w*h}
}
export type Plan=ReturnType<typeof plan>
export class Field {
  spec:Plan
  engine:Radio
  dem:Int16Array
  obstacles:Uint8Array
  pixels:Uint8Array
  all:Uint8Array
  pointer:number
  active?:Set<Layer>
  constructor(engine: Radio, spec:Plan){
    this.spec=spec;this.engine=engine
    const {dem,r,total}=spec
    const start=Number(engine.__heap_base.value)+196608
    if(total>190*1024*1024||r.w<1||r.h<1)throw Error('View is too large')
    const pages=Math.ceil((start+total-engine.memory.buffer.byteLength)/65536)
    if (pages>0) engine.memory.grow(pages)
    this.all=new Uint8Array(engine.memory.buffer)
    this.pointer=start
    this.dem=new Int16Array(engine.memory.buffer,start,dem.w*dem.h)
    this.obstacles=new Uint8Array(engine.memory.buffer,start+this.dem.byteLength,dem.w*dem.h)
    this.pixels=new Uint8Array(engine.memory.buffer,this.obstacles.byteOffset+this.obstacles.byteLength,r.w*r.h)
    this.all.fill(0,start,start+total)
    for(const l of spec.layers) l.ptr+=this.pixels.byteOffset+this.pixels.length
  }
  calculate(layer:Layer) {
    const {dem,r}=this.spec
    const {tx,ty,x,y,w,h,ptr}=layer
    this.engine.scan(this.pointer,dem.w,tx-dem.x,ty-dem.y,r.x+x-dem.x,r.y+y-dem.y,w,h,cellPitch(ty,r.z),layer.site.height??TX,RX,ptr,this.obstacles.byteOffset,RANGE)
  }
  combine(time:number,only:string|null,reuse=false) {
    const {r,layers}=this.spec
    const next=new Set(layers.filter(l=>(!only||l.site.id===only)&&present(l.site,time)))
    // Playback usually only adds a few repeaters. Existing maxima are valid
    // until a site expires, a site is isolated or the user scrubs backwards.
    const keep=reuse && !!this.active && [...this.active].every(l=>next.has(l))
    if(!keep)this.pixels.fill(0)
    for(const layer of next){
      if(keep&&this.active!.has(layer))continue
      const {x,y,w,h,ptr}=layer
      this.engine.merge(this.pixels.byteOffset+y*r.w+x,r.w,ptr,w,h)
    }
    this.active=next
    return this.pixels
  }
  sample(point:LL,time:number,only:string|null){
    const {r,layers,dem,m}=this.spec
    const [fx,fy]=merc(...point,r.z)
    const x=Math.floor(fx)-r.x,y=Math.floor(fy)-r.y
    if(x<0||x>=r.w||y<0||y>=r.h)return null
    const elevation=this.dem[(y+r.y-dem.y)*dem.w+x+r.x-dem.x]
    let best=0,winner:Site|null=null
    for(const l of layers){
      if((only&&l.site.id!==only)||!present(l.site,time))continue
      const i=x-l.x,j=y-l.y
      if(i<0||i>=l.w||j<0||j>=l.h)continue
      const value=this.all[l.ptr+j*l.w+i]
      if(value>best){best=value;winner=l.site}
    }
    return {elevation,metres:m,winner,power:best?best/3-135:null,index:x+r.w*y}
  }
}
