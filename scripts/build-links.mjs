// node --experimental-strip-types scripts/build-links.mjs public-directory.json
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync,gzipSync} from 'node:zlib'
import {decode,radio} from '../src/model/field.ts'
import {endpoint,tracePair,triangle,makeGraph} from '../src/model/links.ts'
import {infrastructure,inRegion} from '../src/model/geo.ts'

const directory=JSON.parse(readFileSync(process.argv[2],'utf8'))
const origins=new Map()
for(const s of directory.sites){
  if(s.local||!infrastructure(s)||!inRegion(s.lon,s.lat))continue
  origins.set(endpoint(s),s)
}
const keys=Array.from(origins.keys()).sort((a,b)=>a-b)
const sites=keys.map(key=>origins.get(key))
const engine=await radio(readFileSync('src/model/radio.wasm'))
const table=makeGraph(keys)
const cache=new Map()
async function read(x,y){
  const id=x*1024+y
  if(!cache.has(id)){
    const tile=kind=>gunzipSync(readFileSync('public/'+kind+'/v1/10/'+x+'-'+y+'.bin'))
    cache.set(id,{ground:decode(tile('terrain')),cover:tile('obstacles')})
  }
  return cache.get(id)
}
let hits=0
for(let j=1;j<sites.length;j++){
  const start=triangle(j)
  for(let i=0;i<j;i++){
    const packed=await tracePair(sites[i],sites[j],engine,read)
    if(packed)hits++
    table.values[start+i]=packed
  }
  if(j%50===0)console.log(j,'of',sites.length,Math.round(performance.now()/1000)+' s')
}
const bytes=gzipSync(new Uint8Array(table.values.buffer),{level:9})
writeFileSync('src/model/links.bin',bytes)
console.log({positions:keys.length,pairs:table.values.length,aboveFloor:hits,bytes:bytes.length})
