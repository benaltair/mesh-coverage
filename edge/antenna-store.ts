import {annotate,hour,hourLimit,maxUpdates,type Correction} from '../src/model/antenna.ts'
import {dayOf,type Site} from '../src/model/geo.ts'

export type Stored=Omit<Correction,'pin'>&{pin:string|null;receipt?:string|null;prior?:string|null}
export const publicFields='station,COALESCE(height_m,metres) AS metres,lon,lat,changed,pin'
export function publicRow(row:Stored):Correction{
  const {station,metres,lon,lat,changed,pin}=row
  return {station,metres,lon,lat,changed,pin:pin?JSON.parse(pin):null}
}

// D1 runs both statements atomically in one batch. The second insert is
// conditional on the new unique receipt, including when two requests race.
export const saveHeight=`INSERT INTO antennas(station,height_m,lon,lat,changed,day,edits,pin,receipt,prior)
 SELECT ?1,?2,?3,?4,?5,?6,1,?9,?10,?11
 WHERE COALESCE((SELECT changed FROM antennas WHERE station=?1),0)=?7
   AND COALESCE((SELECT SUM(edits) FROM antennas WHERE day=?6),0)<?8
   AND (SELECT COUNT(*) FROM publication WHERE actor=?12 AND published>?13)<?14
 ON CONFLICT(station) DO UPDATE SET
   metres=NULL,height_m=excluded.height_m,lon=excluded.lon,lat=excluded.lat,changed=excluded.changed,
   pin=excluded.pin,receipt=excluded.receipt,prior=excluded.prior,
   day=excluded.day,edits=CASE WHEN antennas.day=excluded.day THEN antennas.edits+1 ELSE 1 END`
export const logPublication=`INSERT INTO publication(receipt,actor,published)
 SELECT receipt,?1,changed FROM antennas WHERE station=?2 AND receipt=?3`
export const undoChange=`UPDATE antennas SET metres=NULL,height_m=?1,pin=?2,lon=?3,lat=?4,changed=?5,prior=NULL,receipt=NULL
 WHERE station=?6 AND changed=?7 AND receipt=?8 AND changed>?9`
export function saveParams(c:Correction,version:number,proof:string,prior:string,actor:string){
  return [c.station,c.metres,c.lon,c.lat,c.changed,dayOf(c.changed),version,maxUpdates,
    c.pin?JSON.stringify(c.pin):null,proof,prior,actor,c.changed-hour,hourLimit]
}

export function mergeCorrections<T extends {sites:Site[]}>(directory:T,rows:Correction[]){
  const byId=new Map(rows.map(c=>[c.station,c]))
  let heightVersion=0
  for(const row of rows)if(row.changed>heightVersion)heightVersion=row.changed
  return {...directory,heightVersion,sites:directory.sites.map(s=>annotate(s,byId.get(s.id)))}
}
