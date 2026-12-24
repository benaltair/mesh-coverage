import {historyTtl} from './backup.ts'
import {LOCATION_CHANGE} from '../src/model/antenna.ts'
import {DAY, EXPIRY, dayOf, distance, endOf, type Site, type Snapshot} from '../src/model/geo.ts'
import {acquire, directory, TTL, type Get, type Store} from './ridgeline.ts'

const ARCHIVE='timeline-v1'
const RETENTION=365*DAY
const CHECKPOINT=4*TTL
const identifier=(s:Site)=>s.id.split('.')[0]
const order=(a:Site,b:Site)=>(a.from??a.first)-(b.from??b.first)||a.id.localeCompare(b.id)

// One single-writer timeline in KV. Keep published intervals, not a copy
// of every poll. The calendar uses the last reported location on each day.
export function extend(prev:Snapshot|null, fresh:Snapshot):Snapshot {
  if(prev && fresh.time<=prev.time)return prev
  if(!prev)return {...fresh,sites:fresh.sites.slice().sort(order),trackingSince:fresh.time}
  const time=fresh.time,day=dayOf(time),start=endOf(day-1)+1
  const open=new Map<string,Site>(),closed:Site[]=[]
  const closedAt=new Map<string,number>()
  for(const s of prev.sites){
    if(s.until===undefined){open.set(s.id,s);continue}
    if(Math.min(s.until,s.last+EXPIRY)<time-RETENTION)continue
    closed.push(s)
    const id=identifier(s)
    closedAt.set(id,Math.max(s.until,closedAt.get(id)??0))
  }
  function finish(s:Site) {
    // Same-day changes coalesce to a single point, including GPS jitter.
    if((s.from??s.first)>=start||s.last+EXPIRY<time-RETENTION)return
    const until=Math.min(time,s.last+EXPIRY+1)
    if(until<=(s.from??s.first))return
    closed.push({...s,id:s.id+'.'+until,until})
  }
  const latest:Site[]=[]
  for(const s of fresh.sites){
    const old=open.get(s.id)
    open.delete(s.id)
    const resume=closedAt.get(s.id)
    if(!old){
      // A newly listed repeater may have a backdated firstSeen. A return
      // after removal must not paint a previously observed gap.
      latest.push(resume?{...s,from:Math.max(resume,s.first,Math.min(s.last,time))}:s)
      continue
    }
    const first=Math.min(old.first,s.first)
    const moved=(s.lon!==old.lon||s.lat!==old.lat)&&distance([s.lon,s.lat],[old.lon,old.lat])>=LOCATION_CHANGE
    const returned=old.last+EXPIRY<prev.time&&s.last>old.last+EXPIRY
    let from=old.from
    if((moved||returned)&&(old.from??first)<start){
      finish(old)
      from=returned?Math.max(start,Math.min(s.last,time)):time
    }
    if(!from&&first===s.first&&old.last<=s.last)latest.push(s)
    else latest.push({...s,first,last:Math.max(old.last,s.last),...(from?{from}:{})})
  }
  for(const s of open.values())finish(s)
  return {
    time,sites:latest.concat(closed).sort(order),
    trackingSince:prev.trackingSince??prev.time,collectedAt:prev.collectedAt
  }
}

async function previous(store:Store):Promise<Snapshot|null>{
  const raw=await store.get(ARCHIVE)
  if(!raw)return null
  const data:Snapshot=JSON.parse(raw)
  if(!Array.isArray(data.sites)||!data.sites.length||!data.time)throw Error('Invalid history')
  return data
}

function unchanged(old:Snapshot,fresh:Map<string,Site>,now:number){
  let count=0
  for(const p of old.sites){
    if(p.until!=null)continue
    const s=fresh.get(p.id)
    if(!s||p.keySuffix!==s.keySuffix||p.name!==s.name||p.first>s.first||
      (s.lon!==p.lon||s.lat!==p.lat)&&distance([s.lon,s.lat],[p.lon,p.lat])>=LOCATION_CHANGE)return false
    // A newer sighting must be saved before the stored one causes a
    // still-active repeater to disappear between hourly checkpoints.
    const expires=p.last+EXPIRY
    if(expires<now&&(expires>=old.time||s.last+EXPIRY>=now))return false
    count++
  }
  return count===fresh.size
}

// Scheduled handler is the only writer. A failed or partial upstream
// response leaves the last good history intact. One recovery copy per day.
export async function collect(store:Store,now:number,get:Get=fetch){
  const old=await previous(store)
  if(old&&old.time>=now)return old
  const fresh=await acquire(now,get,old)
  // Reuse the validated directory index. An unchanged poll needs neither
  // a second index nor a sort. Checkpoint routine sightings once per hour.
  if(old&&dayOf(old.time)===dayOf(now)&&now-old.time<CHECKPOINT-30_000&&unchanged(old,fresh,now))return old
  const next={time:now,sites:[...fresh.values()]}
  if(old&&dayOf(old.time)!==dayOf(now))
    await store.put('history-backup:'+dayOf(old.time),JSON.stringify(old),{expirationTtl:historyTtl(dayOf(old.time))})
  const result={...extend(old,next),collectedAt:now}
  await store.put(ARCHIVE,JSON.stringify(result))
  return result
}

export async function readMap(store:Store,now:number,get:Get=fetch){
  const old=await previous(store).catch(()=>null)
  const keyed=old?.sites.some(s=>!!s.keySuffix)
  if(old&&keyed&&now-old.time<CHECKPOINT+90_000)return old
  // Keep serving new repeaters if a scheduled event is ever delayed.
  const next=await directory(store,now,get,old)
  if(next&&(!old||next.time>old.time)){
    if(!old)return next
    return {...extend(old,next),...(next.outdated?{outdated:true}:{})}
  }
  if(old&&now-old.time<7*DAY)return {...old,outdated:true}
  return next
}
