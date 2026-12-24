import {prepareClips,SamplePlayer} from '../src/live/audio.ts'
import {Effects,type Instrument} from '../src/live/effects.ts'

// Run manually in a browser or a local WebKit test process. Everything ends
// in an OfflineAudioContext. No audio device or microphone is opened.
export async function renderBursts(load:(name:Instrument)=>Promise<ArrayBuffer>){
  const results=[]
  for(const name of ['retrospect','rosewood','electric'] as const){
    const data=await load(name)
    for(const rate of [44100,48000]){
      const ctx=new OfflineAudioContext(2,9*rate,rate)
      const clips=prepareClips(ctx,await ctx.decodeAudioData(data.slice(0)),name)
      const player=new SamplePlayer(ctx),policy=new Effects(()=>.92)
      const kind=name==='rosewood'?'relay':'arrival'
      policy.history=name==='electric'?'electric':'marimba'
      let count=0
      for(let ms=0;ms<8000;ms++){
        const hit=policy.hit(kind,ms,Math.sin(ms/180))
        if(!hit)continue
        if(!player.play(clips,hit,.04+ms/1000))throw Error('An admitted strike could not play')
        count++
      }
      const rendered=await ctx.startRendering()
      let peak=0,jump=0,tail=0,silence=0
      for(let channel=0;channel<2;channel++){
        const v=rendered.getChannelData(channel)
        let quiet=0
        for(let i=1;i<v.length;i++){
          peak=Math.max(peak,Math.abs(v[i]))
          jump=Math.max(jump,Math.abs(v[i]-v[i-1]))
          if(i>8.6*rate)tail=Math.max(tail,Math.abs(v[i]))
          if(i>.2*rate&&i<7.95*rate){
            quiet=v[i]===0?quiet+1:0
            silence=Math.max(silence,quiet)
          }
        }
      }
      const pass=count===(kind==='relay'?171:250)&&peak>0&&peak<.25&&jump<.01&&tail===0&&
        (name==='electric'||silence<128)
      results.push({name,rate,count,peakDB:20*Math.log10(peak),jump,tail,silence,pass})
    }
  }
  return results
}
