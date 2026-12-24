import { useEffect, useMemo } from 'react'
import { Redo2 } from 'lucide-react'
import {Player,Start,type Playback} from './Player'
import type {Summary} from '../live/useActivity'
import { DAY,outputDate } from '../model/geo'

interface Props {liveOn:boolean;summary?:Summary;settings:Playback;start:number;end:number;day:number;playing:boolean;setDay:(value:number)=>void;setPlaying:(on:boolean)=>void}
export function months(start:number,end:number){
  const ticks:Array<{pos:number;label:string}>=[]
  const first=new Date(start*DAY)
  let index=Date.UTC(first.getUTCFullYear(),first.getUTCMonth(),1)/DAY
  for(let n=0;index<=end&&n<240;n++){
    const d=new Date(index*DAY)
    const next=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)/DAY
    const a=Math.max(index,start),b=Math.min(end,next-1)
    if(b-a>=6)ticks.push({pos:100*((a+b)/2-start)/Math.max(1,end-start),
      label:outputDate(index,{month:'short',...(end-start>365?{year:'2-digit'}:{})})})
    index=next
  }
  return ticks
}
export function Timeline({settings,start,end,day,playing,setDay,setPlaying,summary,liveOn}:Props){
  const ticks=useMemo(()=>months(start,end),[start,end])
  const today=day===end
  const selected=outputDate(day)
  const fraction=Math.max(0,Math.min(100,100*(day-start)/Math.max(1,end-start)))
  const step=Math.max(1,Math.round((end-start)/115))
  useEffect(()=>{
    if(!playing)return
    if(day>=end&&!settings.full){setPlaying(false);return}
    const handle=day>=end?setTimeout(()=>setDay(start),3200):
      setTimeout(()=>setDay(Math.min(end,day+step)),185/settings.speed)
    return ()=>clearTimeout(handle)
  },[playing,day,end,step,setPlaying,setDay,settings.speed,settings.full,start])
  function jump(value:number){setPlaying(false);setDay(value)}
  return <section className={'surface timeline history-player'+(settings.expanded?' extended':'')+(playing||settings.full||liveOn?' has-extras':'')+(liveOn?' with-live':'')} aria-label="Coverage history">
    <Start on={playing} disabled={start>=end}
      toggle={()=>{if(!playing&&today)setDay(start);setPlaying(!playing)}}/>
    <div className="rail">
      <div className="track" aria-hidden><div style={{width:fraction+'%'}}/></div>
      <input type="range" min={start} max={end} value={day} aria-label="Coverage date"
        aria-valuetext={selected} step="1" onChange={e=>jump(Number(e.currentTarget.value))}/>
      <div className={'months'+(ticks.length>7?' long':'')} aria-hidden>
        {ticks.map(({pos,label},i)=><span key={i} style={{left:pos+'%'}} data-tick={i} data-narrow={i===Math.floor(ticks.length/4)||i===Math.floor(ticks.length*.75)?'':undefined}
          className={(i%Math.ceil(ticks.length/8)?'skip ':'')+(i%Math.ceil(ticks.length/4)?'compact-hide':'')}>{label}</span>)}
      </div>
    </div>
    <div className="datestamp">
      {summary?<div className="relay-counts" title={summary.packets+' packets · '+summary.relays+' relays in the last minute'}>
        <b><i className={summary.status==='Live'?'on':''}/>Today</b>
        {summary.status==='Live'?<span><span className="packet-count">{summary.packets} {summary.packets===1?'pkt':'pkts'} · </span>{summary.relays} {summary.relays===1?'relay':'relays'}</span>:
          <span>{summary.status==='Reconnecting'?'Retrying':summary.status}</span>}
      </div>:today?<div><b>Today</b><span>{selected}</span></div>:
       <button className="return" onClick={()=>jump(end)} title="Jump forward to today" aria-label="Jump forward to today">
         <b>{outputDate(day,{month:'short',day:'numeric',...(new Date(day*DAY).getUTCFullYear()!==new Date(end*DAY).getUTCFullYear()?{year:'2-digit'}:{})})}</b>
         <span><Redo2 size={12}/> Today</span>
       </button>}
    </div>
    <Player settings={settings} live={!!summary}/>
  </section>
}
