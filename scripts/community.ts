// Operator-only recovery. No route or admin credentials are added to the map.
import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {restoreStatement,undoPlan,type Revision,type Restore} from './recovery.ts'
import {type Correction} from '../src/model/antenna.ts'
import {prefix} from '../edge/backup.ts'

const {values:flags,positionals:[action,...args]}=parseArgs({
  allowPositionals:true,options:{apply:{type:'boolean'},journal:{type:'string'},snapshot:{type:'string'}}
})
const load=(path:string)=>JSON.parse(readFileSync(path,'utf8'))
const token=process.env.CLOUDFLARE_API_TOKEN
const config=flags.journal?null:load('private/cloudflare.json')
const kv='/storage/kv/namespaces/'+config?.kvId

async function request(path:string,body?:unknown){
  if(!token||!config)throw Error('Use a scoped CLOUDFLARE_API_TOKEN or --journal with a private JSON export for offline review.')
  const response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+config.accountId+path,{
    method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined
  })
  if(!response.ok)throw Error('Cloudflare returned HTTP '+response.status+'. Check access and review history before retrying.')
  const result=await response.json()
  if(!result.success)throw Error('Cloudflare request failed. Review history before retrying.')
  return result
}
async function query(sql:string,params:(number|string|null)[]=[]){
  const response=await request('/d1/database/'+config.heightDb+'/query',{sql,params})
  const result=response.result?.[0]
  if(!result?.success||!Array.isArray(result.results))throw Error('D1 query failed. Check history before retrying.')
  return result.results
}
async function log():Promise<Revision[]>{
  if(flags.journal){
    const history=load(flags.journal)
    if(!Array.isArray(history))throw Error('Expected a JSON array of revisions, ordered oldest first.')
    return history
  }
  const history:Revision[]=[]
  for(;;){
    const rows=await query('SELECT id,station,kind,changed,metres,lon,lat,pin FROM antenna_revisions WHERE id>? ORDER BY id LIMIT 1000',[history.at(-1)?.id??0])
    history.push(...rows)
    if(rows.length<1000)return history
  }
}

function restoreFromCopy(history:Revision[],path:string,station:string,expectedId:number):Restore{
  const copy=load(path)
  if(copy.format!==1||!Number.isSafeInteger(copy.captured)||copy.captured>Date.now()+60000||!Array.isArray(copy.reports))
    throw Error('Invalid community snapshot.')
  const found=copy.reports.filter((row:Correction)=>row.station===station)
  if(found.length!==1||found[0].changed>copy.captured)throw Error('Expected a single matching report in this copy.')
  const latest=history.findLast(r=>r.station===station)
  if((latest?.id??0)!==expectedId)throw Error('The latest revision does not match. Review this station first.')
  const {metres,lon,lat,changed,pin}=found[0]
  return {station,expectedId,before:latest&&latest.kind!=='delete'?latest:null,
    after:{station,metres,lon,lat,changed,pin:pin===null?null:JSON.stringify(pin)}}
}

async function run(){
  if(flags.apply&&(flags.journal||!['restore','undo'].includes(action)))throw Error('Only online undo and restore commands accept --apply.')
  if(action==='backups'&&!args.length){
    let cursor=''
    do{
      const data=await request(kv+'/keys?'+new URLSearchParams({prefix,limit:'1000',...(cursor?{cursor}:{})}))
      for(const item of data.result)console.log(item.name,'expires',new Date(item.expiration*1000).toISOString())
      cursor=data.result_info?.cursor
    }while(cursor)
    return
  }
  if(action==='download'&&args.length===1&&/^community-v1\/(?:daily|weekly|monthly|changes)\/[0-9/-]+$/.test(args[0])){
    if(!config||!token)throw Error('Download requires Cloudflare KV read access.')
    const r=await fetch('https://api.cloudflare.com/client/v4/accounts/'+config.accountId+kv+'/values/'+encodeURIComponent(args[0]),{
      headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000),redirect:'error'
    })
    if(!r.ok)throw Error('KV download returned HTTP '+r.status)
    const copy=await r.json()
    if(copy.format!==1||!Array.isArray(copy.reports))throw Error('Invalid community snapshot.')
    console.log(JSON.stringify(copy))
    return
  }
  if(!['history','undo','restore'].includes(action))
    throw Error('Choose history [station], undo <revision IDs>, backups, download <key> or restore <station> <latest revision ID> --snapshot <file>.')
  const history=await log()
  if(action==='history'){
    if(args.length>1)throw Error('Use one station or omit it for all reports.')
    for(const r of history)if(!args.length||r.station===args[0].toUpperCase())
      console.log(r.id,new Date(r.changed).toISOString(),r.station,r.kind,r.metres===null?'default':r.metres+' m',r.pin??'original pin')
    return
  }
  if(action==='restore'&&(!flags.snapshot||args.length!==2))throw Error('Use restore <station> <latest revision ID> --snapshot <file>.')
  const plans=action==='undo'?undoPlan(history,args.map(Number)):[restoreFromCopy(history,flags.snapshot!,args[0].toUpperCase(),Number(args[1]))]
  const statements=plans.map(restoreStatement)
  for(const {station,expectedId,before,after} of plans){
    const view=(r:Restore['before'])=>r?{metres:r.metres,pin:r.pin,reported:[r.lon,r.lat]}:null
    console.log({station,expectedId,before:view(before),after:view(after)})
  }
  if(!flags.apply){console.log('Preview only. No changes made.');return}
  // A separate compare-and-swap per station protects intervening changes.
  for(const {sql,params} of statements){
    const rows=await query(sql,params)
    if(rows.length!==1)throw Error('Station changed. Stopped at '+params[0]+'. Review any earlier successful restores.')
    console.log('Restored',rows[0].station,new Date(rows[0].changed).toISOString())
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1})
