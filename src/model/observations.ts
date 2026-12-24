import { inRegion, merc, DAY } from './geo.ts'
import type { Region } from './geo.ts'

// Retain only approximate position, observation date, weight and signal.
// MeshMapper SNR measures a different quantity from the estimated dBm.
export type Observation = [lon:number,lat:number,when:number,count:number,snr:number|null,quality:number|null]
const clamp=(n:number,min=0,max=1)=>Math.max(min,Math.min(max,n))
const ranks:Record<string,number>={BIDIR:3,DISC:2,RX:2,TX:2,TRC:2,DEAD:1,DROP:0}
const numeric=(v:unknown)=>v==null||v===''||typeof v==='boolean'||!Number.isFinite(Number(v)) ? null : Number(v)

function timestamp(v:unknown):number {
  const n=numeric(v)
  if(n!==null)return n>2e10?n:n*1000
  const date=String(v||'').trim()
  if(!/^\d{4}-\d\d-\d\d/.test(date))return 0
  return Date.parse(date.length===10?date+'T12:00:00-07:00':date+(/Z$|[+-]\d\d:\d\d$/.test(date)?'':'-07:00'))||0
}

function pick(row:unknown):Observation|null {
  if(!row||typeof row!=='object')return null
  const r=row as Record<string,unknown>,b=r.bounds as Record<string,unknown>|undefined
  let lon=numeric(r.lon??r.lng??r.longitude),lat=numeric(r.lat??r.latitude)
  if(b){
    const west=numeric(b.west),east=numeric(b.east),north=numeric(b.north),south=numeric(b.south)
    if(west==null||east==null||north==null||south==null||west>=east||south>=north||
       east-west>.05||north-south>.05)return null
    lon=(west+east)/2;lat=(south+north)/2
  }
  if(lon==null||lat==null||!inRegion(lon,lat))return null
  const type=String(r.coverage_type??r.kind??'').toUpperCase()
  const snr=numeric(r.snr??r.snr_db)
  const quality=numeric(r.effective)??(Object.hasOwn(ranks,type)?ranks[type]:null)
  if(snr===null&&quality===null)return null
  if((snr!==null&&(snr<-40||snr>40)) || (quality!==null&&(quality<0||quality>3)))return null
  const count=Math.floor(numeric(r.count??r.n)??1)
  if(count<1||count>1e7)return null
  const when=timestamp(r.timestamp??r.date)
  if(when<0||when>Date.now()+DAY)return null
  return [Number(lon.toFixed(5)),Number(lat.toFixed(5)),when,count,snr,quality]
}

export function observations(data:unknown):Observation[] {
  if(!data||typeof data!=='object')return []
  const d=data as Record<string,unknown>
  if(d.success===false)return []
  const rows=Array.isArray(data)?data:d.grid_squares??d.cells
  if(!Array.isArray(rows))return []
  const seen=new Set<string>(), output:Observation[]=[]
  for(const row of rows) {
    if(typeof row?.grid_id==='string'){
      if(seen.has(row.grid_id))continue
      seen.add(row.grid_id)
    }
    const obs=pick(row)
    if(obs)output.push(obs)
  }
  return output
}

function columns(row:string) {
  const values:string[]=[]
  let inside=false,part=''
  for(let i=0;i<row.length;i++){
    const c=row[i]
    if(c==='"'){
      if(inside&&row[i+1]==='"'){part+='"';i++}
      else inside=!inside
    }else if(c===','&&!inside){values.push(part.trim());part=''}
    else part+=c
  }
  values.push(part.trim())
  return values
}

function csv(text:string):Observation[] {
  const out:Observation[]=[]
  let section='',typed=false,header:string[]=[]
  const seen = new Set<string>()
  for(const line of text.split(/\r?\n/)){
    const s=line.trim()
    if(!s)continue
    const marker=s.match(/^---\s*(TX|RX|TRC|DISC|SCP)\s+Log\s*---$/i)
    if(marker){section=marker[1].toUpperCase();typed=false;header=[];continue}
    let c=columns(s)
    if(/^(type|timestamp|date|time|lon|lat|latitude|longitude|grid_id)$/i.test(c[0])){
      header=c.map(v=>v.toLowerCase().replace(/\s+/g,'_'));typed=header[0]==='type'
      if(typed)header.shift()
      if(!section&&!typed&&header.includes('repeater_id'))section='RX'
      continue
    }
    if(seen.has(s))continue
    seen.add(s)
    const kind=typed?c.shift()?.toUpperCase():section
    if(typed&&c.length===1)c=columns(c[0])
    if(kind==='SCP'||kind==='SCOPES')continue
    const named=Object.fromEntries(header.map((k,i)=>[k,c[i]]))
    const row:Record<string,unknown>={...named,kind,timestamp:named.timestamp??named.time??named.date??(kind?c[0]:undefined)}
    if(kind==='RX'||kind==='TRC'){
      row.lat=named.lat??named.latitude??c[kind==='RX'?6:5]
      row.lon=named.lon??named.longitude??named.lng??c[kind==='RX'?7:6]
      row.snr=named.snr??c[2]
      if(kind==='TRC'&&(named.success??c[8])?.toLowerCase()==='false')continue
    } else if(kind==='TX'||kind==='DISC'){
      row.lat=named.lat??named.latitude??c[1];row.lon=named.lon??named.longitude??c[2]
      const values:number[]=[]
      for(const v of c.slice(kind==='TX'?4:5)){
        if(v.startsWith('MH:'))break
        const match=v.match(/^[a-f0-9]{2,64}(?:\(R\))?\((-?[\d.]+)\)$/i)
        if(match&&Number.isFinite(Number(match[1])))values.push(Number(match[1]))
      }
      if(values.length)row.snr=Math.max(...values)
      // A sent ping alone is not a received-signal measurement.
      if(numeric(row.snr)===null)continue
    }
    const o=pick(row)
    if(o)out.push(o)
  }
  return out
}

export function parseFile(text:string) {
  if(text.length>20*1024*1024)throw Error('Choose a file smaller than 20 MB.')
  const s=text.replace(/^\uFEFF/,'').trim()
  let cells:Observation[]
  try { cells=s.startsWith('[')||s.startsWith('{')?observations(JSON.parse(s)):csv(s) }
  catch { throw Error('Use a MeshMapper coverage JSON file or an All Pings CSV.') }
  if(cells.length===0)throw Error('No usable coastal BC measurements found in this file.')
  return cells
}

export interface Adjustment { value:Float32Array; weight:Float32Array; used:number }
// A compact Gaussian, cut off at 450 m. SNR is mapped to a colour score,
// never added to dBm. Weight saturates with sample count and declines with age.
export function corrections(r:Region,pitch:number,cells:Observation[],now:number):Adjustment {
  const value=new Float32Array(r.w*r.h),weight=new Float32Array(value.length)
  const radius=450/pitch,scale=1/(2*(160/pitch)**2)
  let used=0
  for(const [lon,lat,time,n,snr,q] of cells){
    if(time>now)continue
    const [mx,my]=merc(lon,lat,r.z),x=mx-r.x-.5,y=my-r.y-.5
    if(x< -radius||x>=r.w+radius||y< -radius||y>=r.h+radius)continue
    const quality=q===null?.5:q/3
    const score=snr===null?quality:clamp(.85*clamp((snr+10)/22)+.15*quality)
    const recency=time?Math.exp(-Math.max(0,now-time)/(120*DAY)):.45
    const confidence=(.38+.62*(1-Math.exp(-n/4)))*recency
    used+=n
    for(let j=Math.max(0,Math.ceil(y-radius));j<=Math.min(r.h-1,y+radius);j++)
      for(let i=Math.max(0,Math.ceil(x-radius));i<=Math.min(r.w-1,x+radius);i++){
        const d=(i-x)**2+(j-y)**2
        if(d>=radius*radius)continue
        const w=Math.exp(-d*scale)*confidence,ix=j*r.w+i
        weight[ix]+=w
        value[ix]+=score*w
      }
  }
  for(let i=0;i<value.length;i++)if(weight[i]){
    value[i]/=weight[i]
    weight[i]=.88*(1-Math.exp(-1.8*weight[i]))
  }
  return {value,weight,used}
}
