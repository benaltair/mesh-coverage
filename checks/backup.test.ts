import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DAY,dayOf} from '../src/model/geo.ts'
import {backupReports,historyTtl,tiers,type Checkpoint} from '../edge/backup.ts'
import type {Store} from '../edge/ridgeline.ts'

const now=Date.parse('2026-12-24T13:00:00Z')
const report={station:'0000000000000001',metres:12,changed:now-5,lon:-123.7,lat:48.7,pin:'[-123.7001,48.7]',receipt:'private',prior:'private'}
function fixture(){
  const files=new Map<string,{body:string;until:number}>()
  let time=now,reads=0,writes=0
  const store:Store={
    get:async key=>{reads++;return files.get(key)?.body??null},
    put:async (key,body,opts)=>{
      assert.ok(opts)
      assert.ok(!files.has(key),'keep existing recovery points')
      files.set(key,{body,until:time+opts.expirationTtl*1000})
      writes++
    }
  }
  return {files,store,counts:()=>[reads,writes],clock(t:number){
    time=t
    for(const [key,v] of files)if(v.until<=t)files.delete(key)
  }}
}

test('unchanged community reports use three initial writes and no repeated I/O all day',async()=>{
  const {store,files,counts}=fixture()
  const start=now-6*3600000
  let prior:Checkpoint|undefined
  for(let k=0;k<96;k++){
    const next=await backupReports(store,[report],start+k*900000,prior)
    if(next)prior=next
  }
  assert.deepEqual(counts(),[3,3])
  const daily=files.get('community-v1/daily/2026-12-24')!
  assert.deepEqual(JSON.parse(daily.body),{format:1,captured:start,reports:[
    {station:report.station,lon:report.lon,lat:report.lat,pin:[-123.7001,48.7],metres:12,changed:report.changed}
  ]})
  const edit={...report,changed:now+1,metres:18}
  const next=await backupReports(store,[edit],now+2,prior)
  assert.ok(next)
  assert.deepEqual(counts(),[3,4])
  assert.equal(JSON.parse([...files.values()].at(-1)!.body).reports[0].metres,18)
  assert.equal(JSON.parse(daily.body).reports[0].metres,12)
  await backupReports(store,[edit],now+3) // lost marker, snapshots already exist
  assert.deepEqual(counts(),[6,4])
})

test('calendar retention spans year boundaries and recovers after missed first days',async()=>{
  const {store,clock,files}=fixture()
  let prior:Checkpoint|undefined
  for(let day=0;day<450;day++){
    const t=now+day*DAY
    clock(t)
    if(day===8||day===11)continue // Jan 1 and Monday, Jan 4
    prior=await backupReports(store,[report],t,prior)
    if(day===12){
      assert.ok(files.has('community-v1/monthly/2027-01'))
      assert.ok(files.has('community-v1/weekly/2027-01-04'))
    }
  }
  const count=(tier:string)=>[...files.keys()].filter(k=>k.includes('/'+tier+'/')).length
  assert.equal(count('daily'),14)
  assert.ok(count('weekly')>=5&&count('weekly')<=7)
  assert.ok(count('monthly')>=12&&count('monthly')<=15)
  assert.deepEqual(tiers(dayOf(now)).map(t=>t.ttl/86400),[14,42,400])
  assert.deepEqual(['2027-01-01','2027-01-04','2027-01-05'].map(d=>historyTtl(dayOf(Date.parse(d+'T13:00Z')))/86400),[400,42,14])
})

test('a partial KV failure can be retried without overwriting the completed tier',async()=>{
  const {store,files}=fixture()
  const failed={...store,put:async (...args:Parameters<Store['put']>)=>{
    if(args[0].includes('/weekly/'))throw Error('temporary')
    return store.put(...args)
  }}
  await assert.rejects(backupReports(failed,[report],now),/temporary/)
  assert.equal(files.size,1)
  const next=await backupReports(store,[report],now+900000)
  assert.ok(next)
  assert.equal(files.size,3)
  assert.equal(JSON.parse([...files.values()][0].body).captured,now)
})
