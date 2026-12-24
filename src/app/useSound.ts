import {useCallback,useEffect,useRef,useState} from 'react'
import {instrument,Effects,type Cue,type HistorySound} from '../live/effects'

interface Voice {source:AudioBufferSourceNode;gain:GainNode}

function fade(voice:Voice,time:number){
  const level=voice.gain.gain
  level.cancelScheduledValues(time)
  level.setValueAtTime(level.value,time)
  level.linearRampToValueAtTime(0,time+.024)
  voice.source.stop(time+.027)
}

export function useSound(initial:boolean,history:HistorySound,live:boolean){
  const voiceName=instrument(live?'relay':'arrival',history)
  const active=useRef(voiceName)
  const [audible,setAudible]=useState(initial)
  const [issue,setIssue]=useState('')
  const context=useRef<AudioContext|null>(null)
  const clips=useRef(new Map<string,AudioBuffer>())
  const loading=useRef(new Set<string>())
  const enabled=useRef(initial)
  const players=useRef(new Map<number,Voice>())
  const policy=useRef(new Effects())
  const stop=useCallback(()=>{
    policy.current.reset()
    const time=context.current?.currentTime
    if(time===undefined)return
    for(const voice of players.current.values())fade(voice,time)
    players.current.clear()
  },[])
  useEffect(()=>{active.current=voiceName;policy.current.history=history;stop()},[voiceName,history,stop])
  const cue=useCallback((name:Cue,x=0)=>{
    const ctx=context.current
    if(!enabled.current||document.hidden||ctx?.state!=='running'||!clips.current.has(active.current))return
    const hit=policy.current.hit(name,ctx.currentTime*1000,x)
    if(!hit)return
    const sample=clips.current.get(hit.name)
    if(!sample)return
    const source=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner()
    const time=ctx.currentTime
    const old=players.current.get(hit.slot)
    if(old)fade(old,time)
    source.buffer=sample
    source.playbackRate.value=hit.rate
    pan.pan.value=hit.pan
    gain.gain.setValueAtTime(0,time)
    gain.gain.linearRampToValueAtTime(hit.gain,time+.007)
    source.connect(gain).connect(pan).connect(ctx.destination)
    const voice={source,gain}
    players.current.set(hit.slot,voice)
    source.onended=()=>{
      source.disconnect();gain.disconnect();pan.disconnect()
      if(players.current.get(hit.slot)===voice)players.current.delete(hit.slot)
    }
    source.start(time,hit.offset,hit.duration)
  },[])
  const unlock=useCallback(()=>{
    if(!enabled.current||document.hidden)return
    const fail=()=>{
      if(!enabled.current||voiceName!==active.current)return
      stop();enabled.current=false;setAudible(false)
      setIssue('Sound unavailable. Try unmuting again.')
    }
    try{
      const ctx=context.current??(context.current=new AudioContext({latencyHint:'interactive'}))
      // Some browsers keep resume pending until a tap. Try again with a
      // genuine gesture, while allowing a remembered unmute where supported.
      if(ctx.state!=='running')void ctx.resume().catch(()=>{})
      if(clips.current.has(voiceName)||loading.current.has(voiceName))return
      loading.current.add(voiceName)
      void fetch('/coverage/audio/'+voiceName+'.wav?v=5',{signal:AbortSignal.timeout(16000)})
        .then(async res=>{
          if(!res.ok)throw Error()
          clips.current.set(voiceName,await ctx.decodeAudioData(await res.arrayBuffer()))
        }).catch(fail).finally(()=>{loading.current.delete(voiceName)})
    }catch{fail()}
  },[stop,voiceName])
  const toggle=useCallback(()=>{
    setIssue('')
    enabled.current=!enabled.current
    setAudible(enabled.current)
    if(enabled.current)unlock()
    else stop()
  },[unlock,stop])
  useEffect(()=>{
    if(!audible)return
    unlock()
    const resume=()=>{if(context.current?.state!=='running')unlock()}
    const visibility=()=>{if(document.hidden)stop();else resume()}
    window.addEventListener('pointerdown',resume)
    window.addEventListener('keydown',resume)
    window.addEventListener('touchend',resume)
    document.addEventListener('visibilitychange',visibility)
    return ()=>{
      window.removeEventListener('pointerdown',resume)
      window.removeEventListener('keydown',resume)
      window.removeEventListener('touchend',resume)
      document.removeEventListener('visibilitychange',visibility)
    }
  },[audible,unlock,stop])
  useEffect(()=>{
    if(!issue)return
    const id=setTimeout(()=>setIssue(''),4500)
    return ()=>clearTimeout(id)
  },[issue])
  useEffect(()=>()=>{stop();void context.current?.close();context.current=null},[stop])
  return {audible,toggle,cue,stop,issue}
}
