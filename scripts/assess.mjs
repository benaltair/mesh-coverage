// Write the coverage raster for reproducible comparisons by land-cover class.
// Inputs contain only the normalized public repeater directory.
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Tiles,decode,regionFor} from '../src/model/field.ts'
import {Archives,ViewField} from '../src/model/archive.ts'
import {DEFAULT_SCALE} from '../src/model/colour.ts'
const args=process.argv.slice(2)
const {sites,time}=JSON.parse(readFileSync(args[0]))
const previous=args[1]
const output='.work/assessment'
mkdirSync(output,{recursive:true})
const terrain=new Tiles(async(z,x,y)=>decode(gunzipSync(readFileSync('public/terrain/v1/'+z+'/'+x+'-'+y+'.bin'))))
const packs=new Archives(async url=>gunzipSync(readFileSync(url.replace('/coverage','public'))))
const bounds={
  valley:[-124.08,48.64,-123.53,48.96],
  duncan:[-123.77,48.74,-123.65,48.82],
  metro:[-123.24,49.11,-122.75,49.33],
  victoria:[-123.49,48.4,-123.28,48.53],
  strait:[-123.61,49.005,-123.29,49.295],
}
for(const [name,b] of Object.entries(bounds)){
 const r=regionFor(b,10,0)
 const f=new ViewField(r,sites)
 await packs.inflate(f,()=>true)
 await terrain.fill(r,f.ground,()=>true)
 if(f.required().length)console.warn('Non-archived sources skipped',name,f.required().length)
 const start=performance.now()
 const a=f.combine(time,null)
 console.log(name,r.w*r.h,'grid points, merge ms',Math.round(performance.now()-start))
 const base=output+'/'+name
 writeFileSync(base+'.json',JSON.stringify({r,b,time,range:DEFAULT_SCALE,previous:!!previous}))
 writeFileSync(base+'.raw',a)
 writeFileSync(base+'.elevation',f.ground)
 if(previous){
  const old=new ViewField(r,sites)
  for(let x=Math.floor(r.x/256);x*256<r.x+r.w;x++)for(let y=Math.floor(r.y/256);y*256<r.y+r.h;y++){
    const tile=previous+'/10/'+x+'-'+y+'.bin'
    if(existsSync(tile))old.insert(gunzipSync(readFileSync(tile)),x,y)
  }
  writeFileSync(base+'.before',old.combine(time,null))
 }
}
