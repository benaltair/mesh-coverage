import {radio,unzip} from './field.ts'
import engineUrl from './radio.wasm?url'
import {decompress} from './archive.ts'
import {separation,tracePair,unpackPower} from './links.ts'
import type {Site} from './geo.ts'
import type {Strip} from './profile.ts'
import type {Reception} from './protocol.ts'

async function bytes(url:string){
  const r=await fetch(url,{signal:AbortSignal.timeout(12000)})
  if(!r.ok)throw Error('Tile unavailable')
  return r.arrayBuffer()
}
async function calculate(selected:Site,peers:Site[]){
  const engine=await radio(await bytes(engineUrl))
  // A new position can have hundreds of candidate rays. Keep a fan of
  // paths on the 100 m grid, individual updates on the native 50 m grid.
  const zoom=peers.length>12?9:10
  const pages=new Map<number,Promise<Strip>>()
  function read(x:number,y:number){
    const id=x*1024+y
    let page=pages.get(id)
    if(!page){
      const path='/v1/'+zoom+'/'+x+'-'+y+'.bin'
      page=Promise.all([bytes('/coverage/terrain'+path).then(unzip),
        bytes('/coverage/obstacles'+path).then(decompress)]).then(([ground,cover])=>({ground,cover}))
      pages.set(id,page)
    }
    return page
  }
  const result:Reception[]=[]
  let skipped=0
  const sorted=peers.sort((a,b)=>separation(selected,a)-separation(selected,b))
  for(const site of sorted){
    try{
      const power=await tracePair(selected,site,engine,read,zoom)
      if(power)result.push({site,power:unpackPower(power),distance:separation(selected,site)})
    }catch{skipped++}
  }
  return {result,skipped,coarse:zoom===9}
}
self.onmessage=({data}:MessageEvent<{selected:Site;peers:Site[]}>)=>{
  void calculate(data.selected,data.peers).then(value=>self.postMessage(value)).catch(()=>self.postMessage(null))
}
