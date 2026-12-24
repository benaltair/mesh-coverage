import {HEIGHT_ACTION,contextOf} from '../src/model/antenna.ts'

import type {LL} from '../src/model/geo.ts'
interface Result {success?:boolean;action?:string;hostname?:string;cdata?:string}
export function accepts(result:Result|null,host:string,test:boolean,station:string,metres:number|null,version:number,pin:LL|null=null,undo=false){
  if(result?.success!==true)return false
  if(test)return (host==='127.0.0.1'||host==='localhost')&&result.hostname==='example.com'
  return host==='mesh.cowichan.org'&&result.hostname===host&&result.action===HEIGHT_ACTION&&
    result.cdata===contextOf(station,metres,version,pin,undo)
}
