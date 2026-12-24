import {boundedJSON} from './ridgeline.ts'
import {FrameBuffer} from './frames.ts'
import type {Envelope} from '../src/live/types.ts'

const origin='https://ridgeline.meshbc.ca'
const noStore={'Cache-Control':'no-store'}
function failure(status:number){
  return new Response(null,{status,headers:noStore})
}
export function authorized(request:Request){
  const u=new URL(request.url)
  return request.method==='GET'&&request.headers.get('Upgrade')?.toLowerCase()==='websocket'
    &&request.headers.get('Origin')===u.origin
    &&(u.hostname==='mesh.cowichan.org'||u.hostname==='127.0.0.1'||u.hostname==='localhost')
}

// One short-lived bridge per visible live view. Ridgeline already provides
// MQTT ingestion and decoding. Its native WebSocket needs no broker key.
// Never forward the viewer's headers, cookies, query string or WebSocket data.
export async function live(request:Request,ctx:ExecutionContext) {
  if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return failure(426)
  if(!authorized(request))return failure(403)
  const controller=new AbortController()
  const deadline=setTimeout(()=>controller.abort(),9000)
  let upstream:WebSocket
  try{
    const res=await fetch(origin+'/api/live',{headers:{Upgrade:'websocket'},redirect:'error',signal:controller.signal})
    if(res.status!==101||!res.webSocket){await res.body?.cancel();return failure(503)}
    upstream=res.webSocket
  }catch{return failure(503)}
  finally{clearTimeout(deadline)}
  const [client,downstream]=Object.values(new WebSocketPair())
  const buffer=new FrameBuffer()
  let finished=false,timer:ReturnType<typeof setTimeout>|undefined
  const heartbeat=setInterval(()=>send({type:'time',now:Date.now()}),24_000)
  function end(code=1000){
    if(finished)return
    finished=true
    clearInterval(heartbeat);clearTimeout(timer)
    controller.abort()
    try{downstream.close(code)}catch{ /* peer left */ }
    try{upstream.close(1000)}catch{ /* upstream left */ }
  }
  function send(item:Envelope){
    if(finished)return
    try{downstream.send(JSON.stringify(item))}catch{end(1011)}
  }
  function flush(){
    timer=undefined
    if(finished)return
    const groups=buffer.flush(Date.now())
    for(const group of ['recent','live'] as const){
      const frames=groups[group]
      for(let i=0;i<frames.length;i+=12)send({type:'activity',recent:group==='recent',frames:frames.slice(i,i+12)})
    }
  }

  downstream.accept()
  downstream.addEventListener('close',()=>end())
  downstream.addEventListener('error',()=>end(1011))
  downstream.addEventListener('message',()=>end(1008))
  upstream.accept()
  upstream.addEventListener('error',()=>end(1011))
  upstream.addEventListener('close',()=>end(1011))
  const join=Date.now()
  upstream.addEventListener('message',({data})=>{
    if(finished||typeof data!=='string'||data.length>16_384)return
    try{
      if(buffer.ingest(JSON.parse(data),Date.now())&&!timer)timer=setTimeout(flush,520)
    }catch{ /* skip malformed upstream rows, without logging them */ }
  })
  send({type:'ready',now:join})

  // A bounded one-off look back fills in the quiet period before opening.
  // Cut at join time to avoid counting the same report through both paths.
  // The live connection works independently if the bootstrap is unavailable.
  ctx.waitUntil((async()=>{
    const timeout=AbortSignal.timeout(5500)
    try{
      const res=await fetch(origin+'/api/recent?since=60',{redirect:'error',signal:timeout})
      const rows=await boundedJSON(res,420_000)
      if(!Array.isArray(rows)||finished)return
      const now=Date.now()
      for(const row of rows.slice(0,600)){
        if(typeof row?.receivedAt==='string'&&Date.parse(row.receivedAt)<join)buffer.ingest(row,now,true)
      }
      if(!timer)flush()
    }catch{ /* very busy or no warm start */ }
  })())
  return new Response(null,{status:101,webSocket:client,headers:noStore})
}
