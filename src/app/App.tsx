import { useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState } from 'react'
import { X, RotateCw, RadioTower } from 'lucide-react'
import { Atlas,type Pick } from '../map/atlas'
import {PlanMarkers} from '../map/markers'
import {toSite} from '../model/planning'
import {MAX_SHIFT,samePin,reported} from '../model/antenna'
import {usePlans} from './usePlans'
import {TestList,type Editing} from './HeightEditor'
import { Motion } from '../map/motion'
import { useActivity } from '../live/useActivity'
import {fullscreenElement} from './fullscreen'
import { usePresentation } from './usePresentation'
import { useSound } from './useSound'
import type { Playback } from './Player'
import { FOCUS,dayOf,distance,endOf,inRegion,infrastructure,outputDate,present,type Site } from '../model/geo'
import type { Sample } from '../model/protocol'
import { parseFile,type Observation } from '../model/observations'
import { useDirectory } from './useDirectory'
import {preferences,remember,liveAt,initialLive} from './preferences'
import { Plaque,MapButtons,Legend,Shell,Credits,type Panel } from './Controls'
import { Timeline } from './Timeline'
import { Layers,About,PointPanel,SearchPanel } from './Panels'
import './app.css'
import './player.css'

const THANKS='Thank you for contributing!'
const EMPTY:Site[]=[]
const NONE:Observation[]=[]
const init={busy:true,failure:'',resolution:0,used:0,mapError:false,areaError:false}
export function App(){
  const mapEl=useRef<HTMLDivElement>(null)
  const atlas=useRef<Atlas|null>(null)
  const pins=useRef<PlanMarkers|null>(null)
  const intercept=useRef<(p:Pick)=>boolean>(()=>false)
  const motion=useRef<Motion|null>(null)
  const [saved]=useState(()=>preferences())
  const [liveOn,setLiveOn]=useState(()=>initialLive(location.search,saved.live))
  const [showGaps,setShowGaps]=useState(saved.gaps)
  const [liveOpacity,setLiveOpacity]=useState(saved.liveOpacity)
  const [speed,setSpeed]=useState(saved.speed)
  const [panel,setPanel]=useState<Panel>(null)
  const presentation=usePresentation(!!panel)
  const {ignorePick}=presentation
  const [historySound,setHistorySound]=useState(saved.history)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [locating,setLocating]=useState(false)
  const [scale,setScale]=useState({metres:5000,width:95})
  const [status,setStatus]=useState(init)
  const [playing,setPlaying]=useState(false)
  const [expanded,setExpanded]=useState(false)
  // Only deliberate transport actions open the second row. The map can
  // reclaim that space without changing whether Live or history is running.
  useLayoutEffect(()=>setExpanded(playing),[playing])
  useLayoutEffect(()=>setExpanded(presentation.full),[presentation.full])
  const compact=({target}:{target:EventTarget|null})=>{
    if(expanded&&target instanceof Element&&target.closest('#map,.tools,.mode,.plaque,.legend'))setExpanded(false)
  }
  const [manual,setManual]=useState<number|null>(null)
  const [pick,setPick]=useState<Pick|null>(null)
  const [sample,setSample]=useState<Sample|null>(null)
  const [opacity,setOpacity]=useState(saved.opacity)
  const [range,setRange]=useState(saved.range)
  const [visible,setVisible]=useState(saved.visible)
  const [isolated,setIsolated]=useState<string|null>(null)
  const [measurements,setMeasurements]=useState<Observation[]>(NONE)
  const [imported,setImported]=useState(false)
  const [blend,setBlend]=useState(false)
  const [issue,setIssue]=useState('')
  const [fileBusy,setFileBusy]=useState(false)
  const {data,pending,failure,refresh,apply}=useDirectory()
  const directory=useMemo(()=>data?.sites.filter(infrastructure)??EMPTY,[data])
  const end=dayOf(data?.time??Date.now()),start=directory.length?Math.max(end-365,dayOf(directory[0].from??directory[0].first)):end
  const day=manual===null?end:Math.max(start,Math.min(manual,end))
  const instant=Math.min(endOf(day),data?.time??Date.now())
  const live=liveAt(liveOn,day,end,playing)
  const background=live?liveOpacity:opacity
  const sound=useSound(saved.audible,historySound,live)
  const playback:Playback={
    speed,cycle:()=>setSpeed(v=>v===1?2:v===2?.5:1),audible:sound.audible,toggleSound:sound.toggle,
    full:presentation.full,toggleFull:presentation.toggle,expanded,expand:()=>setExpanded(true)
  }
  useEffect(()=>{
    const save=()=>remember({history:historySound,speed,audible:sound.audible,opacity,visible,range,live:liveOn,gaps:showGaps,liveOpacity})
    const timer=setTimeout(save,120)
    window.addEventListener('pagehide',save)
    return ()=>{clearTimeout(timer);window.removeEventListener('pagehide',save)}
  },[historySound,speed,sound.audible,opacity,visible,range,liveOn,showGaps,liveOpacity])
  const canPlan=day===end&&!playing&&!!data
  const plans=usePlans(canPlan)
  const {stop,preview,trials,draft,placing}=plans
  const sites=useMemo(()=>{
    const list=preview?directory.map(s=>s.id===preview.id&&!s.until?preview:s):directory
    return trials.length?list.concat(trials):list
  },[directory,preview,trials])
  const current=useMemo(()=>sites.filter(s=>present(s,instant)),[sites,instant])
  const picked=useMemo(()=>{
    if(!pick?.site)return pick
    const site=current.find(s=>s.id===pick.site?.id)
    return site?{...pick,site,point:[site.lon,site.lat] as [number,number]}:null
  },[current,pick])
  const station=current.find(s=>s.id===isolated)
  const only=station?.id??null
  const summary=useActivity(live,data?.sites??EMPTY,motion)
  const gaps=showGaps&&!only&&!placing&&!draft
  const adjusted=blend&&day===end&&!only&&measurements.length>0

  const open=useCallback((next:Panel)=>{
    stop();setPanel(value=>value===next?null:next)
    if(next!=='point'){setPick(null);setSample(null)}
    if(next==='search'||next==='plans')setPlaying(false)
  },[stop])
  const close=useCallback(()=>{stop();setPanel(null);setPick(null);setSample(null)},[stop])
  const select=useCallback((value:Pick)=>{
    if(performance.now()<ignorePick.current)return
    stop();setPanel('point');setPick(value);setSample(null);setPlaying(false);setNotice('')
  },[ignorePick,stop])
  const toggleLive=useCallback(()=>{
    const url=new URL(location.href)
    if(liveOn)url.searchParams.delete('live')
    else url.searchParams.set('live','1')
    history.replaceState(history.state,'',url)
    setLiveOn(!liveOn)
  },[liveOn])
  const changeDay=useCallback((n:number)=>{setManual(n>=end?null:n)},[end])
  useEffect(()=>{
    try{
      const a=new Atlas(mapEl.current!,{
        pick:p=>{if(!intercept.current(p))select(p)},scale:(metres,width)=>setScale({metres,width}),
        update:changes=>setStatus(prev=>({...prev,...changes})),sample:setSample
      })
      atlas.current=a
      pins.current=new PlanMarkers(a.map)
      motion.current=new Motion(a.map,sound.cue)
      return ()=>{pins.current?.destroy();pins.current=null;motion.current?.destroy();motion.current=null;a.destroy();atlas.current=null}
    }catch(e){console.error(e);setError('This map needs WebGL 2. Enable hardware acceleration or try another browser.')}
  },[select,sound.cue])
  const actions:Editing={
    plans,only,canEdit:canPlan,editKey:canPlan&&!data?.outdated&&!data?.heightIssue&&!failure?data?.editKey:undefined,
    begin(site){
      if(!canPlan)return
      if(only!==site.id)setIsolated(null)
      plans.begin(site)
    },
    end:close,
    focus:s=>atlas.current?.focusPin(s.local?[s.lon,s.lat]:reported(s),!s.local),
    toggle(v){setIsolated(v);close()},
    selectTrial(t){
      setManual(null);setPlaying(false);setIsolated(null)
      plans.modify(t.id,{on:true})
      select({point:t.point,site:toSite(t)})
    },
    add(point){
      if(point&&!inRegion(...point)){setNotice('Choose a location within the coverage region.');return}
      setManual(null);setPlaying(false);setIsolated(null);close()
      if(!point){plans.setPlacing(true);return}
      const site=plans.add(point)
      select({point,site})
    },
    apply(row){
      apply(row);plans.note(row);stop()
      setNotice(row.unchanged?'Already up to date.':row.undo?THANKS:'Previous settings restored.')
    }
  }
  useEffect(()=>{
    intercept.current=p=>{
      if(performance.now()<ignorePick.current)return true
      if(placing){actions.add(p.point);return true}
      if(draft&&!draft.review){
        if(distance(reported(draft.site),p.point)<=MAX_SHIFT){setNotice('');plans.move(draft.site.id,p.point)}
        else setNotice('Choose a point inside the 150 m circle.')
      }
      return !!draft
    }
    if(atlas.current){atlas.current.placing=placing;atlas.current.editing=!!draft}
    pins.current?.update({items:trials,selected:picked?.site?.id,preview,locked:draft?.review,placing,
      move:plans.move,select:s=>select({point:[s.lon,s.lat],site:s})})
  })
  const editingSite=preview??(picked?.site?.local?picked.site:undefined)
  const reviewing=!!draft?.review
  const target=useRef(editingSite)
  useLayoutEffect(()=>{target.current=editingSite},[editingSite])
  useLayoutEffect(()=>{
    const button=target.current
    const sheet=document.querySelector<HTMLElement>('.panel.point')
    if(!button||!sheet||!atlas.current)return
    sheet.scrollTop=0
    let last=''
    const refit=()=>{
      const s=target.current,a=atlas.current
      if(!s||!a)return
      const root=a.map.getContainer()
      // Height text, validation, undo and elevation updates must never move the map.
      const size=[root.clientWidth,root.clientHeight].join(':')
      if(size===last)return
      last=size
      const precise=!s.local&&!reviewing
      a.focusPin(precise?reported(s):[s.lon,s.lat],precise)
    }
    refit()
    const observer=new ResizeObserver(refit)
    observer.observe(atlas.current.map.getContainer())
    return ()=>observer.disconnect()
  },[editingSite?.id,reviewing])
  useEffect(()=>{
    if(!canPlan){if(placing||draft)stop();return}
    if(!draft)return
    const original=draft.site
    const latest=directory.find(s=>s.id===original.id&&!s.until)
    if(!latest||!samePin(reported(latest),reported(original))||latest.heightVersion!==original.heightVersion){
      stop();setNotice('This repeater changed. Check the updated site before editing.')
    }
  },[canPlan,placing,draft,directory,stop])
  useEffect(()=>{
    motion.current?.clear()
    sound.stop()
  },[live,playing,sound.stop])
  useEffect(()=>{motion.current?.configure(speed,false)},[speed])
  const previousDay=useRef({day,ids:new Set<string>()})
  useEffect(()=>{
    const before=previousDay.current
    if(!live&&playing&&day>before.day){
      const newSites=current.filter(s=>!before.ids.has(s.id)&&dayOf(s.first)>before.day)
      motion.current?.arrive(newSites)
    }
    if(!live&&day<before.day)motion.current?.clear()
    previousDay.current={day,ids:new Set(current.map(s=>s.id))}
  },[day,current,playing,live])
  useEffect(()=>{
    atlas.current?.set({range,sites,time:instant,point:picked?.point??null,only,visible,
      opacity:background,adjusted,cells:measurements,live,gaps})
  },[sites,instant,picked,only,visible,background,adjusted,measurements,range,live,gaps])
  useEffect(()=>{
    if(pick?.site&&!current.some(s=>s.id===pick.site?.id))close()
    if(isolated&&!station)setIsolated(null)
  },[current,pick,close,isolated,station])
  useEffect(()=>{
    const escape=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){
        if(placing)stop()
        else if(panel){
          const el=panel==='search'?'.tools button':'.plaque'
          close();document.querySelector<HTMLButtonElement>(el)?.focus({preventScroll:true})
        }else if(presentation.full&&!fullscreenElement())presentation.toggle()
        else if(isolated)setIsolated(null)
        else setPlaying(false)
        setNotice('')
      }
      if(e.altKey||e.metaKey||e.ctrlKey||e.target instanceof HTMLInputElement||e.repeat)return
      if(e.key==='/'){e.preventDefault();open('search')}
      if(panel)return
      if(e.key.toLowerCase()==='f')presentation.toggle()
      if(e.key.toLowerCase()==='m')void sound.toggle()
      if(e.key.toLowerCase()==='k'||(e.code==='Space'&&!(e.target instanceof HTMLButtonElement))){
        e.preventDefault()
        if(start<end){
          if(!playing&&day===end)changeDay(start)
          setPlaying(!playing)
        }
      }
    }
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[placing,stop,panel,close,open,isolated,presentation.full,presentation.toggle,sound.toggle,live,playing,day,changeDay,start,end])
  useEffect(()=>{
    if(!notice)return
    const t=setTimeout(()=>setNotice(''),notice===THANKS?3800:6500)
    return ()=>clearTimeout(t)
  },[notice])

  function locate(){
    if(!navigator.geolocation){setNotice('Location isn’t available here. Try a place search.');return}
    setLocating(true)
    navigator.geolocation.getCurrentPosition(({coords})=>{
      setLocating(false)
      const x=coords.longitude,y=coords.latitude
      if(!inRegion(x,y)){setNotice('Your location is outside the coastal BC map.');return}
      select({point:[x,y],name:'Your location'});atlas.current?.go([x,y],13.4)
    },err=>{
      setLocating(false)
      setNotice(err.code===1?'Location permission is off. You can search instead.':'Location unavailable. Try searching for a place.')
    },{timeout:11000,maximumAge:30000})
  }
  async function importFile(file:File){
    setFileBusy(true);setIssue('')
    try{
      if(file.size>20*1024*1024)throw Error('Choose a file smaller than 20 MB.')
      const rows=parseFile(await file.text())
      setMeasurements(rows);setImported(true);setBlend(true);setIsolated(null);setPlaying(false);setManual(null)
    }catch(e){setIssue(e instanceof Error?e.message:'Unable to read this file.')}
    finally{setFileBusy(false)}
  }
  async function changeBlend(on:boolean){
    setIssue('')
    if(!on){setBlend(false);return}
    if(!measurements.length&&data?.measurements){
      setFileBusy(true)
      try{
        const res=await fetch('/coverage/api/measurements',{signal:AbortSignal.timeout(17000)})
        if(!res.ok)throw Error()
        const {cells}=await res.json()
        if(!cells.length)throw Error()
        setMeasurements(cells)
      }catch{setIssue('Regional measurements are currently unavailable.');return}
      finally{setFileBusy(false)}
    }
    setBlend(true);setIsolated(null)
  }

  const title=station?'Single repeater':preview||trials.length?'Coverage preview':adjusted?'Adjusted mesh coverage':'Predicted mesh coverage'
  const warning=error||status.failure||(notice!==THANKS&&notice)||sound.issue||(failure&&data?'Using saved repeater data.':failure)||
    (data?.outdated?'Ridgeline is unavailable. Showing data from '+new Date(data.time).toLocaleDateString('en-CA')+'.':'')||
    (data?.heightIssue?'Community heights are unavailable. Showing 4 m assumptions.':'')||
    (status.mapError?'Some basemap features could not load.':'')
  return <main className={'app'+(panel?' is-open':'')+(live?' live':'')+(presentation.full?' presenting':'')+(placing?' placing':'')+(editingSite?' refining':'')+(presentation.hidden?' hushed':'')} data-ready={status.resolution>0?'true':'false'}
    data-grid={status.resolution} data-busy={status.busy} data-count={current.length}
    aria-label="Mesh coverage" onPointerDownCapture={compact} onWheelCapture={compact} onKeyDownCapture={compact} onClickCapture={compact}>
    <div ref={mapEl} id="map" />
    <Plaque thanks={notice===THANKS?THANKS:''} live={live} liveOn={liveOn} toggleLive={toggleLive} title={title} expanded={panel==='layers'} open={()=>open('layers')} loading={!error&&!failure&&(status.busy||pending)}/>
    <MapButtons panel={panel} open={open} zoom={n=>atlas.current?.zoom(n)} locate={locate} locating={locating}/>
    {station&&!panel&&<button className="surface single" onClick={()=>setIsolated(null)} aria-label="Show all repeaters">
      <RadioTower size={16}/><span>{station.name}</span><X size={16}/></button>}
    {!panel&&!station&&placing&&<button className="surface single place" onClick={stop}>
      <span>Tap the map to place a repeater</span><X size={16} aria-label="Cancel"/></button>}
    {!panel&&!station&&!placing&&trials.length>0&&<button className="surface single trial-chip" onClick={()=>open('plans')}>
      <i/>{trials.length} preview{trials.length===1?'':'s'} · Manage</button>}
    {warning&&<div className="surface warning" role="status">{warning}{!notice&&!sound.issue&&!error&&
      <button className="icon" aria-label="Retry loading" onClick={()=>{if(status.mapError)location.reload();else{void refresh();atlas.current?.request()}}}><RotateCw size={15}/></button>}</div>}
    <Legend {...scale} live={live} range={range} open={()=>open('layers')} expanded={panel==='layers'}/>
    <Timeline start={start} end={end} day={day} playing={playing} setPlaying={setPlaying} setDay={changeDay}
      settings={playback} liveOn={liveOn} summary={live?summary:undefined}/>
    {presentation.hint&&!presentation.hidden&&!panel&&<div role="status" className="surface screen-hint">{presentation.hint}</div>}
    {presentation.full&&<div className="presentation-caption" aria-hidden>
      <b>{live?summary.status:outputDate(day)}</b><span>{live?summary.relays+' relays · last minute':current.length+' repeaters'}</span>
    </div>}
    <Credits about={()=>open('about')}/>
    {panel&&<Shell key={panel} kind={panel} close={close} title={panel==='plans'?'Repeater placement':panel==='search'?'Search':panel==='layers'?'Map options':panel==='about'?'Signal strength':pick?.site?.name??pick?.name??'Signal at this point'}>
      {panel==='plans'&&<TestList actions={actions}/>}
      {panel==='layers'&&<Layers historySound={historySound} setHistorySound={setHistorySound} tests={plans.plans.items.length} manage={()=>open('plans')} live={live} opacity={background} setOpacity={live?setLiveOpacity:setOpacity}
        gaps={showGaps} setGaps={setShowGaps} isolated={!!only} areaError={status.areaError}
        {...{data,instant,visible,setVisible,importFile,adjusted,range,setRange}} historical={day<end}
        cells={measurements} available={!!(imported||data?.measurements)} hasImport={imported} loading={fileBusy}
        change={changeBlend} clear={()=>{setMeasurements(NONE);setImported(false);setBlend(false);setIssue('')}}
        failure={issue} used={status.used}
        about={()=>open('about')}/>}
      {panel==='about'&&<About resolution={status.resolution} back={()=>open('layers')}/>}
      {panel==='search'&&<SearchPanel sites={current} center={atlas.current?.getCenter()??FOCUS}
        onPick={p=>{select(p);atlas.current?.go(p.point,p.site?13:12)}}/>}
      {panel==='point'&&picked&&<PointPanel current={current} threshold={range.low} source={station} historical={day<end} actions={actions}
        pick={{...picked,surface:picked.surface??(!picked.site?atlas.current?.surface(picked.point):undefined)}} sample={sample}/>}
    </Shell>}
  </main>
}
