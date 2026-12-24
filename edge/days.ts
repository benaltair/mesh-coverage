import {dayOf,EXPIRY,present,type Snapshot} from '../src/model/geo.ts'
import {mergeCorrections,publicRow,type Stored} from './antenna-store.ts'

// This archive is independent of the small, rolling timeline sent to browsers.
// Use explicit fields so receipts, client data and keys cannot enter the record.
export const writeDay=`INSERT INTO coverage_days(day,captured,sites) VALUES (?1,?2,?3)
 ON CONFLICT(day) DO UPDATE SET captured=excluded.captured,sites=excluded.sites
 WHERE coverage_days.captured<excluded.captured`

// The daily snapshot only needs replacing when its effective data changes.
// If yesterday's final samples were missed, the next day still gets a row.
export function needsSnapshot(directory:Snapshot,now:number,rows:Stored[],captured:number){
  if(directory.outdated||dayOf(directory.time)!==dayOf(now))return false
  if(!captured||directory.time>captured||rows.some(row=>row.changed>captured))return true
  return directory.sites.some(s=>{
    if(s.until)return false
    const start=s.from??s.first,end=s.last+EXPIRY
    return start>captured&&start<=now||end>=captured&&end<now
  })
}

export function dailySites(directory:Snapshot,now:number,rows:Stored[]){
  const active=directory.sites.filter(s=>!s.local&&!s.until&&present(s,now))
  const {sites}=mergeCorrections({sites:active},rows.map(publicRow))
  return sites.map(({id,name,lon,lat,first,last,reported,height})=>
    ({id,name,lon,lat,first,last,reported,height}))
}
