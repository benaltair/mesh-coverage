import type {Site} from '../model/geo.ts'
import type {Branch,Route} from './paths.ts'

export interface Departure {site:Site;at:number;audible:boolean}
export interface Flight {edge:Branch;at:number;duration:number;key:string}
export interface Wave {
  start:number
  visits:Set<string>
  sent:Map<string,number>
  lines:Set<string>
  reached:Map<string,number>
}

const minimumStep=239
const edgeKey=(branch:Branch)=>branch.from.id+'>'+branch.to.id
export function newWave(now:number):Wave{
  return {start:now,visits:new Set(),sent:new Map(),lines:new Set(),reached:new Map()}
}

// The feed gives depth and adjacency, not individual RF transmission times.
// Reserve a few near-future departures for each wave. Excess branches share
// the audible burst, always retaining their own path on the map.
export class Departures {
  private slots:number[]=[]
  clear(){this.slots.length=0}

  private book(earliest:number,now:number,speed:number,ordinal:number):{at:number;audible:boolean}{
    const gap=Math.round(83/Math.sqrt(speed))
    const limit=Math.min(335,268/speed)
    let at=earliest
    this.slots=this.slots.filter(t=>t>now-130)
    for(const used of this.slots){
      if(used-at>=gap)break
      if(at-used<gap)at=used+gap
    }
    if(at>earliest+limit){
      return {at:earliest+limit*((ordinal*37)%11)/11,audible:false}
    }
    this.slots.push(at)
    this.slots.sort((a,b)=>a-b)
    return {at,audible:true}
  }

  plan(route:Route,wave:Wave,now:number,speed:number,backfill:boolean,visible:(s:Site)=>boolean){
    const departures:Departure[]=[],flights:Flight[]=[],dots:Departure[]=[]
    const groups=new Map<string,Branch[]>()
    const depth=(step:number)=>Math.max(now,wave.start+Math.min(24,step)*minimumStep/speed)
    for(const branch of route.branches){
      const key=edgeKey(branch)
      if(wave.lines.has(key))continue
      wave.lines.add(key)
      const id=branch.from.id
      if(backfill){wave.sent.set(id,now);continue}
      const group=groups.get(id)??[]
      group.push(branch);groups.set(id,group)
    }
    // A single broadcast heard on several paths is still a single source.
    // Sort by depth so that a relay can light as its preceding leg arrives.
    let ordinal=0
    for(const [id,branches] of [...groups].sort((a,b)=>a[1][0].step-b[1][0].step)){
      const {from,step}=branches[0]
      const before=wave.sent.get(id)
      const ready=Math.max(depth(step),wave.reached.get(id)??0)
      let launch=Math.max(now,before??ready)
      if(before===undefined){
        const slot=visible(from)?this.book(ready,now,speed,ordinal++):{at:ready,audible:false}
        launch=slot.at
        departures.push({site:from,...slot})
        wave.sent.set(id,launch)
      }
      for(const [i,edge] of branches.entries()){
        const at=launch+Math.min(i,4)*15/speed
        const duration=(184+((route.id+7*i+13*step)%37))/speed
        const end=at+duration
        const target=edge.to.id
        wave.reached.set(target,Math.min(end,wave.reached.get(target)??Infinity))
        flights.push({edge,at,duration,key:route.id+'/'+edgeKey(edge)})
      }
    }
    for(const v of route.visits){
      const id=v.site.id
      if(wave.visits.has(id))continue
      wave.visits.add(id)
      const reached=wave.reached.get(id)
      if(!backfill&&wave.sent.has(id)&&reached===undefined)continue
      dots.push({site:v.site,at:backfill?now-12000:reached??depth(v.step),audible:false})
    }
    return {departures,flights,dots}
  }
}
