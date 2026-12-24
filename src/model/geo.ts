export interface Region {x:number; y:number; w:number; h:number; z:number}
export type LL = [number, number]
export type Bounds = [number, number, number, number]
export interface Site {
  id: string
  name: string
  lon: number
  lat: number
  first: number
  last: number
  keySuffix?: string
  reported?: LL
  local?: boolean
  height?: number
  heightVersion?: number
  // Half-open time range for this particular published location.
  from?: number
  until?: number
}
export interface Snapshot {
  time: number
  sites: Site[]
  outdated?: boolean
  measurements?: boolean
  heightVersion?: number
  editKey?: string
  heightIssue?: boolean
  trackingSince?: number
  collectedAt?: number
}
export function ridgelineUrl(site:Site){
  const key=site.id.split('.')[0]+(site.keySuffix??'')
  if(!site.local&&/^[0-9a-f]{64}$/i.test(key))return 'https://ridgeline.meshbc.ca/nodes/'+key.toUpperCase()
}
export const DAY = 86_400_000
export const EXPIRY = 7 * DAY
export const CIRC = 40075016.68557849
export const FOCUS: LL = [-123.372,48.894]
export const EXTENT: Bounds = [-128.671875,47.04018215,-120.9375,51.61801654]
export const RANGE = 120_000
export const TX = 4
export const RX = 1.5
export const inRegion = (lon: number, lat: number) =>
  lon >= EXTENT[0] && lon < EXTENT[2] && lat > EXTENT[1] && lat <= EXTENT[3]
export function merc(lon: number, lat: number, zoom: number): LL {
  const scale = 512 * 2**zoom
  return [(lon + 180) / 360 * scale, (1 - Math.asinh(Math.tan(lat * Math.PI/180))/Math.PI)/2 * scale]
}
export function degrees(x: number, y: number, zoom: number): LL {
  const scale = 512 * 2**zoom
  return [x / scale * 360 - 180, Math.atan(Math.sinh(Math.PI*(1-2*y/scale))) * 180/Math.PI]
}
export function scaleAt(lat: number, zoom: number) {
  return CIRC * Math.cos(lat * Math.PI/180) / (512 * 2**zoom)
}
// This feed begins after BC's transition to permanent Pacific time in March 2026.
// Fixed UTC-7 also works on devices with older time-zone tables.
export function dayOf(time: number) { return Math.floor((time - 7*3600_000) / DAY) }
export function endOf(day: number) { return (day+1)*DAY + 7*3600_000 - 1 }
export function outputDate(day: number, opts: Intl.DateTimeFormatOptions = {month:'short',day:'numeric',year:'numeric'}) {
  return new Date(day*DAY).toLocaleDateString('en-US',{...opts,timeZone:'UTC'})
}
// Operators also identify vehicle repeaters in names, sometimes joined
// to a callsign. Generic place names containing "Mobile" stay eligible.
const vehicle=/[🚗🚙🚘🛻🚐🏎🚕🚖]|(?:truck|car)pea?ter/iu
export const infrastructure=(s:Site)=>!vehicle.test(s.name)
export function present(site: Site, time: number) {
  return infrastructure(site)&& (site.from ?? site.first) <= time && site.last + EXPIRY >= time && (site.until == null || time < site.until)
}
export function distance(a: LL,b: LL) {
  return 111195 * Math.hypot((a[0]-b[0])*Math.cos((a[1]+b[1])*Math.PI/360),a[1]-b[1])
}
