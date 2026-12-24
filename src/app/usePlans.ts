import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {readPlans,makeTrial,toSite,readReceipts,saveReceipts,storageKey,type Trial} from '../model/planning'
import {limitMove,reported,values,withValues,type Values,type Published} from '../model/antenna'
import type {LL,Site} from '../model/geo'

export interface Draft {site:Site;edit:Values;review:boolean;position?:Values}
const none:Site[]=[]
export function usePlans(active:boolean){
  const [plans,setPlans]=useState(()=>readPlans())
  const restored=useRef(plans)
  const [receipts,setReceipts]=useState(()=>readReceipts())
  const [temporary,setTemporary]=useState(false)
  const [placing,setPlacing]=useState(false)
  const [draft,setDraft]=useState<Draft|null>(null)
  useEffect(()=>{
    if(restored.current===plans)return
    const save=()=>{
      if(restored.current===plans)return
      try{localStorage.setItem(storageKey,JSON.stringify(plans));restored.current=plans;setTemporary(false)}
      catch{setTemporary(true)}
    }
    const id=setTimeout(save,120);window.addEventListener('pagehide',save)
    return ()=>{clearTimeout(id);window.removeEventListener('pagehide',save)}
  },[plans])
  useEffect(()=>{
    function sync(e:StorageEvent){
      if(e.key===storageKey||e.key===null){restored.current=readPlans();setPlans(restored.current)}
      if(e.key==='mesh.coverage.undo.v1'||e.key===null)setReceipts(readReceipts())
    }
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[])
  const trials=useMemo(()=>active&&plans.enabled?plans.items.filter(t=>t.on).map(toSite):none,[plans,active])
  const preview=useMemo(()=>active&&draft?withValues(draft.site,draft.edit):null,[draft,active])
  const stop=useCallback(()=>{setDraft(null);setPlacing(false)},[])
  function add(point:LL){
    const item=makeTrial(point,plans.next)
    setPlans(p=>({enabled:true,next:p.next+1,items:[...p.items,item]}))
    stop()
    return toSite(item)
  }
  function modify(id:string,change:Partial<Pick<Trial,'point'|'metres'|'on'>>){
    setPlans(p=>({...p,enabled:change.on||p.enabled,items:p.items.map(t=>t.id===id?{...t,...change}:t)}))
  }
  function remove(id:string){setPlans(p=>({...p,items:p.items.filter(t=>t.id!==id)}))}
  function move(id:string,where:LL){
    if(id.startsWith('trial-'))modify(id,{point:where})
    else setDraft(d=>d?.site.id===id&&!d.review?{...d,edit:{...d.edit,pin:limitMove(reported(d.site),where)}}:d)
  }
  function note(row:Published){
    if(row.unchanged)return
    const updated=readReceipts()
    for(const [station,proof] of Object.entries(receipts)){
      if(proof.version>Date.now()-3_600_000&&proof.version>(updated[station]?.version??0))updated[station]=proof
    }
    if(row.undo)updated[row.station]={key:row.undo,version:row.changed}
    else delete updated[row.station]
    setReceipts(updated);saveReceipts(updated)
  }
  const begin=(site:Site)=>{if(!site.local)setDraft({site,edit:values(site),review:false})}
  const change=(v:Values)=>setDraft(d=>d&&{...d,edit:v,review:false})
  const review=(on:boolean)=>setDraft(d=>d&&{...d,review:on})
  const position=(mode:'start'|'keep'|'cancel')=>setDraft(d=>d&&{...d,review:false,
    position:mode==='start'?d.edit:undefined,edit:mode==='cancel'&&d.position?{...d.edit,pin:d.position.pin}:d.edit})
  const show=(enabled:boolean)=>setPlans(p=>({...p,enabled}))
  return {plans,temporary,trials,placing,setPlacing,draft,preview,receipts,
    stop,add,modify,move,remove,note,begin,change,review,position,show}
}
export type Planning=ReturnType<typeof usePlans>
