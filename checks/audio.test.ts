import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fade,prepareClips,type Voice} from '../src/live/audio.ts'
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

test('a history performance traverses 232 distinct recorded attacks in six slots before returning',()=>{
  const p=new Effects(()=>.3)
  assert.equal(p.hit('arrival',0,0)?.name,'electric')
  p.reset();p.history='marimba'
  const first=new Set<number>()
  for(let i=0;i<232;i++){
    const hit=p.hit('arrival',i*32,0)!
    assert.equal(hit.slot,i%6)
    first.add(hit.offset)
  }
  assert.equal(first.size,232)
  assert.equal(p.hit('arrival',232*32,0)?.offset,0)
})

test('a reused slot fades to silence before stopping and a cancelled pending hit stays silent',()=>{
  const calls:number[][]=[]
  const record=(...v:number[])=>calls.push(v)
  const voice={level:.25,start:1,gain:{gain:{setValueAtTime:record,linearRampToValueAtTime:record}},source:{stop:record}} as unknown as Voice
  fade(voice,1.2)
  assert.deepEqual(calls,[[.25,1.2],[0,1.2+.045],[1.2+.045+.002]])
  calls.length=0
  fade(voice,.99)
  assert.deepEqual(calls,[[.99]])
})
