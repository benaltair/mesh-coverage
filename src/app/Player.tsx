import {Ellipsis,Maximize,Minimize,Pause,Play,Volume2,VolumeX} from 'lucide-react'
export interface Playback {
  speed:number;cycle:()=>void
  audible:boolean;toggleSound:()=>void
  full:boolean;toggleFull:()=>void
  expanded:boolean;expand:()=>void
}
export function Start({on,toggle,disabled=false}:{on:boolean;toggle:()=>void;disabled?:boolean}){
  const label=on?'Pause history':'Play history'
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
    <button className="more-playback" aria-label="Show speed and sound controls" title="Show speed and sound controls"
      onClick={settings.expand}><Ellipsis/></button>
    <button className="screen" aria-label={screen} title={screen} aria-pressed={full} onClick={toggleFull}>
      {full?<Minimize/>:<Maximize/>}
    </button>
  </div>
}
