import {Archives,decompress,ViewField,type Dense} from './archive.ts'
import engineUrl from './radio.wasm?url'
import areaUrl from './settlements.bin?url'
import {gapPadding,isGap,neighbourhoods,type Settlement,type Neighbourhood} from './gaps.ts'
import { Field, Tiles, Obstacles, chooseZoom, plan, radio, regionFor, unzip } from './field.ts'
import { distance, merc, type Site } from './geo.ts'
import { DEFAULT_SCALE, mapped, normalized, paint } from './colour.ts'
import { corrections, type Adjustment, type Observation } from './observations.ts'
import type { Inbound, Options, Outbound, View } from './protocol.ts'

const send=(msg:Outbound,transfer:Transferable[]=[])=>self.postMessage(msg,{transfer})
// A message turn keeps panning and scrubbing interruptible even in a
// background tab where browsers clamp timers to one second.
const channel=new MessageChannel()
const turns:Array<()=>void>=[]
channel.port1.onmessage=()=>turns.shift()?.()
const pause=()=>new Promise<void>(r=>{turns.push(r);channel.port2.postMessage(0)})
const trace=(msg:string)=>{if(import.meta.env.DEV)self.postMessage({type:"trace",value:[Math.round(performance.now()),msg]})}
async function bytes(url:string){
  const res=await fetch(url,{signal:AbortSignal.timeout(15000)})
  if(!res.ok)throw Error('Could not load map data.')
  return res.arrayBuffer()
}
const binary=bytes(engineUrl)
const archives=new Archives(async path=>{
  try{return await decompress(await bytes(path))}
  catch{return await decompress(await bytes(path))}
})
const obstacles=new Obstacles(async(z,x,y)=>{
  const path='/coverage/obstacles/v1/'+z+'/'+x+'-'+y+'.bin'
  return decompress(await bytes(path))
})
const tiles=new Tiles(async(z,x,y)=>{
  const path='/coverage/terrain/v1/'+z+'/'+x+'-'+y+'.bin'
  try{return await unzip(await bytes(path))}
  catch{return await unzip(await bytes(path))}
},36)

// Pin edits reuse unchanged transmitters for the exact same viewport.
const patches=new Map<number,Dense>()
let patchBytes=0,patchRegion=''
function rememberPatch(key:number,item:Dense){
  patches.set(key,item)
  patchBytes+=item.data.byteLength
  while(patchBytes>12*1024*1024){
    const oldest=patches.keys().next().value
    if(oldest===undefined)break
    patchBytes-=patches.get(oldest)!.data.byteLength
    patches.delete(oldest)
  }
}
let complete=false
let current:ViewField|undefined
let latest:View|undefined
let generation=0,working=false
let stations:Site[]=[]
let options:Options={range:DEFAULT_SCALE,time:Date.now(),only:null,adjusted:false,gaps:false,point:null}
let observed:Observation[]=[]
let correction:Adjustment|undefined
let lastRender=''
let renderPending=false
let places:Settlement[]|undefined,loading=false
let areas:Neighbourhood[]=[]

function updateGaps(f:ViewField){
  if(!options.gaps||!complete){areas=[];return}
  if(places){
    areas=neighbourhoods(places,f.spec.r,f.pixels,options.range.low)
    send({type:'gaps',areas:areas.filter(isGap)})
    return
  }
  if(loading)return
  loading=true
  void bytes(areaUrl).then(decompress).then(data=>{
    places=JSON.parse(new TextDecoder().decode(data))
    lastRender=''
    renderSoon()
  }).catch(()=>send({type:'gaps',areas:[],error:true})).finally(()=>{loading=false})
}

function inspect(f:ViewField){
  const {point,time,only,adjusted}=options
  if(!point)return
  const at=f.sample(point,time,only)
  if(!at){send({type:'sample',result:null});return}
  const {index,paths,...details}=at
  const adj=adjusted?correction:undefined
  let nearby=0,total=0,sum=0
  if(adj)for(const [lon,lat,t,n,snr] of observed) {
    if(t<=time&&distance([lon,lat],point)<450){
      nearby+=n
      if(snr!==null){total+=n;sum+=snr*n}
    }
  }
  const area=options.gaps?areas.find(p=>p.point[0]===point[0]&&p.point[1]===point[1]):undefined
  send({type:'sample',result:{...details,area,point,paths:paths.filter(p=>p.power>=options.range.low),score:mapped(normalized(at.power,options.range),adj,index),influence:adj?.weight[index]??0,
    nearby,snr:total?sum/total:null}})
}
function render(){
  renderPending=false
  const f=current
  if(!f)return
  const {r,m}=f.spec,{time,only,adjusted,range}=options
  const style=range.low+'/'+range.high+'/'+adjusted
  const key=[time,only,options.gaps,style].join(':')
  if(lastRender!==key){
    const values=f.combine(time,only)
    if(adjusted&&!correction)correction=corrections(r,m,observed,time)
    const adj=adjusted?correction:undefined
    if(f.changed || !lastRender.endsWith(':'+style)){
      const rgba=paint(values,r.w,r.h,adj,range)
      send({type:'frame',r,rgba,time,only,adjusted,step:m,used:adj?.used??0},[rgba.buffer])
    }
    updateGaps(f)
    lastRender=key
  }
  inspect(f)
}
function renderSoon(){
  if(renderPending)return
  renderPending=true
  void pause().then(()=>{if(renderPending)render()})
}
function sameLocations(next:Site[]){
  return stations.length===next.length&&stations.every((s,i)=>s.id===next[i].id&&s.from===next[i].from&&s.first===next[i].first&&s.lon===next[i].lon&&s.lat===next[i].lat&&s.height===next[i].height)
}
function covers(f:ViewField,view:View){
  const {r}=f.spec
  const [x0,y0]=merc(view.bounds[0],view.bounds[3],r.z),[x1,y1]=merc(view.bounds[2],view.bounds[1],r.z)
  const margin=view.gaps?gapPadding(r.z):0
  return r.x<=x0-margin&&r.y<=y0-margin&&r.x+r.w>=x1+margin&&r.y+r.h>=y1+margin
}
async function compute(view:View,seq:number) {
  trace('starting '+seq)
  const valid=()=>generation===seq
  const {bounds,zoom,sites,mobile}=view
  const z=chooseZoom(bounds,zoom,mobile?255_000:575_000)
  if(current&&complete&&sameLocations(sites)&&current.spec.r.z===z&&covers(current,view)){
    current.update(sites)
    lastRender='';correction=undefined
    render()
    return
  }
  send({type:'progress',busy:true})
  const viewRegion=(level:number)=>regionFor(bounds,level,.085,view.gaps?gapPadding(level):0)
  let field=new ViewField(viewRegion(z),sites)
  let fallback=false
  try{
    await archives.inflate(field,valid)
  }catch{
    // Reconstruct on the device if a packed page has expired or failed.
    // Use a smaller output in this rare case to keep RAM consumption bounded.
    if(!valid())return
    fallback=true
    const level=chooseZoom(bounds,zoom,mobile?26_000:50_000)
    field=new ViewField(viewRegion(level),sites)
  }
  if(!valid())return
  const {r}=field.spec
  await tiles.fill(r,field.ground,valid)
  if(!valid())return
  const region=[r.z,r.x,r.y,r.w,r.h].join('/')
  if(patchRegion!==region){patchBytes=0;patchRegion=region;patches.clear()}
  const missing=field.required(fallback).filter(([key])=>{
    const cached=patches.get(key)
    if(!cached)return true
    field.cells.get(key)!.patch=cached
    patches.delete(key);patches.set(key,cached)
    return false
  })
  trace('loaded level '+r.z+' additional sites '+missing.length)
  const publish=(done=true)=>{
    complete=done
    field.active=undefined
    current=field;stations=sites;correction=undefined;lastRender=''
    render()
  }
  if(!missing.length){
    publish()
    trace('render complete')
    return
  }
  // One clipped transmitter at a time. Older, precomputed paths can be
  // displayed while newly announced transmitters are being evaluated.
  if(!fallback&&(!current||current.spec.r.z!==r.z||!covers(current,view)))publish(false)
  const engine=await radio(await binary)
  for(const [key,site] of missing){
    if(!valid())return
    const job=plan(r,[site])
    const dynamic=new Field(engine,job)
    await Promise.all([
      tiles.fill(job.dem,dynamic.dem,valid),
      obstacles.fill(job.dem,dynamic.obstacles,valid)
    ])
    if(!valid())return
    dynamic.calculate(job.layers[0])
    rememberPatch(key,field.add(key,dynamic))
    await pause()
  }
  if(valid())publish()
  trace('render complete')
}
async function run(){
  if(working)return
  working=true
  try {
    while(latest){
      const v:View=latest;latest=undefined
      const seq=generation
      try{ await compute(v,seq) }
      catch(e){
        if(seq===generation){
          console.error('Terrain model:',e)
          send({type:'progress',busy:false,error:'Terrain could not be loaded.'})
          return
        }
      }
    }
    send({type:'progress',busy:false})
  }finally{working=false}
}
self.onmessage=({data}:MessageEvent<Inbound>)=>{
  if(data.type==='view'){generation++;latest=data;void run()}
  else if(data.type==='render'){options=data.options;renderSoon()}
  else {observed=data.cells;correction=undefined;lastRender='';renderSoon()}
}
