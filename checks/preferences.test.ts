import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DEFAULTS,preferences,remember} from '../src/app/preferences.ts'
import {normalized,setEndpoint} from '../src/model/colour.ts'

test('first visit and denied local storage are muted at 1x with the regional range',()=>{
 const denied=()=>{throw Error('denied')}
 assert.deepEqual(preferences({getItem:denied}),DEFAULTS)
 assert.deepEqual(preferences({getItem:()=>null}),DEFAULTS)
 assert.doesNotThrow(()=>remember(DEFAULTS,{setItem:denied}))
 assert.deepEqual(DEFAULTS,{history:'electric',audible:false,speed:1,opacity:.92,visible:true,range:{low:-113,high:-72}})
})
test('only explicit control preferences round trip, with malformed fields ignored',()=>{
 const ui={history:'electric' as const,audible:true,speed:2,opacity:0,visible:false,range:{low:-105,high:-62}}
 assert.equal(preferences({getItem:()=>JSON.stringify({history:'flicker'})}).history,'electric')
 assert.equal(preferences({getItem:()=>JSON.stringify({history:'marimba'})}).history,'marimba')
 const browserState={...ui,location:'sensitive',samples:[1],access:'sensitive'}
 let data=''
 remember(browserState,{setItem:(_,v)=>{data=v}})
 assert.deepEqual(JSON.parse(data),ui)
 assert.deepEqual(preferences({getItem:()=>data}),ui)
 for(const malformed of ['[', '{}','null',JSON.stringify({speed:8,opacity:109,range:{low:-74,high:-98},audible:'yes',visible:0})])
   assert.deepEqual(preferences({getItem:()=>malformed}),DEFAULTS)
})
test('the display range clips weak signals and keeps ordered endpoints',()=>{
 assert.equal(normalized(-114),0)
 assert.equal(normalized(-113),0)
 assert.ok(normalized(-112)>0)
 assert.equal(normalized(-72),1)
 assert.equal(setEndpoint(DEFAULTS.range,'low',-50).low,-82)
 assert.equal(setEndpoint(DEFAULTS.range,'high',-116).high,-103)
})
