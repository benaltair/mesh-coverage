import {degrees,type LL,type Region} from './geo.ts'

export type Settlement=[name:string,x:number,y:number,samples:number[]]
export interface Neighbourhood {name:string;point:LL;weak:number;total:number;cutoff:number}

// A gap is a planning lead, not an assertion about every home in a town.
// Give each occupied sample the same weight. The 10 dB allowance is an
// adjustable display margin tied to the user's low signal endpoint.
export const isGap=(p:Neighbourhood)=>p.weak*2>p.total
export const gapPadding=(z:number)=>Math.ceil(12*2**(z-10))
export function neighbourhoods(places:Settlement[],r:Region,pixels:Uint8Array,low:number){
  const scale=2**(10-r.z),cutoff=low+10,minimum=(cutoff+135)*3
  const areas:Neighbourhood[]=[]
  for(const [name,u,v,offsets] of places){
    const left=u-r.x*scale,top=v-r.y*scale
    if(left<0||top<0||left>=r.w*scale||top>=r.h*scale)continue
    let total=0,weak=0
    for(const offset of offsets){
      const x=Math.floor((left+(offset>>5)-15)/scale)
      const y=Math.floor((top+(offset&31)-15)/scale)
      if(x<0||x>=r.w||y<0||y>=r.h)continue
      total++
      if(pixels[x+r.w*y]<minimum)weak++
    }
    // Never diagnose a largely off-screen area from a clipped fringe.
    if(total<8||total!==offsets.length)continue
    areas.push({name,point:degrees(u+.5,v+.5,10),weak,total,cutoff})
  }
  return areas
}

// Declutter in screen space, preserving town-centre priority from the index.
// Data for the region is never inferred from proximity to a repeater.
export function spread(areas:Neighbourhood[],project:(p:LL)=>{x:number;y:number},separation:number,avoid:LL[]){
  const markers=avoid.map(project)
  const chosen:{x:number;y:number}[]=[]
  const near=(p:{x:number;y:number},q:{x:number;y:number},radius:number)=>
    (p.x-q.x)**2+(p.y-q.y)**2<radius*radius
  return areas.filter(area=>{
    const p=project(area.point)
    if(chosen.some(q=>near(p,q,separation))||markers.some(q=>near(p,q,21)))return false
    chosen.push(p)
    return true
  })
}
