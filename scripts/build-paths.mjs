// Pack PUBLIC origin cells only. Site identities, times and placement
// decisions are always taken from the current /api/repeaters response.
// Calculate once on the finest grid and derive aligned 2x overviews.
import {readFileSync,writeFileSync,mkdirSync,appendFileSync,mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {gunzipSync,gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {Field,Tiles,Obstacles,decode,plan,radio,cellPitch,coordKey} from '../src/model/field.ts'
import {normalize} from '../edge/ridgeline.ts'
import {merc,RANGE} from '../src/model/geo.ts'
const raw=readFileSync('src/model/radio.wasm')
const input=JSON.parse(readFileSync(process.argv[2]??'.work/nodes.json'))
const nodes=Array.isArray(input)?normalize(input,Date.now()).sites:input.sites
const engine=await radio(raw)
const load=(kind,z,x,y)=>gunzipSync(readFileSync('public/'+kind+'/v1/'+z+'/'+x+'-'+y+'.bin'))
const cache=new Tiles(async(z,x,y)=>decode(load('terrain',z,x,y)),210)
const cover=new Obstacles(async(z,x,y)=>load('obstacles',z,x,y),210)
const byOrigin=new Map()
for(const s of nodes){
  const [x,y]=merc(s.lon,s.lat,10).map(Math.floor)
  byOrigin.set(coordKey(x,y),{x,y,s:{...s,height:undefined}})
}
const keys=[...byOrigin.keys()].sort((a,b)=>a-b)
const id=createHash('sha256').update('terrain-1-obstacles-1-native-3').update(raw).update(JSON.stringify(keys)).digest('hex').slice(0,10)
const manifest={id,origins:keys,levels:{}}
const path='public/paths/'+id
const scratch=mkdtempSync('.work/pack-')
const buf=Buffer.alloc(196608)
const pages=new Map([7,8,9,10].map(z=>[z,new Set()]))
console.log('pack',path,scratch)
function pack(data,z,key,x0,y0,w,h){
  const x1=x0+w,y1=y0+h
  for(let tx=Math.floor(x0/256);tx*256<x1;tx++){
   for(let ty=Math.floor(y0/256);ty*256<y1;ty++){
    let b=8
    const l=Math.max(0,x0-tx*256),right=Math.min(256,x1-tx*256)
    for(let j=Math.max(0,y0-ty*256);j<Math.min(256,y1-ty*256);j++){
      const k=(ty*256+j-y0)*w+tx*256-x0
      let i=l
      while(i<right){
        while(i<right&&data[k+i]<=42)i++
        if(i===right)break
        const begin=i
        buf[b++]=i;buf[b++]=j
        const idx=b++
        do {
          buf[b++]=Math.max(43,3*Math.round(data[k+i]/3))
          i++
        } while(i<right&&data[k+i]>42)
        buf[idx]=i-begin-1
      }
    }
    if(b>8){
      buf.writeUInt32LE(key,0);buf.writeUInt32LE(b-8,4)
      const name=z+'/'+tx+'-'+ty
      appendFileSync(scratch+'/'+name.replace('/','_'),buf.subarray(0,b))
      pages.get(z).add(name)
    }
   }
  }
}
const start=performance.now()
let n=0
for(const [key,{x,y,s}] of [...byOrigin].sort((a,b)=>a[1].x-b[1].x)){
  const radius=Math.ceil(RANGE/cellPitch(y,10))+1
  let x0=Math.max(146*512,Math.floor((x-radius)/8)*8),y0=Math.max(340*512,Math.floor((y-radius)/8)*8)
  let w=Math.min(168*512,Math.ceil((x+radius+1)/8)*8)-x0
  let h=Math.min(360*512,Math.ceil((y+radius+1)/8)*8)-y0
  const spec=plan({x:x0,y:y0,w,h,z:10},[s])
  const layer=spec.layers[0]
  spec.total+=w*h-spec.bytes
  Object.assign(layer,{x:0,y:0,w,h})
  const field=new Field(engine,spec)
  await cache.fill(spec.dem,field.dem,()=>true)
  await cover.fill(spec.dem,field.obstacles,()=>true)
  field.calculate(layer)
  for(let z=10;z>=7;z--){
    pack(field.all.subarray(layer.ptr,layer.ptr+w*h),z,key,x0,y0,w,h)
    if(z>7)engine.shrink(layer.ptr,w,h)
    w/=2;h/=2;x0/=2;y0/=2
  }
  if(++n%10===0||n===1)console.log('origins',n,'of',keys.length,'elapsed',Math.round((performance.now()-start)/1000))
}
for(const [z,files] of pages){
  mkdirSync(path+'/'+z,{recursive:true})
  let bytes=0,max=0,rawMax=0
  const level=manifest.levels[z]={pages:[]}
  for(const name of [...files].sort()){
    const tmp=scratch+'/'+name.replace('/','_')
    const binary=readFileSync(tmp)
    const compressed=gzipSync(binary,{level:6})
    rawMax=Math.max(rawMax,binary.length)
    bytes+=compressed.length
    max=Math.max(max,compressed.length)
    writeFileSync(path+'/'+name+'.bin',compressed)
    const [x,y]=name.slice(name.indexOf('/')+1).split('-').map(Number)
    level.pages.push(coordKey(x,y))
    unlinkSync(tmp)
  }
  console.log('finished',z,{bytes,max,rawMax,elapsed:Math.round((performance.now()-start)/1000)})
}
rmdirSync(scratch)
writeFileSync('src/model/catalog.json',JSON.stringify(manifest)+'\n')
console.log('ok',id)
