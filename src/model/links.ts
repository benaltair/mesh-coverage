import type {Radio} from './field.ts'
import {distance,TX,RANGE,type Site} from './geo.ts'
import {profile,type Profile,type Strip} from './profile.ts'
import type {Reception} from './protocol.ts'

// An endpoint identifies a propagation problem, never a person. One metre
// coordinate precision lets small public corrections bypass an old result.
export function endpoint(site:Pick<Site,'lon'|'lat'|'height'>){
  const x=Math.round((site.lon+130)*1e5),y=Math.round((site.lat-46)*1e5)
  return (x*1_000_000+y)*128+(site.height??TX)
}
export const separation=(a:Site,b:Site)=>distance([a.lon,a.lat],[b.lon,b.lat])

// Reciprocal fixed link, using the same 909 MHz losses as the coverage
// raster. The terrain profile already includes effective Earth curvature.
// Unlike the handheld field, both ends have their own antenna height.
export function fixedPower(p:Profile,radio:Radio){
  const {ground,cover,tx,rx,metres}=p,n=ground.length-1
  const building=(i:number)=>cover[i]>>5?0:cover[i]&31
  const left=tx-ground[0],right=rx-ground[n]
  const liftA=Math.max(0,building(0)-left),liftB=Math.max(0,building(n)-right)
  let edge=0,bulge=0,v=-1,roofV=-1
  for(let i=1;i<n;i++){
    const f=i/n,k=Math.sqrt(2/(.32980468*metres*f*(1-f)))
    const rise=ground[i]+.5*building(i)-(tx*(1-f)+rx*f)
    if(rise*k>v){
      v=rise*k
      edge=i
      bulge=Math.max(0,rise)
    }
    if(liftA||liftB)roofV=Math.max(roofV,(rise-liftA*(1-f)-liftB*f)*k)
  }
  const diffraction=Math.max(radio.knife(v),radio.knife(roofV)+
    radio.terminal(building(0),left)+radio.terminal(building(n),right))
  const step=metres/n
  let forest=0
  for(let i=0;i<=n;i++){
    const fraction=(cover[i]>>5)/7
    if(!fraction)continue
    const f=i/n
    const beam=tx*(1-f)+rx*f+(bulge>0?bulge*(i<edge?i/edge:(n-i)/(n-edge)):0)
    if(beam<ground[i]-1)continue
    const depth=(cover[i]&31)+ground[i]-beam
    if(depth>0)forest+=step*fraction*Math.min(1,depth/4)*(i===0||i===n?.5:1)
    if(forest>=850)break
  }
  return 20-radio.loss(metres)-diffraction-radio.foliage(forest)
}
export const packPower=(dbm:number)=>dbm<=-121?0:Math.min(255,Math.max(43,Math.round((135+dbm)*3)))
export const unpackPower=(value:number)=>value/3-135

export async function tracePair(a:Site,b:Site,engine:Radio,read:(x:number,y:number)=>Promise<Strip>,zoom=10){
  const metres=separation(a,b)
  if(metres>RANGE||metres<55)return 0
  const trace=await profile({from:[a.lon,a.lat],to:[b.lon,b.lat],tx:a.height??TX,rx:b.height??TX},read,zoom)
  return packPower(fixedPower(trace,engine))
}

// Upper triangle packed by column. Zero means below the model floor.
// Missing pairs need fresh terrain, never an assumed free-space answer.
export const triangle=(n:number)=>n*(n-1)/2
export function makeGraph(keys:number[]){
  const n=keys.length
  const buffer=new ArrayBuffer(8*(n+1)+triangle(n))
  new Float64Array(buffer,0,n+1).set([n,...keys])
  return new LinkTable(buffer)
}
export class LinkTable {
  keys:Map<number,number>
  values:Uint8Array
  constructor(buffer:ArrayBuffer){
    const n=new Float64Array(buffer,0,1)[0]
    if(!Number.isSafeInteger(n)||n<0||8*(n+1)+triangle(n)!==buffer.byteLength)throw Error('Unexpected link table')
    this.keys=new Map()
    new Float64Array(buffer,8,n).forEach((v,i)=>this.keys.set(v,i))
    this.values=new Uint8Array(buffer,8*(n+1))
  }
  get(a:number,b:number){
    const x=this.keys.get(a),y=this.keys.get(b)
    if(x===undefined||y===undefined)return undefined
    return x===y?0:this.values[triangle(Math.max(x,y))+Math.min(x,y)]
  }
}
export function bySignal(a:Reception,b:Reception){
  return b.power-a.power||a.distance-b.distance||a.site.id.localeCompare(b.site.id)
}
export function candidates(site:Site,current:Site[],table:LinkTable){
  const known:Reception[]=[],missing:Site[]=[]
  const key=endpoint(site)
  for(const peer of current){
    if(peer.id===site.id)continue
    const d=separation(site,peer)
    if(d>RANGE||d<55)continue
    const v=table.get(key,endpoint(peer))
    if(v===undefined)missing.push(peer)
    else if(v)known.push({site:peer,distance:d,power:unpackPower(v)})
  }
  return {known:known.sort(bySignal),missing}
}
