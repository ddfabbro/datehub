import {createIcons,icons as lucideIcons} from 'lucide'
import markdownit from 'markdown-it'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import {mapStyle} from './map-style.js'
import {version} from '../package.json'
import { valid } from './backup.js'
import * as cloud from './cloud.js'
import {states,limits,pad,key,fmt as defaultDate,toDay,shiftDay,finish,duration,rangeText as defaultRange,compareDates,point,mapLink,record,recordEdit,reviseText,reactionEmoji as emoji,reactionIds,reactionIndex,setReaction,addComment,addDate} from './dates.js'
import {finishCode,readEmoji} from './emoji.js'
// Pinch zooms the map only. Safari ignores touch-action for page zoom, so cancel it here too.
// MapLibre still receives these events. Single-finger scrolling stays available.
document.addEventListener('gesturestart',event=>event.preventDefault(),{passive:false})
document.addEventListener('touchmove',event=>{
 if(event.touches.length>1)event.preventDefault()
},{passive:false})
const app=document.querySelector('#app'),modal=document.querySelector('#modal'),toast=document.querySelector('#toast')
const $=s=>document.querySelector(s),esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon=n=>`<i data-lucide="${n}" aria-hidden="true"></i>`
const btn=(key,body,cls='',name='',attrs='')=>`<button type="button" data-key="${key}" class="${cls}" ${name?'title="'+esc(name)+'" aria-label="'+esc(name)+'"':''} ${attrs}>${body}</button>`
const paint=()=>createIcons({icons:lucideIcons,attrs:{width:17,height:17}})
let timer
function say(s){toast.textContent=s;clearTimeout(timer);timer=setTimeout(()=>toast.textContent='',4200)}
function popup(title,body){modal.innerHTML=`<div class="pickerTitle flex"><h3 id="popupTitle">${title}</h3>${btn('close',icon('x'),'','Close')}</div>${body}`;modal.setAttribute('aria-labelledby','popupTitle');modal.showModal();paint()}
const now=new Date(),today=key(now)
const icons=['circle-dashed','calendar-days','circle-check'],colors=['var(--neutral)','var(--statusInk)','var(--statusInk)']

const store=localStorage
const monday=()=>store['datehub.week']==='monday'
const weekday=d=>(d.getDay()+(monday()?6:0))%7
const weekLabels=()=>monday()?['Mo','Tu','We','Th','Fr','Sa','Su']:['Su','Mo','Tu','We','Th','Fr','Sa']
const locale=()=>store['datehub.format']==='day'?'en-GB':'en-US'
function fmt(k,options){
 if(!k)return defaultDate(k)
 if(store['datehub.format']==='iso'&&options?.weekday!=='long')return k
 return toDay(k).toLocaleDateString(locale(),options||{month:'short',day:'numeric',year:'numeric'})
}
function rangeText(t){
 if(locale()==='en-US'&&store['datehub.format']!=='iso')return defaultRange(t)
 return fmt(t.date)+(t.end?' – '+fmt(t.end)+' · '+duration(t.date,t.end):'')
}
let me='',map,rev=0,saving=0,session=0,account=null,role=''
let viewOnly=true

let page='home',back='home',month=new Date(now.getFullYear(),now.getMonth(),1),filter=-1,query='',selected,picker=-1

let board=null
const current=()=>board.items.find(t=>t.id===selected)

// Changes show at once and are saved in order. A failed save undoes itself and any later ones.
let queue=Promise.resolve(),undone=0,reason,importing=false,slow
function enqueue(task){
 if(!saving++)slow=setTimeout(()=>{clearTimeout(timer);toast.textContent='Saving…'},1000)
 return queue=queue.then(task).catch(e=>say(cloud.explain(e))).then(()=>{
  if(--saving)return
  clearTimeout(slow)
  if(toast.textContent==='Saving…')toast.textContent=''
  flush()
 })
}
function change(fn,after=()=>{},undo=()=>{},success=''){
 if(viewOnly||importing)return
 const before=board,start=session,round=undone
 const draft=JSON.parse(JSON.stringify(board))
 fn(draft,draft.items.find(t=>t.id===selected))
 enqueue(async()=>{
  if(start!==session)return
  try{
   if(round!==undone)throw reason
   const saved=await cloud.save(before,draft,rev)
   if(start===session){rev=saved.rev;if(success)say(success)}
  }catch(e){
   if(start!==session)return
   if(round===undone){undone++;reason=e;board=before}
   undo();render()
   throw e
  }
 })
 board=draft;modal.close();after();render()
}
window.addEventListener('beforeunload',e=>{if(saving)e.preventDefault()})
const badge=(s,n)=>`<span class="badge b${n}">${esc(s)}</span>`
const tags=t=>splitLabels(t).map(x=>badge(x,3)).join('')
const heading=(s,cls='')=>`<div class="flex ${cls}"><h2>${s}</h2>${viewOnly?'':btn('new',icon('plus')+'New date','primary push')}</div>`
function row(t){
 return btn('open:'+t.id,`<span style="color:${colors[t.s]}">${icon(icons[t.s])}</span><span class="info"><span class="flex"><strong>${esc(t.title)}</strong>${tags(t)}</span><span class="meta">${rangeText(t)}${t.place?' · '+esc(t.place):''}</span></span>${badge(states[t.s],t.s)}<span class="meta wide">${icon('message-square')}${t.comments.length}</span>`,'ticket')
}
const scheme=window.matchMedia?.('(prefers-color-scheme: dark)')
const isDark=()=>store['datehub.theme']==='system'?!!scheme?.matches:store['datehub.theme']==='dark'
let dark=isDark()
function updateTheme(){
 dark=isDark()
 applyTheme()
 if($('.mode'))$('.mode').outerHTML=themeButton()
 paint();map?.setStyle(mapStyle(dark))
}
scheme?.addEventListener('change',()=>{if(store['datehub.theme']==='system')updateTheme()})
const logoPath=()=>dark?'./favicon-lagoon.svg':'./favicon.svg'
function applyTheme(){
 document.documentElement.dataset.theme=dark?'dark':'light'
 document.querySelector('link[rel="icon"]')?.setAttribute('href',logoPath())
 document.querySelector('.logo')?.setAttribute('src',logoPath())
}
applyTheme()
const linked={day:'',id:null,expanded:false}
const shortMonth=d=>d.toLocaleDateString('en-US',{month:'short'})
const weekOf=k=>shiftDay(k,-weekday(toDay(k)))
function upcoming(){return board.items.filter(t=>t.s===1&&finish(t)>=today).sort((a,b)=>a.date.localeCompare(b.date))[0]}
function focused(){
 return board.items.find(t=>t.id===linked.id)||(!linked.day?upcoming():null)
}
function activeDay(){
 const t=focused()
 return linked.day||(t?(t.date<=today?today:t.date):'')
}
function banner(){
 const t=focused(),k=activeDay(),up=upcoming()
 const reset=(linked.day||linked.id)&&up&&t!==up?btn('upnext',icon('undo-2')+'Up next','toNext'):''
 if(!t&&(!k||viewOnly))return '<div class="box">'+btn('dates',icon('calendar-plus')+'No upcoming dates','ticket')+'</div>'
 const stamp=k?'<span class="focusStamp"><b>'+shortMonth(toDay(k)).toUpperCase()+'</b>'+toDay(k).getDate()+'</span>':icon('circle-dashed')
 const label=t?(t===up?(k===today?'Today':'Up next'):states[t.s]):'Plan a date'
 const body=stamp+'<span class="focusText"><strong>'+esc(t?t.title:'No date planned')+'</strong><small>'+(t?rangeText(t)+(t.place?' · '+esc(t.place):''):fmt(k))+'</small></span><span class="focusBadge">'+label+'</span>'+icon(t?'chevron-right':'plus')
 const more=k&&onDay(k).length>1?btn('day:'+k,'All '+onDay(k).length+' dates','toNext'):''
 return '<div class="box focusRow">'+btn(t?'open:'+t.id:'new:'+k,body,'focusLink tone'+(t?.s||0))+more+reset+'</div>'
}
function dayStatus(list){
 return list.some(t=>t.s===1)?list.some(t=>t.s===2)?'mixed':'planned':list.length?'done':'empty'
}
function dayName(k,list){
 return fmt(k)+' · '+(list.length?list.map(t=>t.title+' ('+states[t.s]+')').join(', '):(viewOnly?'No date planned':'Plan a date'))
}
function calendar(){
 const y=month.getFullYear(),m=month.getMonth(),n=new Date(y,m+1,0).getDate(),active=activeDay()
 let cells='<span></span>'.repeat(weekday(month))
 for(let d=1;d<=n;d++){
 const k=key(new Date(y,m,d)),list=onDay(k)
 const cls=[dayStatus(list),k===today?'today':'',k===active?'picked':'',list.some(t=>t.date<k)?'joinL':'',list.some(t=>finish(t)>k)?'joinR':''].join(' ')
 cells+='<div class="dayCell '+cls+'">'+filterButton('day:'+k,d,k===active,'',dayName(k,list))+'</div>'
 }
 return `<div class="box cal"><div class="line">${icon('calendar-days')}<h3>${month.toLocaleDateString('en-US',{month:'long',year:'numeric'})}</h3>${btn('today','Today','act push')}${btn('prev',icon('chevron-left'),'','Previous month')}${btn('next',icon('chevron-right'),'','Next month')}</div><div class="days">${weekLabels().map(c=>'<small>'+c+'</small>').join('')}${cells}</div></div>`
}
// Fixed week anchors keep month headings still while date cells follow each year's weekdays.
const monthHeadings=[0,5,9,13,18,22,26,31,35,39,44,48].map((week,m)=>
 '<small style="grid-column:'+(week+1)+'">'+shortMonth(new Date(2000,m,1))+'</small>'
).join('')
let heatYear=now.getFullYear()
function heat(){
 const active=activeDay(),year=heatYear
 const years=new Set([year,now.getFullYear()+1,now.getFullYear(),now.getFullYear()-1])
 for(const t of board.items)if(t.s)for(let y=+t.date.slice(0,4);y<=+finish(t).slice(0,4);y++)years.add(y)
 const start=new Date(year,0,1),endExclusive=new Date(year+1,0,1)
 const d=toDay(weekOf(key(start)))
 const weekdays=['',...weekLabels().map(x=>({Mo:'Mon',We:'Wed',Fr:'Fri'}[x]||''))].map(x=>'<small>'+x+'</small>').join('')
 let cells='',count=0
 while(d<endExclusive){
 for(let i=0;i<7;i++){
 const k=key(d),inside=d>=start&&d<endExclusive,list=inside?onDay(k):[]
 if(list.length)count++
 cells+=list.length?btn('day:'+k,'',dayStatus(list)+(k===active?' picked':''),dayName(k,list)):'<i '+(inside?'':'style="visibility:hidden"')+'></i>'
 d.setDate(d.getDate()+1)
 }}
 const choices=[...years].sort((a,b)=>b-a).map(y=>filterButton('year:'+y,String(y),y===year)).join('')
 return '<div class="box activity"><div class="line"><h3>Date activity</h3><small class="push">'+count+(count===1?' day':' days')+' with dates</small></div><div class="activityBody"><div class="graphFrame"><div class="weekdays">'+weekdays+'</div><div class="graphScroll"><div class="heatMonths">'+monthHeadings+'</div><div class="heat">'+cells+'</div></div></div><div class="years" aria-label="Activity year">'+choices+'</div></div><div class="heatFoot flex wrap"><span class="legend push"><i class="dot"></i>No date <i class="dot planned"></i>Scheduled <i class="dot done"></i>Completed</span></div></div>'
}
// Only show complete month names at either edge of the scrolling weeks.
let monthObserver
function observeMonths(){
 monthObserver?.disconnect()
 const graph=$('.graphScroll')
 if(!graph||!window.IntersectionObserver)return
 monthObserver=new IntersectionObserver(entries=>{
  for(const entry of entries){
   entry.target.style.opacity=entry.intersectionRatio>=.97?'1':'0'
  }
 },{root:graph,threshold:[0,.97]})
 graph.querySelectorAll('.heatMonths small').forEach(node=>monthObserver.observe(node))
}
function positionGraph(){
 observeMonths()
 const el=$('.graphScroll')
 if(!el)return
 const target=linked.day?.startsWith(String(heatYear))?toDay(linked.day):heatYear===now.getFullYear()?now:null
 if(target)el.scrollLeft=target.getMonth()/12*el.scrollWidth-el.clientWidth/2
 const active=$('.years [aria-pressed=true]')
 if(active)active.parentElement.scrollTop=active.offsetTop-40
}
function dashboard(){
 if(linked.id!==null){
 const t=board.items.find(t=>t.id===linked.id)
 if(!t||t.date>linked.day||finish(t)<linked.day){linked.id=null;linked.day=''}
 }
 if(linked.day&&!linked.id)linked.id=onDay(linked.day)[0]?.id??null
 return `${heading(esc(board.name),'dashTitle')}<div id="focusRow" aria-live="polite">${banner()}</div><div class="cols linkedGrid ${linked.expanded?'expanded':''}"><div id="calSlot">${calendar()}</div>${places()}</div><div id="heatSlot">${heat()}</div>`
}
function updateLinked(){
 $('#focusRow').innerHTML=banner()
 $('#calSlot').innerHTML=calendar()
 $('#heatSlot').innerHTML=heat()
 paint();positionGraph()
 map?.highlight?.(true)
}
function linkDate(k,t){
 linked.day=k;linked.id=t?.id??null
 if(k){
 const d=toDay(k);month=new Date(d.getFullYear(),d.getMonth(),1)
 heatYear=d.getFullYear()
 }
 updateLinked()
}
function chooseDay(k){
 const dates=onDay(k)
 linkDate(k,dates[0])
 if(viewOnly&&!dates.length)return
 if(dates.length!==1){
 popup(fmt(k),'<div class="box">'+dates.map(row).join('')+'</div>'+(viewOnly?'':'<div class="form">'+btn('new:'+k,icon('plus')+'Plan a date','primary')+'</div>'))
 }
}
// Dates without a chosen emoji get one from their labels.
function pinEmoji(t){
 const names=norm(t.labels||'')
 return t.emoji||(/food|dinner|lunch/.test(names)?'🍽️':/coffee|café/.test(names)?'☕':/outdoor|hike/.test(names)?'🌳':/trip/.test(names)?'🚗':/art/.test(names)?'🎨':'❤️')
}
const overlap=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom
// Hides captions that would cover another pin or caption. The selected date comes first, then the latest.
function placeCaptions(m,markers){
 const focus=focused(),taken=[]
 const spots=markers.map(({t,b,caption})=>{
  const {x,y}=m.project(locationOf(t)),half=caption.offsetWidth/2
  return {t,b,pin:{left:x-21,right:x+21,top:y-15,bottom:y+15},text:{left:x-half,right:x+half,top:y+17,bottom:y+35}}
 }).sort((a,b)=>Number(b.t===focus)-Number(a.t===focus)||compareDates(a.t,b.t))
 for(const spot of spots){
  const hide=spot.t!==focus&&(taken.some(x=>overlap(x,spot.text))||spots.some(x=>x!==spot&&overlap(x.pin,spot.text)))
  spot.b.classList.toggle('quiet',hide)
  if(!hide)taken.push(spot.text)
 }
}
function drawPins(m,pins){
 const markers=[],drawn=[]
 for(const t of pins){
 const b=document.createElement('button')
 b.type='button';b.className='marker';b.dataset.key='pin:'+t.id;b.title=t.title;b.setAttribute('aria-label',t.title)
 const symbol=document.createElement('span');symbol.className='pinEmoji';symbol.textContent=pinEmoji(t)
 const caption=document.createElement('span');caption.className='pinCaption';caption.textContent=(t.date?fmt(t.date,{month:'short',day:'numeric'})+' · ':'')+t.title
 b.append(symbol,caption)
 const marker=new maplibregl.Marker({element:b})
 marker.setLngLat(locationOf(t)).addTo(m);drawn.push(marker)
 markers.push({t,b,caption})
 }
 const arrange=()=>placeCaptions(m,markers)
 m.on('zoom',arrange)
 m.clearPins=()=>{m.off('zoom',arrange);for(const marker of drawn)marker.remove()}
 m.highlight=pan=>{
 const focus=focused()
 for(const {t,b} of markers){
 const active=t===focus
 b.setAttribute('aria-pressed',String(active))
 if(active&&pan){
 const pos=locationOf(t),p=m.project(pos),el=m.getContainer()
 if(p.x<95||p.x>el.clientWidth-95||p.y<72||p.y>el.clientHeight-62)m.easeTo({center:pos,duration:250})
 }
 }
 placeCaptions(m,markers)
 }
 m.highlight(false)
}

const pageSize=10,listView={scroll:0,page:1}
const norm=x=>x.toLowerCase().trim()
const splitLabels=t=>[...new Set(t.labels.split(',').map(x=>x.trim()).filter(Boolean))]
function clearList(){
 query='';filter=-1;listView.scroll=0;listView.page=1
}
function parseQuery(input){
 const words=norm(input).match(/(?:[^\s"]+|"[^"]*"?)+/g)||[]
 return words.map(word=>{
 const clean=word.replaceAll('"','')
 const match=clean.match(/^(is|status|author|label):(.+)$/)
 return match?[match[1],match[2]]:['text',clean]
 })
}
function matchesSearch(t,terms){
 const author=norm(t.author||''),labels=splitLabels(t).map(norm)

 const text=norm([t.title,t.place,t.labels,t.desc,author,states[t.s],t.date,t.end,rangeText(t)].join(' '))
 return terms.every(([field,value])=>{
 switch(field){
 case 'is':case 'status':return norm(states[t.s])===value
 case 'author':return author===value
 case 'label':return labels.includes(value)
 default:return text.includes(value)
 }
 })
}
const listCount=n=>'<span class="count">'+n+'</span>'
function filterButton(k,text,pressed,cls='',name='',attrs=''){
 return btn(k,text,cls,name,'aria-pressed="'+pressed+'" '+attrs)
}

function issueRow(t){
 const name=t.author,n=t.comments.length
 return `<article class="listItem">
 <span class="listState" style="color:${colors[t.s]}" role="img" aria-label="${states[t.s]}" title="${states[t.s]}">${icon(icons[t.s])}</span>
 <div class="listBody"><div class="flex wrap"><a href="${esc(dateURL(t.id))}" data-key="open:${t.id}" class="listTitle">${esc(t.title)}</a>${tags(t)}</div>
 <div class="meta">${name?'By '+esc(name)+' · ':''}${rangeText(t)}${t.place?' · '+icon('map-pin')+esc(t.place):''}</div></div>
 ${name?'<span class="avatar wide '+(name===me?'':'other')+'" title="'+esc(name)+'" aria-hidden="true">'+esc(Array.from(name)[0])+'</span>':''}
 <span class="flex commentsTotal" aria-label="${n} comments">${icon('message-square')}${n}</span></article>`
}

function pagination(pages){
 if(pages<2)return ''
 const current=listView.page
 const step=(direction,target,label)=>btn('listPage:'+target+':'+direction,icon('chevron-'+direction),'',label,target<1||target>pages?'disabled':'')
 const buttons=[]
 let last=0
 const numbers=pages<=5?Array.from({length:pages},(_,i)=>i+1):[1,current-1,current,current+1,pages]
 for(const n of numbers){
  if(n<=last||n>pages)continue
  if(n>last+1)buttons.push('<span aria-hidden="true">…</span>')
  buttons.push(btn('listPage:'+n,n,'','Page '+n,n===current?'aria-current="page"':''))
  last=n
 }
 return '<div class="pagination flex" role="navigation" aria-label="Date pages">'+step('left',current-1,'Previous page')+buttons.join('')+step('right',current+1,'Next page')+'</div>'
}
function results(){
 const terms=parseQuery(query),base=board.items.filter(t=>matchesSearch(t,terms))
 const list=base.filter(t=>filter===-1||filter===t.s).sort(compareDates)

 const controls=[-1,1,0,2].map(i=>filterButton('filter:'+(i+1),icon(i===-1?'layers':icons[i])+(states[i]||'All')+listCount(i===-1?base.length:base.filter(t=>t.s===i).length),filter===i)).join('')
 const pages=Math.ceil(list.length/pageSize)
 listView.page=Math.min(listView.page,pages||1)
 const start=(listView.page-1)*pageSize,visible=list.slice(start,start+pageSize)
 const total=(pages>1?(start+1)+'–'+(start+visible.length)+' of ':'')+list.length+' date'+(list.length===1?'':'s')
 const empty='<div class="center">'+icon('search')+(board.items.length?'<strong>No matching dates</strong>'+btn('clearList','Clear search and filters','act'):'<strong>No dates yet</strong>'+(viewOnly?'':'Use New date to add your first idea.'))+'</div>'
 return (
 `<div class="box"><div class="statusBar" role="group" aria-label="Filter by status">${controls}<small class="push wide" aria-live="polite">${total}</small></div>${visible.map(issueRow).join('')||empty}${pagination(pages)}</div>`)
}
function dates(){
 return heading('Dates')+`<div class="listTools"><label class="searchBox">${icon('search')}<input type="search" class="search" aria-label="Search dates" placeholder="Search dates…" value="${esc(query)}"></label></div><div id="rows">${results()}</div>`
}
function refreshList(){
 const focus=document.activeElement?.dataset.key
 $('#rows').innerHTML=results()

 paint()
 if(focus&&document.activeElement===document.body)Array.from($('#rows').querySelectorAll('button')).find(b=>b.dataset.key===focus)?.focus({preventScroll:true})
}
function listAction(k,n){
 listView.page=k==='listPage'?+n:1
 if(k==='filter')filter=+n-1
 if(k==='clearList'){clearList();$('.search').value=''}
 refreshList()
 if(k==='listPage'){
  $('.pagination [aria-current]')?.focus({preventScroll:true})
  window.scrollTo(0,0)
 }
}

const md=markdownit({html:false,breaks:true,linkify:true}).disable('image')
md.validateLink=url=>/^https?:\/\//i.test(url)
md.renderer.rules.link_open=(tokens,i,o,env,renderer)=>{
 tokens[i].attrSet('target','_blank')
 tokens[i].attrSet('rel','noopener noreferrer')
 return renderer.renderToken(tokens,i,o)
}
const drafts=new Map()
// Older reactions have a display name only. Keep the app's original toggle for those.
function legacyReaction(post,x){
 return post.reactions?.[x]?.findIndex((name,i)=>name===me&&!reactionIds(post,x)?.[i])??-1
}
function reactBar(post,index){
 return `<div class="flex wrap reactions">${viewOnly?'':btn('pick:'+index,icon('smile-plus'),'','Add reaction')}${emoji.map((x,i)=>{
 const names=post.reactions?.[x]||[],mine=reactionIndex(post,x,account.uid)>=0||legacyReaction(post,x)>=0
 return names.length?filterButton('react:'+index+':'+i,x+' '+names.length,mine,mine&&!viewOnly?'active':'',names.join(', '),viewOnly?'disabled':''):''
 }).join('')}<div class="choices" id="choices${index}"></div></div>`
}
function face(name){
 if(!name)return '<div class="avatar other" aria-hidden="true">'+icon('file-text')+'</div>'
 return '<div class="avatar '+(name===me?'':'other')+'" aria-hidden="true">'+esc(Array.from(name)[0])+'</div>'
}
const edits=new Map()
let historyFor,expanded,threadId
const postAt=(t,index)=>index==='origin'?t:t.comments[index]
const mine=c=>c.authorUid?c.authorUid===account.uid:c.author===me
const canRevise=(p,index)=>!viewOnly&&p&&(index==='origin'||mine(p))
const postKey=(p,index)=>index==='origin'?JSON.stringify([p.desc,p.versions?.length]):JSON.stringify([p.id,p.author,p.at,p.date,p.msg,p.versions?.length])
function matchesEdit(t,edit){
 const post=postAt(t,edit.index)
 return canRevise(post,edit.index)&&postKey(post,edit.index)===edit.key
}
function versionsHTML(post,first){
 const versions=post.versions
 const rows=versions.map(v=>v.text).concat(first?post.desc:post.msg).map((text,i)=>{
  const previous=versions[i-1]
  const label=i===versions.length?'Current':i?'Version '+(i+1):'Original'
  const when=previous?esc(previous.by)+' · '+stampText(previous):first?fmt(post.opened):stampText(post)
  return `<div><small><b>${label}</b>${when?' · '+when:''}</small><div class="prose">${md.render(text||'_No description yet._')}</div></div>`
 })
 return '<section class="versions"><strong>'+(first?'Description':'Comment')+' versions</strong>'+rows.reverse().join('')+'</section>'
}
function inlineEditor(edit,first){
 return `<form id="revise">
 <div class="flex writeTabs">${btn('write','Write','chosen')}${btn('preview','Preview')}</div>
 <textarea name="revision" rows="4" aria-label="Edit ${first?'description':'comment'}" maxlength="${first?limits.desc:limits.comment}">${esc(edit.text)}</textarea>
 <div class="prose" hidden></div>
 <div class="flex wrap bottom"><small>Markdown supported</small>${btn('discard','Cancel','push')}<button class="primary" ${edit.text.trim()===edit.original||!first&&!edit.text.trim()?'disabled':''}>${icon('check')}Save</button></div></form>`
}
function postHTML(post,index){
 const first=index==='origin',author=post.author,date=first?post.opened:post.at||post.date
 const edit=edits.get(selected),editing=edit?.index===index&&matchesEdit(current(),edit),open=expanded===index
 const edited=post.versions?.length?btn('versions:'+index,'Edited','edited','','aria-expanded="'+open+'"'):''
 const action=!editing&&canRevise(post,index)?btn('revise:'+index,icon('pencil')+'Edit','editText','Edit '+(first?'description':'comment')):''
 const remove=!first&&!editing&&canDelete(post)?btn('uncomment:'+index,icon('trash-2'),'','Delete comment'):''
 const body=editing?inlineEditor(edit,first):'<div class="prose">'+md.render(first?post.desc||'_No description yet._':post.msg)+'</div>'+reactBar(post,index)
 return `<article class="entry ${first?'origin':''}">${face(author)}<div class="box">
 <div class="posthead flex wrap"><strong>${esc(author||(first?'Description':'Guest'))}</strong><small>${date?(first?'opened on '+fmt(date):'commented on '+stampText(post)):first&&author?'opened this date':''}</small>${edited}
 <div class="flex push">${first&&author?'<span class="authorTag">Author</span>':''}${action}${remove}</div></div>
 ${body}${open&&edited?versionsHTML(post,first):''}</div></article>`
}
function detail(t){
 const edit=edits.get(t.id)
 const conflict=edit&&!matchesEdit(t,edit)?`<div class="box stale"><strong>This post changed. Copy your draft before closing it.</strong><textarea readonly aria-label="Unsaved edit">${esc(edit.text)}</textarea>${btn('discard','Close','act')}</div>`:''
 const history=historyFor===t.id,events=t.history||[]
 const tab=(key,label,active)=>filterButton('thread:'+key,label,active,active?'chosen':'')
 const tabs='<div class="flex writeTabs discussionTabs" role="group" aria-label="Discussion">'+
  tab('comments',icon('message-square')+'Comments'+listCount(t.comments.length),!history)+
  tab('history',icon('history')+'Edit history'+listCount(events.length),history)+'</div>'
 const timeline=()=>events.map(h=>`<div class="event"><span>${icon('history')}</span><div><b>${esc(h.by)}</b> ${esc(h.message)} <small>· ${stampText(h.at?h:{date:h.day})}</small></div></div>`).join('')||'<small class="noEdits">No edits yet.</small>'
 const complete=t.s===1?btn('done',icon('check')+'Mark as completed','act'):''
 const composer=viewOnly?'':`<div class="entry compose">${face(me)}<form id="comment" class="box">
 <div class="flex writeTabs">${btn('write','Write','chosen')}${btn('preview','Preview')}<small class="push">${esc(me)}</small></div>
 <textarea name="msg" maxlength="${limits.comment}" rows="3" aria-label="Add a comment" placeholder="Add a comment…">${esc(drafts.get(t.id)||'')}</textarea><div id="preview" class="prose" hidden></div>
 <div class="flex wrap bottom"><small>Markdown supported</small><div class="flex push commentActions">${complete}<button class="primary" ${drafts.get(t.id)?.trim()?'':'disabled'}>Comment</button></div></div></form></div>`
 const meta=(i,label,body)=>`<div class="fact">${icon(i)}<div><b>${label}</b>${body}</div></div>`
 const status=meta(icons[t.s],'Status',badge(states[t.s],t.s))
 const opened=t.author?meta('user','Opened by',esc(t.author)+(t.opened?'<br><small>'+fmt(t.opened)+'</small>':'')):''
 const side=`<aside>${status}${meta('calendar-days','When',fmt(t.date)+(t.end?' – '+fmt(t.end)+'<br><small>'+duration(t.date,t.end)+'</small>':''))}${meta('map-pin','Location',esc(t.place||'Not set'))}${opened}</aside>`
 return `<div class="issue">
 <div class="flex wrap issueTitle"><h2>${esc(t.title)}</h2><div class="flex push threadActions">${viewOnly?'':btn('edit',icon('pencil')+'Edit details','act')}${btn('copyDate',icon('link')+'Copy link','act')}</div></div>
 <div class="discussion"><div class="thread">${conflict}${postHTML(t,'origin')}${tabs}${history?timeline():t.comments.map((c,i)=>postHTML(c,String(i))).join('')+composer}</div>${side}</div></div>`
}
// Older comments have a day but no time.
function stampText(c){
 if(!c.at)return fmt(c.date)
 const when=new Date(c.at)
 if(store['datehub.format']==='iso')return key(when)+' '+when.toLocaleTimeString('en-GB',{timeStyle:'short'})
 return when.toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'})
}
const canDelete=c=>!viewOnly&&(role==='owner'||mine(c))
const onDay=k=>board.items.filter(t=>t.s&&t.date<=k&&finish(t)>=k).sort(compareDates)
function editor(t){
 return `<div class="sheet"><h2>${t.id?'Edit date':'New date'}</h2><form class="box form" id="editor">
 <div class="nameRow"><label>Name<input required maxlength="${limits.title}" name="title" value="${esc(t.title)}" placeholder="What should we do?"></label>
 <label>Emoji<input id="emojiCode" name="emoji" maxlength="80" value="${esc(t.emoji)}" placeholder=":ramen:" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" title="Shown as the map pin. Type a code such as :ramen: or an emoji."></label></div>
 <div class="statusGroup"><span id="statusLabel">Status</span><div role="group" aria-labelledby="statusLabel" class="segments">${states.map((s,i)=>`<button type="button" data-key="status:${i}" aria-pressed="${i===t.s}">${icon(icons[i])}${s}</button>`).join('')}</div></div>
 <input type="hidden" name="s" value="${t.s}">
 <div class="timing"><div class="flex"><label class="multi"><input id="multi" type="checkbox" ${(t.multi??t.end)?'checked':''}>Multi-day</label><span class="push" id="duration" aria-live="polite"></span></div>
 <div class="pairs"><div class="dateField"><span id="startLabel">Date</span><input type="hidden" name="date" value="${esc(t.date)}"><button type="button" id="dateButton" aria-haspopup="dialog" aria-labelledby="startLabel dateValue">${icon('calendar-days')}<span id="dateValue"></span>${icon('chevron-down')}</button></div>
 <div class="dateField" id="endField"><span id="endLabel">End date</span><input type="hidden" name="end" value="${esc(t.end)}"><button type="button" id="endButton" aria-haspopup="dialog" aria-labelledby="endLabel endValue">${icon('calendar-days')}<span id="endValue"></span>${icon('chevron-down')}</button></div></div></div>
 <div class="statusGroup"><label for="mapLink">Google Maps link (optional)</label><div class="mapLinkRow"><span class="decor">${icon('link')}<input id="mapLink" type="url" placeholder="Paste a full link" autocomplete="off" aria-describedby="mapLinkHelp"></span><button type="button" class="act" id="mapLinkFill">Fill in</button></div><small id="mapLinkHelp" aria-live="polite">${mapLinkHint}</small></div>
 <div class="pairs"><label>Location<span class="decor">${icon('map-pin')}<input maxlength="${limits.place}" name="place" value="${esc(t.place)}" placeholder="Our favorite lookout"></span></label>
 <label>Coordinates (optional)<span class="decor">${icon('crosshair')}<input name="coords" maxlength="${limits.coords}" value="${esc(t.coords)}" placeholder="Latitude, longitude"></span></label></div>

 ${t.id?'':`<label>Description<textarea maxlength="${limits.desc}" rows="4" name="desc" placeholder="Add plans, links, or notes…">${esc(t.desc)}</textarea></label>`}
 <footer class="flex">${t.id?btn('delete','Delete','danger'):''}${btn(t.id?'detail':back,'Cancel','act push')}<button class="primary">${t.id?'Save changes':'Create date'}</button></footer></form></div>`
}
function scheduleFields(){
 const f=$('#editor').elements,{date,end}=f,active=+f.s.value>0,multi=$('#multi').checked
 document.querySelectorAll('#editor .segments button').forEach((b,i)=>b.setAttribute('aria-pressed',String(+f.s.value===i)))
 $('.timing').hidden=!active
 date.disabled=!active
 end.disabled=!multi||!active
 $('#endField').hidden=!multi
 $('#startLabel').textContent=multi?'Start date':'Date'
 for(const field of [date,end]){
  const button=$('#'+field.name+'Button')
  button.querySelector('span').textContent=field.value?fmt(field.value,{weekday:'short',month:'short',day:'numeric',year:'numeric'}):'Select date'
  button.classList.toggle('blank',!field.value)
 }
 $('#duration').textContent=multi?duration(date.value,end.value):''
}
const mapLinkHint='Fills in the location and coordinates below.'
// Fills the location fields. The link itself isn't saved.
function readMapLink(){
 const text=$('#mapLink').value.trim(),found=mapLink(text),{place,coords}=$('#editor').elements
 let help='Paste a Google Maps link first.'
 if(found?.coords){
  coords.value=found.coords
  if(found.place)place.value=found.place
  help=(found.place?'Location and coordinates filled in.':'Coordinates filled in. This link has no place name.')+(found.exact?'':' The coordinates are approximate.')
 }else if(found?.short)help='Short links hide the location. Open it in a browser, then copy the full link from the address bar.'
 else if(text)help='No location found. Open the place in Google Maps and copy the full link from the address bar.'
 $('#mapLinkHelp').textContent=help
}
function setupEditor(){
 scheduleFields()
 $('#emojiCode').onfocus=e=>e.target.select()
 $('#mapLinkFill').onclick=readMapLink
 $('#mapLink').oninput=()=>$('#mapLinkHelp').textContent=mapLinkHint
 $('#mapLink').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();readMapLink()}}
 $('#dateButton').onclick=()=>chooseDate('date')
 $('#endButton').onclick=()=>chooseDate('end')
}
function chooseDate(target){
 const {date,end,s}=$('#editor').elements
 const multi=!end.disabled,completed=s.value==='2'
 const max=completed?today:'9999-12-31'
 const latestStart=multi?shiftDay(max,-1):max
 let start=date.value<=latestStart?date.value:''
 let last=multi&&start&&end.value>start&&end.value<=max?end.value:''
 let part=target==='end'&&start?'end':'date'
 const minimum=()=>part==='end'?shiftDay(start,1):'1000-01-01'
 const limit=k=>k<minimum()?minimum():k>max?max:k
 let cursor=limit((part==='end'?last:'')||start||today)
 const dialog=document.createElement('dialog')
 dialog.className='datehub datePicker'
 dialog.setAttribute('aria-label',multi?'Choose date range':'Choose date')
 document.body.append(dialog)
 const action=(id,content,title,extra='')=>'<button type="button" data-action="'+id+'" aria-label="'+esc(title)+'" '+extra+'>'+content+'</button>'
 const months=Array.from({length:12},(_,m)=>new Date(2020,m,1).toLocaleDateString('en-US',{month:'long'}))
 const allowed=k=>k.length===10&&k>='1000-01-01'&&k<=max&&(part==='end'?k>start:k<=latestStart)
 function renderPicker(focus){
  const d=toDay(cursor),y=d.getFullYear(),m=d.getMonth()
  const first=new Date(y,m,1),min=minimum()
  const range=(field,label,k)=>action(field,'<small>'+label+'</small><strong>'+(k?fmt(k):'Select date')+'</strong>',label+(k?' '+fmt(k):''),'aria-pressed="'+(part===field)+'" '+(field==='end'&&!start?'disabled':''))
  const choices=(arr,current)=>arr.map(([v,label])=>'<option value="'+v+'" '+(v===current?'selected':'')+'>'+label+'</option>').join('')
  const years=[]
  for(let n=Math.max(+min.slice(0,4),y-15);n<=Math.min(+max.slice(0,4),y+15);n++)years.push([n,n])
  const monthSelect='<select aria-label="Month">'+choices(months.map((x,i)=>[i,x]).filter(([i])=>{const ym=y+'-'+pad(i+1);return ym>=min.slice(0,7)&&ym<=max.slice(0,7)}),m)+'</select>'
  const yearSelect='<select aria-label="Year">'+choices(years,y)+'</select>'
  const prev=action('prev',icon('chevron-left'),'Previous month',cursor.slice(0,7)===min.slice(0,7)?'disabled':'')
  const next=action('next',icon('chevron-right'),'Next month',cursor.slice(0,7)===max.slice(0,7)?'disabled':'')
  let cells=weekLabels().map(x=>'<small>'+x+'</small>').join('')
  let tab=allowed(cursor)?cursor:''
  for(let i=0;i<42;i++){
   const cell=new Date(y,m,i+1-weekday(first))
   if(cell.getFullYear()<1000||cell.getFullYear()>9999){cells+='<div></div>';continue}
   const k=key(cell),outside=k.slice(0,7)!==cursor.slice(0,7)
   const selected=k===start||k===last,between=last&&start<k&&k<last
   const cls=[outside?'muted':'',between?'between':'',last&&k===start?'from':'',k===last?'until':''].join(' ')
   if(!tab&&!outside&&allowed(k))tab=k
   const attrs='aria-pressed="'+selected+'" tabindex="'+(k===tab?0:-1)+'" '+(allowed(k)?'':'disabled ')+(k===today?'aria-current="date"':'')
   cells+='<div class="'+cls+'">'+action(k,toDay(k).getDate(),fmt(k,{weekday:'long',month:'long',day:'numeric',year:'numeric'}),attrs)+'</div>'
  }
  const note=multi?(duration(start,last)||(part==='end'?'Choose an end date':'Choose a start date')):completed?'Today or earlier':fmt(today,{weekday:'short',month:'short',day:'numeric'})
  dialog.innerHTML='<div class="pickerTitle flex"><h3>'+(multi?'Choose dates':'Choose a date')+'</h3>'+action('close',icon('x'),'Cancel')+'</div>'+
   (multi?'<div class="rangeFields">'+range('date','Start',start)+range('end','End',last)+'</div>':'')+
   '<div class="monthNav flex">'+prev+monthSelect+yearSelect+next+'</div><div class="pickerDays">'+cells+'</div>'+
   '<div class="pickerFoot flex">'+action('today','Today','Go to today',today<min?'disabled':'')+'<small aria-live="polite">'+note+'</small>'+(multi?action('apply','Apply','Apply dates',last?'':'disabled'):'')+'</div>'
  paint()
  if(focus) focusControl(focus)
 }
 function focusControl(which){
  const el=dialog.querySelector('[data-action="'+which+'"]:enabled,select[aria-label="'+which+'"]')||dialog.querySelector('[tabindex="0"]')||dialog.querySelector('[data-action=next]:enabled')||dialog.querySelector('[data-action=prev]')
  el.focus({preventScroll:true})
 }
 function move(y,m,focus){
  const d=new Date(y,m,1)
  if(d.getFullYear()<1000||d.getFullYear()>9999)return
  d.setDate(Math.min(toDay(cursor).getDate(),new Date(y,m+1,0).getDate()))
  cursor=limit(key(d));renderPicker(focus)
 }
 function apply(){
  date.value=start
  end.value=last
  scheduleFields()
  dialog.close()
 }
 dialog.onchange=e=>{
  const field=e.target.getAttribute('aria-label'),d=toDay(cursor)
  move(field==='Year'?+e.target.value:d.getFullYear(),field==='Month'?+e.target.value:d.getMonth(),field)
 }
 dialog.onclick=e=>{
  if(e.target===dialog){
   const r=dialog.getBoundingClientRect()
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()
   return
  }
  const a=e.target.closest('button')?.dataset.action
  if(!a)return
  const d=toDay(cursor)
  if(a==='close')return dialog.close()
  if(a==='prev'||a==='next')return move(d.getFullYear(),d.getMonth()+(a==='prev'?-1:1),a)
  if(a==='today'){cursor=today;renderPicker('today');return}
  if(a==='date'||a==='end'){part=a;cursor=limit((a==='date'?start:last)||start||today);renderPicker(a);return}
  if(a==='apply'&&last)return apply()
  if(!allowed(a))return
  cursor=a
  if(part==='date'){
   start=a;last=''
   if(!multi)return apply()
   part='end';cursor=shiftDay(a,1)
  }else last=a
  renderPicker(cursor)
 }
 dialog.onkeydown=e=>{
  const k=e.target.dataset.action
  if(!k||!/^\d{4}-/.test(k))return
  const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key]
  if(!step)return
  e.preventDefault()
  const next=shiftDay(k,step)
  if(allowed(next)){cursor=next;renderPicker(next)}
 }
 dialog.onclose=()=>dialog.remove()
 renderPicker()
 dialog.showModal()
 focusControl(cursor)
}


function themeButton(){
 return btn('theme',icon(dark?'sun':'moon'),'mode',dark?'Switch to light mode':'Switch to dark mode')
}
function header(inside){
 const brand='<img class="logo" src="'+logoPath()+'" alt="DateHub" draggable="false">'
 const tabs=inside?'<nav class="flex">'+btn('home',icon('house')+'Home',page==='home'?'on':'')+btn('dates',icon('circle-dot')+'Dates',page!=='home'?'on':'')+'</nav>':''
 const actions=inside?btn('settings',icon('settings'),'gear','Settings','aria-haspopup="dialog" aria-controls="modal"'):themeButton()
 return '<header><div class="topNav flex">'+brand+tabs+'<div class="push flex">'+(inside&&viewOnly?'<small>View only</small>':'')+actions+'</div></div></header>'
}
// Fragments keep private IDs out of HTTP requests and work in any hosting folder.
function dateURL(id){
 const url=new URL(location.href)
 url.search=''
 url.hash='/dates/'+id
 return url.href
}
function syncRoute(push=false){
 const target=page==='editor'?(draft.id?'detail':back):page
 const hash=target==='detail'?'#/dates/'+selected:'#/'+target
 if(location.hash!==hash)history[push?'pushState':'replaceState']({back},'',hash)
}
function readRoute(){
 const hash=location.hash
 page=hash==='#/home'?'home':hash==='#/dates'?'dates':store['datehub.start']==='dates'?'dates':'home'
 if(hash.startsWith('#/dates/')){
  const match=/^#\/dates\/([1-9]\d*)$/.exec(hash)
  selected=match?Number(match[1]):undefined
  back=history.state?.back==='home'?'home':'dates'
  page='detail'
 }
}
function followRoute(){
 if(!board)return
 if(page==='dates')listView.scroll=window.scrollY
 modal.close()
 $('.datePicker')?.close()
 readRoute()
 render()
 window.scrollTo(0,page==='dates'?listView.scroll:0)
}
window.addEventListener('popstate',followRoute)
window.addEventListener('hashchange',()=>{
 if(board&&location.hash!==lastHash)followRoute()
})
let lastHash,draft
function render(push=false){
 map?.remove();map=null
 picker=-1
 if(page==='detail'&&!current()){page='dates';say('This date is no longer available.')}
 if(page!=='detail'||selected!==threadId){historyFor=expanded=undefined;threadId=selected}
 syncRoute(push)
 lastHash=location.hash
 app.innerHTML=header(true)+`
 <main>${page==='home'?dashboard():page==='dates'?dates():page==='detail'?detail(current()):editor(draft)}
 </main>`
 paint()
 positionGraph()
 if($('#live'))loadMap($('#live'))
 if(page==='editor')setupEditor();else queueMicrotask(flush)
}
const locationOf=t=>point(t.coords)
let onlyScheduled=false
const pinsForDisplay=()=>board.items.filter(t=>locationOf(t)&&(!onlyScheduled||t.s===1))
function places(){
 const pins=pinsForDisplay()
 return `<div class="box map"><div class="line">${icon('map')}<h3>Our places</h3><small class="push" id="pinCount" aria-live="polite">${pins.length} pinned</small>${btn('fit',icon('locate-fixed'),'','Recenter map')}${btn('expand',icon(linked.expanded?'minimize-2':'maximize-2'),'',linked.expanded?'Collapse map':'Expand map')}</div><div class="mapArea"><div class="mapFilter" role="group" aria-label="Dates on the map">${filterButton('pins:all','All',!onlyScheduled)}${filterButton('pins:scheduled','Scheduled',onlyScheduled)}</div><div id="live"></div></div></div>`
}
function loadMap(el){
 let pins=pinsForDisplay()
 const first=pins[0]||board.items.find(locationOf)
 const center=first?locationOf(first):[-73.974,40.773]
 function fallback(){
 if(!el.isConnected)return
 map?.remove();map=null
 el.innerHTML='<div class="center">Map unavailable. Check your connection and WebGL support.'+btn('retry','Retry','act')+'</div>'
 }
 try{
 const m=map=new maplibregl.Map({container:el,style:mapStyle(dark),center,zoom:13,attributionControl:false,scrollZoom:true,touchZoomRotate:true,doubleClickZoom:false})
 m.touchZoomRotate.disableRotation()
 m.addControl(new maplibregl.AttributionControl({compact:true}))
 m.addControl(new maplibregl.NavigationControl({showCompass:false}))
 let shown=false
 m.on('sourcedata',e=>{if(e.sourceDataType==='content'&&e.tile)shown=true})
 m.on('error',e=>{console.warn(e.error);if(!shown&&e.sourceId==='planet')setTimeout(()=>{if(!shown&&map===m)fallback()},4000)})
 const fit=()=>{
 if(!pins.length)return
 const start=locationOf(pins[0])
 if(pins.every(t=>String(locationOf(t))===String(start)))m.jumpTo({center:start,zoom:13})
 else{
 const bounds=new maplibregl.LngLatBounds()
 pins.forEach(t=>bounds.extend(locationOf(t)))
 m.fitBounds(bounds,{padding:{top:72,left:65,right:72,bottom:86},maxZoom:15,duration:0})
 }}
 m.recenter=fit
 m.updatePins=()=>{m.clearPins();pins=pinsForDisplay();drawPins(m,pins);fit()}
 drawPins(m,pins)
 paint();fit()
 const observe=new ResizeObserver(()=>{
 if(map!==m||!el.isConnected)return
 m.resize();fit()
 })
 observe.observe(el)
 m.on('remove',()=>observe.disconnect())
 }catch(e){console.warn(e);fallback()}
}

// index.html shows this before any script loads.
const loading=app.innerHTML
function screen(html){
 modal.close();modal.innerHTML='';map?.remove();map=null
 app.innerHTML=html
}
function shell(html){
 screen(header(false)+'<main class="launch"><div class="box form joinCard">'+html+'</div></main>')
 paint()
}
// Google's standard button: https://developers.google.com/identity/branding-guidelines
const googleLogo='<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'
function signIn(message=''){
 const note=cloud.emulated?'Local emulator · Test accounts only':''
 shell('<h2>Sign in</h2>'+'<p>Private planner. Ask the owner for an invitation.</p>'+btn('login',googleLogo+'Sign in with Google','googleButton')+
 '<small role="status">'+esc(message||note)+'</small>')
}
let unwatchSharing,people=[]
function stopSharing(){
 unwatchSharing?.()
 unwatchSharing=null;people=[]
}
function rolePicker(label,value='viewer'){
 return '<select aria-label="'+esc(label)+'" name="role"><option value="viewer">Viewer</option><option value="editor" '+(value==='editor'?'selected':'')+'>Editor</option></select>'
}
function showPeople(){
 const list=$('#sharedPeople')
 if(!list)return
 list.innerHTML=people.map((person,i)=>{
  const pending=person.kind==='invitations'
  return '<div class="personRow" data-person="'+i+'"><div><strong>'+esc(person.email)+'</strong><small>'+(pending?'Invitation pending':'Active')+'</small></div>'+
   rolePicker('Role for '+person.email,person.role)+btn('removeAccess',pending?'Cancel invite':'Remove','danger',(pending?'Cancel invitation for ':'Remove access for ')+person.email)+'</div>'
 }).join('')
}
function accessFields(){
 return `<div class="stack" id="shareFields">
 <form id="invitePerson" class="stack">
 <label>Google account<input name="email" type="email" required maxlength="254" placeholder="name@example.com" autocomplete="off"></label>
 <div class="flex">${rolePicker('Invitation role')}<button class="primary" disabled>Invite</button></div>
 <small>Viewers can read the planner. Editors can also change dates, comment and react.</small>
 </form>
 <div class="flex"><input readonly aria-label="Dashboard URL" value="${esc(new URL('.',location.href).href)}">${btn('copyURL',icon('copy')+'Copy link','act')}</div>
 <small id="shareStatus" role="status">Share the link yourself. Only invited accounts can open it.</small>
 <div><h3>People with access</h3>
 <div class="personRow"><strong>${esc(account.email)}</strong><small>Owner · You</small></div>
 <div id="sharedPeople">Loading…</div></div></div>`
}
function watchAccess(){
 const form=$('#invitePerson')
 unwatchSharing=cloud.watchSharing(rows=>{
  people=rows
  showPeople()
  form.querySelector('button').disabled=false
 },err=>{
  form.querySelector('button').disabled=true
  $('#sharedPeople').textContent=cloud.explain(err)
 })
}
async function sharingAction(task,success){
 const status=$('#shareStatus')
 if(!status||status.dataset.saving)return
 status.dataset.saving='true'
 status.textContent='Working…'
 try{
  await task()
  status.textContent=success
 }catch(err){
  status.textContent=cloud.explain(err)
  if(status===$('#shareStatus'))showPeople()
 }finally{delete status.dataset.saving}
}
modal.addEventListener('close',()=>{if(!modal.open)stopSharing()})
const sections=[
 ['general','General','settings'],['access','Manage access','users'],['backups','Backups','database'],
 ['about','About DateHub','info']
]
function preference(name,label,options){
 const choices=Object.entries(options).map(([value,text])=>'<option value="'+value+'" '+(store['datehub.'+name]===value?'selected':'')+'>'+text+'</option>')
 return '<label>'+label+'<select name="'+name+'">'+choices.join('')+'</select></label>'
}
const projectLink=(url,title)=>'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(title)+icon('arrow-up-right')+'</a>'
function about(){
 const repo='https://github.com/ddfabbro/datehub'
 return `<div class="stack about">
 <div class="flex"><img src="${logoPath()}" alt="" width="48" height="48"><div><strong>DateHub</strong><br><small>Version ${esc(version)} · GPL-3.0-only</small></div></div>
 <div class="flex wrap">${projectLink(repo,'Source code')}${projectLink(repo+'/blob/main/CHANGELOG.md','Changelog')}${projectLink(repo+'/blob/main/LICENSE','GPL v3')}</div>
 ${licenses()}
 </div>`
}
function licenses(){
 return `<div class="stack licenses">
 <h3>Open-source licenses</h3>
 <div id="libraries"><small role="status">Loading libraries…</small></div>
 <div class="mapCredits"><h3>Map attribution</h3>
 <small>Tiles by ${projectLink('https://openfreemap.org/','OpenFreeMap')} using ${projectLink('https://openmaptiles.org/','OpenMapTiles')}. Data © ${projectLink('https://www.openstreetmap.org/copyright','OpenStreetMap contributors')} (ODbL).</small></div>
 </div>`
}
async function loadLicenses(){
 const list=$('#libraries')
 try{
  const response=await fetch('./licenses.json')
  if(!response.ok)throw Error()
  const {libraries,notices}=await response.json()
  if(!list.isConnected)return
  const rows=libraries.map(({name,version,license,parent,url,notice})=>{
   const source=/^https:\/\//.test(url)?projectLink(url,'Project website'):''
   const details=document.createElement('details')
   details.innerHTML=`<summary><span><strong>${esc(name)}</strong><small>${esc(license)}${parent?' · via '+esc(parent):''}</small></span>
    <small>${esc(version||'')}</small>${icon('chevron-down')}</summary>
    <div class="notice">${source}<pre tabindex="0" aria-label="License for ${esc(name)}"></pre></div>`
   details.querySelector('pre').textContent=notices[notice]
   return details
  })
  list.replaceChildren(...rows)
  paint()
 }catch{
  if(list.isConnected)list.innerHTML='<small role="status">Could not load licenses. Reopen About DateHub to retry.</small>'
 }
}
function settingsBody(section){
 switch(section){
 case 'general':{
  const dashboard=role==='owner'?`<label>Dashboard name<input name="name" required pattern=".*\\S.*" title="Enter a dashboard name" maxlength="36" value="${esc(board.name)}"></label>`:''
  const themes=[['light','Apricot'],['dark','Lagoon'],['system','System']].map(([id,label])=>
   btn('appearance:'+id,'<span class="swatch '+id+'">'+icon(id==='system'?'monitor':id==='light'?'sun':'moon')+'</span>'+label,'','','aria-pressed="'+((store['datehub.theme']||'light')===id)+'"')).join('')
  return `<form id="settings" class="stack">
   ${dashboard}
   <div class="deviceSettings stack">
   <h3>Appearance</h3><div class="themes" role="group" aria-label="Appearance">${themes}</div>
   <h3>Preferences</h3>
   ${preference('week','First day of the week',{sunday:'Sunday',monday:'Monday'})}
   ${preference('format','Date format',{month:'Dec 27, 2026',day:'27 Dec 2026',iso:'2026-12-27'})}
   ${preference('start','Start page',{home:'Home',dates:'Dates'})}
   <small>Appearance and preferences apply only to this browser.</small>
   </div><button class="primary">Save changes</button></form>`
 }
 case 'access':return accessFields()
 case 'backups':
  return '<small>Save a private copy of all dates and comments as a JSON file.</small>'+btn('export',icon('download')+'Download backup','act')+
   '<h3>Restore from a backup</h3>'+(board.items.length?'<small>Import is available only on an empty dashboard.</small>':btn('import',icon('upload')+'Import backup','act'))
 case 'about':return about()
 }
}
function settings(section='general'){
 const allowed=sections.filter(([id])=>role==='owner'||!['access','backups'].includes(id))
 const active=allowed.find(([id])=>id===section)
 if(!active)return
 stopSharing()
 const side=allowed.map(([id,label,symbol])=>
  btn('panel:'+id,icon(symbol)+label,'','','aria-current="'+(id===section?'page':'false')+'"')).join('')
 const options=allowed.map(([id,label])=>'<option value="'+id+'" '+(id===section?'selected':'')+'>'+label+'</option>').join('')
 popup('Settings',`<div class="settingsLayout"><div class="settingsNav">${side}</div>
 <div class="settingsBody stack"><h2 tabindex="-1">${active[1]}</h2>${settingsBody(section)}</div></div>
 <div class="accountFooter flex"><div><strong>${esc(me)}</strong><small>${esc(account.email)} · ${esc(role)}</small></div>
 ${btn('logout',icon('log-out')+'Sign out','act push','Sign out '+account.email)}</div>`)
 $('#popupTitle').insertAdjacentHTML('afterend','<select id="sectionPicker" aria-label="Settings section">'+options+'</select>')
 const picker=$('#sectionPicker')
 picker.onchange=()=>settings(picker.value)
 if(section==='about')loadLicenses()
 if(section==='access')watchAccess()
 if(picker.offsetWidth)picker.focus({preventScroll:true})
 else $('.settingsBody h2').focus({preventScroll:true})
}
function navigate(p){
 const restore=p==='dates'&&(page==='detail'||page==='editor')&&back==='dates'
 if(page==='dates')listView.scroll=window.scrollY
 page=p;render(true);window.scrollTo(0,restore?listView.scroll:0)
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-key]');if(!b)return
 if(b.matches('a')){
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button)return
  e.preventDefault()
 }
 const [k,n,r]=b.dataset.key.split(':')
 if(k==='theme'){
 store['datehub.theme']=dark?'light':'dark';updateTheme();$('.mode').focus({preventScroll:true});return
 }
 if(k==='login'||k==='logout'){
  b.disabled=true
  try{
   if(saving)await queue
   await (k==='login'?cloud.login():cloud.logout())
  }
  catch(err){say(cloud.explain(err))}
  finally{b.disabled=false}
  return
 }
 if(!board)return
 if(viewOnly&&['edit','new','react','done','delete','pick','uncomment'].includes(k))return
 if(role!=='owner'&&['copyURL','removeAccess','export','import'].includes(k))return
 // A failed save may reopen the editor, so let earlier saves finish first.
 if(['new','edit'].includes(k)&&saving){
  const start=session
  await queue
  if(start!==session||page==='editor'||viewOnly||k==='edit'&&!current())return
 }
 if(k==='panel')return settings(n)
 if(k==='appearance'){
  store['datehub.theme']=n;updateTheme()
  for(const button of modal.querySelectorAll('.themes button'))button.setAttribute('aria-pressed',String(button===b))
  return
 }
 if(k==='copyDate'&&page==='detail'){
  const url=dateURL(selected),start=session
  try{
   await navigator.clipboard.writeText(url)
   if(start===session)say('Date link copied. Only people with access can open it.')
  }catch{
   if(start!==session)return
   popup('Copy date link','<div class="form"><input readonly aria-label="Date link" value="'+esc(url)+'"><small>Only people with dashboard access can open this link.</small></div>')
   modal.querySelector('input').select()
  }
  return
 }
 if(k==='copyURL'){
  const input=$('#shareFields input[readonly]')
  input.select()
  const status=$('#shareStatus')
  try{await navigator.clipboard.writeText(input.value);status.textContent='Dashboard link copied.'}
  catch{status.textContent='Copy the selected link.'}
  return
 }
 if(k==='removeAccess'){
  const person=people[b.closest('[data-person]').dataset.person]
  const pending=person.kind==='invitations'
  if(confirm((pending?'Cancel invitation for ':'Remove access for ')+person.email+'?')){
   await sharingAction(()=>cloud.changeAccess(person,null),pending?'Invitation cancelled.':'Access removed.')
  }
  return
 }
 if(k==='import'&&!board.items.length){
  modal.close()
  popup('Import dashboard','<form id="importBoard" class="form"><label>JSON backup<input type="file" accept=".json" required id="backupFile"></label><small>Restore into this empty dashboard.</small><button class="primary">Import backup</button></form>')
  return
 }
 if(['dates','home','detail'].includes(k)){if(k==='dates'&&page==='home')clearList();navigate(k)}
 if(k==='settings')settings()

 if(k==='export'){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(board,null,2)],{type:'application/json'}));a.download='datehub-'+today+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }
 if(k==='close')modal.close()

 if(k==='status'){$('#editor').elements.s.value=n;scheduleFields()}

 if(k==='fit')map?.recenter()
 if(k==='pins'){
  onlyScheduled=n==='scheduled'
  for(const button of document.querySelectorAll('.mapFilter button'))button.setAttribute('aria-pressed',String(button===b))
  $('#pinCount').textContent=pinsForDisplay().length+' pinned'
  map?.updatePins()
 }
 if(k==='retry'){const el=$('#live');el.innerHTML='';loadMap(el)}
 if(k==='open'){modal.close();if(page!=='editor')back=page;selected=+n;navigate('detail')}
 if(k==='prev'||k==='next'){month.setMonth(month.getMonth()+(k==='prev'?-1:1));$('#calSlot').innerHTML=calendar();paint()}
 if(k==='year'&&heatYear!==+n){
  heatYear=+n
  // Keep the tapped control, scroll containers and focus in place.
  const updated=document.createElement('template')
  updated.innerHTML=heat()
  $('.graphScroll .heat').replaceWith(updated.content.querySelector('.heat'))
  $('.activity .line small').textContent=updated.content.querySelector('.line small').textContent
  for(const year of document.querySelectorAll('.years button'))year.setAttribute('aria-pressed',String(year===b))
 }
 if(k==='today')linkDate(today,onDay(today)[0])
 if(k==='day')chooseDay(n)
 if(k==='upnext'){const t=upcoming();if(t)linkDate(t.date<today?today:t.date,t)}
 if(k==='expand'){
 linked.expanded=!linked.expanded
 $('.linkedGrid').classList.toggle('expanded',linked.expanded)
 b.innerHTML=icon(linked.expanded?'minimize-2':'maximize-2')
 b.title=linked.expanded?'Collapse map':'Expand map';b.setAttribute('aria-label',b.title)
 paint();map?.resize();map?.recenter()
 }
 if(k==='pin'){
 const t=board.items.find(x=>x.id===+n)
 const same=pinsForDisplay().filter(x=>String(locationOf(x))===String(locationOf(t))).sort(compareDates)
 if(same.length>1){popup(esc(t.place||'Pinned dates'),'<div class="box">'+same.map(row).join('')+'</div>');return}
 if(t===focused()){back='home';selected=t.id;navigate('detail')}
 else linkDate(t.date,t)
 }
 if(k==='new'){modal.close();back=page;draft={s:n?1:0,date:n||''};navigate('editor')}
 if(k==='edit'){draft={...current()};navigate('editor')}
 if(page==='dates'&&['filter','clearList','listPage'].includes(k))listAction(k,n)
 if(k==='delete'&&confirm('Delete this date and its comments?'))change(d=>d.items=d.items.filter(t=>t.id!==selected),()=>{page=back;scrollTo(0,0)})
 if(k==='done'&&current()?.s===1){if(finish(current())>today&&!confirm('Mark this date completed today instead of on its future date?'))return;change((d,t)=>{t.s=2;if(t.date>today)t.date=today;if(t.end>=today)t.end=t.date===today?'':today;record(t,'marked this completed for '+defaultRange(t),me)})}

 if(k==='thread'){
  historyFor=n==='history'?selected:undefined
  render();$('[data-key="thread:'+n+'"]').focus({preventScroll:true})
 }
 if(k==='versions'){
  expanded=expanded===n?undefined:n
  render();$('[data-key="versions:'+n+'"]').focus({preventScroll:true})
 }
 if(k==='revise'){
  const p=postAt(current(),n),old=edits.get(selected)
  if(!canRevise(p,n))return
  if(old&&old.text!==old.original&&!confirm('Discard your unsaved edit?'))return
  const text=n==='origin'?p.desc:p.msg
  edits.set(selected,{index:n,text,original:text,key:postKey(p,n)})
  expanded=undefined
  render();$('#revise textarea').focus()
 }
 if(k==='discard'){edits.delete(selected);render()}
 if(k==='uncomment'&&canDelete(current().comments[n])&&confirm('Delete this comment?'))change((d,t)=>{
  t.comments.splice(n,1)
  // Preserve comment offsets for older clients.
  for(const h of t.history||[])if(h.after>n)h.after--
 })
 if(k==='pick'){
 if(picker!==-1)$('#choices'+picker)?.replaceChildren()
 picker=picker===n?-1:n
 if(picker!==-1)$('#choices'+n).innerHTML=emoji.map((x,i)=>btn('react:'+n+':'+i,x)).join('')
 }
 if(k==='write'||k==='preview'){
 const form=b.form,preview=k==='preview',field=form.querySelector('textarea'),output=form.querySelector('.prose')
 field.hidden=preview;output.hidden=!preview
 output.innerHTML=preview?md.render(field.value||'_Nothing to preview_'):''
 form.querySelectorAll('.writeTabs button').forEach(el=>el.classList.toggle('chosen',el===b))
 if(!preview)field.focus()
 }
 if(k==='react'){
 const preview=$('[name=msg]')?.hidden
 change((d,t)=>{
 const post=n==='origin'?t:t.comments[n]
 const x=emoji[r],legacy=legacyReaction(post,x)
 if(legacy>=0&&reactionIndex(post,x,account.uid)<0){
  const ids=reactionIds(post,x)
  if(!ids&&post.reactionUids)delete post.reactionUids[x]
  ids?.splice(legacy,1)
  post.reactions[x].splice(legacy,1)
 }else setReaction(post,x,account.uid,me,reactionIndex(post,x,account.uid)<0)
 })
 if(preview)$('#comment [data-key=preview]').click()
 }
})
document.addEventListener('input',e=>{
 if(e.target.name==='revision'){
  const edit=edits.get(selected)
  edit.text=e.target.value
  $('#revise .primary').disabled=edit.text.trim()===edit.original||edit.index!=='origin'&&!edit.text.trim()
 }
 if(e.target.name==='msg'){drafts.set(selected,e.target.value);$('#comment .primary').disabled=!e.target.value.trim()}
 if(e.target.matches('.search')){query=e.target.value;listView.page=1;refreshList()}
 if(e.target.matches('#multi'))scheduleFields()
 if(e.target.matches('#emojiCode')){
  const char=finishCode(e.target.value)
  if(char)e.target.value=char
 }
})
document.addEventListener('submit',async e=>{
 e.preventDefault()
 const a=Object.fromEntries(new FormData(e.target))
 for(const k in a)a[k]=a[k].trim()
 switch(e.target.id){
 case 'invitePerson':{
  if(role!=='owner')return
  const email=a.email.toLowerCase()
  await sharingAction(async()=>{
   if(people.some(p=>p.email===email))throw Error('That account is already listed.')
   await cloud.invite(email,a.role)
   e.target.reset()
  },'Invitation saved. Send the dashboard link to '+email+'.')
  break
 }
 case 'importBoard':{
 if(role!=='owner'||board.items.length||saving)return
 const start=session
 try{
 const data=JSON.parse(await $('#backupFile').files[0].text())
 if(start!==session||board.items.length)return
 const restored=cloud.validateImport(data)
 if(!confirm('Restore “'+restored.name+'” with '+restored.items.length+' dates into this empty dashboard?'))return
 importing=true
 await enqueue(async()=>{
  const saved=await cloud.restore(board,restored,rev)
  if(start!==session)return
  rev=saved.rev;board=restored;modal.close();render();say('Backup restored.')
 }).finally(()=>importing=false)
 }catch(err){alert(err.message)}
 break
 }
 case 'settings':
 for(const name of ['week','format','start'])store['datehub.'+name]=a[name]
 if(role==='owner'&&a.name&&a.name!==board.name){
  if(page==='editor'){
   const fields=$('#editor').elements
   draft={...draft,...Object.fromEntries(new FormData($('#editor'))),s:+fields.s.value,date:fields.date.value,end:fields.end.value,multi:$('#multi').checked}
  }
  change(d=>d.name=a.name,undefined,undefined,'Dashboard name saved.')
 }else{
  modal.close()
  if(page==='editor')scheduleFields()
  else render()
  say('Preferences saved on this device.')
 }
 break
 case 'revise':{
  const id=selected,edit=edits.get(id)
  if(!edit||edit.original===a.revision||edit.index!=='origin'&&!a.revision)return
  if(!matchesEdit(current(),edit))return say('This post changed. Copy your text, cancel and edit again.')
  change((d,t)=>reviseText(postAt(t,edit.index),a.revision,me),
   ()=>edits.delete(id),()=>{if(!edits.has(id))edits.set(id,edit)})
  break
 }
 case 'comment':
 if(a.msg){
  const id=selected
  change((d,t)=>addComment(t,a.msg,me,account.uid),
   ()=>{drafts.delete(id);requestAnimationFrame(()=>$('#comment')?.scrollIntoView({block:'nearest'}))},
   ()=>drafts.set(id,[a.msg,drafts.get(id)].filter(Boolean).join('\n\n')))
 }
 break
 case 'editor':
 if(!a.title)return say('Enter a name.')
 if(a.coords&&!point(a.coords))return say('Use latitude, longitude. Example −33.87, 151.21')
 if(a.emoji){
  const char=readEmoji(a.emoji)
  if(!char){$('#emojiCode').focus();return say('Unknown emoji code. Try another one or paste an emoji.')}
  a.emoji=char
 }
 a.s=+a.s;a.labels=draft.labels||''
 a.date||='';a.end||=''
 if(a.s&&(!a.date||(a.s===2&&a.date>today)))return chooseDate('date')
 if(a.s&&$('#multi').checked&&(!a.end||a.end<=a.date||(a.s===2&&a.end>today)))return chooseDate('end')
 if(!a.s){a.date='';a.end=''}
 const form=draft
 let saved
 // Adopt changes that arrived while the form was open, unless they touch this date.
 if(pending){
  const text=d=>JSON.stringify(d.items.find(t=>t.id===form.id))
  if(text(pending.board)!==text(board))return say('Another editor changed this date. Copy your text, cancel and edit again.')
  ;({board,rev}=pending);pending=null
 }
 change((d,t)=>{
 if(draft.id){recordEdit(t,a,me);Object.assign(t,a);saved=t.id}
 else saved=addDate(d,a,me)
 },()=>{
  selected=saved;page='detail'
  if(!form.id){clearList();syncRoute(true)}
  scrollTo(0,0)
 },
 ()=>{draft={...form,...a};selected=form.id;page='editor'})
 }
})
document.addEventListener('change',e=>{
 if(role==='owner'&&e.target.matches('#sharedPeople select')){
  const person=people[e.target.closest('[data-person]').dataset.person]
  const next=e.target.value
  e.target.value=person.role
  sharingAction(()=>cloud.changeAccess(person,next),'Role updated.')
  return
 }
})
let pending=null
function reset(){
 stopSharing();cloud.stop()
 pending=null;board=null;rev=0;session++;role='';viewOnly=true
 page=back='home';selected=draft=undefined;drafts.clear();edits.clear();historyFor=expanded=undefined;clearList()
 linked.day='';linked.id=null;linked.expanded=false;onlyScheduled=false
 toast.textContent=''
}
function failed(err){
 reset()
 const message=cloud.explain(err)
 if(!account)return signIn(message)
 shell('<h2>Can’t open this dashboard</h2><p>'+esc(message)+'</p><small>'+esc(account.email)+'</small>'+
 btn('login','Switch Google account','act')+btn('logout','Sign out','link'))
}
// Local development opens the dashboard with a test account. Hosted sites always ask for Google sign-in.
let autoSignIn=cloud.emulated
function accountChanged(user){
 reset()
 account=user
 const auto=autoSignIn
 autoSignIn=false
 if(!user)return auto?cloud.login().catch(failed):signIn()
 me=user.displayName||'Member'
 screen(loading)
 applyTheme()
 cloud.subscribe(user,receive,failed).catch(failed)
}
function receive(data){
 if(!account)return
 try{
 if(!valid(data.board))throw Error('This dashboard contains invalid date data.')
 const initial=!board
 const changedRole=role!==data.role
 role=data.role;viewOnly=role==='viewer'
 if(viewOnly)edits.clear()
 if(!initial&&changedRole){
  pending=null;modal.close();if(page==='editor')readRoute();draft=undefined
  if(rev>=data.rev){render();return}
 }
 if(!initial&&rev>=data.rev)return
 if(!initial&&(saving||page==='editor'||modal.open)){
 pending=data
 return
 }
 const msg=document.activeElement?.matches('#revise textarea,#comment textarea')?document.activeElement:null
 const previewing=[...app.querySelectorAll('#comment textarea[hidden],#revise textarea[hidden]')].map(field=>field.form.id)
 const start=msg?.selectionStart,end=msg?.selectionEnd
 const focusedSearch=document.activeElement?.matches('.search')
 const pos=$('.search')?.selectionStart
 board=data.board;rev=data.rev
 if(initial)readRoute()
 render()
 for(const id of previewing)$('#'+id+' [data-key=preview]')?.click()
 if(msg){
  const field=$('[name='+msg.name+']')
  field?.focus({preventScroll:true});field?.setSelectionRange(start,end)
 }
 if(focusedSearch&&$('.search')){$('.search').focus({preventScroll:true});$('.search').setSelectionRange(pos,pos)}
 }catch(err){failed(err)}
}
function flush(){
 if(!pending||saving||page==='editor'||modal.open)return
 const item=pending
 pending=null
 if(item.rev>rev)receive(item)
}
modal.addEventListener('close',flush)
try{cloud.observe(accountChanged,failed)}catch(err){failed(err)}
