import { withHeights,submitHeight,archiveInputs,archiveDay } from './antenna.ts'
import { live } from './live.ts'
import { regional } from './meshmapper.ts'
import { collect, readMap } from './history.ts'

function json(data: unknown, status=200) {
  return Response.json(data,{status,headers:{'Cache-Control':status===200?'public, max-age=60':'no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
}
export default {
  async scheduled(_event,env,ctx) {
    const now=Date.now()
    const inputs=archiveInputs(env,now)
    ctx.waitUntil(inputs)
    const result=await collect(env.CACHE,now)
    await archiveDay(env.HEIGHTS,result,now,await inputs)
    console.log(JSON.stringify({event:'directory_refresh',count:result.sites.length,time:result.time}))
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
