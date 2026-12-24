import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {radio,decode,regionFor} from '../src/model/field.ts'
import {profile} from '../src/model/profile.ts'
import {ViewField,nativeKey} from '../src/model/archive.ts'
import {present,type LL,type Site} from '../src/model/geo.ts'
import {candidates,endpoint,fixedPower,makeGraph,packPower,tracePair,LinkTable,unpackPower,triangle} from '../src/model/links.ts'

const engine=await radio(Uint8Array.from(readFileSync('src/model/radio.wasm')).buffer)
const start:LL=[-123.759091,48.830102],tolmie:LL=[-123.324555,48.456903]
const read=async(x:number,y:number)=>{
  const tile=(name:string)=>gunzipSync(readFileSync('public/'+name+'/v1/10/'+x+'-'+y+'.bin'))
  return {ground:decode(tile('terrain')),cover:tile('obstacles')}
}
const site=(id:string,[lon,lat]:LL):Site=>({id,name:id,lon,lat,last:30,first:1})
test('nearer sites in deep shadow lose to the longer path over clear terrain in both directions',async()=>{
  const a=site('a',start),b=site('b',tolmie),c=site('c',[-124.05639,48.82583])
  const outbound=await tracePair(a,b,engine,read)
  assert.ok(unpackPower(outbound)>=-113)
  assert.equal(await tracePair(b,a,engine,read),outbound)
  assert.equal(await tracePair(a,c,engine,read),0)
  assert.equal(await tracePair(a,site('d',[-126,49]),engine,read),0)
  assert.equal(await tracePair(a,a,engine,read),0)
})
test('both ends of a new link clear canopy as their antennas rise',async()=>{
  const ground=new Int16Array(512**2),cover=new Uint8Array(512**2).fill(10+32*7)
  const ray=async(tx:number,rx:number)=>fixedPower(await profile({from:start,to:[-123.70,48.83],tx,rx},async()=>({ground,cover})),engine)
  const low=await ray(4,4),high=await ray(24,24)
  assert.ok(high-low>24)
  assert.ok(Math.abs(await ray(24,4)-await ray(4,24))<.01)
  cover.fill(13)
  assert.ok(await ray(24,24)>await ray(4,4))
})
test('fixed links match both endpoint heights and positions, track the date, exclude vehicles and sort by signal',()=>{
  const a=site('a',start),b=site('b',tolmie),c=site('c',[-123.71,48.78])
  const later={...c,id:'next',first:12}
  const car={...c,id:'moving',name:'CarPeter'}
  const table=makeGraph([a,b,c].map(endpoint))
  table.values.set([-92,-104,-114].map(packPower))
  const current=[a,b,c,car,later].filter(s=>present(s,3))
  const paths=candidates(a,current,table)
  assert.deepEqual(paths.known.map(p=>p.site.id),['b','c'])
  assert.deepEqual(paths.known.filter(x=>x.power>=-100).map(p=>p.site.id),['b'])
  assert.equal(paths.missing.length,0)
  assert.equal(candidates(a,[{...b,height:55}],table).missing.length,1)
  assert.equal(candidates({...a,lon:a.lon+.00004},current,table).missing.length,2)
  assert.equal(candidates({...a,height:4},[b],table).missing.length,0)
  assert.equal(candidates(a,[{...b,local:true,height:11}],table).missing.length,1)
  assert.equal(table.get(endpoint(a),endpoint(c)),table.get(endpoint(c),endpoint(a)))
  assert.throws(()=>new LinkTable(new ArrayBuffer(32)))
})
test('published link cache is a compact, well-formed triangle with usable paths',()=>{
  const encoded=readFileSync('src/model/links.bin')
  const table=new LinkTable(Uint8Array.from(gunzipSync(encoded)).buffer)
  assert.equal(table.values.length,triangle(table.keys.size))
  assert.ok(table.keys.size>250&&table.values.some(n=>n>70))
})
test('handheld inspection returns eligible paths in order, retaining shared cells and separate historical positions',()=>{
  const point:LL=[-123.70806,48.77861]
  const a={...site('a',start),until:10},old={...a,until:10}
  const newer={...site('a',[-123.65,48.8]),from:10}
  const b=site('b',[-123.708,48.78])
  const c={...b,id:'c',first:4}
  const d={...b,id:'d',name:'TruckPeater'}
  const list=[old,newer,b,c,d]
  const field=new ViewField(regionFor([-123.71,48.77,-123.70,48.78],10),list)
  const {w,h}=field.spec.r
  for(const [s,v] of [[a,-95],[newer,-112],[b,-102]] as const)
    field.cells.get(nativeKey(s))!.patch={x:0,y:0,w,h,data:new Uint8Array(w*h).fill(packPower(v))}
  field.update(list.map(s=>({...s})))
  const ids=(time:number,only:string|null=null)=>field.sample(point,time,only)?.paths.map(p=>p.site.id)
  assert.deepEqual(ids(3),['a','b'])
  assert.deepEqual(ids(6),['a','b','c'])
  assert.deepEqual(ids(10),['b','c','a'])
  assert.deepEqual(ids(12,'b'),['b'])
  assert.equal(field.sample(point,6,null)?.power,-95)
  assert.equal(field.sample(point,10,null)?.power,-102)
})
