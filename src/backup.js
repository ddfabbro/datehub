import {limits} from './dates.js'
const dateOK=x=>!x||typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)
const timeOK=x=>x===undefined||typeof x==='string'&&!Number.isNaN(Date.parse(x))
const reactionsOK=r=>Object.values(r).every(a=>Array.isArray(a)&&a.every(x=>typeof x==='string'))
const versionsOK=p=>p.versions===undefined||Array.isArray(p.versions)&&p.versions.every(v=>typeof v?.text==='string'&&typeof v.by==='string'&&typeof v.at==='string'&&timeOK(v.at))
function validReactions(p){
 if(p.reactions&&!reactionsOK(p.reactions))return false
 return p.reactionUids===undefined||p.reactionUids&&typeof p.reactionUids==='object'&&!Array.isArray(p.reactionUids)&&reactionsOK(p.reactionUids)
}
function validComment(c){
 return typeof c?.author==='string'&&typeof c.msg==='string'&&timeOK(c.at)&&versionsOK(c)&&c.reactions&&validReactions(c)&&
  (c.id===undefined||typeof c.id==='string')&&(c.authorUid===undefined||typeof c.authorUid==='string')
}
function validTimeline(t){
 return versionsOK(t)&&(!t.author||typeof t.author==='string')&&dateOK(t.opened)&&validReactions(t)&&(!t.history||Array.isArray(t.history)&&t.history.every(h=>typeof h?.by==='string'&&typeof h.message==='string'&&dateOK(h.day)&&timeOK(h.at)&&Number.isInteger(h.after)))
}

export function valid(d){
 return (!d?.catalog||Array.isArray(d.catalog)&&d.catalog.every(x=>typeof x==='string'))&&typeof d?.name==='string'&&Number.isSafeInteger(d.next)&&Array.isArray(d.items)&&d.items.every(t=>validTimeline(t)&&Number.isSafeInteger(t.id)&&t.id<d.next&&[0,1,2].includes(t.s)&&['title','place','desc','labels','coords','date'].every(k=>typeof t[k]==='string')&&(t.emoji===undefined||typeof t.emoji==='string'&&t.emoji.length<=limits.emoji)&&dateOK(t.date)&&(!t.s||t.date)&&(!t.end||dateOK(t.end)&&t.end>t.date)&&Array.isArray(t.comments)&&t.comments.every(validComment))
}
