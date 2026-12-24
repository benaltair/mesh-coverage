import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fade,prepareClips,MAX_CHANNELS,SamplePlayer,type Voice} from '../src/live/audio.ts'
import {Effects,samples,type Instrument} from '../src/live/effects.ts'

test('each recorded clip is independent and silent on both edges',()=>{
  const createBuffer=(_:number,n:number,sampleRate:number)=>{
    const pcm=new Float32Array(n)
    return {getChannelData:()=>pcm,length:n,sampleRate}
  }
  for(const name of Object.keys(samples) as Instrument[]){
    const file=readFileSync('public/audio/'+name+'.wav')
    const pcm=new Int16Array(file.buffer,file.byteOffset+44,(file.length-44)/2)
    const take=createBuffer(1,pcm.length,22050)
    take.getChannelData().set(Float32Array.from(pcm,s=>s/32768))
    const bank=prepareClips({createBuffer} as unknown as BaseAudioContext,take as unknown as AudioBuffer,name)
    assert.equal(bank.length,samples[name].count)
    for(const clip of bank){
      const v=clip.getChannelData(0)
      assert.ok(v[0]===0&&v.at(-1)===0)
      assert.ok(v.some(f=>Math.abs(f)>.04))
      assert.notEqual(v.buffer,take.getChannelData().buffer)
    }
  }
})

test('a history performance traverses 232 distinct recorded attacks before returning',()=>{
  const p=new Effects(()=>.3)
  assert.equal(p.hit('arrival',0,0)?.name,'electric')
  p.reset();p.history='marimba'
  const first=new Set<number>()
  for(let i=0;i<232;i++){
    const hit=p.hit('arrival',i*32,0)!
    assert.equal(hit.duration,.448)
    first.add(hit.offset)
  }
  assert.equal(first.size,232)
  assert.equal(p.hit('arrival',232*32,0)?.offset,0)
})

test('manual pause fades to silence before stopping and a cancelled pending hit stays silent',()=>{
  const calls:number[][]=[]
  const record=(...v:number[])=>calls.push(v)
  const voice={level:.25,start:1,gain:{gain:{setValueAtTime:record,linearRampToValueAtTime:record}},source:{stop:record}} as unknown as Voice
  fade(voice,1.2)
  assert.deepEqual(calls,[[.25,1.2],[0,1.2+.045],[1.2+.045+.002]])
  calls.length=0
  fade(voice,.99)
  assert.deepEqual(calls,[[.99]])
})

function fakeOutput(){
  const events={gains:0,pans:0,starts:[] as number[],stops:[] as number[],ramps:[] as number[]}
  const param=()=>({value:0,setValueAtTime:()=>{},linearRampToValueAtTime:(_:number,at:number)=>events.ramps.push(at)})
  const ctx={currentTime:0,destination:{},
    createGain(){events.gains++;return {gain:param(),connect:(target:unknown)=>target}},
    createStereoPanner(){events.pans++;return {pan:param(),connect:()=>{}}},
    createBufferSource(){return {playbackRate:param(),connect:()=>{},
      start:(at:number)=>events.starts.push(at),stop:(at:number)=>events.stops.push(at)}}
  }
  return {events,ctx,player:new SamplePlayer(ctx as unknown as BaseAudioContext)}
}

test('a continuous Music burst plays every admitted attack without cutting a ringing note',()=>{
  for(const kind of ['arrival','relay'] as const){
    const {events,ctx,player}=fakeOutput()
    const p=new Effects(()=>.99)
    p.history='marimba'
    const bank=Array.from({length:232},()=>({duration:.448})) as AudioBuffer[]
    for(let ms=0;ms<8000;ms++){
      ctx.currentTime=ms/1000
      const hit=p.hit(kind,ms,(ms%20-10)/10)
      if(hit)assert.equal(player.play(bank,hit),true)
    }
    assert.equal(events.starts.length,kind==='arrival'?250:171)
    assert.equal(events.starts[0],.04)
    assert.equal(events.stops.length,0)
    assert.equal(events.ramps.length,0)
    assert.ok(events.gains<=MAX_CHANNELS)
    assert.equal(events.pans,events.gains)
    player.stop()
    assert.ok(events.stops.length>0&&events.stops.length<=MAX_CHANNELS)
    const n=events.stops.length
    player.stop()
    assert.equal(events.stops.length,n)
  }
})

test('Electric releases finish before the next arrival and recycle two channels',()=>{
 const {events,ctx,player}=fakeOutput()
 const p=new Effects(()=>.75)
 const bank=Array.from({length:12},()=>({duration:.2})) as AudioBuffer[]
 for(let ms=0;ms<8000;ms+=32){
    ctx.currentTime=ms/1000
    assert.ok(player.play(bank,p.hit('arrival',ms,.2)!))
 }
 assert.equal(events.starts.length,250)
 assert.equal(events.gains,2)
 assert.equal(events.ramps.length,249)
 assert.ok(events.stops.every((t,i)=>t<events.starts[i+1]))
 assert.ok(events.ramps.every((t,i)=>t<events.stops[i]))
})

test('safety limit protects existing voices from accidental duplicate starts',()=>{
 const {events,player}=fakeOutput()
 const policy=new Effects()
 policy.history='marimba'
 const hit=policy.hit('relay',0,0)!
 const bank=[{duration:.448}] as AudioBuffer[]
 for(let i=0;i<MAX_CHANNELS;i++)assert.ok(player.play(bank,hit))
 assert.equal(player.play(bank,hit),false)
 assert.equal(events.stops.length,0)
 assert.equal(events.pans,MAX_CHANNELS)
})
