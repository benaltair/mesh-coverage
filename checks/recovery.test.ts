import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {undoPlan,restoreStatement,type Restore,type Revision} from '../scripts/recovery.ts'
import {publicFields,type Stored} from '../edge/antenna-store.ts'

const a='0123456789ABCDEF',b='ABA0000000000000'
const pin='[-123.6001,48.701]'
const sample:Stored={station:a,metres:24,lon:-123.6,lat:48.7,changed:1234567890000,pin}
const edit=(id:number,kind='publish',station=a):Revision=>({...sample,station,id,kind,changed:sample.changed+id})
function database(){
  const db=new DatabaseSync(':memory:')
  for(const name of readdirSync('migrations').filter(s=>s.endsWith('.sql')).sort()){
    db.exec(readFileSync('migrations/'+name,'utf8'))
  }
  return db
}
const history=(db:DatabaseSync)=>db.prepare('SELECT * FROM antenna_revisions ORDER BY id').all() as unknown as Revision[]
function apply(db:DatabaseSync,plan:Restore){
  const {sql,params}=restoreStatement(plan)
  return db.prepare(sql).get(...params)
}

test('only an explicit suffix of edits per station can be undone',()=>{
  const rows=[{...edit(1,'baseline'),receipt:'private'},edit(2),edit(3,'publish',b),edit(4,'undo'),edit(5,'restore')]
  assert.throws(()=>undoPlan(rows,[1,2,4,5]),/baseline/)
  assert.throws(()=>undoPlan(rows,[42]),/Unknown revision/)
  assert.throws(()=>undoPlan(rows,[3,2]),/later revision 4/)
  assert.throws(()=>undoPlan(rows,[2,5]),/later revision 4/)
  for(const ids of [[],[3,3],[0],[1.1],[-1]])assert.throws(()=>undoPlan(rows,ids))
  assert.throws(()=>undoPlan([...rows].reverse(),[5]))
  const [plan]=undoPlan(rows,[4,5,2])
  assert.deepEqual(plan,{station:a,expectedId:5,before:{...sample,changed:sample.changed+5},after:{...sample,changed:sample.changed+1}})
  const plans=undoPlan(rows,[3,5])
  assert.equal(plans.length,2)
  assert.deepEqual(plans.find(p=>p.station===b)?.after,{...sample,station:b,changed:sample.changed+3,metres:null,pin:null})
  const [reset]=undoPlan([edit(1,'delete'),edit(2)],[2])
  assert.equal(reset.after.pin,null)
  assert.equal(reset.after.metres,null)
})

test('a restore reverses only selected public fields, preserving edit limits and recording another revision',()=>{
  const db=database()
  const future=Date.now()+30000
  const insert=db.prepare('INSERT INTO antennas(station,metres,lon,lat,changed,pin,day,edits) VALUES(?,24,?,?,?,?,42,7)')
  insert.run(a,sample.lon,sample.lat,sample.changed,pin)
  insert.run(b,sample.lon,sample.lat,future,pin)
  db.prepare(`UPDATE antennas SET metres=NULL,height_m=99,pin=NULL,changed=changed+1,
    receipt='temporary',prior='original' WHERE station=?`).run(a)
  const [plan]=undoPlan(history(db),[3])
  const result=apply(db,plan)!
  assert.equal(result.station,a)
  assert.ok(Number(result.changed)>future)
  assert.deepEqual({...db.prepare('SELECT '+publicFields+',receipt,prior,day,edits FROM antennas WHERE station=?').get(a)},
    {...sample,changed:result.changed,receipt:null,prior:null,day:42,edits:7})
  assert.equal(db.prepare('SELECT changed FROM antennas WHERE station=?').get(b)?.changed,future)
  assert.equal(apply(db,plan),undefined)
  const revisions=history(db)
  assert.deepEqual(revisions.map(r=>r.kind),['publish','publish','publish','restore'])
  const [reverse]=undoPlan(revisions,[4])
  assert.equal(reverse.after.metres,99)
  assert.equal(reverse.after.pin,null)
  assert.ok(apply(db,reverse))
  assert.equal(db.prepare('SELECT height_m FROM antennas WHERE station=?').get(a)?.height_m,99)
  db.close()
})

test('the revision and current report guards each prevent a stale write',()=>{
  const db=database()
  const fresh={station:a,expectedId:0,before:null,after:sample}
  assert.ok(apply(db,fresh))
  const [first]=history(db)
  const reset=undoPlan([first],[first.id])[0]
  assert.equal(apply(db,fresh),undefined)
  assert.equal(apply(db,{...reset,before:{...first,changed:first.changed-1}}),undefined)
  assert.equal(apply(db,{...reset,before:null}),undefined)
  db.exec('UPDATE antennas SET height_m=87')
  assert.equal(history(db)[1].changed,first.changed)
  assert.equal(apply(db,reset),undefined)
  assert.equal(db.prepare('SELECT height_m FROM antennas').get()?.height_m,87)
  db.exec('DELETE FROM antennas')
  assert.equal(apply(db,fresh),undefined)
  const [revive]=undoPlan(history(db),[3])
  assert.equal(revive.before,null)
  const result=apply(db,revive)!
  const rows=history(db)
  assert.ok(Number(result.changed)>rows[2].changed)
  assert.equal(rows[3].kind,'restore')
  assert.equal(rows[3].metres,87)
  assert.equal(db.prepare('SELECT prior FROM antennas').get()?.prior,null)
  db.close()
})

test('unsafe snapshot values and inconsistent station identifiers never reach SQL',()=>{
  const plan={station:a,expectedId:0,before:null,after:sample}
  for(const patch of [{metres:0},{metres:101},{metres:3.5},{pin:'{}'},{pin:'null'},{pin:'['},
    {pin:'[-123.6,48.71]'},{pin:'["-123.6",48.7]'},{station:b},{lat:0},{lon:NaN},{changed:-1}]){
    assert.throws(()=>restoreStatement({...plan,after:{...sample,...patch}}))
  }
  assert.throws(()=>restoreStatement({...plan,before:sample}))
  assert.throws(()=>restoreStatement({...plan,expectedId:-1}))
  assert.throws(()=>restoreStatement({...plan,station:'BAD',after:{...sample,station:'BAD'}}))
})

test('offline operator review is read-only and rejects unreviewed newer revisions',t=>{
  const root=mkdtempSync(join(tmpdir(),'mesh-recovery-test-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const log=join(root,'history.json'),copy=join(root,'snapshot.json')
  writeFileSync(log,JSON.stringify([edit(1,'baseline'),{...edit(2),metres:7}]))
  writeFileSync(copy,JSON.stringify({format:1,captured:sample.changed+1,reports:[{...sample,pin:JSON.parse(pin)}]}))
  const run=(...args:string[])=>spawnSync(process.execPath,['--experimental-strip-types','scripts/community.ts','--journal',log,...args],
    {encoding:'utf8',env:{}})
  const preview=run('undo','2')
  assert.equal(preview.status,0,preview.stderr)
  assert.match(preview.stdout,/metres: 7/)
  assert.match(preview.stdout,/metres: 24/)
  assert.match(preview.stdout,/Preview only/)
  assert.match(run('undo','2','--apply').stderr,/Only online/)
  assert.match(run('restore',a,'1','--snapshot',copy).stderr,/latest revision/)
  assert.match(run('restore',a,'2','--snapshot',copy).stdout,/Preview only/)
  assert.match(run('restore',b,'0','--snapshot',copy).stderr,/matching report/)
})
