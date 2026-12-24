import {profile,type ProfileRequest} from './profile.ts'
import {unzip} from './field.ts'
import {decompress} from './archive.ts'

async function readTile(kind:string,x:number,y:number){
  const url='/coverage/'+kind+'/v1/10/'+x+'-'+y+'.bin'
  const response=await fetch(url,{signal:AbortSignal.timeout(12000)})
  if(!response.ok)throw Error('Missing terrain data')
  return response.arrayBuffer()
}
self.onmessage=({data}:MessageEvent<ProfileRequest>)=>{
  void profile(data,async(x,y)=>{
    const [ground,cover]=await Promise.all([readTile('terrain',x,y).then(unzip),readTile('obstacles',x,y).then(decompress)])
    return {ground,cover}
  }).then(result=>self.postMessage(result)).catch(()=>self.postMessage(null))
}
