import { useEffect, useState, useRef, useId, type ReactNode } from 'react'
import { Activity, Pause, CircleHelp,Check,Info,LocateFixed, Minus, Plus, Radio, Search, X, SlidersHorizontal } from 'lucide-react'
import {gradient,dbLabel,type Scale} from '../model/colour'
export type Panel='plans'|'search'|'layers'|'about'|'point'|null
export function Shell({title,children,close,kind}:{title:string;children:ReactNode;close:()=>void;kind:Panel}){
  const id=useId(),ref=useRef<HTMLElement>(null)
  useEffect(()=>{
    if(kind!=='search'&&kind!=='point')ref.current?.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true})
  },[kind])
  return <section ref={ref} className={'surface panel '+kind} role="dialog" aria-labelledby={id}>
    <div className="panel-head"><h2 id={id}>{title}</h2><button onClick={close} className="icon dismiss" title="Close" aria-label="Close panel"><X size={18}/></button></div>
    {children}
  </section>
}
export function MapButtons({zoom,open,panel,locate,locating}:{zoom:(n:number)=>void;open:(p:Panel)=>void;panel:Panel;locate:()=>void;locating:boolean}){
  return <nav className="tools" aria-label="Map controls">
    <button title="Search places and repeaters" aria-label="Search places and repeaters" aria-expanded={panel==='search'} onClick={()=>open('search')} className="surface icon"><Search/></button>
    <div className="surface zoom">
      <button title="Zoom in" aria-label="Zoom in" onClick={()=>zoom(1)} className="icon"><Plus/></button>
      <button title="Zoom out" aria-label="Zoom out" onClick={()=>zoom(-1)} className="icon"><Minus/></button>
    </div>
    <button title="Find my location" aria-label="Find my location" disabled={locating} className="surface icon locate" onClick={locate}><LocateFixed/></button>
  </nav>
}
export function Plaque({title,open,expanded,loading,live,liveOn,toggleLive,thanks}:{thanks:string;live:boolean;liveOn:boolean;toggleLive:()=>void;title:string;open:()=>void;expanded:boolean;loading:boolean}){
  return <header>
    <h1>
      <button onClick={open} title="Map information and options" aria-label={'Map information and options, '+title} aria-expanded={expanded} className={'surface plaque'+(loading?' loading':'')}>
        {thanks?<Check className="antenna published" size={19}/>:<Radio className="antenna" strokeWidth={1.8}/>}
        <span className={'brand'+(thanks?' published':'')}>{thanks||title}</span>
        <Info className="info-symbol" size={17} strokeWidth={1.85}/>
      </button>
    </h1>
    <span role="status" className="publish-status">{thanks&&'Report published. '+thanks}</span>
    <button className="surface mode" onClick={toggleLive} aria-pressed={liveOn}
      title={live?'Turn off live activity':liveOn?'Live will resume on Today':'Show live activity on Today'}
      aria-label={liveOn&&!live?'Live activity, paused until Today':'Live activity'}>
      {liveOn&&!live?<Pause size={16}/>:<Activity size={17}/>}<span>Live</span>
    </button>
  </header>
}
export function Legend({metres,width,range,open,expanded,live}:{live:boolean;range:Scale;metres:number;width:number;open:()=>void;expanded:boolean}){
  const [unit,val]=metres>=1000?['km',metres/1000]:['m',metres]
  return <div className="key-stack">
    <div className="scale" style={{width:Math.round(width)}} aria-label={val+' '+unit}>
      <span>0</span>{width>84&&<span>{val/2}</span>}<span>{val} {unit}</span>
    </div>
    {live?<button className="surface legend live-key" onClick={open} aria-label="Live map options" aria-expanded={expanded}>
      <strong>Relay activity <SlidersHorizontal strokeWidth={1.8}/></strong>
      <span className="gradient"/>
      <span className="extremes"><span>1 min ago</span><span>Now</span></span>
    </button>:<button className="surface legend" onClick={open} aria-label="Adjust the signal strength range" aria-expanded={expanded}>
      <strong>Signal strength <SlidersHorizontal strokeWidth={1.8}/></strong>
      <span className="gradient" style={{background:gradient}}/>
      <span className="extremes"><span>{dbLabel(range.low)}</span><span>{dbLabel(range.high)}</span></span>
    </button>}
  </div>
}
export function Credits({about}:{about:()=>void}){
  const [expanded,setExpanded]=useState(false)
  return <div className={'credits'+(expanded?' show':'')}>
    <div><span><a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a></span>
      <span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></span>
      <button onClick={about}>Terrain, radio &amp; credits</button></div>
    <button className="credit-toggle" aria-label="Map credits" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {expanded?<X size={15}/>:<CircleHelp size={16}/>}</button>
  </div>
}
