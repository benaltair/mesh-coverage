import {Maximize,Minimize,Pause,Play,Volume2,VolumeX} from 'lucide-react'
export interface Playback {
  speed:number;cycle:()=>void
  audible:boolean;toggleSound:()=>void
  full:boolean;toggleFull:()=>void
}
export function Start({playing,today,toggle,disabled}:{playing:boolean;today:boolean;toggle:()=>void;disabled:boolean}){
  const label=playing?'Pause history':today?'Play history':'Resume history'
  return <button className="play" title={label} aria-label={label} disabled={disabled} onClick={toggle}>
    {playing?<Pause fill="currentColor" strokeWidth={2.8}/>:<Play fill="currentColor"/>}
    <span>{playing?'Pause':today?'History':'Resume'}</span>
  </button>
}
export function Player({settings,live=false}:{settings:Playback;live?:boolean}){
  const {speed,cycle,audible,toggleSound,full,toggleFull}=settings
  const sound=audible?'Mute':'Unmute'
  const screen=full?'Exit full screen':'Full screen'
  const rate=(live?'Live animation speed':'History speed')+', '+speed+'×'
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
