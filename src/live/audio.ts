import {samples,durationAt,type Hit,type Instrument} from './effects.ts'

// Strip the padding between recorded strikes once at the output sample rate.
// Both ends reach zero with zero slope. Every Music hit can play to its end
// even at the fastest admission rate, without stealing a ringing voice.
const smooth=(v:number)=>v*v*(3-2*v)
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
    const attack=Math.round(rate*.007),tail=Math.round(rate*(name==='electric'?.005:.096))
    for(let j=0;j<attack;j++)out[j]*=smooth(j/attack)
    for(let j=0;j<tail;j++)out[n-1-j]*=smooth(j/tail)
    return clip
  })
}

export interface Voice {source:AudioBufferSourceNode;gain:GainNode;start:number;level:number}
interface Channel {
  gain:GainNode
  pan:StereoPannerNode
  free:number
  voice?:Voice
}

export function fade(voice:Voice,time:number,duration=.045){
  const {gain,level,source,start}=voice
  if(time<=start){source.stop(time);return start}
  gain.gain.setValueAtTime(level,time)
  gain.gain.linearRampToValueAtTime(0,time+duration)
  source.stop(time+duration+.002)
  return time+duration+.002
}

// 448 ms / 32 ms = 14 simultaneous strikes at the extreme, plus two
// spare channels for quiet time between uses. AudioBufferSourceNode is
// single-use. Leave its downstream graph in place across every burst.
export const MAX_CHANNELS=16
const LEAD=.04
const GUARD=.006
export class SamplePlayer {
  private ctx:BaseAudioContext
  private channels:Channel[]=[]
  private electric?:Channel
  constructor(context:BaseAudioContext){this.ctx=context}

  private channel(at:number){
    const available=this.channels.find(c=>c.free+GUARD<=at)
    if(available)return available
    if(this.channels.length>=MAX_CHANNELS)return
    const gain=this.ctx.createGain(),pan=this.ctx.createStereoPanner()
    gain.gain.value=0
    gain.connect(pan).connect(this.ctx.destination)
    const channel:Channel={gain,pan,free:0}
    this.channels.push(channel)
    return channel
  }

  private release(channel:Channel,time:number,duration:number){
    if(!channel.voice||channel.free<=time)return
    channel.free=Math.min(channel.free,fade(channel.voice,time,duration))
    channel.voice=undefined
  }

  stop(){
    const now=this.ctx.currentTime
    for(const channel of this.channels)this.release(channel,now,.045)
    this.electric=undefined
  }

  play(clips:AudioBuffer[],hit:Hit,at=this.ctx.currentTime+LEAD){
    const sample=clips[Math.round(hit.offset/samples[hit.name].length)]
    if(!sample)return false
    const channel=this.channel(at)
    if(!channel)return false
    // Contacts alternate. Finish the old buzz a little before the new one.
    if(hit.name==='electric'){
      if(this.electric)this.release(this.electric,at-.012,.009)
      this.electric=channel
    }
    const source=this.ctx.createBufferSource()
    source.buffer=sample
    source.playbackRate.value=hit.rate
    // Change level and position only in the silent gap on this channel.
    channel.gain.gain.setValueAtTime(hit.gain,at-.002)
    channel.pan.pan.setValueAtTime(hit.pan,at-.002)
    source.connect(channel.gain)
    channel.voice={source,gain:channel.gain,start:at,level:hit.gain}
    channel.free=at+sample.duration/hit.rate
    // One-shot sources are reclaimed by Web Audio. No onended callbacks,
    // graph disconnections or scheduled stops during Music playback.
    source.start(at)
    return true
  }
}
