import {useEffect,useRef,useState} from 'react'
import {HEIGHT_ACTION,contextOf,reported,type Published,type Values} from '../model/antenna'
import type {Site} from '../model/geo'

interface Turnstile {
  render:(container:HTMLElement,options:{
    sitekey:string;action:string;cData:string;size:'compact';theme:'dark';appearance:'interaction-only';retry:'never'
    callback:(token:string)=>void
    'before-interactive-callback':()=>void
    'error-callback':()=>boolean
    'expired-callback':()=>void
    'timeout-callback':()=>void
  })=>string
  remove:(id:string)=>void
}
declare global {interface Window{turnstile?:Turnstile}}
let loading:Promise<Turnstile>|undefined
function widget(){
  if(window.turnstile)return Promise.resolve(window.turnstile)
  return loading??=new Promise<Turnstile>((resolve,reject)=>{
    const script=document.createElement('script')
    const fail=()=>{loading=undefined;script.remove();reject(Error('Turnstile could not load. Check your connection or content blocker.'))}
    script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async=true
    const limit=setTimeout(fail,15_000)
    script.onload=()=>{clearTimeout(limit);if(window.turnstile)resolve(window.turnstile);else fail()}
    script.onerror=()=>{clearTimeout(limit);fail()}
    document.head.append(script)
  })
}

interface Action {
  site:Site
  editKey?:string
  edit:Values
  undo?:string
  done:(row:Published)=>void
  label:string
  disabled?:boolean
  secondary?:boolean
  confirmed?:boolean
}
export function VerifiedAction({site,editKey,edit,undo,done,label,disabled,secondary,confirmed}:Action){
  const [status,setStatus]=useState('')
  const [issue,setIssue]=useState('')
  const mount=useRef<HTMLDivElement>(null)
  const request=useRef<AbortController|null>(null)
  const challenge=useRef<string|undefined>(undefined)
  const version=site.heightVersion??0
  function clean(){
    request.current?.abort();request.current=null
    if(challenge.current)window.turnstile?.remove(challenge.current)
    challenge.current=undefined
  }
  useEffect(()=>clean,[])
  async function submit(){
    if(site.local||site.until||!editKey||request.current||!mount.current||disabled)return
    const {metres,pin}=edit
    const [lon,lat]=reported(site)
    setIssue('');setStatus('Checking…')
    const c=request.current=new AbortController()
    function fail(reason:string){
      if(c.signal.aborted)return
      clean();setStatus('');setIssue(reason)
    }
    const expire=()=>fail('Verification timed out. Please try again.')
    try{
      const api=await widget()
      if(!mount.current||c.signal.aborted)return
      challenge.current=api.render(mount.current,{
        sitekey:editKey,action:HEIGHT_ACTION,cData:contextOf(site.id,metres,version,pin,!!undo),
        size:'compact',theme:'dark',appearance:'interaction-only',retry:'never',
        'before-interactive-callback':()=>mount.current?.scrollIntoView({block:'nearest'}),
        'error-callback':()=>{fail('Verification failed. Please try again.');return true},
        'expired-callback':expire,'timeout-callback':expire,
        callback:async token=>{
          if(c.signal.aborted)return
          setStatus(undo?'Undoing…':'Publishing…')
          try{
            const res=await fetch('/coverage/api/height',{method:'POST',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({station:site.id,lon,lat,metres,version,pin,undo,confirmLocation:confirmed===true,token}),
              signal:AbortSignal.any([c.signal,AbortSignal.timeout(18000)])})
            const row=await res.json()
            if(c.signal.aborted)return
            if(!res.ok){fail(row.error??'Could not publish. Try again.');return}
            clean();setStatus('');done(row)
          }catch{fail('Could not confirm this change. Refresh to check the site.')}
        }
      })
    }catch{fail('Turnstile could not load. Check your connection or content blocker.')}
  }
  return <>
    <div ref={mount} className="verify"/>
    {issue&&<p role="alert" className="warn">{issue}</p>}
    <button className={secondary?'undo-edit secondary':'primary publish'} type="button" onClick={()=>void submit()}
      disabled={!!disabled||!!status||!editKey} aria-live="polite">{status||label}</button>
  </>
}
