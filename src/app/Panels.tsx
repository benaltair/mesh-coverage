import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Info,MapPin,RadioTower,FileUp,ChevronRight,ArrowUpRight,Trash2,ChevronLeft,Search as Lens,Check } from 'lucide-react'
import { dayOf, distance, inRegion, outputDate, present, ridgelineUrl, type LL, type Site, type Snapshot } from '../model/geo'
import type {HistorySound} from '../live/effects'
import {GroundReach,SiteReach} from './Reach'
import {TerrainProfile} from './TerrainProfile'
import {AntennaRow,Editor,type Editing} from './HeightEditor'
import './antenna.css'
import type { Sample } from '../model/protocol'
import {isGap} from '../model/gaps'
import {description,dbLabel,type Scale} from '../model/colour'
import {SignalRange} from './SignalRange'
import type { Pick } from '../map/atlas'
import type { Observation } from '../model/observations'
type Place=[name:string,kind:string,lon:number,lat:number]
function plain(s:string){return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/['’]/g,'').trim()}
const asLatLon=(point:LL)=>Math.abs(point[1]).toFixed(4)+'° N, '+Math.abs(point[0]).toFixed(4)+'° W'
const number=(n:number)=>n.toLocaleString('en-CA')
const date=(n:number)=>outputDate(dayOf(n))
const time=(n:number)=>new Date(n-7*3600000).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'UTC'})
export function SearchPanel({sites,center,onPick}:{sites:Site[];center:LL;onPick:(p:Pick)=>void}){
  const [q,setQ]=useState(''),[index,setIndex]=useState(0)
  const [places,setPlaces]=useState<Place[]>([]),[failed,setFailed]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  const results=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    input.current?.focus()
    const controller=new AbortController()
    fetch('/coverage/places.json',{signal:controller.signal}).then(r=>r.json()).then(setPlaces).catch(()=>{if(!controller.signal.aborted)setFailed(true)})
    return ()=>controller.abort()
  },[])
  const matches=useMemo(()=>{
    const raw=plain(q),query=raw.replace(/\s+/g,'')
    const list:Array<Pick&{name:string;rank:number;detail:string}>=[]
    const rank=(name:string,point:LL,category:number)=>{
      const s=plain(name).replace(/\s+/g,'')
      if(query&&!s.includes(query))return
      const kind=s===query?0:s.startsWith(query)?2:5
      list.push({name,point,rank:kind*10+category+Math.min(4,distance(center,point)/50000),detail:''})
      return list[list.length-1]
    }
    if(query){
      const coord=raw.split(/[,\s]+/).map(Number)
      if(coord.length===2 && inRegion(coord[1],coord[0]))list.push({point:[coord[1],coord[0]],name:'Coordinates',rank:-1,detail:asLatLon([coord[1],coord[0]])})
      for(const site of sites){
        const r=rank(site.name,[site.lon,site.lat],.2)
        if(r){r.site=site;r.detail=site.local?'Preview · this device':'Repeater · '+site.id.slice(0,6)}
      }
      for(const [name,kind,x,y] of places){
        const r=rank(name,[x,y],['Community','City','Town','Village','District Municipality'].includes(kind)?0:2)
        if(r)r.detail=kind+' · '+(distance(center,[x,y])/1000).toFixed(1)+' km'
      }
    } else for(const [name,kind,x,y] of places){
      if(!['Town','City','Community','Village','District Municipality'].includes(kind))continue
      const d=distance([x,y],center)/1000
      list.push({name,point:[x,y],rank:d+(['City','Town'].includes(kind)?0:9),detail:kind})
    }
    return list.sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name)).slice(0,query?9:5)
  },[q,places,sites,center])
  useEffect(()=>{results.current?.children[index]?.scrollIntoView({block:'nearest'})},[index])
  return <>
    <div className="searchbox"><Lens size={18}/><input ref={input} type="search" value={q} onChange={e=>{setQ(e.target.value);setIndex(0)}}
      aria-label="Search for a place or repeater" placeholder="Place, repeater or lat, lon" autoComplete="off"
      onKeyDown={e=>{
        if(e.key==='Enter'&&matches[index])onPick(matches[index])
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setIndex(Math.min(Math.max(0,matches.length-1),Math.max(0,index+(e.key==='ArrowDown'?1:-1))))}
      }}/></div>
    {!q&&<p className="sub">Nearby places</p>}
    <div className="results" ref={results}>
      {matches.map((item,i)=><button key={i} onClick={()=>onPick(item)} className={i===index?'selected':''}>
        {item.site?<RadioTower size={18}/>:<MapPin size={18}/>}
        <span><strong>{item.name}</strong><small>{item.detail}</small></span>
        <ChevronRight size={15}/>
      </button>)}
    </div>
    {failed&&<p>Place names couldn’t load. Repeater and coordinate search are still available.</p>}
    {!failed&&!matches.length&&<p>{places.length?'No results for this date in the map area.':'Loading places…'}</p>}
  </>
}
function Row({label,children}:{label:string;children:ReactNode}){
  return <div className="row"><span>{label}</span><strong>{children}</strong></div>
}

export function PointPanel({pick,sample,actions,source,historical,current,threshold}:{current:Site[];threshold:number;actions:Editing;pick:Pick;source?:Site;historical:boolean;sample:Sample|null}){
  const {only,toggle,plans}=actions
  const s=pick.site,p=sample&&sample.point[0]===pick.point[0]&&sample.point[1]===pick.point[1]?sample:null
  const path=source??(!s?p?.winner:undefined)
  const node=s&&ridgelineUrl(s),area=pick.area?p?.area:undefined
  const profile=path?<TerrainProfile key={path.id+pick.point.join('/')} source={path} target={s} point={pick.point}/>:null
  const links=s?<SiteReach key={'peers-'+s.id} site={s} current={current} threshold={threshold}/>:null
  if(s&&(s.local||plans.preview?.id===s.id))return <Editor key={s.id} site={s} actions={actions} sample={sample} links={links}/>
  const signal=p&&description(p.score)
  const indoorTip=pick.surface==='Land'&&(signal==='Weak'||signal==='Marginal')
  const dist=p?.winner?distance(pick.point,[p.winner.lon,p.winner.lat])/1000:null
  return <>
    {node&&<a className="ridge-link" href={node} target="_blank" rel="noopener noreferrer">Open on Ridgeline <ArrowUpRight size={13}/></a>}
    <p className="coords">{s?s.reported?'Community reported · ':'Approx. ':pick.surface?pick.surface+' · ':''}{asLatLon(pick.point)}</p>
    {area&&<div className="area-report">
      <h3>{isGap(area)?'Possible coverage gap':'Coverage near this point'}</h3>
      <p>About {Math.round(area.weak/area.total*100)}% of populated samples within 400 m are predicted below {dbLabel(area.cutoff)}.</p>
      {(actions.canEdit||historical)&&<button className="edit-location" onClick={()=>actions.add(pick.point)}>
        <RadioTower size={16}/>{historical?'Preview a repeater here today':'Preview a repeater here'}
      </button>}
    </div>}
    {s?<div className="details">
        <Row label="First seen">{date(s.first)}</Row>
        {s.from&&<Row label="Here since">{date(s.from)}</Row>}
        <Row label="Last seen">{date(s.last)}</Row>
        <Row label="Ground elevation">{p?number(p.elevation)+' m above sea level':'…'}</Row>
        <AntennaRow key={s.id} site={s} actions={actions}/>
        {links}
        {profile}
        <button className="primary" onClick={()=>toggle(only===s.id?null:s.id)}><RadioTower size={17}/>{only===s.id?'Show all repeaters':'Show only this repeater'}</button>
      </div>:p?<div className="details">
        <Row label={p.influence>.01?'Adjusted signal':'Predicted signal'}>{signal}</Row>
        {indoorTip&&<p className="reception-tip"><Info size={14} aria-hidden="true"/>You may need an outdoor repeater for reliable indoor reception.</p>}
        <Row label="Model estimate">{p.power===null?'Below range':p.power>=-50?'≥ −50 dBm':'≈ '+Math.round(p.power).toString().replace('-','−')+' dBm'}</Row>
        <Row label={pick.surface==='Water'?'Water elevation':'Ground elevation'}>{number(p.elevation)} m above sea level</Row>
        {p.winner&&<Row label="Strongest link">{p.winner.name}{dist!==null&&<small>{dist.toFixed(1)} km away</small>}</Row>}
        {p.paths.length>0&&<GroundReach key={pick.point.join('/')} point={pick.point} rows={p.paths} threshold={threshold}/>}
        {p.nearby>0&&<Row label="Within 450 m">{number(p.nearby)} samples{p.snr!==null&&<small>Mean SNR {p.snr.toFixed(1)} dB</small>}</Row>}
        <p className="note">Approx. {Math.round(p.metres)} m model grid. {p.influence>.01?'The colour includes local observations. The dBm estimate is prediction only.':'Reception can vary with buildings, trees and antenna position.'}</p>
        {profile}
      </div>:<p>Calculating signal…</p>}
    {!s&&!area&&actions.canEdit&&inRegion(...pick.point)&&<button className="edit-location" onClick={()=>actions.add(pick.point)}><RadioTower size={15}/>Preview a repeater here</button>}
  </>
}

interface LayerProps {
  speed:number;setSpeed:(speed:number)=>void
  gaps:boolean;setGaps:(value:boolean)=>void;isolated:boolean;areaError:boolean
  historySound:HistorySound;setHistorySound:(v:HistorySound)=>void
  tests:number;manage:()=>void;data?:Snapshot;instant:number;historical:boolean;opacity:number;setOpacity:(v:number)=>void
  visible:boolean;setVisible:(v:boolean)=>void;range:Scale;setRange:(v:Scale)=>void;about:()=>void
  cells:Observation[];adjusted:boolean;change:(v:boolean)=>void;hasImport:boolean;clear:()=>void
  importFile:(f:File)=>void;failure:string;loading:boolean;available:boolean;used:number
}
export function Layers({speed,setSpeed,gaps,setGaps,isolated,areaError,historySound,setHistorySound,tests,manage,data,instant,historical,opacity,setOpacity,visible,setVisible,range,setRange,about,cells,adjusted,change,hasImport,clear,importFile,failure,loading,available,used}:LayerProps) {
  const count=useMemo(()=>data?.sites.filter(s=>present(s,instant)).length??0,[data,instant])
  const total=useMemo(()=>cells.reduce((n,r)=>n+r[3],0),[cells])
  return <>
    <div className="setting">
      <div className="data-credit">Repeater and live data from <Link to="https://ridgeline.meshbc.ca/">Ridgeline</Link></div>
      <SignalRange value={range} onChange={setRange}/>
      <button className="row switch" role="switch" aria-checked={visible} onClick={()=>setVisible(!visible)}>
        <span>Repeater dots</span><i/></button>
      <label className="row" htmlFor="opacity"><span>Heatmap opacity</span><strong>{Math.round(opacity*100)}%</strong></label>
      <input id="opacity" type="range" min="0" max="100" step="1" value={Math.round(opacity*100)}
        onChange={e=>setOpacity(Number(e.target.value)/100)}/>
      <div className="row playback-choice">
        <span id="playback-speed">Playback speed</span>
        <div className="sound-options" role="group" aria-labelledby="playback-speed">
          {[.5,1,2].map(value=>
            <button type="button" key={value} aria-pressed={speed===value} onClick={()=>setSpeed(value)}>{value}×</button>)}
        </div>
      </div>
      <div className="row audio-choice">
        <span id="playback-sound">Sound effects</span>
        <div className="sound-options" role="group" aria-labelledby="playback-sound">
          {(['electric','marimba'] as const).map(mode=>
            <button type="button" key={mode} aria-pressed={historySound===mode} onClick={()=>setHistorySound(mode)}>
              {mode==='electric'?'Electric':'Music'}
            </button>)}
        </div>
      </div>
    </div>
    <div className="setting planner-link">
      <button type="button" className="row switch gap-toggle" role="switch" aria-checked={gaps} onClick={()=>setGaps(!gaps)}>
        <span>Coverage gaps</span><i/></button>
      {gaps&&<p className="note">{isolated?'Show all repeaters to compare coverage gaps.':areaError?'Area data unavailable. Toggle off and on to retry.':
        'Tap a hollow circle to explore weak coverage in a populated area.'}</p>}
      <button className="link" onClick={manage}><RadioTower size={17}/>Preview repeater placement {tests>0&&<small>({tests})</small>}<ChevronRight size={16}/></button>
    </div>
    <div className="setting">
      <h3>MeshMapper</h3>
      {available&&<button disabled={historical||loading} className="row switch" role="switch" aria-checked={adjusted} onClick={()=>change(!adjusted)}>
        <span>Blend measurements</span><i/></button>}
      {loading?<p>Loading measurements…</p>:historical?<p>Return to today to blend measurements.</p>:total>0?
        <p>{number(total)} samples{hasImport?' from your file':''}.{adjusted?' '+number(used)+' near this view.':''} {hasImport?'Stored in this tab only.':''}</p>:
        <p>{available?'Blend regional measurements into today’s estimate, or use your own file.':'Blend a coverage JSON or All Pings CSV into today’s estimate. Your file stays in this tab.'}</p>}
      {failure&&<p role="alert" className="warn">{failure}</p>}
      <div className="import-row">
        <label className="secondary upload"><FileUp size={16}/>{hasImport?'Replace file':'Import measurements'}
          <input type="file" aria-label="Import measurements" accept=".json,.csv,.txt,application/json,text/csv" onChange={e=>{
            const file=e.target.files?.[0];if(file)importFile(file);e.currentTarget.value=''
          }}/></label>
        {hasImport&&<button className="icon" title="Remove measurements" aria-label="Remove measurements" onClick={clear}><Trash2 size={17}/></button>}
      </div>
    </div>
    <div className="setting end">
      <button className="link" onClick={about}><ChevronRight size={17}/>How coverage is estimated</button>
      {data&&<p className="note"><Check size={13}/> {count} repeaters across the region<br/>{date(data.time)} at {time(data.time)} Pacific</p>}
    </div>
  </>
}

function Link({to,children}:{to:string;children:ReactNode}){
  return <a rel="noreferrer" href={to} target="_blank">{children}<ArrowUpRight size={13}/></a>
}
export function About({back,resolution}:{back:()=>void;resolution:number}){
  return <div className="about-text">
    <p>Yellow and amber mean a stronger predicted signal. Blue means weaker. Unshaded areas are below the display range or too far from a modeled site. Tap the map for an estimate, or a white dot for one repeater.</p>
    <p>Open a terrain profile to see what lies between you and the repeater with the strongest link. For a specific path, select a repeater, choose “Show only this repeater”, then tap another dot or search for a destination. The profile checks line of sight between both antennas. The heatmap always assumes a handheld receiver.</p>
    <p>“Potentially in range” lists repeaters a handheld may reach, strongest link first. “Potential neighbors” uses both repeater antenna heights. The lists follow the selected date and the lower signal threshold. A predicted path may still fail in the field.</p>
    <h3>Coverage gaps</h3>
    <p>Hollow circles mark populated areas where more than half of the samples within 400 m are predicted below the lower threshold plus 10 dB. The extra margin is a planning assumption. A circle marks a neighbourhood to explore. It gives no information about site access or permission.</p>
    <p>Try a local pin, check its potential neighbors, then compare the map with the pin hidden. Check the places where people need reception. See the <Link to="https://mesh.cowichan.org/#outdoor-repeater">Cowichan repeater guide</Link>.</p>
    <h3>What the colours mean</h3>
    <p>The model uses the strongest path from a repeater to an outdoor handheld. It assumes 909 MHz, 22 dBm radiated power, a 1.5 m receiver and 10 dB of extra loss.</p>
    <p>Repeater antennas are assumed to be 4 m above ground unless a community member shares a height. Select a repeater on today’s map to refine it. Reopen the editor within one hour to undo your own most recent public change. Changes apply to that site across the timeline, including earlier estimates. Values labelled “Community reported” are unverified. Positions can only be published within 150 m of Ridgeline’s location. Only publish a location you have permission to share.</p>
    <p>Use “Preview repeater placement” in Map options to try new sites on this device. Three metres is roughly one storey. No individual building or rooftop shadow is resolved.</p>
    <p>Set the weakest visible signal and the amber end of the scale in Map options. Greater values (closer to zero) mean a stronger signal. The lower limit also changes the link lists and gap markers. Dark outlines mark the shore. Roads use lighter lines. The signal scale is the same on land and water.</p>
    <p>The model accounts for distance, Earth curvature, diffraction over ridges, tree cover and buildings. It traces paths out to 120 km. {resolution>0?'The grid here is about '+resolution+' m. ':''}Zoom in for more terrain detail.</p>
    <p>In built-up areas the model also estimates the loss from rooftop height down to street level using the <Link to="https://www.itu.int/rec/R-REC-P.2108-1-202109-I/en">ITU terminal height correction</Link>. It uses the larger of this path loss and the direct path loss.</p>
    <p>Tree and rooftop heights are estimates from Canadian surface and ground elevations combined with ESA WorldCover. Foliage loss follows a <Link to="https://www.itu.int/rec/R-REC-P.833-10-202109-I/en">mixed forest example near 949 MHz</Link>. The estimates have yet to be calibrated against local field tests.</p>
    <p>Reported positions can be approximate or mobile. Buildings, foliage and actual radio setups vary. A prediction cannot confirm a two-way link.</p>
    <h3>Live activity</h3>
    <p>Live shows recent transmissions on today’s coverage map. It resumes when you return to Today. A gold transmitter cools to blue over a minute. Lines fade within two seconds. The counters cover the last minute.</p>
    <p>Ridgeline reports packets as observers hear them. The map groups copies of each packet and lights up relay IDs that match a single listed repeater. It connects only adjacent hops in a reported flood path. Several observers can reveal different branches. Movement shows hop order. The timing is illustrative.</p>
    <p>The count includes packets without a mappable path. Direct routes and trace readings are excluded from the lines. A blank area can mean there’s no nearby observer. Activity never changes the RF estimate.</p>
    <h3>Coverage over time</h3>
    <p>Repeaters enter at their first sighting and drop out seven days after their last, or when removed. The map records changes of 50 m or more, keeping one position per day. Earlier dates use the positions available when collection began. Temporary outages may be missing.</p>
    <p>Dates use Pacific time. The model uses 909 MHz for all dates. The map checks Ridgeline every 15 minutes and saves changes to coverage. Routine timestamp updates are grouped hourly. The map skips missing or suspect GPS reports. Vehicle emoji and names containing CarPeater, CarPeter, TruckPeater or TruckPeter mark mobile repeaters.</p>
    <p>Choose History to replay coverage over time. Pause holds the date. Resume continues from there. On small screens, change playback speed in Map options. Full screen hides the controls when idle. Move, tap or press a key to bring them back. Playback loops in full screen. Use F for full screen, K to play or pause, and M for sound.</p>
    <p>On iPhone, tap Share in Safari, select Add to Home Screen and turn on Open as Web App. Open Mesh Coverage from its icon for a view without the browser toolbar.</p>
    <h3>Measurements</h3>
    <p>Optional MeshMapper observations adjust the colour within 450 m, weighted by signal-to-noise ratio, reported quality, distance, sample count and age. Only today’s combined view uses measurements. File imports stay in your browser.</p>
    <h3>Sound</h3>
    <p>Electric and Music apply to Live and history. Music uses recorded marimba performances. Electric uses the soft hum of a fluorescent light recorded by <Link to="https://freesound.org/people/samwd/sounds/457438/">samwd</Link> on Freesound (CC0).</p>
    <h3>Data &amp; credits</h3>
    <p><Link to="https://ridgeline.meshbc.ca/nodes">Ridgeline</Link> · <Link to="https://wiki.meshmapper.net/coverage-api/">MeshMapper</Link> · <Link to="https://mesh.cowichan.org/">Cowichan Mesh</Link></p>
    <p><Link to="https://openfreemap.org/">OpenFreeMap</Link> · <Link to="https://openmaptiles.org/">© OpenMapTiles</Link> · <Link to="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</Link></p>
    <p>Terrain from <Link to="https://open.canada.ca/data/en/dataset/18752265-bda3-498c-a4ba-9dfe68cb98da">Natural Resources Canada MRDEM</Link>. Contains information licensed under the <Link to="https://open.canada.ca/en/open-government-licence-canada">Open Government Licence – Canada</Link>.</p>
    <p>Populated areas are derived from the <Link to="https://hub.worldpop.org/geodata/summary?id=72814">WorldPop 2024 Canada estimates</Link> (Bondarenko et al., 2025, University of Southampton, <Link to="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Link>). Samples use developed land near BC communities.</p>
    <p>© <Link to="https://esa-worldcover.org/en/data-access">ESA WorldCover project 2021</Link> / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. Land cover aggregated for the model under <Link to="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Link>.</p>
    <p>BC Gazetteer place names contain information licensed under the <Link to="https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc">Open Government Licence – British Columbia</Link>.</p>
    <p>Produced in part using Copernicus WorldDEM-30 and WorldDEM-90 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA. All rights reserved.</p>
    <button className="link" onClick={back}><ChevronLeft size={16}/>Map options</button>
  </div>
}
