import { observations, type Observation } from '../src/model/observations.ts'
import { boundedJSON, type Get, type Store } from './ridgeline.ts'

const URL='https://meshmapper.net/coverage.php?f_freq=909.000&f_bw=62.5&f_sf=7&f_cr=5&f_days=90'
const KEY='meshmapper-v1'
const HOLD='meshmapper-check-v1'
const WINDOW=6*3600
interface Measured {time:number; cells:Observation[]}

// Only active with explicit, regional Coverage API permission. Request volume
// is independent of map motion. Never copy request headers or keys to clients.
export async function regional(store:Store, key:string, now:number, get:Get=fetch):Promise<Measured|null> {
  if(!key)return null
  const raw=await store.get(KEY)
  const old:Measured|null=raw?JSON.parse(raw):null
  if(old && now-old.time<WINDOW*1000)return old
  if(await store.get(HOLD))return old
  try {
    await store.put(HOLD,'1',{expirationTtl:WINDOW})
    const r=await get(URL,{headers:{'X-API-Key':key,Accept:'application/json'},
      redirect:'error',signal:AbortSignal.timeout(15000)})
    const data=await boundedJSON(r,24*1024*1024)
    const cells=observations(data)
    if(!cells.length)return old
    const next={time:now,cells}
    await store.put(KEY,JSON.stringify(next),{expirationTtl:2*86400})
    return next
  }catch {
    console.warn(JSON.stringify({event:'measurements_unavailable'}))
    return old
  }
}
