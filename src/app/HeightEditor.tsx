import {useEffect,useRef,useState,type ReactNode} from 'react'
import {Pencil,Minus,Eye,EyeOff,Plus,Trash2,ChevronRight,RadioTower,Locate,MapPin,ArrowUp} from 'lucide-react'
import {differs,LOWER_HEIGHT,MAX_SHIFT,UPPER_HEIGHT,adjustmentValid,values,samePin,stories,reported,shift,hour,type Published} from '../model/antenna'
import {TX,distance,type LL,type Site} from '../model/geo'
import {toSite,type Trial} from '../model/planning'
import {VerifiedAction} from './VerifiedAction'
import type {Planning} from './usePlans'
import type {Sample} from '../model/protocol'

export interface Editing {
  plans:Planning
  editKey?:string
  canEdit:boolean
  apply:(row:Published)=>void
  begin:(site:Site)=>void
  selectTrial:(t:Trial)=>void
  end:()=>void
  focus:(s:Site)=>void
  toggle:(id:string|null)=>void
  only:string|null
  add:(point?:LL)=>void
}
const coordinates=([x,y]:LL)=>y.toFixed(5)+'° N, '+(-x).toFixed(5)+'° W'
interface HeightProps {
  value:number
  onChange:(v:number)=>void
  onInvalid:(v:boolean)=>void
}
function HeightField({value,onChange,onInvalid}:HeightProps){
  const [draft,setDraft]=useState<string|null>(null)
  const stepper=useRef<HTMLDivElement>(null)
  // Safari can turn a pair of fast taps into a zoom gesture. Consume
  // touchend on the two steppers only, leaving pinch zoom on the map intact.
  useEffect(()=>{
    const root=stepper.current!
    function tap(e:TouchEvent){
      const button=e.target instanceof Element?e.target.closest('button'):null
      if(!button||!e.cancelable||e.touches.length||e.changedTouches.length!==1)return
      const {clientX,clientY}=e.changedTouches[0]
      e.preventDefault()
      if(button.contains(document.elementFromPoint(clientX,clientY)))button.click()
    }
    root.addEventListener('touchend',tap,{passive:false})
    return ()=>root.removeEventListener('touchend',tap)
  },[])
  const n=stories(value)
  const invalid=draft!==null&&!adjustmentValid(Number(draft))
  function type(text:string){
    const v=Number(text)
    const valid=adjustmentValid(v)
    setDraft(text);onInvalid(!valid)
    if(valid)onChange(v)
  }
  function clear(){setDraft(null);onInvalid(false)}
  function change(next:number){
    clear()
    if(adjustmentValid(next))onChange(next)
  }
  return <div className="height-field">
    <div className="height-reading">
      <label className="height-caption" htmlFor="height-value">Antenna height
        <strong id="height-scale">{invalid?'Enter 1–100 m':'≈ '+n+(n===1?' storey':' storeys')}</strong>
      </label>
      <div className="height-stepper" ref={stepper} onDoubleClick={e=>{e.preventDefault();e.stopPropagation()}}>
        <button type="button" aria-label="Decrease height by one metre" disabled={value<=LOWER_HEIGHT}
          onClick={e=>{e.stopPropagation();change(value-1)}}><Minus size={17}/></button>
        <span><input id="height-value" aria-label="Antenna height in metres above ground" type="number"
          min={LOWER_HEIGHT} max={UPPER_HEIGHT} step={1} inputMode="numeric" value={draft??value}
          onFocus={e=>e.currentTarget.select()} aria-invalid={invalid} aria-describedby="height-scale"
          onChange={e=>type(e.target.value)} onBlur={()=>{if(!invalid)clear()}}
          onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){e.stopPropagation();clear()}}}/> m</span>
        <button type="button" aria-label="Increase height by one metre" disabled={value>=UPPER_HEIGHT}
          onClick={e=>{e.stopPropagation();change(value+1)}}><Plus size={17}/></button>
      </div>
    </div>
    <input type="range" aria-label="Preview antenna height" min={LOWER_HEIGHT} max={UPPER_HEIGHT} step={1}
      value={value} aria-describedby="height-scale" aria-valuetext={value+' metres'}
      onChange={e=>change(e.currentTarget.valueAsNumber)}/>
  </div>
}

export function AntennaRow({site,actions}:{site:Site;actions:Editing}){
  const {canEdit,begin}=actions
  return <>
    <div className="row antenna-row">
      <span>Antenna height</span>
      <strong>{site.height??TX} m above ground<small>{site.height?'Community reported':'Assumed'}</small></strong>
    </div>
    {canEdit&&<button className="edit-location" onClick={()=>begin(site)}><Pencil size={15}/>Refine height &amp; location <ChevronRight size={16}/></button>}
  </>
}

function MyLastEdit({site,actions}:{site:Site;actions:Editing}){
  const {plans,editKey,apply}=actions
  const undo=plans.receipts[site.id],version=site.heightVersion??0
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    if(!undo||now>=version+hour)return
    const timer=setTimeout(()=>setNow(Date.now()),Math.max(50,version+hour-now+20))
    return ()=>clearTimeout(timer)
  },[undo,version,now])
  if(!editKey||!undo||undo.version!==version||now>=version+hour)return null
  return <details className="my-change">
    <summary>Undo my last edit</summary>
    <p className="note">This restores the previous public height and position for everyone.</p>
    <VerifiedAction key={version} site={site} editKey={editKey} edit={{metres:null,pin:null}} undo={undo.key}
      done={apply} secondary label="Restore previous settings"/>
  </details>
}

const directions=[['west',-2,0],['north',0,2],['south',0,-2],['east',2,0]] as const
export function Editor({site,actions,sample,links}:{site:Site;actions:Editing;sample:Sample|null;links:ReactNode}){
  const {plans,editKey,apply,focus,only,toggle,end}=actions
  const {draft}=plans
  const [confirmed,check]=useState(false)
  const [remove,askRemove]=useState(false)
  const [invalid,setInvalid]=useState(false)
  const local=!!site.local
  const p:LL=[site.lon,site.lat]
  const h=site.height??TX
  const ground=sample&&sample.point[0]===site.lon&&sample.point[1]===site.lat?sample.elevation:null
  if(local)return <div className="editor">
    <div className="preview-state"><i/>Preview · {plans.temporary?'this tab only':'only on this device'}</div>
    <button className="pin-address" onClick={()=>focus(site)}><Locate size={15}/>{coordinates(p)}</button>
    <HeightField value={h} onInvalid={setInvalid} onChange={metres=>plans.modify(site.id,{metres})}/>
    <p className="note">Drag the yellow pin to move it. {ground!==null?'Ground is '+ground+' m above sea level. ':''}This pin stays private.</p>
    {links}
    <button className="secondary editor-only" onClick={()=>toggle(only===site.id?null:site.id)}><RadioTower size={15}/>{only===site.id?'Show all repeaters':'Show only this repeater'}</button>
    <div className="height-actions">
      <button className="secondary trash" aria-label={remove?'Confirm removal':'Remove preview'} onClick={()=>{
        if(!remove){askRemove(true);return}
        plans.remove(site.id);end()
      }}><Trash2 size={16}/>{remove?'Remove?':''}</button>
      <button className="secondary" onClick={()=>{plans.modify(site.id,{on:false});end()}}><EyeOff size={16}/>Hide</button>
      <button className="primary" disabled={invalid} onClick={end}>Done</button>
    </div>
  </div>
  if(!draft)return null
  const {site:original,edit,review}=draft
  const before=values(original)
  const locationChange=!samePin(before.pin,edit.pin)
  const heightChange=before.metres!==edit.metres
  const offset=distance(reported(original),p)
  const changeHeight=(metres:number|null)=>plans.change({...edit,metres})
  if(review)return <div className="editor">
    <h3>Publish to the regional map?</h3>
    <p>Everyone will see the change and its effect on coverage. Corrections are labelled “Community reported”.</p>
    {heightChange&&<div className="row review-row"><span>Antenna height</span><strong>{before.metres??TX} m → {h} m{edit.metres===null?' (assumed)':''}</strong></div>}
    {locationChange&&<>
      <div className="row review-row"><span>Public pin</span><strong>{coordinates(p)}{!edit.pin&&<small>Ridgeline position</small>}</strong></div>
      <label className="approval"><input type="checkbox" checked={confirmed} onChange={e=>check(e.target.checked)}/>I have permission to make this location public.</label>
    </>}
    {links}
    <p className="note">Five edits per connection per hour. Reopen Refine to undo within an hour if yours is still the latest edit.</p>
    <VerifiedAction site={original} editKey={editKey} edit={edit} disabled={locationChange&&!confirmed} confirmed={confirmed} done={apply}
      label={locationChange?(heightChange?'Publish height & location':'Publish location'):'Publish antenna height'}/>
    <button className="back-edit" onClick={()=>{check(false);plans.review(false)}}>Back to preview</button>
  </div>
  return <div className="editor">
    <div className="preview-state"><i/>Preview<span>{ground!==null?'Ground '+ground+' m above sea level':''}</span></div>
    <HeightField value={h} onInvalid={setInvalid} onChange={changeHeight}/>
    <p className="note pin-hint">Drag the pin or tap inside the circle.
      {locationChange&&<span>{Math.round(offset)} / {MAX_SHIFT} m</span>}
    </p>
    {locationChange&&<div className="nudge" role="group" aria-label="Fine tune position">
      {directions.map(([direction,east,north])=><button type="button" key={direction} className={direction}
        title={'Move 2 metres '+direction} aria-label={'Move 2 metres '+direction}
        onClick={()=>plans.move(site.id,shift(p,east,north))}><ArrowUp size={17}/></button>)}
      <button className="reset-location" onClick={()=>plans.change({...edit,pin:before.pin})}>Reset pin</button>
    </div>}
    <div className="height-actions">
      <button className="secondary" onClick={()=>plans.stop()}>Cancel</button>
      <button className="primary" disabled={invalid||!editKey||!differs(edit,before)} onClick={()=>plans.review(true)}>Preview changes</button>
    </div>
    {!differs(edit,before)&&<MyLastEdit site={original} actions={actions}/>}
    {!editKey&&<p className="note">Publishing is currently unavailable.</p>}
  </div>
}

export function TestList({actions}:{actions:Editing}){
  const {plans,selectTrial,add}=actions
  const {items,enabled}=plans.plans
  return <div className="test-list">
    <p>Place a repeater to see how it would change coverage. Drag its yellow pin or adjust its antenna height.</p>
    <p className="note">{plans.temporary?'Storage is off. Pins last until you close or reload this tab.':'Saved only on this device.'} Previews stay out of live traffic, history and shared links.</p>
    <button className="primary" onClick={()=>add()}><Plus size={16}/>Place a repeater</button>
    <details className="site-tips">
      <summary>Choosing a spot</summary>
      <p>Start near the place you want to reach. Try two or three positions and compare their terrain profiles. A little extra height can help clear nearby trees.</p>
      <p>Check Potential neighbors for a way back to the mesh. At the site, use Discover in MeshCore and check for replies from the places that matter to you.</p>
      <a href="https://mesh.cowichan.org/#outdoor-repeater" rel="noopener noreferrer" target="_blank">Choosing an outdoor repeater ↗</a>
    </details>
    {!!items.length&&<>
      <button className="row switch test-all" role="switch" aria-checked={enabled} onClick={()=>plans.show(!enabled)}><span>Show previews</span><i/></button>
      {items.map(t=><div className="trial" key={t.id}>
        <button className="trial-open" onClick={()=>selectTrial(t)}><MapPin size={17}/><span>{toSite(t).name} · {t.metres} m<small>{coordinates(t.point)}</small></span></button>
        <button className="icon" title={t.on?'Hide':'Show'} aria-label={(t.on?'Hide ':'Show ')+toSite(t).name}
          onClick={()=>plans.modify(t.id,{on:!t.on})}>{t.on?<Eye size={16}/>:<EyeOff size={16}/>}</button>
      </div>)}
    </>}
  </div>
}
