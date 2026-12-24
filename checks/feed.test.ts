import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DAY,dayOf,endOf,present,ridgelineUrl,type Site,type Snapshot} from '../src/model/geo.ts'
import {boundedJSON,normalize,TTL, type Store, type Get} from '../edge/ridgeline.ts'
import {extend,collect,readMap} from '../edge/history.ts'

const t=Date.UTC(2026,10,30,14,0)
const site:Site={id:'abc',lon:-123.7,lat:48.75,name:'test',first:t-45*DAY,last:t-15000}
const here=(s:Snapshot,at:number)=>s.sites.filter(x=>present(x,at))
const a={time:t,sites:[site]}
const moved={...site,lon:-123.6,last:t+DAY-20000}
function source(i:number,time:number){
  return {publicKey:i.toString(16).padEnd(64,'b'),name:'Test '+i,role:'Repeater',hasLocation:true,gpsSuspect:false,
    latitude:site.lat,longitude:site.lon,firstSeen:new Date(t-DAY).toISOString(),lastSeen:new Date(time).toISOString()}
}
function mock(){
 const data=new Map<string,string>()
 const store:Store={get:async k=>data.get(k)??null,put:async(k,v)=>{data.set(k,v)}}
 const calls:number[]=[]
 const reply=(time:number,n=15):Get=>async()=>{
   calls.push(time)
   return Response.json(Array.from({length:n},(_,i)=>source(i+16,time-1800)))
 }
 return {data,store,reply,calls}
}

test('input filtering keeps only public repeaters with usable coordinates and dates',()=>{
 const clean=source(16,t)
 const dirty=[{role:'Companion'},{role:'Room Server'},{hasLocation:false},{gpsSuspect:true},{latitude:0},{longitude:0},{publicKey:'abc'},
  {lastSeen:'bad'},{firstSeen:new Date(t+5*DAY).toISOString()}].map((patch,i)=>({...source(17+i,t),...patch}))
 const s=normalize([...dirty,{...clean,private:'ignored',name:'Test\0 '},source(16,t-100)],t)
 assert.equal(s.sites.length,1)
 assert.equal(s.sites[0].name,'Test')
 assert.deepEqual(Object.keys(s.sites[0]).sort(),['first','id','keySuffix','last','lat','lon','name'])
 const full='https://ridgeline.meshbc.ca/nodes/'+clean.publicKey.toUpperCase()
 assert.equal(ridgelineUrl(s.sites[0]),full)
 assert.equal(ridgelineUrl({...s.sites[0],id:s.sites[0].id+'.12345'}),full)
 assert.equal(ridgelineUrl({...s.sites[0],local:true}),undefined)
 assert.equal(ridgelineUrl({...s.sites[0],keySuffix:'../'}),undefined)
 assert.throws(()=>normalize(dirty,t))
 assert.equal(dayOf(Date.UTC(2026,11,1,6,59,59)),dayOf(t))
 assert.equal(dayOf(Date.UTC(2026,11,1,7)),dayOf(t)+1)
 assert.equal(endOf(dayOf(t)),Date.UTC(2026,11,1,7)-1)
})

test('new, moved and removed locations are assigned to the correct Pacific days',()=>{
 const b=extend(a,{time:t+DAY,sites:[moved,{...moved,id:'new',first:t+DAY-50000}]})
 assert.equal(b.sites.length,3)
 assert.equal(here(b,t).length,1)
 assert.equal(here(b,t)[0].lon,site.lon)
 assert.equal(here(b,t+DAY).length,2)
 assert.equal(here(b,t+DAY)[0].lon,moved.lon)
 const c=extend(b,{time:t+DAY+100000,sites:[{...moved,lon:-123.65}]})
 assert.equal(c.sites.length,2)
 assert.equal(here(c,t)[0].lon,site.lon)
 assert.equal(here(c,t+DAY+100000)[0].lon,-123.65)
 const d=extend(c,{time:t+2*DAY,sites:[]})
 assert.equal(here(d,t+DAY+100000).length,1)
 assert.equal(here(d,t+2*DAY).length,0)
 const e=extend(d,{time:t+4*DAY,sites:[{...site,last:t+4*DAY-500}]})
 assert.equal(here(e,t+3*DAY).length,0)
 assert.equal(here(e,t+4*DAY).length,1)
 assert.equal(extend(e,{time:t+380*DAY,sites:[]}).sites.length,0)
})

test('seven-day expiry, a later return and minor jitter preserve previous results',()=>{
 const expired={...a,time:t+10*DAY}
 const b=extend(expired,{time:t+11*DAY,sites:[{...site,last:t+11*DAY-100}]})
 assert.equal(here(b,t+4*DAY).length,1)
 assert.equal(here(b,t+8*DAY).length,0)
 assert.equal(here(b,t+11*DAY).length,1)
 assert.equal(extend(a,{time:t+DAY,sites:[{...site,lat:site.lat+.00002}]}).sites.length,1)
 assert.equal(extend(b,a),b)
})

test('scheduled collection records new repeaters without any visitor and updates after the hold',async()=>{
 const {data,store,calls,reply}=mock()
 const first=await collect(store,t,reply(t))
 assert.equal(first.sites.length,15)
 const saved=await readMap(store,t+5000,reply(t))
 assert.equal(saved?.time,t)
 assert.equal(calls.length,1)
 const next=await collect(store,t+TTL,reply(t+TTL,16))
 assert.equal(next.sites.length,16)
 assert.equal(next.trackingSince,t)
 assert.equal(next.collectedAt,t+TTL)
 assert.equal(calls.length,2)
 const later=await collect(store,t+DAY,reply(t+DAY,16))
 assert.equal(later.sites.length,16)
 assert.ok([...data.keys()].some(k=>k.startsWith('history-backup:')))
 const fallback=await readMap(store,t+DAY+5*TTL,reply(t+DAY+5*TTL,17))
 assert.equal(fallback?.sites.length,17)
 assert.equal(fallback?.collectedAt,later.time)
})

test('new sightings keep a near-expiry repeater visible before the next hourly save',async()=>{
 const {store}=mock()
 const nodes=Array.from({length:15},(_,i)=>source(i+16,t-1000))
 nodes[0]={...nodes[0],firstSeen:new Date(t-9*DAY).toISOString(),lastSeen:new Date(t-7*DAY+1000).toISOString()}
 const get: Get=async()=>Response.json(nodes)
 const initial=await collect(store,t,get)
 assert.equal(here(initial,t).length,15)
 assert.equal(here(initial,t+TTL).length,14)
 nodes[0].lastSeen=new Date(t+TTL-500).toISOString()
 const next=await collect(store,t+TTL,get)
 assert.equal(here(next,t+TTL).length,15)
 assert.equal(next.time,t+TTL)
})

test('each visible change bypasses coalescing even with the same directory size',async()=>{
 for(const change of ['name','position','suffix','replacement','earlier','expiry'] as const){
  const {store}=mock()
  const nodes=Array.from({length:15},(_,i)=>source(i+16,t-5000))
  const row=nodes[1]
  if(change==='expiry'){
    row.firstSeen=new Date(t-9*DAY).toISOString()
    row.lastSeen=new Date(t-7*DAY+500).toISOString()
  }
  const get:Get=async()=>Response.json(nodes)
  await collect(store,t,get)
  nodes.reverse()
  if(change==='name')row.name+=' CarPeater'
  if(change==='position')row.latitude+=.025
  if(change==='suffix')row.publicKey=row.publicKey.slice(0,16)+'C'.repeat(48)
  if(change==='replacement')row.publicKey='F'.repeat(64)
  if(change==='earlier')row.firstSeen=new Date(t-5*DAY).toISOString()
  const updated=await collect(store,t+TTL,get)
  assert.equal(updated.time,t+TTL,change)
  assert.equal(here(updated,t+TTL).length,change==='expiry'||change==='name'?14:15,change)
  const stable=await collect(store,t+2*TTL,get)
  assert.equal(stable.time,updated.time,change)
 }
})

test('unchanged network uses an hourly checkpoint plus a daily backup',async()=>{
 const {store,reply,calls}=mock()
 const writes:string[]=[]
 const watch:Store={get:store.get,put:async(k,v,o)=>{writes.push(k);await store.put(k,v,o)}}
 for(let i=0;i<96;i++)await collect(watch,t+i*TTL,reply(t+i*TTL))
 assert.equal(calls.length,96)
 assert.ok(writes.length<=26)
 assert.equal(writes.filter(k=>k.startsWith('history-backup:')).length,1)
 const end=t+96*TTL
 const newData=await collect(watch,end,reply(end,16))
 assert.equal(newData.sites.length,16)
 assert.equal(newData.time,end)
})

test('a partial or failed refresh cannot erase good data, and oversized payloads are rejected',async()=>{
 const {data,store,reply}=mock()
 await collect(store,t,reply(t))
 const initial=data.get('timeline-v1')
 await assert.rejects(()=>collect(store,t+TTL,reply(t+TTL,3)))
 assert.equal(data.get('timeline-v1'),initial)
 const cached=await readMap(store,t+5*TTL,async()=>{throw Error('offline')})
 assert.equal(cached?.outdated,true)
 assert.equal(cached?.sites.length,15)
 await assert.rejects(()=>boundedJSON(new Response('[1,2,3]'),3))
 await assert.rejects(()=>boundedJSON(new Response('[]',{status:503}),10))
})

test('directory upgrade validates against the previous site count and obtains full node links',async()=>{
 const {store,reply,data}=mock()
 const initial=await collect(store,t,reply(t,32))
 const old={...initial,sites:initial.sites.map(({keySuffix,...s})=>s)}
 data.set('timeline-v1',JSON.stringify(old))
 const partial=await readMap(store,t+2000,reply(t+2000,10))
 assert.equal(partial?.sites.length,32)
 data.delete('retry-after') // simulate the 180 s KV expiry
 const live=await readMap(store,t+4*60000,reply(t+4*60000,32))
 assert.ok(live?.sites.every(s=>!!ridgelineUrl(s)))
 const saved=await collect(store,t+TTL,reply(t+TTL,32))
 assert.ok(saved.sites.every(s=>!!ridgelineUrl(s)))
})
