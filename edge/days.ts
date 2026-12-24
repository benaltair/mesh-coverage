import {dayOf,present,type Snapshot} from '../src/model/geo.ts'
import {mergeCorrections,publicRow,type Stored} from './antenna-store.ts'

// This archive is independent of the small, rolling timeline sent to browsers.
// Use explicit fields so receipts, client data and keys cannot enter the record.
export const writeDay=`INSERT INTO coverage_days(day,captured,sites) VALUES (?1,?2,?3)
 ON CONFLICT(day) DO UPDATE SET captured=excluded.captured,sites=excluded.sites
 WHERE coverage_days.captured<excluded.captured`

export function dailySites(directory:Snapshot,now:number,rows:Stored[]){
  const active=directory.sites.filter(s=>!s.local&&!s.until&&present(s,now))
  const {sites}=mergeCorrections({sites:active},rows.map(publicRow))
  return sites.map(({id,name,lon,lat,first,last,reported,height})=>
    ({id,name,lon,lat,first,last,reported,height}))
}
