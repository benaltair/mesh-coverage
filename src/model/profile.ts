import {RANGE,inRegion,merc,type LL} from './geo.ts'

export interface ProfileRequest {from:LL;to:LL;tx:number;rx:number}
export interface Strip {ground:Int16Array;cover:Uint8Array}
export interface Profile {
  metres:number
  cover:Uint8Array
  ground:number[]
  surface:number[]
  tx:number
  rx:number
  terrainGap:number
  surfaceGap:number
  obstacleKm:number
  trees:boolean
}

const rad=Math.PI/180,earth=6371008.8
function vector([lon,lat]:LL){
  const c=Math.cos(rad*lat)
  return [c*Math.cos(rad*lon),c*Math.sin(rad*lon),Math.sin(rad*lat)]
}

// Inspect the actual endpoints along a great circle. Curvature is added to
// the land so that the straight radio path remains a line on the chart.
// The raster prediction remains an independent, grid-based path estimate.
export async function profile({from,to,tx,rx}:ProfileRequest,read:(x:number,y:number)=>Promise<Strip>,zoom=10):Promise<Profile>{
  if(!inRegion(...from)||!inRegion(...to))throw Error('Outside the model area')
  const a=vector(from),b=vector(to)
  const angle=Math.acos(Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])))
  const metres=angle*earth
  if(!(metres>=50&&metres<=RANGE))throw Error('Outside the profile range')
  const ratio=2**(zoom-10)
  const count=Math.ceil(metres*ratio/25),denom=Math.sin(angle)
  const pixels:LL[]=[]
  const sources=new Map<number,[number,number]>()
  const key=(x:number,y:number)=>(x>>9)*1024+(y>>9)
  for(let i=0;i<=count;i++){
    const f=i/count,l=Math.sin((1-f)*angle)/denom,r=Math.sin(f*angle)/denom
    const lon=Math.atan2(a[1]*l+b[1]*r,a[0]*l+b[0]*r)/rad,lat=Math.asin(a[2]*l+b[2]*r)/rad
    const [mx,my]=merc(lon,lat,zoom)
    const x=mx-.5,y=my-.5
    if(x<146*512*ratio||x>=168*512*ratio-1||y<340*512*ratio||y>=360*512*ratio-1)throw Error('No elevation data')
    pixels.push([x,y])
    for(let u=x|0;u<=x+1;u++)for(let v=y|0;v<=y+1;v++)sources.set(key(u,v),[u>>9,v>>9])
  }
  const pages=new Map<number,Strip>(),queue=Array.from(sources)
  async function fetchNext(){
    while(queue.length){
      const [id,[x,y]]=queue.pop()!
      const value=await read(x,y)
      if(value.ground.length!==512**2||value.cover.length!==512**2)throw Error('Bad tile')
      pages.set(id,value)
    }
  }
  await Promise.all(Array.from({length:Math.min(3,queue.length)},fetchNext))
  const index=(x:number,y:number)=>(y&511)*512+(x&511)
  const height=(x:number,y:number)=>pages.get(key(x,y))!.ground[index(x,y)]
  const ground:number[]=[],surface:number[]=[],cover=new Uint8Array(count+1)
  for(const [i,[x,y]] of pixels.entries()){
    const f=i/count,left=x|0,top=y|0,dx=x-left,dy=y-top
    const g=(height(left,top)*(1-dx)+height(left+1,top)*dx)*(1-dy)
      +(height(left,top+1)*(1-dx)+height(left+1,top+1)*dx)*dy
    const u=Math.round(x),v=Math.round(y)
    const block=pages.get(key(u,v))!.cover[index(u,v)]
    const earthCurve=metres*metres*f*(1-f)/(2*earth*4/3)
    ground.push(g+earthCurve)
    surface.push(g+earthCurve+(block&31))
    cover[i]=block
  }
  const start=ground[0]+tx,end=ground[count]+rx
  let terrainGap=Infinity,surfaceGap=Infinity,position=0
  for(let i=0;i<=count;i++){
    const line=start+(end-start)*i/count
    terrainGap=Math.min(terrainGap,line-ground[i])
    if(line-surface[i]<surfaceGap){surfaceGap=line-surface[i];position=i}
  }
  return {metres,ground,surface,cover,tx:start,rx:end,terrainGap,surfaceGap,obstacleKm:position/count*metres/1000,trees:!!(cover[position]>>5)}
}
