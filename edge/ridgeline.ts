import { DAY, inRegion, type Site, type Snapshot } from '../src/model/geo.ts'

function indexSites(data:unknown,now:number) {
  if (!Array.isArray(data)) throw new Error('Unexpected directory format')
  const indexed = new Map<string,Site>()
  for (const row of data) {
    if (row?.role !== 'Repeater' || row.hasLocation !== true || row.gpsSuspect) continue
    const { longitude:lon, latitude:lat, publicKey } = row
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !inRegion(lon,lat)) continue
    if (typeof publicKey !== 'string' || !/^[a-f0-9]{64}$/i.test(publicKey)) continue
    const first = Date.parse(row.firstSeen), last = Date.parse(row.lastSeen)
    if (!(first > 0 && first <= last && last <= now + DAY)) continue
    // No companion nodes, private traffic, user accounts or observer logs.
    const key=publicKey.toUpperCase(),id=key.slice(0,16)
    const name = String(row.name || '').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,72) || 'Repeater ' + id.slice(0,6)
    if ((indexed.get(id)?.last ?? 0) < last)
      indexed.set(id, {id, name, lon, lat, first, last, keySuffix:key.slice(16)})
  }
  if (!indexed.size) throw new Error('Empty directory')
  return indexed
}

function ordered(index:Map<string,Site>, time:number):Snapshot{
  const sites=[...index.values()].sort((a,b)=>a.first-b.first || a.id.localeCompare(b.id))
  return {time,sites}
}
export function normalize(data:unknown,now:number):Snapshot{
  return ordered(indexSites(data,now),now)
}

export const TTL = 15*60_000
export async function boundedJSON(response: Response, limit: number) {
  if (!response.ok || !response.body) throw Error('Upstream HTTP ' + response.status)
  if (Number(response.headers.get('content-length')) > limit) throw Error('Large upstream response')
  const decoder = new TextDecoder()
  let s = '', n = 0
  // The public directory arrives in many small network chunks. Workers
  // can gather them in native code. Keep a hard bound even without a
  // Content-Length or with a compressed response. Non-byte bodies and
  // standard streams still use the portable reader below.
  if(limit>=256*1024 && typeof ReadableStreamBYOBReader!=='undefined' &&
      'readAtLeast' in ReadableStreamBYOBReader.prototype){
    let bytes:ReadableStreamBYOBReader|undefined
    try{bytes=response.body.getReader({mode:'byob'})}catch{ /* non-byte stream */ }
    if(bytes && 'readAtLeast' in bytes && typeof bytes.readAtLeast==='function'){
      const size=Math.min(limit+1,384*1024)
      try{
        while(true){
          const {done,value}=await bytes.readAtLeast(size,new Uint8Array(size))
          if(done)break
          n+=value.byteLength
          if(n>limit){await bytes.cancel();throw Error('Large upstream body')}
          if(value.byteLength<size)return JSON.parse(s+decoder.decode(value)) as unknown
          s+=decoder.decode(value,{stream:true})
        }
      }finally{bytes.releaseLock()}
      return JSON.parse(s+decoder.decode()) as unknown
    }
    bytes?.releaseLock()
  }
  const reader = response.body.getReader()
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) break
      n += value.byteLength
      if (n > limit) { await reader.cancel(); throw Error('Large upstream body') }
      s += decoder.decode(value,{stream:true})
    }
  } finally { reader.releaseLock() }
  return JSON.parse(s + decoder.decode()) as unknown
}

export interface Store {
  get(key: string): Promise<string|null>
  put(key: string, data: string, opts?: {expirationTtl: number}): Promise<void>
}
export type Get = (url:string, options:RequestInit)=>Promise<Response>
export const RIDGE = 'https://ridgeline.meshbc.ca/api/nodes'
export async function acquire(now:number,get:Get,previous?:Snapshot|null) {
  const controller=new AbortController()
  const deadline=setTimeout(()=>controller.abort(),9000)
  let rows:unknown
  try{
    const res=await get(RIDGE,{redirect:'error',signal:controller.signal,
      headers:{'User-Agent':'CowichanMeshCoverage/1.0 (+https://mesh.cowichan.org/coverage)',Accept:'application/json'}})
    rows=await boundedJSON(res,4*1024*1024)
  }finally{clearTimeout(deadline)}
  const fresh=indexSites(rows,now)
  if(fresh.size<10||previous&&now-previous.time<DAY&&fresh.size*2<previous.sites.length&&
    fresh.size*2<previous.sites.filter(s=>!s.until).length)throw Error('Partial directory')
  return fresh
}
export async function directory(store:Store, now:number, get:Get = fetch, history?:Snapshot|null) {
  const key = 'ridgeline-v2'
  const saved = await store.get(key).catch(()=>null)
  let previous: Snapshot|undefined=history&&now-history.time<7*DAY?history:undefined
  if (saved) {
    try {
      const parsed = JSON.parse(saved)
      if (parsed?.sites?.length && now-parsed.time < 7*DAY && parsed.time>(previous?.time??0)) previous = parsed
    } catch { /* reacquire */ }
  }
  if (previous && now-previous.time < TTL && previous.sites.some(s=>!!s.keySuffix)) return previous
  if (previous && await store.get('retry-after').catch(()=>null)) return {...previous, outdated:true}
  try {
    const fresh=ordered(await acquire(now,get,previous),now)
    await store.put(key,JSON.stringify(fresh),{expirationTtl:7*86400}).catch(()=>console.warn(JSON.stringify({event:'cache_skip'})))
    return fresh
  } catch (e) {
    console.warn(JSON.stringify({event:'ridgeline_unavailable',reason:e instanceof Error ? e.message.slice(0,60) : 'unknown'}))
    if (!previous) return null
    await store.put('retry-after','1',{expirationTtl:180}).catch(()=>{})
    return {...previous, outdated:true}
  }
}
