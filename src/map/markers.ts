import {Marker,type Map as LibreMap} from 'maplibre-gl'
import {scaleAt,inRegion,type LL,type Site} from '../model/geo'
import {limitMove,MAX_SHIFT,reported,shift} from '../model/antenna'

interface Handle {marker:Marker;moving:boolean;button:HTMLButtonElement;site:Site}
interface Pins {
  items:Site[];selected?:string;preview?:Site|null;locked?:boolean;placing:boolean
  move:(id:string,p:LL)=>void;select:(site:Site)=>void
}
const coord=(site:Site):LL=>[site.lon,site.lat]
export class PlanMarkers {
  private map:LibreMap
  private pins=new Map<string,Handle>()
  private anchor?:Marker
  private options?:Pins
  constructor(map:LibreMap){
    this.map=map
    map.on('zoom',this.scale)
  }
  private scale=()=>{
    if(!this.anchor)return
    const meters=scaleAt(this.anchor.getLngLat().lat,this.map.getZoom())
    const px=2*MAX_SHIFT/meters
    const element=this.anchor.getElement()
    element.style.width=element.style.height=px+'px'
    element.style.visibility=px<20?'hidden':'visible'
  }
  private create(site:Site){
    const button=document.createElement('button')
    button.type='button'
    button.className='plan-pin '+(site.local?'trial-pin':'preview-pin')
    button.title=site.name+' · Drag to reposition'
    button.setAttribute('aria-label','Move '+site.name)
    const marker=new Marker({element:button}).setLngLat(coord(site)).addTo(this.map)
    const item:Handle={marker,moving:false,button,site}
    let next=0,ignore=0
    let grip:{id:number;x:number;y:number;origin:LL}|null=null
    // Keep the grab on the button, even once a finger leaves its box.
    // The map still owns taps and pan gestures everywhere else.
    const intercept=(e:Event)=>e.stopPropagation()
    for(const name of ['mousedown','touchstart','dblclick','contextmenu']){
      button.addEventListener(name,intercept)
    }
    button.addEventListener('contextmenu',e=>e.preventDefault())
    button.addEventListener('pointerdown',e=>{
      if(button.disabled||grip||!e.isPrimary||e.button!==0)return
      e.stopPropagation()
      this.map.stop()
      const p=this.map.project(coord(item.site))
      grip={id:e.pointerId,x:e.clientX,y:e.clientY,origin:[p.x,p.y]}
      button.setPointerCapture(e.pointerId)
    })
    const drag=(e:PointerEvent,final:boolean)=>{
      if(!grip||grip.id!==e.pointerId||button.disabled)return
      const dx=e.clientX-grip.x,dy=e.clientY-grip.y
      if(!item.moving&&Math.hypot(dx,dy)<3)return
      e.preventDefault();e.stopPropagation()
      item.moving=true;button.classList.add('moving')
      const p=this.map.unproject([grip.origin[0]+dx,grip.origin[1]+dy]).toArray()
      const point=item.site.local?p:limitMove(reported(item.site),p)
      if(!inRegion(...point)){marker.setLngLat(coord(item.site));return}
      marker.setLngLat(point)
      const now=performance.now()
      if(now>=next||final){
        next=now+100
        this.options?.move(item.site.id,point)
      }
    }
    button.addEventListener('pointermove',e=>drag(e,false))
    const release=(e:PointerEvent)=>{
      if(grip?.id!==e.pointerId)return
      if(e.type==='pointerup')drag(e,true)
      else if(item.moving)marker.setLngLat(coord(item.site))
      if(item.moving)ignore=performance.now()+360
      item.moving=false;button.classList.remove('moving')
      grip=null
      if(button.hasPointerCapture(e.pointerId))button.releasePointerCapture(e.pointerId)
    }
    for(const name of ['pointerup','pointercancel','lostpointercapture'] as const)
      button.addEventListener(name,release)
    button.addEventListener('click',e=>{
      e.stopPropagation()
      if(item.site.local&&performance.now()>ignore&&!this.options?.preview)this.options?.select(item.site)
    })
    button.addEventListener('keydown',e=>{
      const step=e.shiftKey?10:2
      const dx=e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0
      const dy=e.key==='ArrowUp'?step:e.key==='ArrowDown'?-step:0
      if(!dx&&!dy||this.options?.locked)return
      e.preventDefault();e.stopPropagation()
      const p=shift(coord(item.site),dx,dy)
      if(inRegion(...p))this.options?.move(item.site.id,item.site.local?p:limitMove(reported(item.site),p))
    })
    this.pins.set(site.id,item)
    return item
  }
  update(o:Pins){
    this.options=o
    const active=o.preview?[...o.items,o.preview]:o.items
    const ids=new Set(active.map(s=>s.id))
    for(const [id,item] of this.pins)if(!ids.has(id)){item.marker.remove();this.pins.delete(id)}
    if(o.preview){
      if(!this.anchor){
        const el=document.createElement('div')
        el.className='shift-limit';el.setAttribute('aria-hidden','true')
        this.anchor=new Marker({element:el}).setLngLat(reported(o.preview)).addTo(this.map)
      }else this.anchor.setLngLat(reported(o.preview))
      this.scale()
    }else if(this.anchor){this.anchor.remove();this.anchor=undefined}
    for(const s of active){
      const item=this.pins.get(s.id)??this.create(s)
      const enabled=!o.locked&&!o.placing&&(!o.preview||!s.local)
      item.button.disabled=!enabled
      item.button.classList.toggle('selected',o.selected===s.id)
      if(!item.moving&&(item.site.lon!==s.lon||item.site.lat!==s.lat))item.marker.setLngLat(coord(s))
      item.site=s
    }
  }
  destroy(){
    this.map.off('zoom',this.scale)
    for(const item of this.pins.values())item.marker.remove()
    this.anchor?.remove();this.pins.clear()
  }
}
