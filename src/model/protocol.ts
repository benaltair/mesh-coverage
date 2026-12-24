import type { LL, Site, Bounds, Region } from './geo.ts'
import type { Neighbourhood } from './gaps.ts'
import type { Observation } from './observations.ts'
import type { Scale } from './colour.ts'
export type View = {type:'view';bounds:Bounds; zoom:number; sites:Site[]; mobile:boolean; gaps:boolean}
export interface Options {range:Scale;time:number; only:string|null; adjusted:boolean; gaps:boolean; point:LL|null}
export type Inbound = View | {type:'render';options:Options} | {type:'measurements';cells:Observation[]}
export interface Reception {site:Site;power:number;distance:number}
export interface Sample {
  paths:Reception[];area?:Neighbourhood
  point:LL; elevation:number; metres:number; winner:Site|null; power:number|null;
  score:number; influence:number; nearby:number; snr:number|null
}
export type Outbound =
  | {type:'gaps';areas:Neighbourhood[];error?:boolean}
  | {type:'progress';busy:boolean;error?:string}
  | {type:'frame';r:Region;rgba:Uint8ClampedArray<ArrayBuffer>;time:number;step:number;used:number;only:string|null;adjusted:boolean}
  | {type:'sample';result:Sample|null}
