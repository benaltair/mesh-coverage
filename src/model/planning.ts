import {TX,type LL,type Site} from './geo.ts'
import {pointValid,adjustmentValid,hour,type Receipt} from './antenna.ts'

export interface Trial {id:string;number:number;point:LL;metres:number;on:boolean}
export interface Plans {enabled:boolean;items:Trial[];next:number}
export const storageKey='mesh.coverage.trials.v1'
const undoKey='mesh.coverage.undo.v1'
export function readPlans(storage?:Pick<Storage,'getItem'>):Plans{
  try{
    const a:Plans=JSON.parse((storage??localStorage).getItem(storageKey)??'null')
    if(a&&Array.isArray(a.items)){
      const seen=new Set<string>()
      const items=a.items.flatMap(item=>{
        const {id,number,point,metres,on}=item??{}
        if(typeof id!=='string'||!/^trial-[a-f\d-]{36}$/.test(id)||seen.has(id)||
          !Number.isSafeInteger(number)||number<1||!pointValid(point)||metres===null||!adjustmentValid(metres))return []
        seen.add(id)
        return [{id,number,point,metres,on:on!==false}]
      })
      const next=items.reduce((n,s)=>Math.max(s.number+1,n),1)
      return {items,enabled:a.enabled!==false,next:Math.max(next,Number.isSafeInteger(a.next)?a.next:1)}
    }
  }catch{ /* Isolated or disabled storage. */ }
  return {items:[],enabled:true,next:1}
}
export function toSite(item:Trial):Site{
  return {id:item.id,name:'Repeater preview '+item.number,local:true,lon:item.point[0],lat:item.point[1],
    height:item.metres,first:0,last:Number.MAX_SAFE_INTEGER}
}
export function makeTrial(point:LL,number:number):Trial{
  return {id:'trial-'+crypto.randomUUID(),point,metres:TX,on:true,number}
}
export type Receipts=Record<string,Receipt>
export function readReceipts(now=Date.now()):Receipts{
  try{
    const rows:Receipts=JSON.parse(localStorage.getItem(undoKey)??'{}')
    return Object.fromEntries(Object.entries(rows).filter(([id,row])=>/^[A-F0-9]{16}$/.test(id)&&
      typeof row.key==='string'&&/^[a-f0-9-]{36}$/.test(row.key)&&Number.isSafeInteger(row.version)&&row.version>now-hour))
  }catch{return {}}
}
export function saveReceipts(next:Receipts){
  try{localStorage.setItem(undoKey,JSON.stringify(next))}catch{ /* Undo still works in this view. */ }
}
