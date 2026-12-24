import type {PathFrame} from '../src/live/types.ts'

interface Pending {
  frame:PathFrame
  seen:Map<string,number>
  edges:Set<number>
  expires:number
  live:boolean
}
const hex=/^(?:[0-9a-fA-F]{2}){1,3}$/
const key=/^[a-f0-9]{8,64}$/i
export const WINDOW=60_000

// Collapse repeated observer copies of a flood into a bounded branching
// graph. The raw packet, observer, content, originator and message hash
// never go to the browser. Nothing from this stream is written to storage.
export class FrameBuffer {
  private serial=0
  private packets=new Map<string,Pending>()
  private dirty=new Set<Pending>()

  ingest(raw:unknown,now:number,recent=false) {
    if(!raw||typeof raw!=='object')return false
    const e=raw as Record<string,unknown>
    const hash=e.messageHash
    if(typeof hash!=='string'||!key.test(hash)||typeof e.receivedAt!=='string')return false
    const at=Date.parse(e.receivedAt)
    if(!Number.isFinite(at)||at<now-WINDOW||at>now+10_000)return false

    let group=this.packets.get(hash)
    if(!group||group.expires<=now) {
      if(group)this.packets.delete(hash)
      while(this.packets.size>=192) {
        const oldest=this.packets.keys().next().value!
        this.dirty.delete(this.packets.get(oldest)!)
        this.packets.delete(oldest)
      }
      group={frame:{id:++this.serial,at,reports:0,points:[],links:[]},
        seen:new Map(),edges:new Set(),expires:now+90_000,live:false}
      this.packets.set(hash,group)
    }
    const {frame,seen,edges}=group
    group.live||=!recent
    frame.at=Math.max(frame.at,at)
    frame.reports++
    this.dirty.add(group)

    // MeshCore Direct paths are *remaining instructions*. Trace header
    // bytes are signal readings. Neither is a list of observed relays.
    if((e.routeType!=='Flood'&&e.routeType!=='TransportFlood')||e.payloadType==='Trace')return true
    let previous=-1
    function point(token:unknown,depth:number) {
      if(typeof token!=='string'||!hex.test(token)){previous=-1;return}
      const prefix=token.toUpperCase()
      let index=seen.get(prefix)
      if(index===undefined){
        if(frame.points.length>=160){previous=-1;return}
        index=frame.points.length
        seen.set(prefix,index);frame.points.push([prefix,depth])
      }else frame.points[index][1]=Math.min(frame.points[index][1],depth)
      if(previous>=0&&previous!==index&&frame.links.length<300){
        const pair=previous*256+index
        if(!edges.has(pair)){edges.add(pair);frame.links.push([previous,index])}
      }
      previous=index
    }
    let offset=0
    const node=e.node as {role?:unknown;publicKey?:unknown}|undefined
    if(e.payloadType==='Advert'&&node?.role==='Repeater'&&typeof node.publicKey==='string'&&/^[a-f0-9]{64}$/i.test(node.publicKey)){
      point(node.publicKey.slice(0,6),0)
      offset=1
    }
    if(Array.isArray(e.path)&&e.path.length<=64) {
      const size=Number(e.hashSize)
      for(let i=0;i<e.path.length;i++){
        const part=e.path[i]
        point(size>0&&part?.length!==2*size?null:part,i+offset)
      }
    }
    return true
  }
  flush(now:number){
    const live:PathFrame[]=[],recent:PathFrame[]=[]
    for(const group of this.dirty){
      if(group.frame.at>=now-WINDOW)(group.live?live:recent).push(group.frame)
    }
    this.dirty.clear()
    for(const [hash,group] of this.packets)if(group.expires<now)this.packets.delete(hash)
    return {live,recent}
  }
}
