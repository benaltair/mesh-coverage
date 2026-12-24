import {degrees,merc,FOCUS,scaleAt,EXTENT,inRegion,type LL} from '../model/geo.ts'

const nw=merc(EXTENT[0],EXTENT[3],0),se=merc(EXTENT[2],EXTENT[1],0)
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(x,hi))
export const MAX_ZOOM=16.8

export function overviewZoom(w:number,h:number){
  // Allow the full data rectangle on any aspect ratio. MapLibre maxBounds
  // would instead zoom until this rectangle filled both dimensions.
  return Math.max(4,Math.log2(Math.min((Math.max(240,w)-58)/(se[0]-nw[0]),
    (Math.max(310,h)-(h>520?190:142))/(se[1]-nw[1]))))
}
export function regionalZoom(w:number,h:number){
  const size=Math.min(w/(w<680?110000:146000),h/164000)
  return clamp(Math.log2(scaleAt(FOCUS[1],0)*size),overviewZoom(w,h),9.2)
}

// Short portrait screens stack the legend over the timeline. Keep Victoria
// above them on the first visit only, leaving shared coordinates untouched.
export function regionalCenter(w:number,h:number,zoom:number):LL{
  if(w>620||h<=520)return FOCUS
  const [x,y]=merc(...FOCUS,zoom)
  const south=merc(-123.365,48.428,zoom)[1]
  const shift=clamp(south-y+205-h/2,0,h*.13)
  return shift?degrees(x,y+shift,zoom):FOCUS
}

// At the widest zoom centre the entire dataset. Gradually allow free
// panning as the user zooms in, while keeping the centre on the model.
export function limitCenter(center:LL,zoom:number,min:number):LL{
  const [x,y]=merc(...center,0),t=clamp((zoom-min)/1.1,0,1)
  const inset=(1-t)**2*.5
  const dx=(se[0]-nw[0])*inset,dy=(se[1]-nw[1])*inset
  return degrees(clamp(x,nw[0]+dx,se[0]-dx-1e-8),clamp(y,nw[1]+dy,se[1]-dy-1e-8),0)
}
export function readView(hash:string){
  const m=hash.match(/^#(\d{1,2}(?:\.\d+)?)\/(-?\d{1,2}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)$/)
  if(!m)return null
  const [zoom,lat,lon]=m.slice(1).map(Number)
  if(!inRegion(lon,lat)||zoom<4||zoom>MAX_ZOOM)return null
  return {center:[lon,lat] as LL,zoom}
}
export const viewHash=([lon,lat]:LL,z:number)=>'#'+Number(z.toFixed(3))+'/'+Number(lat.toFixed(6))+'/'+Number(lon.toFixed(6))
