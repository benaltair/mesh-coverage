import {samples,durationAt,type Hit,type Instrument} from './effects.ts'

// Separate the decoded take at the device sample rate once. Each source
// begins and ends in silence, even with fractional resampling boundaries.
export function prepareClips(ctx:BaseAudioContext,take:AudioBuffer,name:Instrument){
  const rate=take.sampleRate
  const pcm=take.getChannelData(0)
  const {count,length}=samples[name]
  if(Math.abs(take.length-count*length*rate)>2)throw Error('Unexpected sound bank length')
  return Array.from({length:count},(_,i)=>{
    const start=Math.round(i*length*rate)
    const n=Math.min(Math.round(durationAt(name,i)*rate),pcm.length-start)
    const clip=ctx.createBuffer(1,n,rate)
    const out=clip.getChannelData(0)
    out.set(pcm.subarray(start,start+n))
    const attack=Math.round(rate*.007),tail=Math.round(rate*.005)
    for(let j=0;j<attack;j++)out[j]*=j/attack
    for(let j=0;j<tail;j++)out[n-1-j]*=j/tail
    return clip
  })
}

export interface Voice {source:AudioBufferSourceNode;gain:GainNode;start:number;level:number}

// The attack is already in the clip. A slot's gain stays constant until
// it is released. Never cancel a scheduled ramp and read a stale gain.
export function fade(voice:Voice,time:number,duration=.045){
  const {gain,level,source,start}=voice
  if(time<=start){source.stop(time);return}
  gain.gain.setValueAtTime(level,time)
  gain.gain.linearRampToValueAtTime(0,time+duration)
  source.stop(time+duration+.002)
}

export function playHit(ctx:BaseAudioContext,clips:AudioBuffer[],players:Map<number,Voice>,hit:Hit,at=ctx.currentTime+.012){
  const sample=clips[Math.round(hit.offset/samples[hit.name].length)]
  if(!sample)return
  const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner()
  const old=players.get(hit.slot)
  // A fresh Electric pulse interrupts the last contact with a soft gap.
  // Complete the release inside the 12 ms lookahead so two never stack.
  if(old){
    if(hit.name==='electric')fade(old,at-.012,.009)
    else fade(old,at)
  }
  source.buffer=sample
  source.playbackRate.value=hit.rate
  pan.pan.value=hit.pan
  gain.gain.value=hit.gain
  source.connect(gain).connect(pan).connect(ctx.destination)
  const voice={source,gain,start:at,level:hit.gain}
  players.set(hit.slot,voice)
  source.onended=()=>{
    source.disconnect();gain.disconnect();pan.disconnect()
    if(players.get(hit.slot)===voice)players.delete(hit.slot)
  }
  source.start(at)
}
