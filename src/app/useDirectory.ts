import { useCallback,useEffect,useRef,useState } from 'react'
import {annotate,type Correction} from '../model/antenna'
import type { Snapshot } from '../model/geo'

export function useDirectory(){
  const [data,setData]=useState<Snapshot>()
  const [failure,setFailure]=useState('')
  const [pending,setPending]=useState(true)
  const failed=useRef(false)
  const active=useRef<AbortController|null>(null)
  const apply=useCallback((row:Correction)=>{
    setData(before=>before?{...before,heightVersion:Math.max(before.heightVersion??0,row.changed),
      sites:before.sites.map(s=>(s.heightVersion??0)>row.changed?s:annotate(s,row))}:before)
  },[])
  const refresh=useCallback(async()=>{
    if(active.current)return
    const controller=active.current=new AbortController()
    const expiry=setTimeout(()=>controller.abort(),15000)
    setPending(true)
    try {
      const res=await fetch('/coverage/api/repeaters',{signal:controller.signal,cache:'no-cache'})
      if(!res.ok)throw Error('directory failed')
      const now=await res.json() as Snapshot
      if(!now.sites?.length||!now.time)throw Error('no sites')
      setData(before=>{
        if(!before)return now
        if(!now.heightIssue&&(now.heightVersion??0)<(before.heightVersion??0))return before
        if(before.time===now.time&&before.outdated===now.outdated&&before.measurements===now.measurements&&
          before.heightVersion===now.heightVersion&&before.editKey===now.editKey&&before.heightIssue===now.heightIssue)return before
        return now
      })
      failed.current=false
      setFailure('')
    }catch{
      if(active.current===controller){failed.current=true;setFailure('Unable to update from Ridgeline.')}
    }finally{
      clearTimeout(expiry)
      if(active.current===controller){active.current=null;setPending(false)}
    }
  },[])
  useEffect(()=>{
    void refresh()
    const retry=()=>{if(!document.hidden)void refresh()}
    let last=Date.now()
    const timer=setInterval(()=>{
      if(failed.current||Date.now()-last>=5*60_000){last=Date.now();retry()}
    },60_000)
    window.addEventListener('online',retry);document.addEventListener('visibilitychange',retry)
    return ()=>{
      clearInterval(timer)
      const old=active.current;active.current=null;old?.abort()
      window.removeEventListener('online',retry);document.removeEventListener('visibilitychange',retry)
    }
  },[refresh])
  return {data,pending,failure,refresh,apply}
}
