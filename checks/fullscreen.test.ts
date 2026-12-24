import {test} from 'node:test'
import assert from 'node:assert/strict'
import {enterFullscreen,leaveFullscreen,fullscreenElement} from '../src/app/fullscreen.ts'

test('request fullscreen from the click even if the browser omits fullscreenEnabled',async()=>{
 let requested=false
 const normal=enterFullscreen({requestFullscreen:()=>{requested=true;return Promise.resolve()}} as unknown as HTMLElement)
 assert.equal(requested,true)
 assert.ok(await normal)
 let count=0
 assert.ok(await enterFullscreen({requestFullscreen:(options?:FullscreenOptions)=>{
  count++;return options?Promise.reject(Error()):Promise.resolve()
 }} as HTMLElement))
 assert.equal(count,2)
})
test('prefixed WebKit enter, native exit and presentation-only fallback',async()=>{
 let active=false
 const node={webkitRequestFullscreen(){active=true}}
 assert.ok(await enterFullscreen(node as unknown as HTMLElement))
 assert.ok(active)
 const doc={webkitFullscreenElement:node,webkitExitFullscreen(){active=false}} as unknown as Document
 assert.ok(fullscreenElement(doc))
 leaveFullscreen(doc)
 assert.ok(!active)
 assert.equal(await enterFullscreen({} as HTMLElement),false)
})
