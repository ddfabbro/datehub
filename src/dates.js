// Date logic shared by the app and the MCP server. No browser or Firebase code.
export const states=['Backlog','Scheduled','Completed']
// Longest text of each field.
export const limits={title:120,place:160,coords:60,desc:8000,comment:4000,emoji:40}
export const pad=n=>String(n).padStart(2,'0'),key=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())
export const fmt=(d,options={month:'short',day:'numeric',year:'numeric'})=>d?new Date(d+'T12:00').toLocaleDateString('en-US',options):'No date yet'
export const toDay=k=>new Date(k+'T12:00')
export function shiftDay(k,n){const d=toDay(k);d.setDate(d.getDate()+n);return key(d)}
export const finish=t=>t.end||t.date
export const nights=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000
export function duration(a,b){
 const n=nights(a,b)
 return n>0?(n+1)+' days · '+n+(n===1?' night':' nights'):''
}
export function rangeText(t){
 if(!t.end)return fmt(t.date)
 return fmt(t.date,t.date.slice(0,4)===t.end.slice(0,4)?{month:'short',day:'numeric'}:undefined)+' – '+fmt(t.end)+' · '+duration(t.date,t.end)
}
// Latest first. Ideas without a date go last.
export function compareDates(a,b){
 return Number(!a.date)-Number(!b.date)||b.date.localeCompare(a.date)||b.id-a.id
}
export function point(s){
 if(!s)return
 const parts=s.split(',')
 if(parts.length!==2||parts.some(x=>!x.trim()||!Number.isFinite(+x)))return
 const [lat,lng]=parts.map(Number)
 if(Math.abs(lat)<=90&&Math.abs(lng)<=180)return [lng,lat]
}
// Reads the place name and coordinates in a full Google Maps link.
// Short links hold neither, and browsers may not follow them for us.
export function mapLink(s){
 let url
 try{url=new URL(s.trim())}catch{return}
 const host=url.hostname
 if(host==='maps.app.goo.gl'||host==='goo.gl'&&url.pathname.startsWith('/maps'))return {short:true}
 if(!/^(www\.|maps\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(host)||!host.startsWith('maps.')&&!/^\/maps(\/|$)/.test(url.pathname))return
 if(/^\/maps\/dir(\/|$)/.test(url.pathname))return
 let path
 try{path=decodeURIComponent(url.pathname.replaceAll('+',' '))}catch{return}
 const spot=url.pathname.match(/\/(?:place|search)\/([^/@][^/]*)/)?.[1]
 const text=(spot?decodeURIComponent(spot.replaceAll('+',' ')):url.searchParams.get('query')||url.searchParams.get('q')||'').trim()
 // A link can list several places. !8m2 marks the selected one.
 const pin=path.match(/!8m2!3d(-?[\d.]+)!4d(-?[\d.]+)/)||[...path.matchAll(/!3d(-?[\d.]+)!4d(-?[\d.]+)/g)].at(-1)
 const view=path.match(/\/@(-?[\d.]+),(-?[\d.]+)/)
 const exact=point(pin?.slice(1).join(','))||point(text)
 const found=exact||point(view?.slice(1).join(','))||point(url.searchParams.get('ll'))
 if(!found)return
 // Dropped pins are named after their coordinates.
 const named=text&&!point(text)&&!/^\d+°/.test(text)
 return {place:named?text.slice(0,limits.place).trim():'',coords:found[1]+', '+found[0],exact:!!exact}
}
// One emoji, including flags, keycaps, skin tones and joined emoji such as families.
const pictograph='\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?[\\u{E0020}-\\u{E007F}]*'
const oneEmoji=new RegExp('^(?:\\p{Regional_Indicator}{2}|[0-9#*]\\uFE0F?\\u20E3|'+pictograph+'(?:\\u200D'+pictograph+')*)$','u')
export const isEmoji=s=>s.length<=limits.emoji&&oneEmoji.test(s)
export const reactionEmoji=['❤️','👍','😍','🎉','😂','👀','🙌','😮']
// An older client can change the name list without updating the IDs.
export function reactionIds(post,emoji){
 const ids=post.reactionUids?.[emoji]
 return ids?.length===post.reactions?.[emoji]?.length?ids:undefined
}
export function reactionIndex(post,emoji,uid){
 return reactionIds(post,emoji)?.indexOf(uid)??-1
}
export function setReaction(post,emoji,uid,name,active){
 const index=reactionIndex(post,emoji,uid)
 if((index>=0)===active)return false
 const names=(post.reactions??={})[emoji]??=[]
 const ids=reactionIds(post,emoji)??names.map(()=>'')
 ;(post.reactionUids??={})[emoji]=ids
 if(active){names.push(name);ids.push(uid)}
 else{names.splice(index,1);ids.splice(index,1)}
 return true
}
export function addComment(t,msg,author,authorUid){
 const time=new Date()
 t.comments.push({id:crypto.randomUUID(),authorUid,author,msg,date:key(time),at:time.toISOString(),reactions:{}})
}
export function record(t,message,by){
 const time=new Date()
 ;(t.history??=[]).push({by,day:key(time),at:time.toISOString(),message,after:t.comments.length})
}
export function reviseText(post,text,by){
 const field='msg' in post?'msg':'desc'
 if(post[field]===text)return
 ;(post.versions??=[]).push({text:post[field],by,at:new Date().toISOString()})
 post[field]=text
 if(field==='desc')record(post,'edited the description',by)
}
export function recordEdit(t,a,by){
 if(a.s!==t.s||t.date!==a.date||(t.end||'')!==a.end){
  const when=rangeText(a)
  record(t,a.s===0?'moved this to Backlog':a.s===2?'marked this completed for '+when:(t.s===1?'rescheduled this for ':'scheduled this for ')+when,by)
 }
 if(a.desc!==undefined)reviseText(t,a.desc,by)
 if(a.title!==t.title)record(t,'renamed this from “'+t.title+'”',by)
 if(a.place!==t.place||a.coords!==t.coords)record(t,'updated the location',by)
 if(a.emoji!==(t.emoji||''))record(t,a.emoji?'changed the map pin to '+a.emoji:'reset the map pin',by)
}
// Adds a date to a board and returns its ID.
export function addDate(board,fields,by){
 const id=board.next++
 board.items.unshift({...fields,id,author:by,opened:key(new Date()),comments:[]})
 return id
}
