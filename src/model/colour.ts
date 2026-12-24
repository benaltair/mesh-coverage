import type { Adjustment } from './observations.ts'

// Signal legend and raster both use the same ordered transfer function.
// The range only changes the colour mapping. Received power is retained.
export interface Scale {low:number;high:number}
export const DEFAULT_SCALE:Scale={low:-113,high:-72}
export const MIN_DBM=-121,MAX_DBM=-50,GAP=10
export const dbLabel=(n:number)=>String(Math.round(n)).replace('-','−')+' dBm'
export function setEndpoint(range:Scale,key:keyof Scale,n:number):Scale{
  const value=Math.round(n)
  if(!Number.isFinite(value))return range
  return key==='low' ? {...range,low:Math.max(MIN_DBM,Math.min(range.high-GAP,value))}
    : {...range,high:Math.min(MAX_DBM,Math.max(range.low+GAP,value))}
}
export const stops=[
  [0, 18,42,153,0],
  [.085, 18,68,214,132],
  [.23, 0,111,245,169],
  [.42, 0,185,236,185],
  [.565, 0,242,175,194],
  [.70, 84,252,101,208],
  [.814, 198,250,42,220],
  [.91, 255,237,38,232],
  [1, 255,162,45,240],
]
export const gradient='linear-gradient(90deg,'+stops.map(([s,r,g,b])=>'rgb('+r+','+g+','+b+') '+s*100+'%').join(',')+')'

const ramp=new Uint8ClampedArray(4*256)
for(let i=0;i<256;i++){
  const s=i/255
  const hi=Math.max(1,stops.findIndex(stop=>stop[0]>=s))
  const a=stops[hi-1],b=stops[hi],t=(s-a[0])/(b[0]-a[0])
  for(let j=0;j<4;j++)ramp[i*4+j]=a[j+1]*(1-t)+b[j+1]*t
}
const rgba=new Uint32Array(ramp.buffer)
export function normalized(power:number|null,scale:Scale=DEFAULT_SCALE){
  return Math.pow(Math.max(0,Math.min(1,((power??-135)-scale.low)/(scale.high-scale.low))),.86)
}
export function description(s:number){
  return s<=0?'Below range':s<.24?'Weak':s<.42?'Marginal':s<.60?'Fair':s<.74?'Good':s<.88?'Strong':'Very strong'
}
export function mapped(base:number,adj:Adjustment|undefined,i:number){
  return adj?base+(adj.value[i]-base)*adj.weight[i]:base
}

export function paint(pixels:Uint8Array,w:number,h:number,adj?:Adjustment,scale:Scale=DEFAULT_SCALE):Uint8ClampedArray<ArrayBuffer> {
  const byPower=Float32Array.from({length:256},(_,i)=>normalized(i/3-135,scale))
  const n=pixels.length,a=new Float32Array(n),b=new Float32Array(n)
  const out=new Uint32Array(n)
  for(let i=0;i<n;i++){
    const base=byPower[pixels[i]]
    a[i]=mapped(base,adj,i)
  }
  // Smooth one grid cell, including across grid tile seams. Do this in
  // relative-strength space so blending doesn't introduce false hues.
  for(let j=0;j<h;j++){
    const start=j*w,end=start+w-1
    for(let i=start;i<=end;i++){
      b[i]=(a[Math.max(start,i-2)]+4*a[Math.max(start,i-1)]+6*a[i]+4*a[Math.min(end,i+1)]+a[Math.min(end,i+2)])*.0625
    }
  }
  for(let i=0;i<n;i++){
    const f=i<w?i:i-w,g=i>=n-w?i:i+w
    const smooth=(b[f<w?f:f-w]+4*b[f]+6*b[i]+4*b[g]+b[g>=n-w?g:g+w])*.0625
    out[i]=a[i]>0 ? rgba[Math.round(255*(smooth*.74+a[i]*.26))] : 0
  }
  return new Uint8ClampedArray(out.buffer)
}
