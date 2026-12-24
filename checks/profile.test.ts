import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {decode} from '../src/model/field.ts'
import {profile} from '../src/model/profile.ts'
import type {LL} from '../src/model/geo.ts'

const prevost:LL=[-123.759091,48.830102]
const read=async(x:number,y:number)=>{
 const tile=async(type:string)=>gunzipSync(await readFile('public/'+type+'/v1/10/'+x+'-'+y+'.bin'))
 return {ground:decode(await tile('terrain')),cover:await tile('obstacles')}
}

test('fixed-antenna paths clear bare ground from Prevost across the strait and south to Tolmie',async()=>{
 const pairs:[LL,number][]=[
  [[-123.324555,48.456903],52.4],
  [[-123.066531,49.083293],57.9],
  [[-123.251042,49.256691],60.2],
  [[-123.249809,49.269109],61.3],
 ]
 for(const [to,km] of pairs){
  const p=await profile({from:prevost,to,tx:4,rx:4},read)
  assert.ok(Math.abs(p.metres/1000-km)<.1)
  assert.ok(p.terrainGap>0,km+' km terrain gap '+p.terrainGap)
  assert.ok(p.surfaceGap<=p.terrainGap)
 }
})

test('the intervening ridge blocks the path to Lake Cowichan',async()=>{
 const p=await profile({from:prevost,to:[-124.05639,48.82583],tx:4,rx:1.5},read)
 assert.ok(p.terrainGap < -550)
 assert.ok(p.terrainGap > -650)
})
test('curvature, canopy and mast clearance each affect an otherwise flat profile',async()=>{
 const ground=new Int16Array(512**2),cover=new Uint8Array(512**2)
 const link={from:prevost,to:[-123.0,48.830102] as LL,tx:4,rx:4}
 const tiles=async()=>({ground,cover})
 const far=await profile(link,tiles)
 assert.ok(far.terrainGap<-35)
 link.to[0]=prevost[0]+.04
 cover.fill(8+32*5)
 const canopy=await profile(link,tiles)
 assert.ok(canopy.trees&&canopy.surfaceGap<0&&canopy.terrainGap>3)
 assert.ok((await profile({...link,rx:12,tx:12},tiles)).surfaceGap>3)
 await assert.rejects(profile({...link,to:prevost},read))
 await assert.rejects(profile({...link,to:[-127,50]},read))
})
