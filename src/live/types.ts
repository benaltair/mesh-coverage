// The relay contains public hop prefixes, ordinal hop positions and
// adjacency only. Packet IDs are temporary counters scoped to one connection.
export interface PathFrame {
  id:number
  at:number
  reports:number
  points:[prefix:string,depth:number][]
  links:[start:number,end:number][]
}
export type Envelope =
  | {type:'activity';recent:boolean;frames:PathFrame[]}
  | {type:'ready';now:number}
  | {type:'time';now:number}
