// Planner storage shared by the app and the MCP server. Callers pass their own Firestore functions.
export const metadata=(board,rev)=>({name:board.name,next:board.next,catalog:board.catalog,rev})
const changed=(a,b)=>JSON.stringify(a)!==JSON.stringify(b)
export function validateSize(data){
 const ids=new Set()
 for(const ticket of data.items){
  if(ids.has(ticket.id)||ticket.id<=0)throw Error('The backup has missing or repeated date IDs.')
  ids.add(ticket.id)
  if(new TextEncoder().encode(JSON.stringify(ticket)).length>900000)throw Error('“'+ticket.title+'” is too large. Shorten its description or discussion.')
 }
}
// Turns [id, data] pairs into a board, or null when the planner has no metadata yet.
export function readBoard(docs){
 const meta=docs.find(([id])=>id==='meta')?.[1]
 if(!meta)return null
 const items=docs.filter(([id])=>id!=='meta').map(([,t])=>t).sort((a,b)=>b.id-a.id)
 return {rev:meta.rev,board:{name:meta.name,next:meta.next,catalog:meta.catalog,items}}
}
// Writes the difference between two boards, unless someone else saved after `version`.
export async function saveBoard({db,content,doc,runTransaction},before,after,version,{restoring=false,check=()=>{}}={}){
 validateSize(after)
 const old=new Map(before.items.map(t=>[t.id,t]))
 const updates=after.items.filter(t=>changed(old.get(t.id),t))
 const ids=new Set(after.items.map(t=>t.id))
 const removed=before.items.filter(t=>!ids.has(t.id))
 if(updates.length+removed.length>450)throw Error('Make fewer changes in a single save.')
 const meta=doc(content,'meta')
 await runTransaction(db,async tx=>{
  const snap=await tx.get(meta)
  if(snap.data().rev!==version)throw Object.assign(Error('Another editor saved first. Check the latest version and try again.'),{code:'conflict'})
  if(restoring){
   const targets=await Promise.all(updates.map(t=>tx.get(doc(content,String(t.id)))))
   if(targets.some(d=>d.exists()))throw Error('A date already exists. Nothing imported.')
  }
  check()
  tx.update(meta,metadata(after,version+1))
  for(const t of updates)tx.set(doc(content,String(t.id)),t)
  for(const t of removed)tx.delete(doc(content,String(t.id)))
 })
 return {rev:version+1}
}
