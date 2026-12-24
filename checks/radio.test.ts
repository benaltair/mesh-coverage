import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Field,plan,radio,decode } from '../src/model/field.ts'
import { degrees,merc,scaleAt, type Site } from '../src/model/geo.ts'
const bytes=Uint8Array.from(readFileSync('src/model/radio.wasm')).buffer
const fromPixel=(x:number,y:number,z:number):Site=>{
  const [lon,lat]=degrees(x+.5,y+.5,z)
  return {id:'t',name:'t',lon,lat,first:1,last:3}
}

test('free space loss and ITU single-edge approximation',async()=>{
 const wasm=await radio(bytes)
 for(const m of [30,155,500,1000,6000,14850,58210]) {
   const expected=32.45+20*Math.log10(909)+20*Math.log10(m/1000)
   assert.ok(Math.abs(wasm.loss(m)-expected)<.01)
 }
 for(let v=-1;v<100;v+=.05) {
   const expected=v<=-.78?0:6.9+20*Math.log10(Math.sqrt(1+(v-.1)**2)+v-.1)
   assert.ok(Math.abs(wasm.knife(v)-expected)<.01)
 }
})

test('no missing rays or out-of-frame writes on flat ground, including clipped wedges',async()=>{
 const engine=await radio(bytes)
 for (let i=0;i<80;i++){
   const x=40960,y=90250,z=9
   const dx=i===0?54:(i*97)%359-133,dy=i===0?45:(i*47)%287-100
   const site=fromPixel(x+dx,y+dy,z)
   const spec=plan({x,y,w:109,h:91,z},[site])
   const f=new Field(engine,spec)
   f.calculate(spec.layers[0])
   assert.ok(f.dem.every(n=>n===0))
   assert.ok(f.pixels.every(n=>n===0))
   const result=f.combine(2,null)
   if(result.includes(0)) {
     const index=result.indexOf(0)
     assert.fail('missing path to '+[index%109, Math.floor(index/109)]+' from '+[dx,dy])
   }
 }
})

test('a ridge attenuates the shadow side and leaves unobstructed paths unchanged',async()=>{
 const engine=await radio(bytes)
 const r={x:40960,y:90250,z:9,w:201,h:101}
 const tx=fromPixel(r.x+30,r.y+50,r.z)
 const spec=plan(r,[tx])
 const f=new Field(engine,spec)
 f.calculate(spec.layers[0])
 const flat=f.combine(2,null).slice()
 for(let j=0;j<spec.dem.h;j++)f.dem[j*spec.dem.w+65]=200
 f.calculate(spec.layers[0])
 const shadow=f.combine(2,null)
 assert.ok(flat[50*201+100]-shadow[50*201+100]>60)
 assert.equal(flat[50*201+39],shadow[50*201+39])
 assert.ok(flat[50*201+39]>flat[50*201+150])
 assert.ok(shadow[50*201+30]>245)
 assert.ok(f.combine(0,null).every(p=>!p))
})

test('strongest signal and time are consistent even for overlapping repeaters',async()=>{
 const engine=await radio(bytes)
 const r={x:40960,y:90250,z:9,w:201,h:101}
 const left=fromPixel(r.x+10,r.y+50,r.z)
 const right={...fromPixel(r.x+148,r.y+60,r.z),id:'r',first:2}
 const spec=plan(r,[left,right])
 const f=new Field(engine,spec)
 for(const l of spec.layers)f.calculate(l)
 const a=f.combine(1,null).slice(),b=f.combine(3,'r').slice(),both=f.combine(3,null)
 for(let i=0;i<both.length;i++)assert.equal(both[i],Math.max(a[i],b[i]))
 assert.equal(f.sample([right.lon,right.lat],3,null)?.winner?.id,'r')
 assert.equal(f.sample([right.lon,right.lat],1,null)?.winner?.id,'t')
})

test('projection round trips and terrain decodes near Duncan',()=>{
 const [lon,lat]=[-123.71,48.78]
 const [x,y]=merc(lon,lat,9)
 const pt=degrees(x,y,9)
 assert.ok(Math.hypot(lon-pt[0],lat-pt[1])<1e-8)
 assert.ok(Math.abs(scaleAt(lat,9)-101)<1)
 const t=decode(gunzipSync(readFileSync('public/terrain/v1/9/80-176.bin')))
 assert.ok(t.every(s=>s>=0 && s<2500))
 assert.ok(Math.abs(t[Math.floor(y%512)*512+Math.floor(x%512)]-12)<4)
})
