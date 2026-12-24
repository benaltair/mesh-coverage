import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DEFAULTS,preferences,remember,initialLive,liveAt} from '../src/app/preferences.ts'
import {normalized,setEndpoint} from '../src/model/colour.ts'

test('first visit and denied local storage are muted at 1x with the regional range',()=>{
 const denied=()=>{throw Error('denied')}
 assert.deepEqual(preferences({getItem:denied}),DEFAULTS)
 assert.deepEqual(preferences({getItem:()=>null}),DEFAULTS)
 assert.doesNotThrow(()=>remember(DEFAULTS,{setItem:denied}))
 assert.deepEqual(DEFAULTS,{live:false,gaps:false,history:'electric',audible:false,speed:1,opacity:.92,visible:true,range:{low:-113,high:-72}})
})
test('only explicit control preferences round trip, with malformed fields ignored',()=>{
 const ui={live:true,gaps:true,history:'electric' as const,audible:true,speed:2,opacity:0,visible:false,range:{low:-105,high:-62}}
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
test('the saved heatmap opacity stays the same with Live on, off and after a reload',()=>{
 for(const opacity of [0,.58,1]){
   const saved=preferences({getItem:()=>JSON.stringify({live:true,opacity,liveOpacity:.26})})
   assert.deepEqual(saved,{...DEFAULTS,live:true,opacity})
   let raw=''
   for(const live of [false,true]){
     remember({...saved,live},{setItem:(_,data)=>{raw=data}})
     assert.equal('liveOpacity' in JSON.parse(raw),false)
     assert.deepEqual(preferences({getItem:()=>raw}),{...saved,live})
   }
 }
 assert.equal(preferences({getItem:()=>'{"live":true,"liveOpacity":0}'}).opacity,DEFAULTS.opacity)
})

test('the display range clips weak signals and keeps ordered endpoints',()=>{
 assert.equal(normalized(-114),0)
 assert.equal(normalized(-113),0)
 assert.ok(normalized(-112)>0)
 assert.equal(normalized(-72),1)
 assert.equal(setEndpoint(DEFAULTS.range,'low',-50).low,-82)
 assert.equal(setEndpoint(DEFAULTS.range,'high',-116).high,-103)
})

test('Live stays selected across history and returns on Today unless switched off',()=>{
 assert.equal(liveAt(true,4,4,false),true)
 assert.equal(liveAt(true,3,4,false),false)
 assert.equal(liveAt(true,4,4,true),false)
 assert.equal(liveAt(false,4,4,false),false)
 assert.equal(initialLive('?live=0',true),false)
 assert.equal(initialLive('?live=1',false),true)
 assert.equal(initialLive('?live=other',true),true)
 assert.equal(initialLive('',true),true)
 const old=preferences({getItem:()=>JSON.stringify({history:'marimba',speed:2})})
 assert.deepEqual(old,{...DEFAULTS,speed:2,history:'marimba'})
})
