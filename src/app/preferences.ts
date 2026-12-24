import {DEFAULT_SCALE,GAP,MAX_DBM,MIN_DBM,type Scale} from '../model/colour.ts'

import type {HistorySound} from '../live/effects.ts'

export interface Preferences {live:boolean;gaps:boolean;liveOpacity:number;history:HistorySound;speed:number;audible:boolean;opacity:number;visible:boolean;range:Scale}
export const DEFAULTS:Preferences={live:false,gaps:false,liveOpacity:.26,history:'electric',speed:1,audible:false,opacity:.92,visible:true,range:DEFAULT_SCALE}
const key='mesh.coverage.preferences.v1'
export const liveAt=(wanted:boolean,day:number,end:number,playing:boolean)=>wanted&&day===end&&!playing
export function initialLive(query:string,saved:boolean){
  const value=new URLSearchParams(query).get('live')
  return value==='1'||value!=='0'&&saved
}
export function preferences(storage?:Pick<Storage,'getItem'>):Preferences{
  try{
    const raw=(storage??window.localStorage).getItem(key)
    if(!raw)return DEFAULTS
    const {history,speed,audible,opacity,liveOpacity,visible,range,live,gaps}=JSON.parse(raw)
    const {low,high}=range??{}
    return {
      live:live===true,gaps:gaps===true,
      liveOpacity:Number.isFinite(liveOpacity)&&liveOpacity>=0&&liveOpacity<=1?liveOpacity:DEFAULTS.liveOpacity,
      history:history==='marimba'?'marimba':'electric',
      speed:[.5,1,2].includes(speed)?speed:DEFAULTS.speed,
      audible:audible===true,visible:visible!==false,
      opacity:Number.isFinite(opacity)&&opacity>=0&&opacity<=1?opacity:DEFAULTS.opacity,
      range:Number.isInteger(low)&&Number.isInteger(high)&&low>=MIN_DBM&&high<=MAX_DBM&&high-low>=GAP?{low,high}:DEFAULT_SCALE
    }
  }catch{return DEFAULTS}
}

// Only controls belong here. Local simulations and short-lived undo keys
// use their own storage. GPS, imports and public previews remain in memory.
export function remember({history,speed,audible,opacity,liveOpacity,visible,range,live,gaps}:Preferences,storage?:Pick<Storage,'setItem'>){
  try{(storage??window.localStorage).setItem(key,JSON.stringify({history,speed,audible,opacity,liveOpacity,visible,live,gaps,range:{low:range.low,high:range.high}}))}
  catch{ /* Private browsing can disable writes. Keep using the in-memory controls. */ }
}
