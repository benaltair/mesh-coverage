import {RotateCcw} from 'lucide-react'
import {useState} from 'react'
import {dbLabel,DEFAULT_SCALE,GAP,gradient,MAX_DBM,MIN_DBM,setEndpoint,type Scale} from '../model/colour'

function position(v:number){return (v-MIN_DBM)/(MAX_DBM-MIN_DBM)*100}

function Endpoint({which,value,set}:{which:keyof Scale;value:Scale;set:(v:number)=>void}){
  const low=which==='low',n=value[which]
  const [draft,setDraft]=useState<string|null>(null)
  function finish(){
    if(draft?.trim())set(Number(draft.replace('−','-')))
    setDraft(null)
  }
  return <label className="bound">
    <span>{low?'Weak':'Strong'}</span>
    <input inputMode="text" type="text" autoComplete="off" spellCheck="false" aria-label={low?'Weak value in dBm':'Strong value in dBm'}
      value={draft??String(n).replace('-','−')} onFocus={e=>{setDraft(String(n));e.currentTarget.select()}}
      onChange={e=>setDraft(e.target.value)} onBlur={finish} onKeyDown={e=>{
        if(e.key==='Enter')e.currentTarget.blur()
        if(e.key==='ArrowUp'||e.key==='ArrowDown'){
          e.preventDefault()
          setDraft(null)
          set(n+(e.key==='ArrowUp'?1:-1))
        }
      }}/>
  </label>
}
export function SignalRange({value,onChange}:{value:Scale;onChange:(v:Scale)=>void}){
  const start=position(value.low),stop=position(value.high)
  function change(key:keyof Scale,n:number){onChange(setEndpoint(value,key,n))}
  const reset=value.low===DEFAULT_SCALE.low&&value.high===DEFAULT_SCALE.high
  return <fieldset className="signal-range">
    <div className="range-title"><h3>Signal range <span>dBm</span></h3>
      <button type="button" className="reset" disabled={reset} onClick={()=>onChange(DEFAULT_SCALE)} aria-label="Reset signal range"><RotateCcw size={13}/>Reset</button>
    </div>
    <div className="range-values">
      <Endpoint which="low" value={value} set={n=>change('low',n)}/>
      <Endpoint which="high" value={value} set={n=>change('high',n)}/>
    </div>
    <div className="dual-track">
      <div className="dual-line" onClick={e=>{
        const r=e.currentTarget.getBoundingClientRect()
        const n=MIN_DBM+(MAX_DBM-MIN_DBM)*(e.clientX-r.left)/r.width
        change(n<(value.low+value.high)/2?'low':'high',n)
      }}><div className="line-base"/><div className="line-colour" style={{left:start+'%',right:100-stop+'%',background:gradient}}/></div>
      {(['low','high'] as const).map(key=><input key={key} className="bound-slider" type="range" step={1} min={MIN_DBM} max={MAX_DBM} value={value[key]}
        aria-label={key==='low'?'Minimum displayed signal':'Strongest colour threshold'}
        aria-valuetext={dbLabel(value[key])} aria-valuemin={key==='low'?MIN_DBM:value.low+GAP} aria-valuemax={key==='low'?value.high-GAP:MAX_DBM}
        onChange={e=>change(key,e.currentTarget.valueAsNumber)}/>)}
    </div>
  </fieldset>
}
