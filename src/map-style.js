// OpenFreeMap vector layers. Keep the basemap independent of the planner's accent colors.
export function mapStyle(dark){
 const shade=(day,night)=>dark?night:day
 const zoom=(...stops)=>['interpolate',['linear'],['zoom'],...stops]
 const kind=(...types)=>['match',['get','class'],types,true,false]
 const ground=zoom(5,shade('#dfe8b0','#283831'),10,shade('#f6f4eb','#24272b'))
 const water=zoom(5,shade('#8dd5f5','#102e46'),11,shade('#8ddbf6','#12354d'))
 const layers=[{id:'paper',type:'background',paint:{'background-color':ground}}]
 function add(id,type,source,paint,filter,minzoom=0,layout={},maxzoom=24){
  layers.push({id,type,source:'planet','source-layer':source,paint,...(filter?{filter}:{}),minzoom,maxzoom,layout})
 }
 function fill(id,source,color,filter,minzoom,opacity=1){
  add(id,'fill',source,{'fill-color':color,'fill-opacity':opacity},filter,minzoom)
 }
 fill('neighborhoods','landuse',shade('#f5eddb','#2a2e32'),kind('residential','commercial','retail'),6,zoom(6,0,11,0.7))
 fill('grass','landcover',zoom(6,shade('#d0e6a5','#2b4434'),12,shade('#deedc5','#2a4035')),kind('grass','farmland'))
 fill('sand','landcover',shade('#f5edd0','#433d34'),kind('sand'))
 fill('ice','landcover',shade('#f5f5f5','#53616d'),kind('ice'))
 fill('parks','park',shade('#c6e6a6','#254737'),undefined,7,zoom(7,0,11,0.9))
 fill('lawns','landuse',shade('#c6e6a6','#254737'),kind('grass','cemetery','recreation_ground','village_green','garden','park'))
 fill('trees','landcover',shade('#bddd9d','#1d3b30'),kind('wood','forest'))
 add('borders','line','boundary',{'line-color':shade('#998ba1','#aa99b7'),'line-opacity':zoom(2,0,5,0.55,10,0.25),'line-width':zoom(3,0.6,9,1.3),'line-dasharray':[4,2]},
  ['all',['==',['get','admin_level'],2],['!=',['get','maritime'],1]],2)
 fill('lakes','water',water)
 add('streams','line','waterway',{'line-color':water,'line-width':zoom(8,0.3,13,1.5,17,5)},undefined,6)
 fill('buildings','building',shade('#dadddc','#34383d'),undefined,13,zoom(13,0,15,0.9))

 // Draw road casings before their interiors so intersections stay open.
 function road(id,types,color,width,z,extra=0){
  const size=['interpolate',['exponential',1.48],['zoom'],8,0.3+extra,13,width+extra,18,width*6+extra]
  add(id,'line','transportation',{'line-color':color,'line-width':size,'line-opacity':zoom(z,0,z+1,1)},
   ['all',kind(...types),['==',['geometry-type'],'LineString']],z,{'line-join':'round','line-cap':'round'})
 }
 const major=['primary','trunk'],secondary=['secondary','tertiary']
 road('paths',['path','track'],shade('#fffdf8','#3a4046'),0.55,13)
 road('rail',['rail','transit'],shade('#9aaef1','#536998'),0.85,10)
 road('service',['service'],shade('#ffffff','#41464d'),0.75,13)
 road('streets',['minor'],shade('#ffffff','#41464d'),1.35,11)
 road('secondary-edge',secondary,shade('#cbd3de','#24272b'),2.2,9,0.8)
 road('secondary',secondary,shade('#eaedf2','#4b525f'),2.2,9)
 road('avenue-edge',major,shade('#aebccd','#20252b'),3.2,7,1)
 road('avenues',major,shade('#d6dde9','#575d69'),3.2,7)
 road('motorway-edge',['motorway'],shade('#9f96b6','#343046'),4.2,5,1.3)
 road('motorway',['motorway'],shade('#b9afce','#716989'),4.2,5)

 const name=['coalesce',['get','name:en'],['get','name_en'],['get','name']]
 const ink=shade('#555e64','#e3e5e8'),halo=shade('#fffefa','#202328')
 function label(id,source,filter,z,size,color,{font='Regular',spacing=0,line=false,until,layout={}}={}){
  const paint={'text-color':color,'text-halo-color':source==='water_name'?water:halo,'text-halo-width':1.5,'text-halo-blur':0.5}
  add(id,'symbol',source,paint,filter,z,{
   'text-field':name,'text-font':['Noto Sans '+font],'text-size':size,'text-padding':5,
   'symbol-placement':line?'line':'point','text-letter-spacing':spacing,
   'text-transform':spacing?'uppercase':'none',...layout
  },until)
 }
 label('water-text','water_name',['all',kind('ocean','sea'),['any',['>=',['zoom'],4],['in','Ocean',name]]],0,zoom(1,11,6,14),shade('#386781','#99c7df'),{font:'Italic',until:9})
 label('streets-text','transportation_name',kind(...major,...secondary,'minor'),13,zoom(13,10,17,13),shade('#56606a','#c2cbd5'),{line:true})

 // Collision detection and rank keep the most useful names visible in dense areas.
 function poi(id,types,z,color){
  const category=['any',kind(...types),['match',['get','subclass'],types,true,false]]
  const padding=id==='stations'?24:id==='dining'?22:14
  label(id,'poi',['all',['has','name'],category],z,zoom(13,11,17,13),color,{
   layout:{'text-field':['concat','● ',name],'symbol-sort-key':['coalesce',['get','rank'],100],
    'text-padding':zoom(13,padding+5,15,padding,18,8),'text-max-width':10}
  })
 }
 poi('dining',['restaurant','cafe','bar','pub','ice_cream','bakery'],15,shade('#984c22','#ffbd80'))
 poi('landmarks',['attraction','museum','monument','castle','gallery','art_gallery','cinema','theatre','zoo','viewpoint'],13,shade('#7053ab','#c6adff'))
 poi('stations',['rail','station','subway','ferry_terminal'],12,shade('#245bb4','#92bcff'))
 poi('gardens',['park','garden'],14,shade('#21783b','#93dcaa'))
 label('park-text','park',['has','name'],11,12,shade('#21783b','#93dcaa'),{font:'Bold'})
 label('districts','place',kind('suburb','quarter','neighbourhood'),11,zoom(11,11,15,15),ink,{font:'Bold',spacing:0.13,until:17})
 label('towns','place',kind('town','village'),8,13,ink,{until:15})
 label('cities','place',kind('city'),5,zoom(5,12,10,16),ink,{font:'Bold',until:11})
 label('city-districts','place',kind('city'),11,14,ink,{font:'Bold',spacing:0.14,until:14})
 label('countries','place',kind('country'),3,zoom(3,11,7,15),ink,{font:'Bold',spacing:0.08,until:9})
 label('continents','place',['all',kind('continent'),['!', ['in','Eurasia',name]]],0,14,shade('#995491','#dcabd7'),{font:'Bold',spacing:0.32,until:4})
 return {version:8,glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',sources:{planet:{type:'vector',url:'https://tiles.openfreemap.org/planet'}},layers}
}
