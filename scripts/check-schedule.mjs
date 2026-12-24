// Exercise the built Worker with disposable bindings. All network requests
// terminate inside this process, and the directory is entirely synthetic.
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {revisionStatements} from '../edge/revision-sql.ts'
import {restoreStatement,undoPlan} from '../scripts/recovery.ts'

const base=Date.now()
function node(i) {
  return {
    publicKey:i.toString(16).toUpperCase().padStart(16,'0')+'B'.repeat(48),
    name:'Sample '+i+' ⛰️',role:'Repeater',hasLocation:true,gpsSuspect:false,
    latitude:48.70+i/5000,longitude:-123.70,
    firstSeen:new Date(base-86400000).toISOString(),lastSeen:new Date(base-6000).toISOString(),
    // Force more than one native read and ensure extra fields never persist.
    extra:'x'.repeat(1000)
  }
}
const rows=Array.from({length:340},(_,i)=>node(i+1))
rows.push({...node(500),role:'Companion'},{...node(501),name:'trUckPEter'})
let requests=0
const mf=new Miniflare(convertV4MiniflareOptions({unsafeInspectDurableObjects:true,workers:[{
  name:'coverage',modules:true,scriptPath:'.cloudflare/output/v1/workers/default/bundle/index.js',
  compatibilityDate:'2026-12-24',kvNamespaces:['CACHE'],d1Databases:['HEIGHTS'],
  additionalUnboundDurableObjects:[{className:'DirectoryRefresh',useSQLite:true}],
  outboundService:async req=>{
    assert.equal(req.url,'https://ridgeline.meshbc.ca/api/nodes')
    requests++
    if(requests===7){
      // Oversized, chunked, and syntactically valid. The byte guard must
      // reject the body even when no Content-Length was sent.
      return new Response(new ReadableStream({
        start(c){
          const bytes=new TextEncoder()
          for(let i=0;i<65;i++)c.enqueue(bytes.encode(' '.repeat(65536)))
          c.enqueue(bytes.encode(JSON.stringify(rows)))
          c.close()
        }
      }))
    }
    if(requests===1){
      // Split a UTF-8 character across two native readAtLeast buffers.
      const payload=JSON.stringify(rows)
      const before=Buffer.byteLength(payload.slice(0,payload.indexOf('⛰')))
      return new Response(' '.repeat(384*1024-before-1)+payload)
    }
    return Response.json(rows)
  }
}]}))

try{
  const db=await mf.getD1Database('HEIGHTS','coverage')
  for(const name of readdirSync('migrations').filter(s=>s.endsWith('.sql')).sort()){
    const raw=readFileSync('migrations/'+name,'utf8')
    const sql=name==='0005_revisions.sql'?revisionStatements(raw):raw.replace(/^--.*$/gm,'').split(';').map(f=>f.trim()).filter(Boolean)
    for(const stmt of sql)await db.prepare(stmt).run()
  }
  const worker=await mf.getWorker('coverage')
  let cursor=base-6*900000
  const deliver=async scheduledTime=>{
    const scheduled=await worker.scheduled({cron:'*/15 * * * *',scheduledTime})
    assert.equal(scheduled.outcome,'ok')
  }
  const tick=async(copies=1)=>{
    cursor+=900000
    await Promise.all(Array.from({length:copies},()=>deliver(cursor)))
    const {captured,sites}=await db.prepare('SELECT captured,sites FROM coverage_days ORDER BY day DESC LIMIT 1').first()
    return {captured,sites:JSON.parse(sites)}
  }
  const baseline=await tick(2)
  assert.equal(requests,1,'concurrent deliveries should share a single poll')
  assert.equal(baseline.sites.length,340)
  assert.ok(baseline.sites.every(s=>!s.extra&&!s.keySuffix))
  assert.equal(baseline.sites[0].name,rows[0].name)
  assert.equal(baseline.sites.at(-1).name,rows[339].name)
  await mf.unsafeEvictDurableObject('coverage','DirectoryRefresh',{name:'ridgeline.meshbc.ca'})
  await deliver(cursor)
  await deliver(cursor-900000)
  assert.equal(requests,1,'ignore duplicate and late deliveries')
  const same=await tick()
  assert.equal(same.captured,baseline.captured)

  const site=rows[0],key=site.publicKey.slice(0,16)
  await db.prepare('INSERT INTO antennas (station,height_m,lon,lat,changed,day,edits) VALUES(?,54,?,?,?,1,1)')
    .bind(key,site.longitude,site.latitude,Date.now()).run()
  const edited=await tick()
  assert.ok(edited.captured>same.captured)
  assert.equal(edited.sites.find(s=>s.id===key).height,54)
  rows.push(node(341))
  const added=await tick()
  assert.equal(added.sites.length,341)
  assert.ok(added.captured>edited.captured)
  // A station can become mobile or leave the directory. A report for its
  // old position must never be applied to a distant replacement.
  site.latitude+=.025
  rows[1].name='Sample 🚙'
  rows.pop()
  const moved=await tick()
  assert.equal(moved.sites.length,339)
  const relocated=moved.sites.find(s=>s.id===key)
  assert.equal(relocated.lat,site.latitude)
  assert.equal(relocated.height,undefined)
  assert.ok(!moved.sites.some(s=>s.name===rows[1].name))
  rows.reverse()
  const stable=await tick()
  assert.deepEqual(stable,moved)
  assert.equal(requests,6)
  const cache=await mf.getKVNamespace('CACHE','coverage')
  const copies=await cache.list({prefix:'community-v1/'})
  assert.equal(copies.keys.length,4,'one snapshot per tier plus a single changed checkpoint')
  const editKey=copies.keys.find(k=>k.name.includes('/changes/')).name
  const reports=JSON.parse(await cache.get(editKey)).reports
  assert.equal(reports.length,1)
  assert.equal(reports[0].metres,54)
  assert.equal(reports[0].station,key)
  assert.equal((await db.prepare('SELECT count(*) AS n FROM antenna_revisions').first()).n,1)
  const prior=await cache.get('timeline-v1')
  const failed=await worker.scheduled({cron:'*/15 * * * *',scheduledTime:cursor+900000})
  assert.equal(failed.outcome,'exception')
  assert.equal(requests,7)
  assert.equal((await db.prepare('SELECT MAX(captured) AS time FROM coverage_days').first()).time,stable.captured)
  assert.equal(await cache.get('timeline-v1'),prior)
  await mf.unsafeEvictDurableObject('coverage','DirectoryRefresh',{name:'ridgeline.meshbc.ca'})
  await deliver(cursor+900000)
  assert.equal(requests,8,'failed tick stays retryable')
  await deliver(cursor+900000)
  assert.equal(requests,8)
  // Run an actual moderation round trip in disposable D1. A fresh report
  // can be reset, an old preview fails closed, and the reset can be reversed.
  const revisions=async()=> (await db.prepare('SELECT * FROM antenna_revisions ORDER BY id').all()).results
  async function apply(plan){
    const {sql,params}=restoreStatement(plan)
    return (await db.prepare(sql).bind(...params).all()).results
  }
  const [reset]=undoPlan(await revisions(),[1])
  assert.equal((await apply(reset)).length,1)
  assert.equal((await apply(reset)).length,0)
  const restored=await revisions()
  assert.equal(restored[1].kind,'restore')
  assert.equal(restored[1].metres,null)
  assert.equal((await apply(undoPlan(restored,[2])[0])).length,1)
  const final=await db.prepare('SELECT height_m,prior,receipt FROM antennas WHERE station=?').bind(key).first()
  assert.deepEqual(final,{height_m:54,prior:null,receipt:null})
  console.log('Verified seven refreshes, expiry of duplicate work, failed poll recovery, three backup tiers, a change copy and a reversible guarded restore.')
}finally{await mf.dispose()}
