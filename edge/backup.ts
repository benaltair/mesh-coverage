import {DAY,dayOf} from '../src/model/geo.ts'
import {publicRow,type Stored} from './antenna-store.ts'
import type {Store} from './ridgeline.ts'

const seconds=DAY/1000
const date=(day:number)=>new Date(day*DAY).toISOString().slice(0,10)
export const prefix='community-v1/'
export interface Checkpoint {day:number;latest:number;count:number}

// Use the map's day boundary and Monday weeks, including across New Year.
// The buffer keeps a full week, month and year through a missed run.
export function tiers(day:number) {
  const monday=day-((day+3)%7)
  return [
    {key:prefix+'daily/'+date(day),ttl:14*seconds},
    {key:prefix+'weekly/'+date(monday),ttl:42*seconds},
    {key:prefix+'monthly/'+date(day).slice(0,7),ttl:400*seconds}
  ]
}

// Keep the existing end-of-day raw location history for longer on selected
// dates. A monthly checkpoint can also serve as the week's copy.
export function historyTtl(day:number){
  const d=new Date(day*DAY)
  return (d.getUTCDate()===1?400:d.getUTCDay()===1?42:14)*seconds
}

export function snapshot(rows:Stored[],now:number){
  // Explicit public fields only, even if the SELECT changes later.
  const reports=rows.map(publicRow).sort((a,b)=>a.station.localeCompare(b.station))
  return {format:1,captured:now,reports}
}

export async function backupReports(store:Store,rows:Stored[],now:number,prior?:Checkpoint){
  const day=dayOf(now)
  let latest=0
  for(const row of rows)latest=Math.max(latest,row.changed)
  const change=prior&& (latest!==prior.latest||rows.length!==prior.count)
  if(prior?.day===day&&!change)return
  const targets=prior?.day===day?[]:tiers(day)
  // A fresh key per changed checkpoint keeps the day's first copy untouched.
  // The D1 journal retains individual edits even between two polls.
  if(change)targets.push({key:prefix+'changes/'+date(day)+'/'+now,ttl:14*seconds})
  let body:string|undefined
  for(const {key,ttl} of targets){
    if(!key.includes('/changes/')&&await store.get(key)!==null)continue
    body??=JSON.stringify(snapshot(rows,now))
    await store.put(key,body,{expirationTtl:ttl})
  }
  return {day,latest,count:rows.length}
}
