import { DurableObject } from 'cloudflare:workers'
import { withHeights,submitHeight,archiveInputs,archiveDay } from './antenna.ts'
import { backupReports,type Checkpoint } from './backup.ts'
import { live } from './live.ts'
import { regional } from './meshmapper.ts'
import { collect, readMap } from './history.ts'

function json(data: unknown, status=200) {
  return Response.json(data,{status,headers:{'Cache-Control':status===200?'public, max-age=60':'no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
}
// One writer per regional timeline. The persisted tick makes a duplicate
// delivery harmless even after eviction. Serialize only the directory work,
// never the public map, editing requests or Live sockets.
export class DirectoryRefresh extends DurableObject<Env> {
  #running?:Promise<void>

  async refresh(tick:number):Promise<void>{
    if(!Number.isSafeInteger(tick)||tick<=0)throw Error('Invalid scheduled time')
    while(this.#running)await this.#running
    const {kv}=this.ctx.storage
    if(tick<=(kv.get<number>('completed')??0))return
    this.#running=this.#update()
    try{
      await this.#running
      kv.put('completed',tick)
    }finally{this.#running=undefined}
  }

  async #update(){
    const now=Date.now()
    const [history,inputs]=await Promise.allSettled([
      collect(this.env.CACHE,now),archiveInputs(this.env,now)
    ])
    if(inputs.status==='rejected')throw inputs.reason
    // A Ridgeline outage must not prevent backups of community changes.
    const {kv}=this.ctx.storage
    const checkpoint=await backupReports(this.env.CACHE,inputs.value.rows,now,kv.get<Checkpoint>('community-v1'))
    if(checkpoint)kv.put('community-v1',checkpoint)
    if(history.status==='rejected')throw history.reason
    await archiveDay(this.env.HEIGHTS,history.value,now,inputs.value)
    console.log(JSON.stringify({event:'directory_refresh',count:history.value.sites.length,time:history.value.time}))
  }
}

export default {
  async scheduled(event,_env,ctx) {
    const directory=ctx.exports.DirectoryRefresh.getByName('ridgeline.meshbc.ca')
    await directory.refresh(event.scheduledTime)
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const p = url.pathname
    if (p !== '/coverage' && !p.startsWith('/coverage/')) {
      return url.hostname === 'mesh.cowichan.org' ? fetch(request) : new Response('Not found',{status:404})
    }
    if(p==='/coverage/api/height')return request.method==='POST'?submitHeight(request,env):
      new Response(null,{status:405,headers:{Allow:'POST'}})
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}})
    if (p === '/coverage/api/live') return live(request,ctx)
    if (p === '/coverage/api/repeaters') {
      const snapshot = await readMap(env.CACHE,Date.now())
      return snapshot ? json({...await withHeights(snapshot,env,url.hostname),measurements:!!env.MESHMAPPER_KEY}) : json({error:'Directory temporarily unavailable'},503)
    }
    if (p === '/coverage/api/measurements' && env.MESHMAPPER_KEY) {
      const data = await regional(env.CACHE,env.MESHMAPPER_KEY,Date.now())
      return data ? Response.json(data,{headers:{'Cache-Control':'private, no-store'}})
        : json({error:'Measurements currently unavailable'},503)
    }
    if (p === '/coverage' || p === '/coverage/') {
      const page = await env.ASSETS.fetch(new Request(new URL('/coverage/index.html', url),{method:request.method}))
      const r = new Response(page.body,page)
      r.headers.set('Cache-Control','no-cache')
      return r
    }
    return new Response('Not found',{status:404})
  },
} satisfies ExportedHandler<Env>
