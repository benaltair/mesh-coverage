import {test} from 'node:test'
import assert from 'node:assert/strict'
import {FrameBuffer} from '../edge/frames.ts'
import {relayDirectory,resolveFrame} from '../src/live/paths.ts'
import {present,infrastructure,type Site} from '../src/model/geo.ts'

const now=Date.parse('2026-12-24T09:00:00Z')
const make=(id:string,name='Station'):Site=>({id:id.padEnd(16,'0'),name,first:1,last:now,lon:-123.77,lat:48.9})
const sites=[make('AABBCC'),make('AABB11'),make('112233'),make('887766'),make('66FFCC','Relay 🚘')]
const data={receivedAt:new Date(now).toISOString(),messageHash:'ACCDFC12',routeType:'Flood',payloadType:'TextMessage',
  hashSize:3,path:['112233','AABBCC','887766'],text:'private',observerId:'observer',sender:'sender',payloadRaw:'raw'}

test('only vehicle markings remove infrastructure and ambiguous prefixes break the chain',()=>{
 assert.ok(present(make('CCDD','Mobile Hill'),now))
 for(const car of ['🚗','🛻','🚙','🚘','🚐','🏎️'])assert.ok(!infrastructure(make('CCDD','Hill '+car)))
 const vans=['TruckPeater','CarPeater','carpeater','TRUCKPEATER','CaRpEAtER','aTruckpeater77','Carpeter','trUckPeter','CARPETER','TruckPeter'].map((word,i)=>
   make('FF000'+i,'VE7'+word+'West'))
 for(const site of vans)assert.equal(present(site,now),false)
 for(const word of ['Mobile Harbour','Truck Hill','Carleton Ridge'])assert.ok(infrastructure(make('6362',word)))
 const d=relayDirectory([...sites,...vans])
 for(const site of vans)assert.equal(d.get(site.id.slice(0,6)),null)
 assert.equal(d.get('AABB'),null)
 assert.equal(d.get('66FFCC'),null)
 const output=resolveFrame({id:2,at:now,reports:2,points:[['112233',0],['AABB',1],['887766',2]],links:[[0,1],[1,2]]},d)
 assert.equal(output.visits.length,2);assert.equal(output.branches.length,0)
})

test('branches accumulate under one ephemeral id with no observer identity, content or packet hash',()=>{
 const b=new FrameBuffer()
 assert.ok(b.ingest(data,now,true))
 for(let i=0;i<20;i++)b.ingest({...data,path:['112233','AABB11','887766']},now)
 const pack=b.flush(now)
 assert.equal(pack.recent.length,0);assert.equal(pack.live.length,1)
 const [frame]=pack.live
 assert.equal(frame.reports,21)
 assert.equal(frame.points.length,4);assert.equal(frame.links.length,4)
 assert.doesNotMatch(JSON.stringify(pack),/ACCDFC12|sender|observer|private|raw|payloadType/)
 const graph=resolveFrame(frame,relayDirectory(sites))
 assert.equal(graph.branches.length,4)
 assert.deepEqual(b.flush(now),{live:[],recent:[]})
 b.ingest(data,now+10)
 assert.equal(b.flush(now+10).live[0].id,frame.id)
 assert.equal(b.ingest(data,now+60001),false)
})

test('trace readings, directs and malformed paths never create relay links',()=>{
 for(const changes of [{payloadType:'Trace'},{routeType:'Direct'},{routeType:'TransportDirect'},
   {routeType:'Tunnel'},{path:['112233','junk','887766']},{path:['112233','AA','887766']}]){
  const b=new FrameBuffer()
  b.ingest({...data,...changes},now)
  assert.equal(b.flush(now).live[0].links.length,0)
 }
})

test('only a repeater advert can identify the starting point of a flood',()=>{
 for(const role of ['Companion','Repeater']){
  const b=new FrameBuffer()
  b.ingest({...data,payloadType:'Advert',node:{role,publicKey:'F'.repeat(64)}},now,true)
  const frame=b.flush(now).recent[0]
  assert.equal(frame.points.length,role==='Repeater'?4:3)
  assert.doesNotMatch(JSON.stringify(frame),/F{7}/)
 }
})
