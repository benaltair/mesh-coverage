import type {Map as LibreMap} from 'maplibre-gl'
import type {Site} from '../model/geo'
import {Departures,newWave,type Wave} from '../live/flight.ts'
import type {Branch,Route} from '../live/paths'
import {arrivalOffset,type Cue} from '../live/effects.ts'

interface Pulse {id:number;arrival:number;start:number;life:number;speed:number;history?:boolean;sounded?:boolean}
type Dot=Pulse&{site:Site}
type Trace=Pulse&Branch&{duration:number}
interface XY {x:number;y:number}
const clamp=(n:number)=>Math.min(1,Math.max(0,n))
const life=60_000
const trailMs=1780

// An independent transparent canvas handles moving light. No basemap tiles,
// RF samples or React component trees change on an animation frame.
export class Motion {
  private map:LibreMap
  private canvas=document.createElement('canvas')
  private pen=this.canvas.getContext('2d')!
  private points=new Map<string,Dot>()
  private lines=new Map<string,Trace>()
  private positions=new Map<string,XY>()
  private seen=new Map<number,Wave>()
  private clock=new Departures()
  private scheduled:Dot[]=[]
  private dirty=false
  private frame=0
  private timer=0
  private then=0
  private pausedAt=0
  private w=0
  private h=0
  private speed=1
  private quiet=matchMedia('(prefers-reduced-motion: reduce)')
  private sound:(cue:Cue,pan:number,station:string)=>void

  constructor(map:LibreMap,sound:(cue:Cue,pan:number,station:string)=>void){
    this.map=map;this.sound=sound
    this.canvas.className='signal-light'
    this.canvas.setAttribute('aria-hidden','true')
    map.getContainer().append(this.canvas)
    this.resize()
    map.on('resize',this.resize)
    map.on('move',this.moved)
    map.on('render',this.camera)
    document.addEventListener('visibilitychange',this.invalidate)
  }
  configure(speed:number,paused:boolean){
    this.speed=speed
    if(paused&&!this.pausedAt)this.pausedAt=performance.now()
    if(!paused&&this.pausedAt){this.pausedAt=0;this.clear()}
    this.queue()
  }
  private resize=()=>{
    this.w=this.map.getContainer().clientWidth
    this.h=this.map.getContainer().clientHeight
    const ratio=Math.min(window.devicePixelRatio||1,2,Math.sqrt(4200000/Math.max(1,this.w*this.h)))
    this.canvas.width=Math.round(this.w*ratio);this.canvas.height=Math.round(this.h*ratio)
    this.pen.setTransform(ratio,0,0,ratio,0,0)
    this.invalidate()
  }
  // A move event can occur inside MapLibre's own animation frame. A second
  // rAF scheduled there would display the previous positions for one frame.
  // Reproject synchronously in the renderer's post-draw notification.
  private moved=()=>{this.dirty=true}
  private camera=()=>{
    if(!this.dirty)return
    this.dirty=false
    this.positions.clear()
    if(!this.points.size&&!this.lines.size&&!this.scheduled.length)return
    cancelAnimationFrame(this.frame);this.frame=0
    this.draw(performance.now(),true)
  }
  private invalidate=()=>{
    this.positions.clear()
    if(this.points.size||this.lines.size||this.scheduled.length)this.queue()
  }
  private xy(site:Site){
    let value=this.positions.get(site.id)
    if(!value){
      value=this.map.project([site.lon,site.lat])
      this.positions.set(site.id,value)
    }
    return value
  }
  private visible(pt:XY,r=6){
    return pt.x>=-r&&pt.y>=-r&&pt.x<=this.w+r&&pt.y<=this.h+r
  }
  arrive(sites:Site[]){
    if(document.hidden||!sites.length)return
    const start=performance.now()
    let i=0
    for(const site of sites){
      this.positions.delete(site.id)
      if(!this.visible(this.xy(site)))continue
      const arrival=start+arrivalOffset(i++,this.speed)
      this.points.set(site.id,{id:-1,site,arrival,start,life:950,speed:1,history:true})
    }
    if(i)this.queue()
  }
  show(route:Route,recent:boolean,age:number){
    if(!route.visits.length)return
    const time=performance.now(),id=route.id
    const record=this.seen.get(id)??newWave(time)
    this.seen.set(id,record)
    const speed=this.speed,base=time-age,backfill=recent||age>8000
    const {departures,flights,dots}=this.clock.plan(route,record,time,speed,backfill,
      site=>this.visible(this.xy(site),0))
    for(const dot of [...dots,...departures]){
      this.scheduled.push({id,site:dot.site,arrival:dot.at,start:base,life,speed,sounded:!dot.audible})
    }
    for(const {edge,key,at,duration} of flights){
      this.lines.set(key,{...edge,id,start:at,arrival:at,life:trailMs,speed,duration})
    }
    if(this.scheduled.length>800)this.scheduled.splice(0,this.scheduled.length-800)
    this.scheduled.sort((a,b)=>a.arrival-b.arrival)
    while(this.lines.size>600)this.lines.delete(this.lines.keys().next().value!)
    while(this.seen.size>192)this.seen.delete(this.seen.keys().next().value!)
    this.queue()
  }
  private launch(now:number){
    while(this.scheduled.length&&this.scheduled[0].arrival<=now){
      const dot=this.scheduled.shift()!
      if(now>=dot.start+dot.life)continue
      const old=this.points.get(dot.site.id)
      if(old&&old.start>dot.start&&dot.arrival<old.arrival)continue
      if(old&&old.start>dot.start)dot.start=old.start
      this.points.set(dot.site.id,dot)
      if(!dot.sounded)this.emit(dot,now)
    }
  }
  private emit(dot:Dot,now:number){
    dot.sounded=true
    if(this.pausedAt||now-dot.arrival>=160)return
    const p=this.xy(dot.site)
    if(this.visible(p,0))this.sound(dot.history?'arrival':'relay',2*p.x/Math.max(1,this.w)-1,dot.site.id)
  }
  private queue=()=>{
    clearTimeout(this.timer)
    if(this.frame||document.hidden)return
    this.frame=requestAnimationFrame(this.draw)
  }
  private light(x:number,y:number,r:number,color:string,alpha:number){
    if(alpha<=0)return
    const pen=this.pen
    pen.globalAlpha=clamp(alpha)
    pen.fillStyle=color
    pen.beginPath();pen.arc(x,y,r,0,2*Math.PI);pen.fill()
  }
  private glow(x:number,y:number,r:number,a:number,gold:boolean){
    const pen=this.pen
    const g=pen.createRadialGradient(x,y,0,x,y,r)
    g.addColorStop(0,gold?'#ffde63':'#8cfff6')
    g.addColorStop(.38,gold?'#ffb52565':'#4de8e45c')
    g.addColorStop(1,gold?'#ffa52100':'#54d6f600')
    pen.fillStyle=g;pen.globalAlpha=clamp(a)
    pen.fillRect(x-r,y-r,r*2,r*2)
  }
  private trace(t:Trace,now:number,still:boolean){
    const age=now-t.arrival
    if(age<0)return true
    const a=this.xy(t.from),b=this.xy(t.to)
    if(Math.max(a.x,b.x)<0||Math.max(a.y,b.y)<0||Math.min(a.x,b.x)>this.w||Math.min(a.y,b.y)>this.h)return false
    const progress=still?1:clamp(age/t.duration)
    const x=a.x+(b.x-a.x)*progress,y=a.y+(b.y-a.y)*progress
    const active=clamp((trailMs-age)/(trailMs-425))**1.7
    const pen=this.pen
    pen.beginPath();pen.moveTo(a.x,a.y);pen.lineTo(x,y)
    pen.lineWidth=1.1+active*.45
    pen.strokeStyle=active>.39?'#ffe9ad':'#98e3dd'
    pen.globalAlpha=active*(still?.47:.78)
    pen.stroke()
    if(active>.08&&!still){
      pen.lineWidth=4.2;pen.globalAlpha=active*.09;pen.stroke()
      if(progress<1){
        this.glow(x,y,8,.68,true)
        this.light(x,y,1.6,'#fffde7',.95)
      }
    }
    return true
  }
  private dot(d:Dot,now:number,still:boolean){
    const p=this.xy(d.site),{x,y}=p
    const elapsed=now-d.arrival
    if(elapsed<0)return true
    if(!d.sounded)this.emit(d,now)
    if(!this.visible(p,20))return false
    const amount=clamp(1-(now-d.start)/d.life)
    const radius=this.w<580?2.4:3.15
    const age=elapsed*d.speed
    const active=still?0:clamp(1-age/(d.history?805:2160))
    const gold=d.history||active>.35
    // A small pool of warm light with a fixed footprint. No expanding ring.
    if(active>0){
      const rise=clamp(age/58)
      const power=active*rise
      this.glow(x,y,d.history?13:15,(d.history?.55:.69)*power,gold)
    }
    const power=d.history?amount:clamp(.84*amount+.42*active)
    this.light(x,y,radius+.95,'#0b2b32',power)
    this.light(x,y,radius,gold?'#ffdf89':'#82ebe2',power)
    this.light(x,y,radius*.48,'#fffdeb',active*.9)
    return active>0||!!d.history
  }
  private draw=(wall:number,projecting=false)=>{
    this.frame=0
    if(document.hidden||this.dirty)return
    if(!projecting&&wall-this.then<29&&!this.pausedAt){this.queue();return}
    this.then=wall
    const now=this.pausedAt||wall,still=this.quiet.matches
    this.pen.clearRect(0,0,this.w,this.h)
    this.pen.lineCap='round'
    this.launch(now)
    let moving=!!this.scheduled.length
    for(const [k,line] of this.lines){
      if(line.arrival+line.life<=now){this.lines.delete(k);continue}
      if(this.trace(line,now,still))moving=true
    }
    for(const [k,point] of this.points){
      if(point.start+point.life<=now){this.points.delete(k);continue}
      if(this.dot(point,now,still))moving=true
    }
    for(const [id,seen] of this.seen)if(now-seen.start>90_000)this.seen.delete(id)
    if(import.meta.env?.DEV)this.canvas.dataset.activity=this.points.size+'/'+this.lines.size
    if(this.pausedAt)return
    if(moving&&!still)this.queue()
    else if(this.points.size||this.lines.size||this.scheduled.length){
      clearTimeout(this.timer)
      this.timer=window.setTimeout(this.queue,this.scheduled.length?35:moving?85:1000)
    }
  }
  clear(){
    this.dirty=false;this.lines.clear();this.points.clear();this.positions.clear();this.seen.clear();this.clock.clear();this.scheduled=[]
    this.pen.clearRect(0,0,this.w,this.h)
    clearTimeout(this.timer);cancelAnimationFrame(this.frame);this.frame=0
  }
  destroy(){
    this.clear()
    this.map.off('resize',this.resize);this.map.off('move',this.moved);this.map.off('render',this.camera)
    document.removeEventListener('visibilitychange',this.invalidate);this.canvas.remove()
  }
}
