import {Maximize,Minimize,Pause,Play,Volume2,VolumeX} from 'lucide-react'
import type {Summary} from '../live/useActivity'
export interface Playback {
  speed:number;cycle:()=>void
  audible:boolean;toggleSound:()=>void
  full:boolean;toggleFull:()=>void
}
export function Start({on,toggle,live=false,disabled=false}:{on:boolean;toggle:()=>void;live?:boolean;disabled?:boolean}){
  const label=live?(on?'Pause live activity':'Resume live activity'):(on?'Pause history':'Play history')
  return <button className="play" title={label} aria-label={label} disabled={disabled} onClick={toggle}>
    {on?<Pause size={19} fill="currentColor" strokeWidth={2.8}/>:<Play size={19} fill="currentColor" strokeWidth={2}/>}
  </button>
}
export function Player({settings,live=false}:{settings:Playback;live?:boolean}){
  const {speed,cycle,audible,toggleSound,full,toggleFull}=settings
  const sound=audible?'Mute':'Unmute'
  const screen=full?'Exit full screen':'Full screen'
  const rate=(live?'Pulse speed':'Playback speed')+', '+speed+'×'
  return <div className="transport">
    <button className="rate" title={rate} aria-label={rate} onClick={cycle}>{speed}×</button>
    <button className="sound" aria-label={sound} title={sound} aria-pressed={audible} onClick={toggleSound}>
      {audible?<Volume2/>:<VolumeX/>}
    </button>
    <button className="screen" aria-label={screen} title={screen} aria-pressed={full} onClick={toggleFull}>
      {full?<Minimize/>:<Maximize/>}
    </button>
  </div>
}
const plural=(n:number,name:string)=>n+' '+name+(n===1?'':'s')
export function LivePlayer({summary,paused,toggle,settings}:{summary:Summary;paused:boolean;toggle:()=>void;settings:Playback}){
  const {status,packets,relays}=summary
  return <section className="surface timeline live-player" aria-label="Live relay activity">
    <Start on={!paused} toggle={toggle} live/>
    <div className="status">
      <b><i className={status==='Live'?'on':''}/>{status}</b>
      <span>{plural(packets,'packet')} · {plural(relays,'relay')}<small> in the last minute</small></span>
    </div>
    <Player settings={settings} live/>
  </section>
}
