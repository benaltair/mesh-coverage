import {useEffect,useMemo,useRef,useState} from 'react'
import {ChevronRight,Radio} from 'lucide-react'
import tableUrl from '../model/links.bin?url'
import {LinkTable,bySignal,candidates,makeGraph} from '../model/links'
import {dbLabel} from '../model/colour'
import type {LL,Site} from '../model/geo'
import type {Reception} from '../model/protocol'
import {TerrainProfile} from './TerrainProfile'
import './reach.css'

let graph:Promise<LinkTable>|undefined
function loadTable(){
  return graph??=fetch(tableUrl,{signal:AbortSignal.timeout(10000)}).then(async r=>{
    if(!r.ok||!r.body)throw Error('Missing link data')
    const stream=r.body.pipeThrough(new DecompressionStream('gzip'))
    return new LinkTable(await new Response(stream).arrayBuffer())
  }).catch(()=>{graph=undefined;return makeGraph([])})
}

interface GroupProps {threshold:number;point:LL;rows:Reception[];target?:Site}
interface Extra {result:Reception[];skipped:number;coarse:boolean}
const powerText=(n:number)=>(n>=-50?'≥ ':'')+dbLabel(n)
function PathList({threshold,point,rows,target,pending,warning,coarse,open,expand}:GroupProps & {
  pending?:boolean;warning?:boolean;coarse?:boolean;open:boolean;expand:(on:boolean)=>void
}){
  const [all,setAll]=useState(false)
  const head=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    if(!open)return
    // Keep the heading and the first few stations together when opening
    // this list near the bottom of a short, scrollable sheet.
    const button=head.current,panel=button?.closest('.panel')
    if(!button||!panel)return
    const space=panel.getBoundingClientRect().bottom-button.getBoundingClientRect().bottom
    const need=Math.min(panel.clientHeight-106,rows.length*50+60,224)
    if(space<need)panel.scrollTop+=need-space
  },[open,rows.length])
  if(!target&&!rows.length)return null
  const limit=5
  return <div className="reach">
    <button className="reach-toggle" ref={head} type="button" aria-expanded={open} onClick={()=>{expand(!open);setAll(false)}}>
      <Radio size={16}/>{target?'Potential neighbors':'Other repeaters in range'}
      <span>{pending||warning?rows.length?rows.length+'+':'…':rows.length}</span><ChevronRight size={15}/>
    </button>
    {open&&<>
      <p className="note">Predicted at {dbLabel(threshold)} or stronger{target?' using both antenna heights':' for a handheld'}. {coarse?'New paths use a roughly 100 m grid.':''}</p>
      {pending&&<p className="note" role="status">Checking terrain…</p>}
      {warning&&<p className="note" role="status">Some paths couldn’t be checked. Reopen to retry.</p>}
      {!rows.length&&!pending&&!warning&&<p className="note">No other repeater reaches this threshold.</p>}
      {rows.slice(0,all?undefined:limit).map(({site,distance,power})=>
        <TerrainProfile key={site.id} source={site} target={target} point={point}>
          <span className={site.local?'peer-name local':'peer-name'}>{site.name}
            <small>{distance<1000?Math.round(distance)+' m':(distance/1000).toFixed(1)+' km'}{site.local?' · Preview':''}</small>
          </span>
          <b>{powerText(power)}</b>
        </TerrainProfile>)}
      {rows.length>limit&&<button type="button" className="all-paths" onClick={()=>{
        if(all)head.current?.scrollIntoView({block:'nearest'})
        setAll(!all)
      }}>{all?'Show fewer':'Show all '+rows.length+' repeaters'}</button>}
    </>}
  </div>
}

export function GroundReach(props:GroupProps){
  const [open,expand]=useState(false)
  return <PathList {...props} open={open} expand={expand}/>
}

export function SiteReach({site,current,threshold}:{site:Site;current:Site[];threshold:number}){
  const [table,setTable]=useState<LinkTable>()
  const [open,expand]=useState(false)
  useEffect(()=>{
    let active=true
    void loadTable().then(data=>{if(active)setTable(data)})
    return ()=>{active=false}
  },[])
  const pairs=useMemo(()=>table?candidates(site,current,table):null,[site,current,table])
  const [extra,setExtra]=useState<(Extra&{request:typeof pairs})>()
  const checked=extra?.request===pairs?extra:undefined
  useEffect(()=>{
    if(!open||!pairs||!pairs.missing.length)return
    if(extra?.request===pairs&&!extra.skipped)return
    let worker:Worker|undefined
    const timer=setTimeout(()=>{
      const finish=(v:Extra|null)=>{
        setExtra({...v??{result:[],skipped:pairs.missing.length,coarse:false},request:pairs})
        worker?.terminate()
      }
      try{
        worker=new Worker(new URL('../model/links.worker.ts',import.meta.url),{type:'module'})
        worker.onmessage=e=>finish(e.data)
        worker.onerror=()=>finish(null)
        worker.postMessage({selected:site,peers:pairs.missing})
      }catch{finish(null)}
    },200)
    return ()=>{clearTimeout(timer);worker?.terminate()}
  },[open,pairs,site])
  const rows=useMemo(()=>[...pairs?.known??[],...checked?.result??[]]
    .filter(p=>p.power>=threshold).sort(bySignal),[pairs,checked,threshold])
  return <PathList point={[site.lon,site.lat]} rows={rows} target={site} threshold={threshold}
    pending={!pairs||!!pairs.missing.length&&!checked} warning={!!checked?.skipped} coarse={checked?.coarse}
    open={open} expand={expand}/>
}
