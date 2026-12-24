import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readView,viewHash,limitCenter,overviewZoom,regionalCenter,regionalZoom} from '../src/map/camera.ts'
import {merc,EXTENT,FOCUS} from '../src/model/geo.ts'

test('map links round trip without a server query and reject invalid centres',()=>{
 const hash=viewHash([-123.7585121,48.8314495],12.5671)
 assert.ok(/^#12\.567\//.test(hash))
 const v=readView(hash)!
 assert.equal(v.zoom,12.567)
 assert.ok(Math.abs(v.center[1]-48.8314495)<1e-6)
 assert.equal(readView('#12/0/0'),null)
 assert.equal(readView('#18/48.7/-123.75'),null)
 assert.equal(readView('#8/48.73/-123.55/50'),null)
})
for(const [w,h] of [[320,568],[390,844],[768,1050],[1366,768],[1536,960],[1920,1080],[844,390]]) {
 test('entire modeled area fits '+w+' x '+h,()=>{
  const z=overviewZoom(w,h)
  const [cx,cy]=merc(...limitCenter(FOCUS,z,z),z)
  assert.ok(regionalZoom(w,h)>z)
  for(const lon of [EXTENT[0],EXTENT[2]])for(const lat of [EXTENT[1],EXTENT[3]]){
    const [x,y]=merc(lon,lat,z)
    assert.ok(Math.abs(x-cx)<w/2-20)
    assert.ok(Math.abs(y-cy)<h/2-69)
  }
 })
}

test('the small portrait overview keeps both ends of the Strait clear of the controls',()=>{
 for(const [w,h] of [[320,568],[375,640],[390,844],[430,932]]){
   const z=regionalZoom(w,h)
   const origin=merc(...regionalCenter(w,h,z),z)[1]
   const y=(lon:number,lat:number)=>merc(lon,lat,z)[1]-origin+h/2
   assert.ok(y(-123.365,48.428)<h-190)
   assert.ok(y(-123.94,49.16)>78)
   assert.ok(y(-123.12,49.28)>64)
 }
 assert.deepEqual(regionalCenter(1536,1024,8),FOCUS)
 assert.deepEqual(regionalCenter(390,844,regionalZoom(390,844)),FOCUS)
})
