import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ChevronRight,Mountain} from 'lucide-react'
import {RX,TX,RANGE,inRegion,distance,type LL,type Site} from '../model/geo'
import type {Profile,ProfileRequest} from '../model/profile'
import './profile.css'

function Chart({data,source,tx,rx,fixed}:{data:Profile;source:string;tx:number;rx:number;fixed:boolean}){
  const {ground,surface,terrainGap,surfaceGap,trees}=data
  const floor=Math.min(...ground)
  const high=Math.max(...surface,data.tx,data.rx,floor+20)
  const y=(v:number)=>Number((79-71*(v-floor)/(high-floor)).toFixed(2))
  function section(values:number[]){
    // Preserve narrow peaks even on a phone screen.
    const n=values.length-1,m=Math.min(n,274)
    let path='M3 83'
    for(let i=0;i<=m;i++){
      let peak=-Infinity
      const stop=Math.min(n,Math.round((i+.5)/m*n))
      for(let j=Math.max(0,Math.round((i-.5)/m*n));j<=stop;j++)peak=Math.max(peak,values[j])
      path+='L'+(3+274*i/m).toFixed(1)+' '+y(peak)
    }
    return path+'L277 83Z'
  }
  const blocked=terrainGap<=0
  const verdict=blocked?'Terrain blocks the line of sight':surfaceGap<=0?'Terrain clears the path, but '+(trees?'trees':'rooftops')+' may obstruct it':'Line of sight appears clear'
  const line=blocked?'#ffb893':'#ffe276'
  return <div className="cross-section">
    <div className="trace-label"><span title={source}>From {source}</span><b>{(data.metres/1000).toFixed(1)} km</b></div>
    <svg role="img" aria-label={verdict} viewBox="0 0 280 88" preserveAspectRatio="none">
      {[19,46,73].map(x=><path key={x} d={'M3 '+x+'h274'} stroke="#ffffff18" strokeDasharray="2 3"/>)}
      <path d={section(surface)} fill="#55b099" stroke="#67c9ab" strokeWidth=".65"/>
      <path d={section(ground)} fill="#435969" stroke="#b6c9cf" strokeWidth=".6"/>
      <path d={'M3 '+y(data.tx)+' L277 '+y(data.rx)} fill="none" stroke={line} strokeWidth="1.45" strokeDasharray={blocked?'4 2':undefined}/>
      <circle cx="3" cy={y(data.tx)} r="2.7" fill={line}/>
      <circle cx="277" cy={y(data.rx)} r="2.7" fill={line}/>
    </svg>
    <div className="profile-endpoints"><span>{tx} m antenna</span><span>{rx} m {fixed?'antenna':'handheld'}</span></div>
    <p>{verdict}.{blocked&&terrainGap<=-1?' The terrain rises about '+Math.round(-terrainGap)+' m above the path.':''}</p>
    <p className="note">The line joins the antennas. Grey shows ground with Earth curvature. Green estimates trees and roofs. Heights use a roughly 50 m grid.</p>
  </div>
}

export function TerrainProfile({source,point,target,children}:{source:Site;point:LL;target?:Site;children?:ReactNode}){
  const [open,setOpen]=useState(false)
  const [result,setResult]=useState<Profile|null>()
  const element=useRef<HTMLDivElement>(null)
  const tx=source.height??TX,rx=target?(target.height??TX):RX
  const metres=distance([source.lon,source.lat],point)
  const valid=metres>=55&&metres<RANGE&&inRegion(...point)&&source.id!==target?.id
  const [lon,lat]=point
  useEffect(()=>{
    if(!open||!valid)return
    setResult(undefined)
    const worker=new Worker(new URL('../model/profile.worker.ts',import.meta.url),{type:'module'})
    worker.onmessage=e=>{setResult(e.data);worker.terminate()}
    worker.onerror=()=>{setResult(null);worker.terminate()}
    worker.postMessage({from:[source.lon,source.lat],to:[lon,lat],tx,rx} satisfies ProfileRequest)
    return ()=>worker.terminate()
  },[open,valid,source.lon,source.lat,lon,lat,tx,rx])
  useEffect(()=>{
    if(open&&result)element.current?.scrollIntoView({block:'nearest'})
  },[open,result])
  if(!valid)return children?<div className="profile"><div className="profile-link">{children}</div></div>:null
  return <div ref={element} className="profile">
    <button className="profile-link" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      {children??<><Mountain size={16}/>Terrain profile</>} <ChevronRight size={15}/>
    </button>
    {open&&(result?<Chart data={result} tx={tx} rx={rx} source={source.name} fixed={!!target}/>:
      <p className="note" role="status">{result===null?'Profile unavailable. Reopen to retry.':'Reading terrain along the path…'}</p>)}
  </div>
}
