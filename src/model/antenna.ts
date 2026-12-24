import {distance,inRegion,type LL,type Site} from './geo.ts'
export const LOWER_HEIGHT=1,UPPER_HEIGHT=100,HEIGHT_ACTION='antenna_height'
export const maxUpdates=32,hourLimit=5,hour=3600000,MAX_SHIFT=150,LOCATION_CHANGE=50
export const adjustmentValid=(h:unknown):h is number|null=>h===null||
  (typeof h==='number'&&Number.isInteger(h)&&h>=LOWER_HEIGHT&&h<=UPPER_HEIGHT)
export const pointValid=(p:unknown):p is LL=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&inRegion(p[0],p[1])
export const samePin=(a:LL|null,b:LL|null)=>a===b||!!(a&&b&&a[0]===b[0]&&a[1]===b[1])
export const pinValid=(p:unknown,origin:LL):p is LL|null=>p===null||
  pointValid(p)&&distance(p,origin)<=MAX_SHIFT
export const contextOf=(id:string,height:number|null,version:number,pin:LL|null=null,undo=false)=>
  'height_'+id+'_'+(height??'default')+'_'+version+(pin?'_pin_'+pin.map(x=>Math.round(x*1e6)).join('_'):'')+(undo?'_undo':'')
export interface Values {metres:number|null;pin:LL|null}
export interface Correction {station:string;metres:number|null;lon:number;lat:number;changed:number;pin?:LL|null}
export interface Published extends Correction {undo?:string;unchanged?:boolean}
export type Receipt={version:number;key:string}
export function reported(site:Site):LL{return site.reported??[site.lon,site.lat]}
export function values(site:Site):Values{
  return {metres:site.height??null,pin:site.reported?[site.lon,site.lat]:null}
}
export function withValues(site:Site,{metres,pin}:Values):Site{
  const origin=reported(site)
  const [lon,lat]=pin??origin
  return {...site,lon,lat,reported:pin?origin:undefined,height:metres??undefined}
}
export function annotate(site:Site,c?:Correction):Site{
  if(!c||site.id!==c.station)return site
  const origin=reported(site)
  const sameLocation=distance([c.lon,c.lat],origin)<LOCATION_CHANGE
  const pin=sameLocation&&pinValid(c.pin,origin)?c.pin:null
  const metres=sameLocation&&adjustmentValid(c.metres)?c.metres:null
  return {...withValues(site,{pin,metres}),heightVersion:c.changed}
}
export function shift([lon,lat]:LL,east:number,north:number):LL{
  return [lon+east/(111195*Math.cos(lat*Math.PI/180)),lat+north/111195]
}
export function limitMove(origin:LL,point:LL):LL{
  const d=distance(origin,point)
  const factor=d>MAX_SHIFT-.12?(MAX_SHIFT-.12)/d:1
  return origin.map((n,i)=>Number((n+(point[i]-n)*factor).toFixed(6))) as LL
}
export function differs(a:Values,b:Values){return !samePin(a.pin,b.pin)||a.metres!==b.metres}
export const stories=(h:number)=>Math.max(1,Math.round(h/3))
