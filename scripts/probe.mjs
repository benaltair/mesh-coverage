import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Field,Tiles,Obstacles,plan,decode,radio,cellPitch} from '../src/model/field.ts'
import {merc,RANGE,TX,distance} from '../src/model/geo.ts'
const engine=await radio(readFileSync('src/model/radio.wasm'))
const terrain=new Tiles(async(z,x,y)=>decode(gunzipSync(readFileSync('public/terrain/v1/'+z+'/'+x+'-'+y+'.bin'))),200)
const cover=new Obstacles(async(z,x,y)=>gunzipSync(readFileSync('public/obstacles/v1/'+z+'/'+x+'-'+y+'.bin')),200)
const now=Date.now()
const {sites}=JSON.parse(readFileSync(process.argv[2]??'.work/site-live.json'))
const places=JSON.parse(readFileSync('public/places.json'))
const find=q=>sites.find(s=>s.name.toLowerCase().includes(q.toLowerCase()))
const site=find(process.argv[3]??'Prevost')
const dests=['Tolmie Reservoir','VA7NDL Ladner','VE7UBC NORTH','UBCV//Totem','UBCV//NSDC','UBCV//Maple','UBCV//CEC','Brenton','Duncan North']
const ends=dests.map(q=>[q,[find(q).lon,find(q).lat]]).concat(['Duncan','Lake Cowichan','Maple Bay','Ganges','Crofton','Mill Bay'].map(q=>[q,places.find(p=>p[0]===q).slice(-2)]))
const z=10,[x,y]=merc(site.lon,site.lat,z).map(Math.floor)
const m=cellPitch(y,z)
const radius=Math.ceil(RANGE/m)+1
const x0=Math.max(146*512,x-radius),y0=Math.max(340*512,y-radius)
const w=Math.min(168*512,x+radius+1)-x0,h=Math.min(360*512,y+radius+1)-y0
const s=plan({x:x0,y:y0,w,h,z},[site]),field=new Field(engine,s)
let start=performance.now()
await terrain.fill(s.dem,field.dem,()=>true)
console.log(site.name,'bare ground',field.sample([site.lon,site.lat],now,null)?.elevation,'m, loading ms',performance.now()-start)
let rx=[]
for (const label of ['ground_4m','surface_4m','surface_handheld']) {
 const {tx,ty,x,y,w,h,ptr}=s.layers[0]
 const {dem,r}=s
 if(label==='surface_4m')await cover.fill(s.dem,field.obstacles,()=>true)
 start=performance.now()
 engine.scan(field.pointer,dem.w,tx-dem.x,ty-dem.y,r.x+x-dem.x,r.y+y-dem.y,w,h,m,TX,label==='surface_handheld'?1.5:4,ptr,field.obstacles.byteOffset,RANGE)
 console.log(label,Math.round(performance.now()-start)+'ms')
 rx.push(ends.map(([q,pt])=>field.sample(pt,now,null)?.power?.toFixed(0)??'below floor'))
}
for(let i=0;i<ends.length;i++)console.log(ends[i][0],(distance(ends[i][1],[site.lon,site.lat])/1e3).toFixed(1),rx.map(row=>row[i]))
