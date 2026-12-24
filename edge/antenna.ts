import {writeDay,dailySites,needsSnapshot} from './days.ts'
import {accepts} from './siteverify.ts'
import {adjustmentValid,hour,hourLimit,LOCATION_CHANGE,pinValid,samePin,values,annotate,type Correction,type Values} from '../src/model/antenna.ts'
import {dayOf,distance,inRegion,present,type Snapshot} from '../src/model/geo.ts'
import {readMap} from './history.ts'
import {boundedJSON} from './ridgeline.ts'
import schema from '../migrations/0001_antennas.sql?raw'
import planning from '../migrations/0002_planning.sql?raw'
import heights from '../migrations/0003_height.sql?raw'
import archive from '../migrations/0004_archive.sql?raw'
import revisions from '../migrations/0005_revisions.sql?raw'
import {revisionStatements} from './revision-sql.ts'
import {mergeCorrections,saveHeight,logPublication,saveParams,undoChange,publicFields,publicRow,type Stored} from './antenna-store.ts'

function reply(body:unknown,status=200){
  return Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
}
function reject(message:string,status=400){return reply({error:message},status)}

function widget(env:Env,hostname:string){
  // Vite drops this branch and both official dummy keys in production.
  if(import.meta.env.DEV&&(hostname==='127.0.0.1'||hostname==='localhost')){
    return {key:'1x00000000000000000000AA',secret:'1x0000000000000000000000000000000AA',test:true}
  }
  const allowed=new Set(env.TURNSTILE_HOSTNAMES.split(',').map(h=>h.trim()).filter(Boolean))
  if(hostname!=='mesh.cowichan.org'||!allowed.has(hostname)||!env.TURNSTILE_SITEKEY||!env.TURNSTILE_SECRET)return
  return {key:env.TURNSTILE_SITEKEY,secret:env.TURNSTILE_SECRET,test:false}
}
async function initLocal(db:D1Database){
  const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='installation'").first()
  if(!exists){
    await db.exec(schema.replace(/^--.*$/gm,'').replace(/\s+/g,' ').trim())
    const rows=planning.split('\n').filter(s=>s&&!s.startsWith('--'))
    await db.batch(rows.map(sql=>db.prepare(sql)))
  }
  const hasHeight=await db.prepare("SELECT name FROM pragma_table_info('antennas') WHERE name='height_m'").first()
  if(!hasHeight)await db.exec(heights.replace(/^--.*$/gm,'').trim())
  const hasArchive=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='coverage_days'").first()
  if(!hasArchive)await db.exec(archive.replace(/^--.*$/gm,'').trim())
  const hasRevisions=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='antenna_revisions'").first()
  if(!hasRevisions)await db.batch(revisionStatements(revisions).map(sql=>db.prepare(sql)))
}
export async function withHeights(directory:Snapshot,env:Env,hostname:string):Promise<Snapshot>{
  try{
    if(import.meta.env.DEV)await initLocal(env.HEIGHTS)
    const {results}=await env.HEIGHTS.prepare('SELECT '+publicFields+' FROM antennas').all<Stored>()
    return {...mergeCorrections(directory,results.map(publicRow)),editKey:widget(env,hostname)?.key}
  }catch{return {...directory,heightIssue:true}}
}

// Combine expiry and the two small reads in a single D1 round trip.
export async function archiveInputs(env:Env,now:number){
  const db=env.HEIGHTS
  const [,,reports,previous]=await db.batch([
    db.prepare('DELETE FROM publication WHERE published<=?').bind(now-hour),
    db.prepare('UPDATE antennas SET prior=NULL,receipt=NULL WHERE changed<=? AND receipt IS NOT NULL').bind(now-hour),
    db.prepare('SELECT '+publicFields+' FROM antennas'),
    db.prepare('SELECT captured FROM coverage_days WHERE day=?').bind(dayOf(now))
  ])
  return {rows:reports.results as Stored[],captured:Number((previous.results[0] as {captured:number}|undefined)?.captured??0)}
}

async function digest(value:string){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
}

export async function submitHeight(request:Request,env:Env){
  const url=new URL(request.url),host=url.hostname
  const config=widget(env,host)
  if(!config)return reject('Height edits are unavailable.',503)
  if(request.headers.get('Origin')!==url.origin)return reject('Open the map to edit a height.',403)
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reject('Use JSON.',415)
  const body=await boundedJSON(new Response(request.body,{headers:request.headers}),4096).catch(()=>null)
  if(!body||typeof body!=='object')return reject('Invalid submission.')
  const {station,metres,lon,lat,version,token,pin=null,confirmLocation,undo}=body as Record<string,unknown>
  if(typeof station!=='string'||!/^[0-9A-F]{16}$/.test(station)||!adjustmentValid(metres)||
     typeof lat!=='number'||typeof lon!=='number'||!inRegion(lon,lat)||
     typeof version!=='number'||!Number.isSafeInteger(version)||version<0)return reject('Use a current repeater and a whole height from 1 to 100 m.')
  if(!pinValid(pin,[lon,lat]))return reject('Keep the pin within 150 m of the reported site.')
  const reversing=undo!==undefined
  if(reversing&&(typeof undo!=='string'||!/^[a-f0-9-]{36}$/.test(undo)||metres!==null||pin!==null))
    return reject('Invalid undo request.')
  if(typeof token!=='string'||!token.trim()||token.length>2048)return reject('Please complete verification.',403)
  const form=new URLSearchParams({secret:config.secret,response:token})
  const ip=request.headers.get('CF-Connecting-IP')
  if(ip)form.set('remoteip',ip)
  let result:{success?:boolean;action?:string;hostname?:string;cdata?:string}
  try{
    const check=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
      method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form,
      signal:AbortSignal.timeout(10_000),redirect:'error'
    })
    if(!check.ok)throw Error()
    result=await check.json()
  }catch{return reject('Verification unavailable. Try again shortly.',403)}
  if(!accepts(result,host,config.test,station,metres,version,pin,reversing))return reject('Verification failed or expired. Please try again.',403)
  const now=Date.now()
  try{
    const current=await readMap(env.CACHE,now)
    const site=current?.sites.find(s=>s.id===station&&present(s,now)&&!s.until)
    if(!current||current.outdated)return reject('Wait for fresh repeater data before editing.',503)
    if(!site)return reject('Choose a current fixed repeater.',409)
    if(distance([site.lon,site.lat],[lon,lat])>=LOCATION_CHANGE)return reject('This repeater has moved. Refresh the map to check its new position.',409)
    const db=env.HEIGHTS
    const raw=await db.prepare('SELECT '+publicFields+',receipt,prior FROM antennas WHERE station=?').bind(station).first<Stored>()
    const old=raw?publicRow(raw):undefined
    if((old?.changed??0)!==version)return reject('The site changed. Refresh the map before publishing.',409)
    const row:Correction={station,metres,pin,changed:now,lon:site.lon,lat:site.lat}
    const before=values(annotate(site,old))
    if(reversing){
      if(!raw?.receipt||!raw.prior||version<=now-hour||await digest(String(undo))!==raw.receipt)
        return reject('Undo is only available to the last publisher for one hour.',403)
      const prior:Values=JSON.parse(raw.prior)
      if(!adjustmentValid(prior.metres)||!pinValid(prior.pin,[site.lon,site.lat]))
        return reject('The original position has changed. Check the latest site details.',409)
      const result=await db.prepare(undoChange).bind(prior.metres,prior.pin?JSON.stringify(prior.pin):null,
        site.lon,site.lat,now,station,version,raw.receipt,now-hour).run()
      if(result.meta.changes<1)return reject('This edit is no longer current.',409)
      return reply({...row,metres:prior.metres,pin:prior.pin})
    }
    if(!pinValid(pin,[site.lon,site.lat]))return reject('Keep the pin within 150 m of the current reported position.')
    if(!samePin(before.pin,pin)){
      if(confirmLocation!==true)return reject('Confirm that you have permission to publish the location.',403)
    }else if(before.metres===metres)return reply({...row,changed:version,unchanged:true})

    // Neither client identifiers nor addresses are returned or stored. A
    // salted network digest has only a one-hour use in the rate ledger.
    const salt=await db.prepare('SELECT salt FROM installation WHERE singleton=1').first<string>('salt')
    if(!salt||!ip&&!config.test)return reject('Cannot check publishing limits. Please retry later.',503)
    const actor=await digest(salt+'|'+(ip??'development'))
    const key=crypto.randomUUID(),proof=await digest(key)
    const [change]=await db.batch([
      db.prepare(saveHeight).bind(...saveParams(row,version,proof,JSON.stringify(before),actor)),
      db.prepare(logPublication).bind(actor,station,proof)
    ])
    // D1 can count the journal trigger too. A stale or blocked write changes zero rows.
    if(change.meta.changes<1){
      const count=await db.prepare('SELECT COUNT(*) AS n FROM publication WHERE actor=? AND published>?')
        .bind(actor,now-hour).first<number>('n')
      if((count??0)>=hourLimit)return reject('Five edits published from this connection in the last hour. You can still preview or undo.',429)
      return reject('Another edit or today’s regional limit prevented publication. Refresh and try again later.',409)
    }
    return reply({...row,undo:key})
  }catch{return reject('Unable to save this change. Please try again.',503)}
}

export async function archiveDay(db:D1Database,directory:Snapshot,now:number,{rows,captured}:Awaited<ReturnType<typeof archiveInputs>>){
  if(!needsSnapshot(directory,now,rows,captured))return
  const sites=dailySites(directory,now,rows)
  if(!sites.length)return
  await db.prepare(writeDay).bind(dayOf(now),now,JSON.stringify(sites)).run()
}
