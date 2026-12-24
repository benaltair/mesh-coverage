// Exercise the built Worker with disposable bindings. All network requests
// terminate inside this process, and the directory is entirely synthetic.
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'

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
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
  name:'coverage',modules:true,scriptPath:'.cloudflare/output/v1/workers/default/bundle/index.js',
  compatibilityDate:'2026-12-24',kvNamespaces:['CACHE'],d1Databases:['HEIGHTS'],
  outboundService:async req=>{
    assert.equal(req.url,'https://ridgeline.meshbc.ca/api/nodes')
    requests++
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
    const sql=readFileSync('migrations/'+name,'utf8').replace(/^--.*$/gm,'').split(';').map(f=>f.trim()).filter(Boolean)
    for(const stmt of sql)await db.prepare(stmt).run()
  }
  const worker=await mf.getWorker('coverage')
  const tick=async()=>{
    const scheduled=await worker.scheduled({cron:'*/15 * * * *'})
    assert.equal(scheduled.outcome,'ok')
    const {captured,sites}=await db.prepare('SELECT captured,sites FROM coverage_days ORDER BY day DESC LIMIT 1').first()
    return {captured,sites:JSON.parse(sites)}
  }
  const baseline=await tick()
  assert.equal(baseline.sites.length,340)
  assert.ok(baseline.sites.every(s=>!s.extra&&!s.keySuffix))
  assert.equal(baseline.sites[0].name,rows[0].name)
  assert.equal(baseline.sites.at(-1).name,rows[339].name)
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
  console.log('Verified six scheduled refreshes including a split UTF-8 name, a correction, a new site, relocation, filtering, removal and stable reordering.')
}finally{await mf.dispose()}
