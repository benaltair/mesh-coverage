import type {Stored} from '../edge/antenna-store.ts'
import {adjustmentValid,pinValid,pointValid} from '../src/model/antenna.ts'

export interface Revision extends Stored {id:number;kind:string}
export interface Restore {station:string;expectedId:number;before:Stored|null;after:Stored}

// Only public correction fields belong in previews and in the restored row.
function correction(row:Stored,station:string):Stored{
  const {metres,lon,lat,changed,pin}=row
  if(typeof station!=='string'||!/^[0-9A-F]{16}$/.test(station)||row.station!==station||
     !pointValid([lon,lat])||!adjustmentValid(metres)||!Number.isSafeInteger(changed)||changed<=0)
    throw Error('Invalid correction for '+station)
  if(pin!==null){
    let point:unknown
    try{if(typeof pin==='string')point=JSON.parse(pin)}catch{ /* Invalid pin below. */ }
    if(!point||!pinValid(point,[lon,lat]))throw Error('Invalid pin for '+station)
  }
  return {station,metres,lon,lat,changed,pin}
}

// The caller supplies complete station histories ordered by revision id.
// An intervening edit on another station is independent. A later edit on the
// same station must be explicitly included or the entire plan is refused.
export function undoPlan(history:Revision[],ids:number[]):Restore[]{
  if(!ids.length||ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==ids.length)
    throw Error('Select one or more distinct positive revision IDs.')
  const selected=new Set(ids)
  const last=new Map<string,Revision>()
  const restoring=new Map<string,Stored>()
  for(const row of history){
    const {station,id,kind}=row
    const previous=last.get(station)
    if(!Number.isSafeInteger(id)||id<1||previous&&previous.id>=id)
      throw Error('Expected chronological revisions for '+station)
    if(selected.delete(id)){
      if(kind==='baseline')throw Error('Cannot undo baseline revision '+id)
      if(!restoring.has(station)){
        const target=previous&&previous.kind!=='delete'?previous:{...row,metres:null,pin:null}
        restoring.set(station,correction(target,station))
      }
    }else if(restoring.has(station)){
      throw Error('Unselected later revision '+id+' on '+station+'. Review newer changes first.')
    }
    last.set(station,row)
  }
  if(selected.size)throw Error('Unknown revision IDs '+[...selected].join(', '))
  return Array.from(restoring,([station,after])=>{
    const latest=last.get(station)!
    const before=latest.kind==='delete'?null:correction(latest,station)
    return {station,expectedId:latest.id,before,after}
  })
}

// An absent row starts outside the reporting window (day zero). An existing
// row retains its rate counters. The journal trigger consumes the restore
// marker and records the result in the same transaction as the upsert.
const restoreSQL=`WITH plan(station,metres,lon,lat,pin,source,revision,previous) AS
  (VALUES (?,?,?,?,?,?,?,?))
INSERT INTO antennas(station,height_m,lon,lat,pin,changed,day,edits,prior)
SELECT p.station,p.metres,p.lon,p.lat,p.pin,
  MAX(CAST(ROUND((julianday('now')-2440587.5)*86400000) AS INTEGER),
      CAST(p.source AS INTEGER)+1,
      COALESCE((SELECT MAX(changed) FROM antennas),0)+1,
      COALESCE((SELECT MAX(changed) FROM antenna_revisions WHERE station=p.station),0)+1),
  0,1,'restore'
FROM plan AS p
WHERE COALESCE((SELECT MAX(id) FROM antenna_revisions WHERE station=p.station),0)=CAST(p.revision AS INTEGER)
  AND (SELECT changed FROM antennas WHERE station=p.station) IS CAST(p.previous AS INTEGER)
ON CONFLICT(station) DO UPDATE SET
  metres=NULL,height_m=excluded.height_m,lon=excluded.lon,lat=excluded.lat,pin=excluded.pin,
  changed=excluded.changed,prior='restore',receipt=NULL
RETURNING station,changed`

export function restoreStatement({station,expectedId,before,after}:Restore):{sql:string;params:(string|number|null)[]}{
  if(!Number.isSafeInteger(expectedId)||expectedId<0||expectedId===0&&before!==null)
    throw Error('Invalid expected revision for '+station)
  const previous=before===null?null:correction(before,station).changed
  const {metres,lon,lat,pin,changed}=correction(after,station)
  return {sql:restoreSQL,params:[station,metres,lon,lat,pin,changed,expectedId,previous]}
}
