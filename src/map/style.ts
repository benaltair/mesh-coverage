import type * as GeoJSON from "geojson"
import type { StyleSpecification, LayerSpecification, ExpressionSpecification, RasterSourceSpecification } from 'maplibre-gl'
import labels from './labels.json'
import { EXTENT, type Bounds } from '../model/geo'

const source='https://tiles.openfreemap.org/planet'
const wayNames: ExpressionSpecification = ['coalesce',['get','name:en'],['get','name_en'],['get','name']]
const regular=['Noto Sans Regular'],bold=['Noto Sans Bold'],italic=['Noto Sans Italic']
const halo={'text-color':'#f7fbfa','text-halo-color':'#071115','text-halo-width':2.1,'text-halo-blur':.45}
const localNames=labels.filter(v=>Number(v[3])<30).map(v=>v[0])
const marineNames=labels.filter(v=>Number(v[3])>=30).map(v=>v[0])
const om='basemap'
const localLabelFeatures: GeoJSON.FeatureCollection<GeoJSON.Point> = {
  type:'FeatureCollection',features:labels.map(([name,x,y,rank])=>({
    type:'Feature',geometry:{type:'Point',coordinates:[Number(x),Number(y)]},
    properties:{name,rank,level:Number(rank)<-17?0:Number(rank)<=0?1:Number(rank)<3?2:Number(rank)<8?2:Number(rank)<13?3:Number(rank)<30?4:5}
  }))
}
const terrain=(bounds:Bounds,minzoom:number,maxzoom:number,shade=false):RasterSourceSpecification=>({
  type:'raster',tileSize:512,minzoom,maxzoom,bounds,
  tiles:[location.origin+'/coverage/terrain/v1/{z}/{x}-{y}'+(shade?'.shade':'')+'.webp']
})
function roads(id:string,classes:string[],minzoom:number,thickness:number,opacity:number):LayerSpecification[] {
  const width=(add:number):ExpressionSpecification=>['interpolate',['exponential',1.45],['zoom'],7,.48*thickness+add*.44,10,1.5*thickness+add*.64,13,3.1*thickness+add,16,10*thickness+add*1.5]
  return [true,false].map(casing=>({
    id:id+(casing?'-outline':''),type:'line',source:om,'source-layer':'transportation',minzoom,
    filter:['in',['get','class'],['literal',classes]],
    layout:{'line-cap':'round','line-join':'round'},
    paint:{'line-color':casing?'#122026':(id==='highways'?'#fffee5':'#e5f0f0'),
      'line-width':width(casing?1.7:0),'line-opacity':casing?opacity*.45:opacity}
  }))
}
function local(level:number,minzoom:number,size:number):LayerSpecification {
  return {
    id:'local-'+level,type:'symbol',source:'towns',minzoom,filter:['==',['get','level'],level],
    layout:{'text-field':['get','name'],'text-font':level>2?regular:bold,
      'text-size':['interpolate',['linear'],['zoom'],7,size*.72,10,size,14,size*1.14],
      'text-letter-spacing':level>2?.025:0,'text-max-width':level===2?7.4:8.4,
      'text-padding':level>2?6:3,
      'text-variable-anchor-offset':['center',[0,0],'bottom',[0,-.8],'top',[0,.8],
        'right',[-.8,0],'left',[.8,0],'top-left',[.55,.55],'bottom-right',[-.55,-.55],
        'top-right',[-.55,.55],'bottom-left',[.55,-.55],
        'bottom',[0,-1.65],'top',[0,1.65],'right',[-1.45,0],'left',[1.45,0],
        'bottom-right',[-1.3,-1.3],'bottom-left',[1.3,-1.3],'top-right',[-1.3,1.3],'top-left',[1.3,1.3],
        'bottom',[0,-2.6],'top',[0,2.6],'right',[-2.65,0],'left',[2.65,0],
        'bottom',[0,-3.5],'bottom-right',[-1.5,-2],'top-right',[-1.5,2]],
      'symbol-sort-key':['get','rank'],'text-line-height':1.08},
    paint:{...halo,'text-halo-width':level<3?2.4:1.8}
  }
}
function place(id:string,kinds:string[],minzoom:number,size:number):LayerSpecification {
  return {id,type:'symbol',source:om,'source-layer':'place',minzoom,
    filter:['all',['in',['get','class'],['literal',kinds]],['!', ['in',['get','name'],['literal',localNames]]]],
    layout:{'text-field':wayNames,'text-font':size>14?bold:regular,'text-max-width':8,'text-padding':5,'text-variable-anchor':['center','bottom','top','right','left'],'text-radial-offset':.68,
      'symbol-sort-key':['coalesce',['get','rank'],20],
      'text-size':['interpolate',['linear'],['zoom'],7,size*.82,10,size,15,size*1.2]},
    paint:{...halo,'text-halo-width':size>14?2:1.5}}
}
export function style(mobile:boolean):StyleSpecification {
  const factor=mobile?.84:1
  return {
    version:8,
    glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources:{
      basemap:{type:'vector',url:source},
      relief:terrain([...EXTENT],4,10),
      shade:terrain([...EXTENT],4,10,true),
      shadeFine:terrain([-125.50781249,48.10743119,-121.81640626,49.9512199],11,11,true),
      detail:terrain([-125.50781249,48.10743119,-121.81640626,49.9512199],11,11),
      towns:{type:'geojson',data:localLabelFeatures},
      gaps:{type:'geojson',data:{type:'FeatureCollection',features:[]}},
      sites:{type:'geojson',data:{type:'FeatureCollection',features:[]}},
      pin:{type:'geojson',data:{type:'FeatureCollection',features:[]}},
    },
    layers:[
      {id:'ground',type:'background',paint:{'background-color':'#142c29'}},
      {id:'relief',type:'raster',source:'relief',paint:{'raster-fade-duration':140}},
      {id:'detail',type:'raster',source:'detail',minzoom:10.6,paint:{'raster-fade-duration':160,'raster-opacity':['interpolate',['linear'],['zoom'],10.6,0,11,1]}},
      {id:'water',type:'fill',source:om,'source-layer':'water',paint:{'fill-color':'#041e31'}},
      // The computed field is inserted immediately before relief and roads.
      {id:'hillshade',type:'raster',source:'shade',paint:{'raster-opacity':['interpolate',['linear'],['zoom'],10.55,.94,11,.19],'raster-fade-duration':160}},
      {id:'detail-shade',type:'raster',source:'shadeFine',minzoom:10.6,paint:{'raster-opacity':['interpolate',['linear'],['zoom'],10.6,0,11,.92],'raster-fade-duration':160}},
      // Separate the water with a fine dark edge. Only terrain and roads
      // break up the field on land. Water keeps the very same power scale.
      {id:'coast-shadow',type:'line',source:om,'source-layer':'water',paint:{'line-color':'#6894a9',
        'line-width':['interpolate',['linear'],['zoom'],6,1.6,9,2.9,13,4.2],'line-opacity':.45}},
      {id:'coast',type:'line',source:om,'source-layer':'water',paint:{'line-color':'#030e16',
        'line-width':['interpolate',['linear'],['zoom'],6,.85,9,1.55,13,2.45],'line-opacity':.96}},
      {id:'river',type:'line',source:om,'source-layer':'waterway',minzoom:10,
        paint:{'line-color':'#80c3d6','line-width':['interpolate',['linear'],['zoom'],10,.65,14,1.8],'line-opacity':.38}},
      {id:'buildings',type:'fill',source:om,'source-layer':'building',minzoom:14,
        paint:{'fill-color':'#cedccf','fill-opacity':.32,'fill-outline-color':'#364947'}},
      ...roads('trails',['track','path'],13,.21,.45),
      ...roads('streets',['minor','service','residential','living_street','unclassified'],11,.37,.61),
      ...roads('regional',['tertiary','secondary'],8,.82,.87),
      ...roads('primary',['primary'],7,1.14,.93),
      ...roads('highways',['motorway','trunk'],7,1.54,.96),
      {id:'local-street-name',type:'symbol',source:om,'source-layer':'transportation_name',minzoom:12,
        filter:['step',['zoom'],['in',['get','class'],['literal',['motorway','trunk','primary','secondary']]],13.4,true],
        layout:{'symbol-placement':'line','symbol-spacing':360,'text-field':wayNames,'text-font':regular,'text-size':12,
          'text-padding':6,'text-max-angle':28},paint:{...halo,'text-halo-width':1.4}},
      {id:'other-water',type:'symbol',source:om,'source-layer':'water_name',minzoom:9,
        filter:['!', ['in',['get','name'],['literal',marineNames]]],
        layout:{'text-field':wayNames,'text-size':12,'text-font':italic,'text-letter-spacing':.12,'text-padding':10,'text-max-width':8},
        paint:{...halo,'text-halo-width':1.35,'text-color':'#bcdaee'}},
      {id:'peaks',type:'symbol',source:om,'source-layer':'mountain_peak',minzoom:11.8,
        filter:['==',['get','class'],'peak'],layout:{'text-field':wayNames,'text-font':italic,'text-size':12,'text-padding':11,'text-letter-spacing':.035},
        paint:{...halo,'text-halo-width':1.4,'text-color':'#deebdf'}},
      place('neighbourhood',['suburb','neighbourhood','quarter','hamlet'],12,13),
      place('village',['village'],10.3,14),
      local(4,11.35,14*factor),
      local(3,10.4,16*factor),
      {id:'marine',type:'symbol',source:'towns',minzoom:9.05,filter:['==',['get','level'],5],
        layout:{'text-field':['get','name'],'text-font':italic,'text-size':15*factor,'text-max-width':6,'text-padding':9,'text-line-height':1.25,'text-letter-spacing':.16},
        paint:{...halo,'text-halo-width':1.45,'text-color':'#cfe4f4'}},
      place('town',['town'],8.9,16),
      place('city',['city'],6,19),
      local(2,8.9,20*factor),
      local(1,7,18*factor),
      local(0,4,23*factor),
      {id:'gap-contrast',type:'circle',source:'gaps',paint:{
        'circle-radius':['interpolate',['linear'],['zoom'],6,4,9,6,12,9,15,13],
        'circle-color':'#0e1a25','circle-opacity':.15,'circle-stroke-color':'#081620',
        'circle-stroke-width':4.3,'circle-stroke-opacity':.8}},
      {id:'gap-rings',type:'circle',source:'gaps',paint:{
        'circle-radius':['interpolate',['linear'],['zoom'],6,5.25,9,7.25,12,10.25,15,14.25],
        'circle-opacity':0,'circle-stroke-color':'#d6dfe5','circle-stroke-width':1.8,'circle-stroke-opacity':.94}},
      {id:'repeater-glow',type:'circle',source:'sites',paint:{
        'circle-radius':['interpolate',['linear'],['zoom'],7,3.8,8.5,5.1,10,9,13,11],'circle-color':'#02090d','circle-opacity':.63,'circle-blur':.72}},
      {id:'repeaters',type:'circle',source:'sites',paint:{'circle-radius':['interpolate',['linear'],['zoom'],7,1.35,8.55,2,9,2.7,10,3.8,13,5,16,6],
        'circle-color':'#fff','circle-stroke-color':'#050b0d','circle-stroke-width':['interpolate',['linear'],['zoom'],7,.96,8.55,1.45,10,2.45,13,2.8]}},
      {id:'pin-ring',type:'circle',source:'pin',paint:{'circle-radius':12,'circle-color':'#0d2330','circle-opacity':.2,
        'circle-stroke-width':3,'circle-stroke-color':'#fff'}},
      {id:'pin-outer',type:'circle',source:'pin',paint:{'circle-radius':15.7,'circle-opacity':0,'circle-stroke-width':1.5,'circle-stroke-color':'#10171d'}},
      {id:'pin-point',type:'circle',source:'pin',paint:{'circle-radius':4,'circle-color':'#ffdf19','circle-stroke-color':'#091117','circle-stroke-width':2}},
    ]
  }
}
