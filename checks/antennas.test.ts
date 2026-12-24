import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {publicFields,saveHeight,mergeCorrections,logPublication,saveParams,publicRow,undoChange} from '../edge/antenna-store.ts'
import {revisionStatements} from '../edge/revision-sql.ts'
import {writeDay,dailySites,needsSnapshot} from '../edge/days.ts'
import {makeTrial,toSite,readPlans} from '../src/model/planning.ts'
import {accepts} from '../edge/siteverify.ts'
import {adjustmentValid,annotate,contextOf,hour,hourLimit,maxUpdates,pinValid,limitMove,reported,values,stories} from '../src/model/antenna.ts'
import {nativeKey} from '../src/model/archive.ts'
import {DAY,distance,infrastructure,present,type LL} from '../src/model/geo.ts'

const site={id:'1234567812345678',lat:48.7,lon:-123.6,name:'mobile',first:1,last:4}
const c={station:site.id,metres:15,lat:site.lat,lon:site.lon,changed:Date.now()}

test('only car designations exclude fixed coverage, independent of the word mobile',()=>{
 assert.ok(present(site,4))
 assert.ok(infrastructure({...site,name:'Mobile Harbour'}))
 for(const car of ['🚙','🚘','🚗','🛻','🏎️'])assert.equal(present({...site,name:'Station '+car},4),false)
})
test('only whole metres 1 through 100 or explicit reset are accepted',()=>{
 for(const h of [1,2,4,30,31,50,54,100,null])assert.ok(adjustmentValid(h))
 for(const h of [-1,0,30.5,50.5,101,'',undefined,'4',[],false,NaN,Infinity])assert.ok(!adjustmentValid(h))
 assert.equal(stories(9),3)
 assert.equal(stories(54),18)
 assert.equal(stories(100),33)
})
test('a height correction stays at this location and cannot collide with archived predictions',()=>{
 const edited=annotate(site,c)
 assert.equal(edited.height,15)
 assert.equal(nativeKey(site),nativeKey({...site,height:4}))
 assert.notEqual(nativeKey(site),nativeKey(edited))
 assert.notEqual(nativeKey({...site,height:16}),nativeKey(edited))
 assert.equal(annotate({...site,lat:48.701},c).height,undefined)
 assert.equal(annotate({...site,lat:48.70005},c).height,15)
 assert.equal(annotate(edited,{...c,metres:null}).height,undefined)
 const snapshot=mergeCorrections({sites:[site,{...site,id:site.id+'.1'}]},[c])
 assert.equal(snapshot.heightVersion,c.changed)
 assert.equal(snapshot.sites[0].height,15)
 assert.equal(snapshot.sites[1].height,undefined)
})
test('production requires a successful verification bound to this host, action, station, value and revision',()=>{
 const host='mesh.cowichan.org'
 const valid={success:true,hostname:host,action:'antenna_height',cdata:contextOf(site.id,12,0)}
 assert.ok(accepts(valid,host,false,site.id,12,0))
 for(const change of [{hostname:'example.com'},{action:''},{success:false},{success:undefined},{cdata:contextOf(site.id,null,0)}]){
  assert.ok(!accepts({...valid,...change},host,false,site.id,12,0))
 }
 assert.ok(!accepts(null,host,false,site.id,12,0))
 assert.ok(!accepts(valid,host,false,site.id,12,1))
 assert.ok(!accepts(valid,host,false,site.id,11,0))
 assert.ok(!accepts(valid,host,false,'1234567890123456',12,0))
 assert.ok(!accepts(valid,'localhost',false,site.id,12,0))
 const dev={success:true,hostname:'example.com'}
 assert.ok(!accepts(dev,host,true,site.id,12,0))
 assert.ok(accepts(dev,'127.0.0.1',true,site.id,12,0))
})
test('positions never drift beyond the published 150 metre radius',()=>{
 const origin=reported(site)
 assert.ok(pinValid([site.lon,site.lat+.00134],origin))
 assert.equal(pinValid([site.lon,site.lat+.00136],origin),false)
 for(let i=0;i<500;i++){
   const p:LL=[site.lon+.05*Math.cos(i),site.lat+.03*Math.sin(i)]
   assert.ok(!pinValid(p,origin))
   const limited=limitMove(origin,p)
   assert.ok(pinValid(limited,origin))
   assert.ok(Math.abs(distance(limited,origin)-150)<.25)
   const edited=annotate(site,{...c,pin:limited})
   assert.deepEqual(reported(edited),origin)
   assert.deepEqual(values(edited).pin,limited)
   assert.deepEqual(reported(annotate(edited,{...c,pin:null})),origin)
 }
 for(const p of [[],['1','0'],new Date(),[0,0],[NaN,3],[0,-123,3]])assert.ok(!pinValid(p,origin))
 const moved=annotate({...site,lat:site.lat+.1},{...c,pin:origin})
 assert.equal(moved.height,undefined)
 assert.equal(moved.reported,undefined)
})

test('a verified location and an undo cannot be substituted for another kind of publication',()=>{
 const host='mesh.cowichan.org',pin:LL=[-123.6001,48.7]
 const token={success:true,hostname:host,action:'antenna_height',cdata:contextOf(site.id,11,0,pin)}
 assert.ok(accepts(token,host,false,site.id,11,0,pin))
 assert.ok(!accepts(token,host,false,site.id,11,0,[-123.6002,48.7]))
 assert.ok(!accepts(token,host,false,site.id,11,0,null))
 assert.ok(!accepts(token,host,false,site.id,11,0,pin,true))
 const row=publicRow({...c,pin:JSON.stringify(pin),receipt:'private',prior:'private'})
 assert.deepEqual(row.pin,pin)
 assert.ok(!JSON.stringify(row).includes('private'))
})
function migrateRevisions(db:DatabaseSync){
 const sql=readFileSync('migrations/0005_revisions.sql','utf8')
 for(const stmt of revisionStatements(sql))db.prepare(stmt).run()
}
function storage(revisions=true){
 const db=new DatabaseSync(':memory:')
 for(const file of ['0001_antennas.sql','0002_planning.sql','0003_height.sql','0004_archive.sql'])db.exec(readFileSync('migrations/'+file,'utf8'))
 if(revisions)migrateRevisions(db)
 const save=db.prepare(saveHeight),log=db.prepare(logPublication),undo=db.prepare(undoChange)
 let serial=0
 function change(station:string,h:number|null,ts:number,last:number,actor='one'){
   const ticket='attempt'+(++serial)
   const vals=saveParams({...c,station,metres:h,changed:ts},last,ticket,'{}',actor)
   const changed=Number(save.run(Object.fromEntries(vals.map((n,i)=>['?'+(i+1),n]))).changes)
   assert.equal(Number(log.run({'?1':actor,'?2':station,'?3':ticket}).changes),changed)
   return changed
 }
 function reverse(prior:string,ts:number,version:number){
   return Number(undo.run({'?1':null,'?2':null,'?3':c.lon,'?4':c.lat,'?5':ts,'?6':site.id,
     '?7':version,'?8':prior,'?9':ts-hour}).changes)
 }
 return {db,change,reverse}
}
const t=DAY*101+10*3600_000
test('the revision baseline preserves legacy height and pin once, excluding credentials and cleanup',()=>{
 const {db,change}=storage(false)
 const pin=JSON.stringify([-123.6001,48.7])
 db.prepare('INSERT INTO antennas(station,metres,lon,lat,changed,day,edits,pin,receipt,prior) VALUES(?,?,?,?,?,?,?,?,?,?)')
   .run(site.id,25,c.lon,c.lat,t,101,1,pin,'temporary','private')
 migrateRevisions(db)
 assert.deepEqual({...db.prepare('SELECT * FROM antenna_revisions').get()},
   {id:1,station:site.id,metres:25,lon:c.lon,lat:c.lat,changed:t,pin,kind:'baseline'})
 assert.equal(db.prepare('SELECT receipt FROM antennas').get()?.receipt,'temporary')
 db.exec('UPDATE antennas SET receipt=NULL,prior=NULL')
 db.exec('UPDATE antennas SET metres=metres,pin=pin')
 assert.equal(change(site.id,54,t+1,t-1),0)
 assert.equal(change(site.id,54,t+2,t),1)
 migrateRevisions(db)
 const rows=db.prepare('SELECT * FROM antenna_revisions ORDER BY id').all()
 assert.equal(rows.length,2)
 assert.deepEqual({...rows[1]},{id:2,station:site.id,metres:54,lon:c.lon,lat:c.lat,changed:t+2,pin:null,kind:'publish'})
 db.close()
})
test('same-day changes, undo, restore and deletion are distinct atomic public revisions',()=>{
 const {db,change,reverse}=storage()
 assert.equal(change(site.id,40,t,0),1)
 assert.equal(reverse('attempt1',t+1,t),1)
 assert.equal(reverse('attempt1',t+2,t+1),0)
 assert.equal(change(site.id,80,t+3,t+1),1)
 const pin=JSON.stringify([-123.5999,48.7])
 const restore=db.prepare(`INSERT INTO antennas(station,height_m,lon,lat,changed,day,edits,pin,prior)
   VALUES(?,30,?,?,?,101,1,?,'restore') ON CONFLICT(station) DO UPDATE SET
   height_m=excluded.height_m,pin=excluded.pin,changed=excluded.changed,prior='restore',receipt=NULL`)
 const verifyRestore=()=>{
   assert.deepEqual({...db.prepare('SELECT pin,receipt,prior FROM antennas').get()},{pin,receipt:null,prior:null})
 }
 restore.run(site.id,c.lon,c.lat,t+4,pin)
 verifyRestore()
 db.exec('DELETE FROM antennas')
 const next=Date.now()+100
 restore.run(site.id,c.lon,c.lat,next,pin)
 verifyRestore()
 const rows=db.prepare('SELECT * FROM antenna_revisions ORDER BY id').all()
 assert.deepEqual(rows.map(r=>[r.kind,r.metres,r.pin]),[
   ['publish',40,null],['undo',null,null],['publish',80,null],['restore',30,pin],['delete',null,null],['restore',30,pin]
 ])
 assert.ok(Number(rows[4].changed)>t+4)
 // A failed journal write must roll back the corresponding report.
 db.exec("CREATE TRIGGER refuse_insert BEFORE INSERT ON antenna_revisions BEGIN SELECT RAISE(ABORT,'full'); END")
 assert.throws(()=>change(site.id,48,next+1,next),/full/)
 assert.equal(db.prepare('SELECT height_m FROM antennas').get()?.height_m,30)
 db.close()
})
test('actual D1 query rejects races, gives the latest publisher a one-time undo, and enforces a rolling hourly budget',()=>{
 const {db,change,reverse}=storage()
 const k=site.id
 assert.throws(()=>change(k,101,t,0))
 assert.equal(change(k,11,t,0),1)
 assert.equal(change(k,12,t,0),0)
 assert.equal(change(k,13,t+20,t),1)
 assert.equal(reverse('attempt2',t+30,t),0)
 assert.equal(reverse('invalid',t+31,t+20),0)
 for(let i=2;i<hourLimit;i++)assert.equal(change(k,8+i,t+20*i,t+20*(i-1)),1)
 assert.equal(change(k,7,t+200,t+80),0)
 assert.equal(change(k,7,t+hour-1,t+80),0)
 assert.equal(reverse('attempt7',t+300,t+80),1)
 assert.equal(reverse('attempt7',t+301,t+300),0)
 assert.equal(db.prepare('SELECT '+publicFields+' FROM antennas').get()?.metres,null)
 assert.equal(change(k,7,t+500,t+300),0)
 assert.equal(change(k,7,t+hour,t+300),1)
 assert.equal(change(k,8,t+hour+1,t+hour),0)
 assert.equal(change(k,8,t+hour+2,t+hour,'second'),1)
 assert.equal(reverse('attempt13',t+2*hour+2,t+hour+2),0)
 db.close()
})
test('the regional cap and Pacific day boundary are independent of different visitor connections',()=>{
 const {db,change}=storage()
 for(let i=0;i<maxUpdates;i++)assert.equal(change(i.toString().padStart(16,'0'),4,t+i,0,'visitor'+i),1)
 assert.equal(change(site.id,15,t+hour,0,'fresh'),0)
 assert.equal(change(site.id,15,t+DAY,0,'fresh'),1)
 assert.equal(db.prepare('SELECT edits FROM antennas WHERE station=?').get(site.id)?.edits,1)
 db.close()
})

test('migrating in place keeps the height and undo proof for an existing report',()=>{
 const db=new DatabaseSync(':memory:')
 for(const file of ['0001_antennas.sql','0002_planning.sql'])db.exec(readFileSync('migrations/'+file,'utf8'))
 db.prepare('INSERT INTO antennas(station,metres,lon,lat,changed,day,edits,receipt,prior) VALUES(?,?,?,?,?,?,?,?,?)')
   .run(site.id,30,site.lon,site.lat,t,1,1,'active','{}')
 db.exec(readFileSync('migrations/0003_height.sql','utf8'))
 const get=()=>db.prepare('SELECT '+publicFields+',receipt,prior FROM antennas').get()
 assert.equal(get()?.metres,30)
 assert.equal(get()?.receipt,'active')
 assert.equal(get()?.prior,'{}')
 assert.throws(()=>db.prepare('UPDATE antennas SET height_m=54').run())
 assert.equal(db.prepare(undoChange).run({'?1':4,'?2':null,'?3':site.lon,'?4':site.lat,'?5':t+1,'?6':site.id,
  '?7':t,'?8':'active','?9':t-hour}).changes,1)
 assert.equal(get()?.metres,4)
 db.close()
})
test('new heights include high rises and preserve explicit reset',()=>{
 const {db,change}=storage()
 let last=0
 for(const [i,h] of [54,100,null,1].entries()){
   assert.equal(change(site.id,h,t+i,last),1)
   assert.equal(db.prepare('SELECT '+publicFields+' FROM antennas').get()?.metres,h)
   last=t+i
 }
 db.close()
})
test('daily archive keeps the last public sites per day without private metadata',()=>{
 const {db}=storage()
 const current={...site,first:t-5000,last:t}
 const rows=[{...c,metres:54,pin:JSON.stringify([-123.6001,48.7]),prior:'sensitive',receipt:'secret'}]
 const directory={sites:[current,{...current,local:true},{...current,name:'🚗'},{...current,until:t-1},
   {...current,id:'expired',last:t-10*DAY}],time:t,editKey:'secret'}
 const active=dailySites(directory,t,rows)
 assert.deepEqual(active,[{...current,reported:[site.lon,site.lat],height:54,lon:-123.6001}])
 const store=(day:number,at:number,sites:string)=>db.prepare(writeDay).run({'?1':day,'?2':at,'?3':sites})
 store(101,t-1,'[]')
 store(101,t,JSON.stringify(active))
 assert.equal(store(101,t-1,'[]').changes,0)
 store(102,t+DAY,'[]')
 assert.equal(db.prepare('SELECT count(*) AS n FROM coverage_days').get()?.n,2)
 assert.deepEqual(JSON.parse(String(db.prepare('SELECT sites FROM coverage_days WHERE day=101').get()?.sites)),active)
 db.close()
})
test('local preview reload keeps tall private placements, rejects duplicate or invalid records',()=>{
 const a={...makeTrial([site.lon,site.lat],4),metres:100}
 const b={...makeTrial([site.lon,site.lat],5),metres:54,on:false}
 const invalid=[{metres:null},{metres:101},{point:[0,0]},{id:site.id},{number:-2}]
 const items=[a,b,a,...invalid.map(p=>({...makeTrial([site.lon,site.lat],8),...p}))]
 const parsed=readPlans({getItem:()=>JSON.stringify({items,enabled:false})})
 assert.deepEqual(parsed,{items:[a,b],enabled:false,next:6})
 assert.equal(toSite(a).local,true)
 assert.equal(toSite(b).height,54)
 for(const mock of [()=>'{',()=>{throw Error('unavailable')}]){
   assert.deepEqual(readPlans({getItem:mock}),{items:[],enabled:true,next:1})
 }
})

test('daily archive skips duplicate writes but retains updates, undo and same-day expiry',()=>{
 const now=Date.UTC(2026,11,24,12)
 const row={...c,changed:now-4000,pin:null}
 const snapshot={time:now-3000,sites:[{...site,last:now-9000}]}
 assert.equal(needsSnapshot(snapshot,now,[row],0),true)
 assert.equal(needsSnapshot(snapshot,now,[row],now-2000),false)
 assert.equal(needsSnapshot(snapshot,now,[row],now-3500),true)
 assert.equal(needsSnapshot(snapshot,now,[{...row,changed:now-500,metres:null}],now-2000),true)
 const expired={...snapshot,sites:[{...site,last:now-7*DAY-500}]}
 assert.equal(needsSnapshot(expired,now,[row],now-2000),true)
 const justStarted={...snapshot,sites:[{...site,first:now-1000,last:now}]}
 assert.equal(needsSnapshot(justStarted,now,[row],now-2000),true)
 assert.equal(needsSnapshot({...snapshot,outdated:true},now,[],0),false)
 assert.equal(needsSnapshot(snapshot,now+DAY,[],0),false)
})
