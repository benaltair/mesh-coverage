import {infrastructure,type Site} from '../model/geo.ts'
import type {PathFrame} from './types.ts'

export type Directory=Map<string,Site|null>
export interface Visit {site:Site;step:number}
export interface Branch {from:Site;to:Site;step:number}
export interface Route {id:number;at:number;visits:Visit[];branches:Branch[]}

export function relayDirectory(sites:Site[]) {
  const result:Directory=new Map()
  for(const site of sites){
    if(site.until!==undefined)continue
    for(const width of [2,4,6]){
      const token=site.id.slice(0,width).toUpperCase()
      if(token.length!==width)continue
      result.set(token,result.has(token)||!infrastructure(site)?null:site)
    }
  }
  return result
}

export function resolveFrame(f:PathFrame,lookup:Directory):Route{
  const hops=f.points.map(([prefix])=>lookup.get(prefix))
  const visits=new Map<string,Visit>()
  for(let i=0;i<hops.length;i++){
    const site=hops[i],step=f.points[i][1]
    if(site&&step<(visits.get(site.id)?.step??Infinity))visits.set(site.id,{site,step})
  }
  const links=new Map<string,Branch>()
  for(const [start,end] of f.links){
    const from=hops[start],to=hops[end]
    if(!from||!to||from.id===to.id)continue
    const key=from.id+'>'+to.id
    if(!links.has(key))links.set(key,{from,to,step:visits.get(from.id)!.step})
  }
  return {id:f.id,at:f.at,visits:[...visits.values()],branches:[...links.values()]}
}
