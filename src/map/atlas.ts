import { Map, LngLat, type CanvasSource, type GeoJSONSource, type MapMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { style } from './style'
import { spread,type Neighbourhood } from '../model/gaps'
import { MAX_SHIFT } from '../model/antenna'
import { corners } from '../model/field'
import { regionalCenter,regionalZoom,overviewZoom,limitCenter,readView,viewHash,MAX_ZOOM } from './camera'
import { type LL, type Site, present, scaleAt } from '../model/geo'
import type { Inbound, Outbound, Options, Sample } from '../model/protocol'
import type { Observation } from '../model/observations'

type Frame=Extract<Outbound,{type:'frame'}>
export interface Pick {point:LL;site?:Site;area?:boolean;name?:string;surface?:'Water'|'Land'}
interface Callbacks {
  pick:(v:Pick)=>void
  scale:(metres:number,width:number)=>void
  update:(v:{busy?:boolean;failure?:string;resolution?:number;used?:number;mapError?:boolean;areaError?:boolean})=>void
  sample:(sample:Sample|null)=>void
}
interface Settings extends Options { live:boolean; visible:boolean; opacity:number; sites:Site[]; cells:Observation[] }
const duration=(ms:number)=>matchMedia('(prefers-reduced-motion: reduce)').matches?0:ms

export class Atlas {
  map:Map
  worker:Worker
  cb:Callbacks
  options?:Settings
  loaded=false
  failed=false
  queued?:Frame
  canvas=document.createElement('canvas')
  signature=''
  sitesKey=''
  private areas:Neighbourhood[]=[]
  private markers:Neighbourhood[]=[]
  private gapsKey=''
  timer=0
  placing=false
  editing=false
  geoLoaded=false
  dispose=false
  constructor(el:HTMLElement,cb:Callbacks){
    this.cb=cb
    const mobile=el.clientWidth<650
    const w=el.clientWidth,h=el.clientHeight,minZoom=overviewZoom(w,h)
    const initial=readView(location.hash)
    const zoom=Math.max(minZoom,initial?.zoom??regionalZoom(w,h))
    const map=this.map=new Map({
      container:el,style:style(mobile),center:limitCenter(initial?.center??regionalCenter(w,h,zoom),zoom,minZoom),zoom,
      minZoom,maxZoom:MAX_ZOOM,
      transformCameraUpdate:tr=>({center:new LngLat(...limitCenter(tr.center.toArray(),tr.zoom,overviewZoom(el.clientWidth,el.clientHeight)))}),
       attributionControl:false,renderWorldCopies:false,
      dragRotate:false,pitchWithRotate:false,touchPitch:false,maxPitch:0,
      canvasContextAttributes:{antialias:false,preserveDrawingBuffer:false},
      fadeDuration:140, cancelPendingTileRequestsWhileZooming:true
    })
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
    map.getCanvas().setAttribute('aria-label','Mesh coverage. Use the arrow and plus or minus keys to move or zoom.')
    map.getCanvas().setAttribute('role','application')
    window.addEventListener('resize',this.resize)
    this.worker=new Worker(new URL('../model/predict.worker.ts',import.meta.url),{type:'module'})
    this.worker.onmessage=({data}:MessageEvent<Outbound>)=>{
      if(this.dispose)return
      if(import.meta.env.DEV&&'value' in data){
        el.dataset.timings=(el.dataset.timings??'')+JSON.stringify(data.value)
        return
      }
      if(data.type==='progress')cb.update({busy:data.busy,failure:data.error??''})
      else if(data.type==='gaps'){
        if(!this.options?.gaps)return
        this.areas=data.areas
        cb.update({areaError:!!data.error})
        this.refreshGaps()
      }
      else if(data.type==='frame'){
        if(this.loaded)this.display(data)
        else this.queued=data
      } else cb.sample(data.result)
    }
    this.worker.onerror=()=>cb.update({busy:false,failure:'Signal calculation was interrupted.'})
    map.on('error',ev=>{
      const e=ev as typeof ev & {sourceId?:string}
      if(!this.failed)console.warn('Map data:',ev.error?.message)
      if(e.sourceId==='basemap'&&!this.geoLoaded){
        this.failed=true;cb.update({mapError:true})
      }
    })
    map.on('sourcedata',ev=>{
      if(ev.sourceId==='basemap'&&ev.isSourceLoaded&&!this.geoLoaded){
        this.geoLoaded=true;cb.update({mapError:false})
      }
    })
    map.on('style.load',()=>{
      // Reserve dot footprints when MapLibre lays out text labels.
      map.addImage('site-room',{width:14,height:14,data:new Uint8Array(14*14*4)})
      map.addLayer({id:'site-blockers',type:'symbol',source:'sites',
        layout:{'icon-image':'site-room','icon-allow-overlap':true,'icon-ignore-placement':false,'icon-padding':0,
          'icon-size':['interpolate',['linear'],['zoom'],7,.33,8.55,.56,10,1,13,1.2]}})
      map.addLayer({id:'gap-blockers',type:'symbol',source:'gaps',
        layout:{'icon-image':'site-room','icon-allow-overlap':true,'icon-ignore-placement':false,'icon-padding':1,
          'icon-size':['interpolate',['linear'],['zoom'],6,.95,9,1.35,12,1.85,15,2.4]}})
      this.loaded=true
      if(this.options?.live)this.tint(true)
      this.refreshSites();this.refreshPoint();this.refreshGaps()
      if(this.queued){this.display(this.queued);this.queued=undefined}
      this.updateScale()
    })
    map.on('zoom',()=>this.updateScale())
    map.on('zoomend',()=>this.refreshGaps())
    map.on('moveend',()=>{
      this.share()
      this.updateScale()
      clearTimeout(this.timer)
      this.timer=window.setTimeout(()=>this.request(),115)
    })
    map.on('click',e=>this.pick(e))
    map.on('mousemove',e=>{
      if(!this.loaded||map.isMoving())return
      map.getCanvas().style.cursor=this.nearest(e,7)||this.gapNear(e,14)?'pointer':''
    })
    map.on('move',this.queueLocation)
    window.addEventListener('hashchange',this.restore)
    this.updateScale()
    this.share()
  }
  hashTimer=0
  share=()=>{
    clearTimeout(this.hashTimer);this.hashTimer=0
    const hash=viewHash(this.getCenter(),this.map.getZoom())
    if(location.hash!==hash)history.replaceState(history.state,'',hash)
  }
  queueLocation=()=>{if(!this.hashTimer)this.hashTimer=window.setTimeout(this.share,200)}
  restore=()=>{
    const next=readView(location.hash)
    if(next)this.map.jumpTo(next)
    else this.share()
  }
  resize=()=>{
    if(this.dispose)return
    const el=this.map.getContainer()
    this.map.setMinZoom(overviewZoom(el.clientWidth,el.clientHeight))
    this.map.resize()
  }
  send(message:Inbound){this.worker.postMessage(message)}
  getCenter():LL{return this.map.getCenter().toArray()}
  updateScale(){
    const m=scaleAt(this.map.getCenter().lat,this.map.getZoom())
    const cap=this.map.getContainer().clientWidth<680?106:179
    const base=10**Math.floor(Math.log10(cap*m))
    const metres=base*([5,2,1].find(i=>i*base<=cap*m)??1)
    this.cb.scale(metres,metres/m)
  }
  nearest(e:MapMouseEvent,hit:number){
    const st=this.options
    if(!st||!st.visible||this.placing||this.editing)return
    let result:Site|undefined,distance=hit
    for(const s of st.sites){
      if(!present(s,st.time))continue
      const dist=this.map.project([s.lon,s.lat]).dist(e.point)
      if(dist<distance){result=s;distance=dist}
    }
    return result
  }
  private refreshGaps(){
    if(!this.loaded)return
    const st=this.options
    const locations:LL[]=st?.gaps?st.sites.filter(s=>(st.visible||s.local)&&present(s,st.time)).map(s=>[s.lon,s.lat]):[]
    const spacing=Math.max(36,Math.min(66,95-this.map.getZoom()*5))
    this.markers=st?.gaps?spread(this.areas,p=>this.map.project(p),spacing,locations):[]
    const key=this.markers.map(a=>a.point.join(',')).join('/')
    if(this.gapsKey===key)return
    this.gapsKey=key
    this.map.getSource<GeoJSONSource>('gaps')?.setData({
      type:'FeatureCollection',features:this.markers.map(({point})=>({
        type:'Feature',geometry:{type:'Point',coordinates:point},properties:{}
      }))
    })
  }
  private gapNear(e:MapMouseEvent,hit:number){
    if(!this.options?.gaps||this.editing||this.placing)return
    return this.markers.find(a=>this.map.project(a.point).dist(e.point)<hit)
  }
  surface(point:LL):Pick['surface']{
    if(!this.loaded||!this.geoLoaded||!this.map.getBounds().contains(point))return
    return this.map.queryRenderedFeatures(this.map.project(point),{layers:['water']}).length?'Water':'Land'
  }
  pick(e:MapMouseEvent){
    const site=this.nearest(e,matchMedia('(pointer:coarse)').matches?17:10)
    const area=site?undefined:this.gapNear(e,matchMedia('(pointer:coarse)').matches?21:16)
    const point:LL=site?[site.lon,site.lat]:area?.point??e.lngLat.toArray()
    this.cb.pick({point,site,area:!!area,name:area?area.name+' area':undefined,surface:this.surface(point)})
    const {clientWidth:w,clientHeight:h}=this.map.getContainer()
    if(!this.placing&&!this.editing&&((w<680&&e.point.y>h*.55)||(w>=680&&e.point.x<360&&e.point.y<410)))
      this.go(point,this.map.getZoom())
  }
  set(options:Settings){
    const before=this.options
    this.options=options
    if(before?.live!==options.live)this.tint(options.live)
    if(before?.gaps!==options.gaps){
      this.areas=[]
      this.refreshGaps()
    }
    if(before?.sites!==options.sites||options.gaps&&!before?.gaps)this.request()
    if(before?.cells!==options.cells)this.send({type:'measurements',cells:options.cells})
    const {time,adjusted,only,point,range,gaps}=options
    if(before?.gaps!==gaps||before?.time!==time||before?.only!==only||before?.adjusted!==adjusted||before?.point!==point||before?.range!==range)
      this.send({type:'render',options:{time,only,adjusted,point,range,gaps}})
    if(before?.point!==point)this.refreshPoint()
    if(before?.live!==options.live||before?.time!==time||before?.only!==only||before?.visible!==options.visible||before?.sites!==options.sites)this.refreshSites()
    if(gaps&&before?.visible!==options.visible)this.refreshGaps()
    if(before?.opacity!==options.opacity&&this.map.getLayer('coverage'))
      this.map.setPaintProperty('coverage','raster-opacity',options.opacity)
  }
  tint(live:boolean){
    if(!this.loaded)return
    for(const [id,opacity] of Object.entries({highways:.96,primary:.93,regional:.87,streets:.61,trails:.45})){
      this.map.setPaintProperty(id,'line-opacity',opacity*(live?.32:1))
      this.map.setPaintProperty(id+'-outline','line-opacity',opacity*(live?.19:.45))
    }
    this.map.setPaintProperty('coast','line-opacity',live?.88:.96)
  }
  refreshPoint(){
    if(!this.loaded)return
    const p=this.options?.point
    this.map.getSource<GeoJSONSource>('pin')?.setData({type:'FeatureCollection',features:p?
      [{type:'Feature',geometry:{type:'Point',coordinates:p},properties:{}}]:[]})
  }
  refreshSites(){
    const st=this.options
    if(!this.loaded||!st)return
    const active=st.visible?st.sites.filter(s=>!s.local&&present(s,st.time)):[]
    const key=active.map(s=>s.id+s.lon+','+s.lat).join('/')+'|'+st.only+'|'+st.live
    if(key===this.sitesKey)return
    this.sitesKey=key
    this.map.getSource<GeoJSONSource>('sites')?.setData({
      type:'FeatureCollection',features:active.map(s=>({
        type:'Feature',geometry:{type:'Point',coordinates:[s.lon,s.lat]},properties:{id:s.id}
      }))
    })
    const all=!st.only
    const alpha=st.live?.39:all?1:['case',['==',['get','id'],st.only],1,.24]
    this.map.setPaintProperty('repeaters','circle-opacity',alpha)
    this.map.setPaintProperty('repeaters','circle-stroke-opacity',alpha)
    this.map.setPaintProperty('repeater-glow','circle-opacity',st.live?.2:all?.63:.24)
  }
  display(frame:Frame){
    const {map,canvas}=this,{r,rgba,step,used}=frame
    const coords=corners(r)
    if(canvas.width!==r.w)canvas.width=r.w
    if(canvas.height!==r.h)canvas.height=r.h
    canvas.getContext('2d')!.putImageData(new ImageData(rgba,r.w,r.h),0,0)
    const key=[r.x,r.y,r.z,r.w,r.h].join(':')
    const source=map.getSource<CanvasSource>('coverage')
    if(source){
      if(key!==this.signature)source.setCoordinates(coords)
      source.play()
      map.once('render',()=>{if(!this.dispose)source.pause()})
    }else{
      map.addSource('coverage',{type:'canvas',canvas,coordinates:coords,animate:false})
      map.addLayer({id:'coverage',source:'coverage',type:'raster',
        paint:{'raster-opacity':this.options?.opacity??.9,'raster-fade-duration':0,'raster-resampling':'linear'}},'hillshade')
    }
    this.signature=key
    this.cb.update({resolution:Math.round(step),used})
  }
  request(){
    if(!this.options?.sites.length||this.dispose)return
    const b=this.map.getBounds()
    this.send({type:'view',gaps:this.options.gaps,sites:this.options.sites,bounds:[b.getWest(),b.getSouth(),b.getEast(),b.getNorth()],
      zoom:this.map.getZoom(),mobile:this.map.getContainer().clientWidth<680})
  }
  zoom(by:number){this.map.zoomTo(this.map.getZoom()+by,{duration:duration(280)})}
  focusPin(point:LL,precise=false){
    const {clientWidth:w,clientHeight:h}=this.map.getContainer()
    const sheet=document.querySelector('.panel.point')?.getBoundingClientRect()
    const top=document.querySelector('main header')?.getBoundingClientRect()
    // Use the actual sheet bounds, including safe areas, zoom and text size.
    const bottomSheet=!!sheet&&sheet.width>w*.72
    const left=!bottomSheet&&sheet?sheet.right+12:0
    const right=w-(bottomSheet?0:58)
    const spare=precise&&!document.querySelector('.editor .nudge')?51:0
    const low=bottomSheet?sheet!.top-12-spare:h-(h<=520?8:102)
    const high=bottomSheet?(top?.bottom??0)+9:8
    const diameter=Math.min(238,w-125,Math.max(58,low-high-32))
    const zoom=precise?Math.min(MAX_ZOOM,Math.log2(diameter*scaleAt(point[1],0)/(2*MAX_SHIFT))):this.map.getZoom()
    const x=bottomSheet?0:Math.max(0,(left+right-w)/2)
    const y=(low+high-h)/2
    this.map.easeTo({center:point,zoom,offset:[x,y],duration:duration(300)})
  }
  go(point:LL,zoom=12.5){
    const mobile=this.map.getContainer().clientWidth<680
    this.map.easeTo({center:point,zoom,offset:mobile?[0,-this.map.getContainer().clientHeight*.12]:[0,0],
      duration:duration(590)})
  }
  destroy(){
    this.dispose=true
    window.removeEventListener('hashchange',this.restore);clearTimeout(this.hashTimer)
    window.removeEventListener('resize',this.resize)
    clearTimeout(this.timer);this.worker.terminate();this.map.remove()
  }
}
