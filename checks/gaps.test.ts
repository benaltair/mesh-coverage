import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {gapPadding,isGap,neighbourhoods,spread,type Neighbourhood,type Settlement} from '../src/model/gaps.ts'
import {degrees,distance,type LL} from '../src/model/geo.ts'

const index:Settlement[]=JSON.parse(gunzipSync(readFileSync('src/model/settlements.bin')).toString())
const disk:Settlement=['Centre',100,100,Array.from({length:8},(_,i)=>(15+i)*32+15)]
const r={x:100,y:100,w:8,h:1,z:10}
const encode=(db:number)=>(db+135)*3

test('area samples cover the neighbourhood and fit the tile padding at every model zoom',()=>{
 assert.ok(index.length>400)
 for(const [,x,y,offsets] of index){
   assert.equal(new Set(offsets).size,offsets.length)
   assert.ok(offsets.length>=8)
   for(const v of offsets){
     const dx=(v>>5)-15,dy=(v&31)-15
     for(const z of [7,8,9,10])assert.ok(Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*2**(z-10))<=gapPadding(z))
   }
   const field=new Uint8Array(25*25)
   const [sample]=neighbourhoods([['spot',x,y,offsets]],{x:x-12,y:y-12,w:25,h:25,z:10},field,-113)
   assert.ok(isGap(sample))
 }
 const centre=index.find(([name])=>name==='Duncan')!
 assert.ok(distance(degrees(centre[1]+.5,centre[2]+.5,10),[-123.70806,48.77861])<150)
})

test('only a strict majority below the user cutoff plus 10 dB qualifies',()=>{
 const field=Uint8Array.from([-115,-112,-110,-104,-103,-103,-103,-98],encode)
 const [half]=neighbourhoods([disk],r,field,-113)
 assert.equal(half.cutoff,-103)
 assert.equal(half.weak,4)
 assert.equal(isGap(half),false)
 const [weak]=neighbourhoods([disk],r,field,-112)
 assert.equal(weak.weak,7)
 assert.ok(isGap(weak))
 field.fill(encode(-93))
 assert.equal(neighbourhoods([disk],r,field,-112)[0].weak,0)
 assert.deepEqual(neighbourhoods([disk],{...r,w:7},field,-112),[])
 assert.deepEqual(neighbourhoods([disk],{...r,x:101},field,-112),[])
})

test('gap display keeps named centres first and makes room for repeater dots',()=>{
 const candidates:Neighbourhood[]=[0,20,90,110,220].map(x=>({name:'Town',point:[x,0],weak:9,total:10,cutoff:-103}))
 const project=([x,y]:LL)=>({x,y})
 assert.deepEqual(spread(candidates,project,36,[[100,0]]),[candidates[0],candidates[4]])
 assert.deepEqual(spread(candidates,project,36,[]),[candidates[0],candidates[2],candidates[4]])
})
