import {useCallback,useEffect,useRef,useState} from 'react'
import {instrument,Effects,type Cue,type HistorySound} from '../live/effects'
import {fade,playHit,prepareClips,type Voice} from '../live/audio'

export function useSound(initial:boolean,history:HistorySound,live:boolean){
  const voiceName=instrument(live?'relay':'arrival',history)
  const active=useRef(voiceName)
  const [audible,setAudible]=useState(initial)
  const [issue,setIssue]=useState('')
  const context=useRef<AudioContext|null>(null)
  const clips=useRef(new Map<string,AudioBuffer[]>())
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
    const bank=clips.current.get(hit.name)
    if(bank)playHit(ctx,bank,players.current,hit)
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
      void fetch('/coverage/audio/'+voiceName+'.wav?v=7',{signal:AbortSignal.timeout(16000)})
        .then(async res=>{
          if(!res.ok)throw Error()
          const take=await ctx.decodeAudioData(await res.arrayBuffer())
          if(ctx.state!=='closed')clips.current.set(voiceName,prepareClips(ctx,take,voiceName))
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
