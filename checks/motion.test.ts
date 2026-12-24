import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Motion} from '../src/map/motion.ts'
import {samples,Effects,arrivalOffset,instrument} from '../src/live/effects.ts'
import {Departures,newWave} from '../src/live/flight.ts'
import type {Site} from '../src/model/geo.ts'

test('all recorded attacks fit their file, start and end silently, and leave headroom even with overlapping releases',()=>{
 for(const [name,bank] of Object.entries(samples)){
   const b=readFileSync('public/audio/'+name+'.wav')
   assert.equal(b.toString('ascii',0,4),'RIFF')
   const rate=b.readUInt32LE(24)
   assert.equal(rate,22050)
   const pcm=new Int16Array(b.buffer,b.byteOffset+44,(b.length-44)/2)
   const length=Math.round(rate*bank.length)
   assert.equal(pcm.length,length*bank.count)
   for(let i=0;i<bank.count;i++){
     const frame=pcm.subarray(i*length,(i+1)*length)
     assert.equal(frame[0],0)
     assert.equal(frame.at(-1),0)
     assert.ok(frame.some(s=>Math.abs(s)>.05*32768))
     // Even all 16 channels at the largest Music gain are below -12 dBFS
     // if the largest samples line up in perfect phase. Electric alternates.
     const worst=name==='electric'?.115:.053*16
     assert.ok(frame.every(s=>Math.abs(s)*worst<.25*32768))
   }
 }
})
test('bursts advance the performance in order, duck overlapping tails, and never sound a backlog',()=>{
 const p=new Effects(()=>.5)
 p.history='marimba'
 const hits=[]
 for(let ms=0;ms<6_000;ms++){
   const h=p.hit('relay',ms,-2)
   if(!h)continue
   assert.equal(h.name,'rosewood')
   assert.equal(h.rate,1)
   assert.equal(h.offset,(hits.length%samples.rosewood.count)*samples.rosewood.length)
   assert.equal(h.pan,-.44)
   assert.equal(h.duration,.448)
   if(hits.length)assert.ok(ms-hits.at(-1)!.ms>=47)
   hits.push({...h,ms})
 }
 assert.equal(new Set(hits.map(h=>h.offset)).size,63)
 assert.ok(hits[3].gain<hits[0].gain)
 assert.ok(hits.length<130)
 p.reset()
 p.history='marimba'
 assert.equal(p.hit('arrival',0,.5)!.name,'retrospect')
 assert.equal(p.hit('arrival',20,.5),null)
 assert.equal(p.hit('arrival',250,.5)!.offset,samples.retrospect.length)
 assert.equal(p.hit('relay',500,0)!.offset,(hits.length%63)*.58)
})
test('new sites build together on each step with bounded gain at every playback speed',()=>{
 for(const [speed,count] of [[.5,4],[1,2],[2,2]]){
  const playback=new Effects(()=>.7)
  playback.history='marimba'
  const heard=[]
  for(let i=0;i<40;i++){
    const ms=arrivalOffset(i,speed)
    assert.ok(ms<185/speed)
    const hit=playback.hit('arrival',ms,0)
    if(hit)heard.push(hit)
  }
  assert.equal(heard.length,count)
  assert.ok(heard[0].gain<heard[1].gain)
  if(count===4)assert.ok(heard[3].gain<heard[2].gain)
  assert.ok(heard.every(h=>h.name==='retrospect'&&h.gain<=.049))
  assert.ok(playback.hit('arrival',185/speed,0))
 }
})
test('electric admits bursts and varies contact length without repetition or long runs',()=>{
 let x=90
 const p=new Effects(()=>((x=x*48271%2147483647)/2147483647))
 p.history='electric'
 const heard:number[]=[]
 const pools=[[] as number[],[] as number[]]
 let end=-32,last=-1,run=0
 for(let ms=0;ms<12000;ms++){
   const h=p.hit('arrival',ms,0)
   if(!h)continue
   assert.equal(h.name,'electric')
   assert.notEqual(h.offset,heard.at(-1))
   assert.ok(ms>=end+32&&h.gain<=.115)
   assert.ok(h.duration>=.08&&h.duration<.3)
   const family=Number(h.duration>=.16)
   run=family===last?run+1:1
   last=family
   assert.ok(run<=(family?2:4))
   end=ms
   heard.push(h.offset)
   pools[family].push(h.offset)
 }
 assert.equal(heard.length,375)
 for(const [i,bag] of pools.entries()){
   const count=i?4:8
   for(let j=0;j+count<=bag.length;j+=count)assert.equal(new Set(bag.slice(j,j+count)).size,count)
 }
 p.reset()
 assert.equal(p.hit('relay',0,.5)!.name,'electric')
})
test('departures lead their links, stagger other transmitters, and deduplicate repeated path reports',()=>{
 const sites=Array.from({length:9},(_,i)=>({id:String(i),lon:i,lat:33,first:0,last:9,name:'test'}))
 const branches=[[0,1,0],[0,2,0],[1,3,1],[2,4,1],[3,5,2]].map(([a,b,step])=>({from:sites[a],to:sites[b],step}))
 const route={id:1,at:0,branches,visits:sites.slice(0,6).map((site,i)=>({site,step:[0,1,1,2,2,3][i]}))}
 const clock=new Departures(),wave=newWave(0)
 const plans=clock.plan(route,wave,0,1,false,()=>true)
 assert.equal(plans.flights.length,5)
 assert.deepEqual(plans.departures.map(s=>s.site.id),['0','1','2','3'])
 assert.ok(plans.departures[2].at-plans.departures[1].at>=80)
 assert.equal(plans.departures[0].at,plans.flights[0].at)
 assert.ok(plans.flights[2].at>=plans.flights[0].at+plans.flights[0].duration)
 assert.ok(plans.dots.every(d=>!d.audible))
 assert.deepEqual(clock.plan(route,wave,500,1,false,()=>true),{dots:[],flights:[],departures:[]})
 const newer=clock.plan({...route,id:2},newWave(0),0,1,false,()=>true)
 assert.ok(newer.departures[0].at>=80)
 assert.equal(clock.plan(route,newWave(0),0,1,true,()=>true).departures.length,0)
})
test('camera and light stay on the same render, trails expire, only transmitting relays sound and warm-start stays silent',()=>{
 let now=1000,offset=0,frames=0,lastX=-1,strokes=0
 type Fn=()=>void
 const listeners=new Map<string,Fn>()
 const fakeMap={
   project:([x,y]:number[])=>({x:x+offset,y}),
   getContainer:()=>({clientWidth:100,clientHeight:100,append:()=>{}}),
   on:(k:string,fn:Fn)=>listeners.set(k,fn),off:(k:string)=>listeners.delete(k)
 }
 const pen=new Proxy<Record<string,unknown>>({
    arc:(x:number)=>{lastX=x},stroke:()=>{strokes++},createRadialGradient:()=>({addColorStop:()=>{}})
 },{get:(obj,key)=>obj[String(key)]??(()=>{})})
 const canvas={getContext:()=>pen,setAttribute:()=>{},remove:()=>{},dataset:{}}
 const globals:Record<string,unknown>={
   requestAnimationFrame:()=>++frames,cancelAnimationFrame:()=>{},matchMedia:()=>({matches:false}),
   window:{setTimeout:()=>1},document:{hidden:false,createElement:()=>canvas,addEventListener:()=>{},removeEventListener:()=>{}},
   performance:{now:()=>now},
 }
 const old=new Map(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]))
 for(const [k,value] of Object.entries(globals))Object.defineProperty(globalThis,k,{value,configurable:true})
 try{
   const hits:string[]=[]
   const m=new Motion(fakeMap as never,c=>hits.push(c))
   const tick=(time:number)=>{now=time;strokes=0;m['draw'](now)}
   const sites:Site[]=[10,20,30].map((lon,i)=>({id:String(i),lon,lat:30,name:'relay',first:1,last:3}))
   const visits=sites.map((site,i)=>({site,step:i}))
   const path={id:2,at:now,visits,branches:[{from:sites[0],to:sites[1],step:0},{from:sites[1],to:sites[2],step:1}]}
   m.show(path,true,14000);tick(1040)
   assert.equal(hits.length,0);assert.equal(strokes,0)
   m.show({...path,id:3},false,0);tick(1072)
   assert.equal(hits.length,1)
   assert.ok(strokes>0)
   tick(1305)
   assert.equal(hits.length,2)
   m.show({...path,id:3},false,10)
   tick(1580)
   assert.equal(hits.length,2)
   offset=23
   listeners.get('move')!();listeners.get('render')!()
   assert.equal(lastX,53)
   tick(3110);assert.equal(strokes,0);assert.equal(m['lines'].size,0)
   tick(50_000);assert.equal(hits.length,2)
   m.arrive([sites[0]]);tick(50_050)
   assert.equal(strokes,0);assert.equal(hits.at(-1),'arrival')
   m.destroy();assert.equal(listeners.size,0)
 }finally{
   for(const [key,d] of old)if(d)Object.defineProperty(globalThis,key,d)
     else Reflect.deleteProperty(globalThis,key)
 }
})

test('live activity and history honour the same sound selection',()=>{
 assert.equal(instrument('arrival','electric'),'electric')
 assert.equal(instrument('relay','electric'),'electric')
 assert.equal(instrument('arrival','marimba'),'retrospect')
 assert.equal(instrument('relay','marimba'),'rosewood')
})
