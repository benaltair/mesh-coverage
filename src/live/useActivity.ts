import {useEffect,useRef,useState} from 'react'
import type {Site} from '../model/geo'
import type {Envelope} from './types'
import {relayDirectory,resolveFrame,type Route} from './paths'
import type {Motion} from '../map/motion'

export type StreamState='Connecting'|'Live'|'Reconnecting'|'Offline'|'Paused'
export interface Summary {status:StreamState;packets:number;relays:number;idle:boolean}
const empty:Summary={status:'Connecting',packets:0,relays:0,idle:false}
const MINUTE=60_000

// A socket exists only in a visible, playing live view. Pausing the
// presentation also pauses the upstream subscription and its counters.
export function useActivity(active:boolean,paused:boolean,sites:Site[],motion:{current:Motion|null}){
  const [summary,setSummary]=useState(empty)
  const lookup=useRef(relayDirectory([]))
  useEffect(()=>{lookup.current=relayDirectory(sites)},[sites])
  const enabled=active&&!!sites.length
  useEffect(()=>{
    if(!enabled){setSummary(empty);return}
    if(paused){setSummary(s=>({...s,status:'Paused'}));return}
    let socket:WebSocket|undefined,alive=true,timer=0,attempt=0,last=Date.now(),offset=0
    let status:StreamState='Connecting'
    const packets=new Map<number,Route>()
    const refresh=()=>{
      const now=Date.now()+offset
      const relays=new Set<string>()
      for(const [id,path] of packets){
        if(path.at<now-MINUTE){packets.delete(id);continue}
        for(const {site} of path.visits)relays.add(site.id)
      }
      const idle=status==='Live'&&packets.size===0
      setSummary(p=>p.status===status&&p.packets===packets.size&&p.relays===relays.size&&p.idle===idle
        ?p:{status,packets:packets.size,relays:relays.size,idle})
    }
    function stop(){
      clearTimeout(timer)
      if(socket){
        const ws=socket;socket=undefined
        ws.onmessage=ws.onclose=ws.onerror=null
        ws.close(1000)
      }
    }
    function retry(){
      stop()
      if(!alive||document.hidden)return
      status=navigator.onLine?'Reconnecting':'Offline'
      refresh()
      if(navigator.onLine)timer=window.setTimeout(connect,Math.min(45_000,1600*2**Math.min(5,attempt++))+Math.random()*450)
    }
    function connect(){
      stop()
      if(!alive||document.hidden)return
      if(!navigator.onLine){retry();return}
      status=attempt?'Reconnecting':'Connecting'
      refresh();last=Date.now()
      const url=new URL('/coverage/api/live',location.origin)
      url.protocol=url.protocol==='https:'?'wss:':'ws:'
      let ws:WebSocket
      try{ws=socket=new WebSocket(url)}catch{retry();return}
      ws.onclose=()=>{if(ws===socket)retry()}
      ws.onerror=()=>{if(ws===socket)retry()}
      ws.onmessage=event=>{
        if(ws!==socket||!alive||typeof event.data!=='string')return
        let data:Envelope
        try{data=JSON.parse(event.data)}catch{return}
        last=Date.now()
        if(data.type==='time'||data.type==='ready'){
          offset=data.now-last
          if(data.type==='ready'){
            status='Live';packets.clear();motion.current?.clear()
          }else attempt=0
        }else if(data.type==='activity'){
          attempt=0
          for(const frame of data.frames){
            const path=resolveFrame(frame,lookup.current)
            if(path.at<last+offset-MINUTE)continue
            packets.set(path.id,path)
            motion.current?.show(path,data.recent,Math.max(0,last+offset-path.at))
          }
          while(packets.size>192)packets.delete(packets.keys().next().value!)
        }
        refresh()
      }
    }
    function visibility(){if(document.hidden)stop();else connect()}
    const watchdog=window.setInterval(()=>{
      if(document.hidden)return
      if(socket&&Date.now()-last>(status==='Live'?63_000:14000))retry()
      else refresh()
    },1500)
    window.addEventListener('online',connect)
    window.addEventListener('offline',retry)
    window.addEventListener('pagehide',stop)
    window.addEventListener('pageshow',visibility)
    document.addEventListener('visibilitychange',visibility)
    connect()
    return ()=>{
      alive=false;stop();clearInterval(watchdog)
      window.removeEventListener('online',connect)
      window.removeEventListener('offline',retry)
      window.removeEventListener('pagehide',stop)
      window.removeEventListener('pageshow',visibility)
      document.removeEventListener('visibilitychange',visibility)
    }
  },[enabled,paused,motion])
  return summary
}
