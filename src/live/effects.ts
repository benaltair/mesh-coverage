import durations from './contacts.json' with {type:'json'}

export type Cue='arrival'|'relay'
export type HistorySound='marimba'|'electric'
export const samples={
  rosewood:{count:63,length:.58},
  retrospect:{count:232,length:.56},
  electric:{count:durations.length,length:.30}
} as const
export type Instrument=keyof typeof samples
export const durationAt=(name:Instrument,index:number)=>name==='electric'?durations[index]/1000:samples[name].length
export const instrument=(kind:Cue,history:HistorySound):Instrument=>
  history==='electric'?'electric':kind==='relay'?'rosewood':'retrospect'
// Keep a cluster inside the current day step, even at double speed.
// Additional sites still light up together at the end of the cluster.
export const arrivalOffset=(index:number,speed:number)=>
  speed>=2?Math.min(index,1)*46:speed<=.5?Math.min(index,3)*92:Math.min(index,1)*92
export interface Hit {
  name:Instrument; offset:number; duration:number; rate:number
  gain:number; pan:number; slot:number
}

// Advance through each recorded performance in its original order and tuning.
// Playback has its own cursor so that changing modes never skips a live strike.
export class Effects {
  private next=0
  private voice=0
  private cursor={rosewood:0,retrospect:0}
  private contacts=[[] as number[],[] as number[]]
  private family=1
  private remaining=0
  private lastContact=[-1,-1]
  private busy:number[]=[]
  private draw:()=>number
  history:HistorySound='electric'
  constructor(random:()=>number=Math.random){this.draw=random}
  reset(){this.next=0;this.voice=0;this.busy=[]}
  private contact(){
    // A few short closures, then one or two that linger. Shuffle each
    // family separately so the same starter does not keep coming back.
    if(!this.remaining){
      this.family=1-this.family
      this.remaining=this.family?(this.draw()<.30?2:1):1+Math.floor(this.draw()*4)
    }
    this.remaining--
    const group=this.family,bag=this.contacts[group]
    if(!bag.length){
      durations.forEach((ms,i)=>{if(Number(ms>=160)===group)bag.push(i)})
    }
    const options=bag.filter(n=>n!==this.lastContact[group])
    const index=options[Math.floor(this.draw()*options.length)]
    this.lastContact[group]=index
    bag.splice(bag.indexOf(index),1)
    return index
  }
  hit(kind:Cue,ms:number,x:number):Hit|null{
    if(ms<this.next)return null
    const name=instrument(kind,this.history)
    const {length,count}=samples[name]
    const index=name==='electric'?this.contact():this.cursor[name]++%count
    const electrical=name==='electric'
    const duration=durationAt(name,index)
    const rate=electrical?1+(this.draw()-.5)*.082:1
    // One sound per distinct onset. Electric closes the previous contact
    // early during bursts instead of suppressing the next one.
    this.next=ms+(name==='rosewood'?47:32)
    // A little swell for the first arrivals, then trim the combined tails
    // to keep busy passages close to the perceived level of Electric.
    this.busy=this.busy.filter(at=>ms-at<310)
    const pressure=this.busy.length
    this.busy.push(ms)
    const gain=electrical?.115*(.83+.17*this.draw()):
      name==='retrospect'?(.041+.0024*Math.min(3,pressure))*(.95+.05*this.draw())/Math.sqrt(1+Math.max(0,pressure-2)*.55):
      .053*(.90+.1*this.draw())/Math.sqrt(1+pressure*.31)
    return {name,offset:index*length,duration,rate,gain,
      pan:Math.max(-1,Math.min(1,x))*.44,slot:electrical?0:this.voice++%(name==='retrospect'?6:4)}
  }
}
