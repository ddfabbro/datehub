import { valid } from './backup.js'
import { initializeApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithCredential, signOut, onAuthStateChanged, connectAuthEmulator } from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator, doc, collection, getDocFromServer, getDocsFromServer, query, limit, onSnapshot, runTransaction } from 'firebase/firestore'

// The build lists the domains this site may run on (scripts/web-config.mjs).
const {hosts=[],...liveConfig} = (typeof __DATEHUB_WEB_CONFIG__==='undefined'?null:__DATEHUB_WEB_CONFIG__)||{}
const local = ['localhost','127.0.0.1','[::1]'].includes(location.hostname)
const productionHost = hosts.includes(location.hostname)

const config = local ? {projectId:'demo-datehub',apiKey:'demo-datehub',authDomain:'demo-datehub.firebaseapp.com',appId:'1:123456789:web:demo'} : liveConfig
export const emulated=local
let auth,db,active
function init(){
 if(auth)return
 if(!local&&!productionHost)throw Error('Open Datehub on one of its configured domains.')
 const app=initializeApp(config)
 auth=getAuth(app)
 db=getFirestore(app)
 if(local){
  connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true})
  connectFirestoreEmulator(db,'127.0.0.1',8080)
 }
}
export function observe(change,fail){
 init()
 return onAuthStateChanged(auth,change,fail)
}
export async function login(){
 init()
 if(local)return mockLogin()
 const provider=new GoogleAuthProvider()
 provider.setCustomParameters({prompt:'select_account'})
 await signInWithPopup(auth,provider)
}
// The emulators accept unsigned Google tokens. Their rules pin test@example.com as the owner (scripts/prepare-auth.mjs).
// Open the app with ?as=viewer@example.com to sign in as someone else.
function mockLogin(){
 const email=new URLSearchParams(location.search).get('as')||'test@example.com'
 return signInWithCredential(auth,GoogleAuthProvider.credential(JSON.stringify({sub:email,email,email_verified:true,name:email.split('@')[0]})))
}
export function logout(){return signOut(auth)}
export function validateImport(data){
 if(!Array.isArray(data?.items)||data.items.some(t=>!t||typeof t!=='object'))throw Error('Invalid backup.')
 if(data.items.length>450)throw Error('Import up to 450 dates at a time.')
 validateSize(data)
 if(!valid(data)||!data.name.trim()||data.name.length>36||data.next<1||
    (data.catalog?.length||0)>1000||data.items.some(t=>!t.title||t.title.length>120))throw Error('Invalid backup.')
 if(Object.keys(data).some(k=>!['name','next','catalog','items'].includes(k)))throw Error('Unsupported backup fields. Nothing imported.')
 return {name:data.name,next:data.next,catalog:data.catalog||[],items:[...data.items].sort((a,b)=>b.id-a.id)}
}
function validateSize(data){
 const ids=new Set()
 for(const ticket of data.items){
  if(ids.has(ticket.id)||ticket.id<=0)throw Error('The backup has missing or repeated date IDs.')
  ids.add(ticket.id)
  if(new TextEncoder().encode(JSON.stringify(ticket)).length>900000)throw Error('“'+ticket.title+'” is too large. Shorten its description or discussion.')
 }
}
const metadata=(board,rev)=>({name:board.name,next:board.next,catalog:board.catalog,rev})
export function stop(){
 const c=active
 active=null
 if(c)for(const off of c.stops)off()
}
async function openPlanner(root,user,current){
 try{
  const snap=await getDocFromServer(root)
  // Only the configured Google identity may read a missing root or initialize it.
  if(snap.exists()||!current())return snap
  await runTransaction(db,async tx=>{
   const latest=await tx.get(root)
   if(!latest.exists()&&current())tx.set(root,{ownerUid:user.uid})
  })
  return getDocFromServer(root)
 }
 catch(err){
  if(err.code!=='permission-denied'||!current()||!user.emailVerified||!user.email||user.email.includes('/'))throw err
  const email=user.email.toLowerCase()
  const invite=doc(root,'invitations',email)
  await runTransaction(db,async tx=>{
   const snap=await tx.get(invite)
   if(!snap.exists()||!current())return
   tx.set(doc(root,'members',user.uid),{email,role:snap.data().role})
   tx.delete(invite)
  })
  // Another tab may have accepted the invitation first.
  return getDocFromServer(root)
 }
}
function owned(action){
 if(!active?.owner)throw Error('Only the owner can '+action+'.')
 return active
}
export function watchSharing(receive,fail){
 const c=owned('share this dashboard')
 const lists={}
 const stops=['members','invitations'].map(kind=>onSnapshot(collection(c.root,kind),{includeMetadataChanges:true},snap=>{
  if(c!==active||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return
  lists[kind]=snap.docs.map(d=>({kind,id:d.id,email:kind==='members'?d.data().email:d.id,role:d.data().role}))
  if(lists.members&&lists.invitations)receive([...lists.members,...lists.invitations])
 },fail))
 return ()=>stops.forEach(off=>off())
}
export async function invite(address,role){
 const c=owned('invite people')
 const email=address.trim().toLowerCase()
 if(!/^[^\s@/]+@[^\s@/]+$/.test(email)||email.length>254)throw Error('Enter a valid Google email address.')
 if(email===auth.currentUser.email.toLowerCase())throw Error('You already own this dashboard.')
 const ref=doc(c.root,'invitations',email)
 await runTransaction(db,async tx=>{
  if((await tx.get(ref)).exists())throw Error('An invitation is already pending.')
  tx.set(ref,{role})
 })
}
export async function changeAccess(person,role){
 const c=owned('manage access')
 const ref=doc(c.root,person.kind,person.id)
 await runTransaction(db,async tx=>{
  const snap=await tx.get(ref)
  if(!snap.exists()||snap.data().role!==person.role)throw Error('Access changed. Check the updated list.')
  if(role)tx.update(ref,{role})
  else{
   // A stale invitation must not restore access after a member is removed.
   if(person.kind==='members')tx.delete(doc(c.root,'invitations',person.email))
   tx.delete(ref)
  }
 })
}
export async function subscribe(user,receive,fail){
 stop()
 const root=doc(db,'planners','main')
 const content=collection(root,'content')
 const c=active={root,content,meta:doc(content,'meta'),stops:[]}
 const current=()=>active===c&&auth.currentUser?.uid===user.uid
 const handle=err=>{if(current()){stop();fail(err)}}
 const denied=()=>handle({code:'permission-denied'})
 const listen=(ref,fn,failed=handle)=>c.stops.push(onSnapshot(ref,{includeMetadataChanges:true},snap=>{
  if(current()&&!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites)fn(snap)
 },failed))
 try{
  // Returning members can read the content at once. For a first sign-in this is denied until openPlanner is done.
  const opening=openPlanner(root,user,current)
  const watchContent=retry=>listen(content,snap=>{
   docs=snap.docs.map(d=>[d.id,d.data()])
   deliver()
  },err=>{
   if(!retry)return handle(err)
   opening.then(()=>{if(current())watchContent(false)},()=>{})
  })
  let role,docs,creating
  function deliver(){
   if(!role||!docs)return
   const meta=docs.find(([id])=>id==='meta')?.[1]
   if(!meta){
    if(!c.owner)return handle(Error('Ask the owner to open the dashboard first.'))
    if(!creating)creating=runTransaction(db,async tx=>{
     if(!(await tx.get(c.meta)).exists()&&current())tx.set(c.meta,metadata({name:'Datehub',next:1,catalog:[]},1))
    }).catch(handle)
    return
   }
   const items=docs.filter(([id])=>id!=='meta').map(([,t])=>t).sort((a,b)=>b.id-a.id)
   receive({rev:meta.rev,board:{name:meta.name,next:meta.next,catalog:meta.catalog,items},role})
  }
  watchContent(true)
  const planner=await opening
  if(!current())return
  if(!planner.exists())return denied()
  c.owner=planner.data().ownerUid===user.uid
  if(c.owner){role='owner';deliver()}
  else listen(doc(root,'members',user.uid),snap=>{
   role=snap.data()?.role
   if(!['viewer','editor'].includes(role))return denied()
   deliver()
  })
 }catch(e){handle(e)}
}
const changed=(a,b)=>JSON.stringify(a)!==JSON.stringify(b)
export async function restore(before,data,version){
 const c=owned('restore a backup')
 const after=validateImport(data)
 const docs=await getDocsFromServer(query(c.content,limit(2)))
 if(before.items.length||docs.size!==1||docs.docs[0].id!=='meta')throw Error('Restore requires an empty dashboard.')
 if(c!==active)throw Error('Account changed. Reopen the dashboard.')
 return save(before,after,version,true)
}
export async function save(before,after,version,restoring=false){
 const c=active
 if(!c)throw Error('Sign in first.')
 validateSize(after)
 const old=new Map(before.items.map(t=>[t.id,t]))
 const updates=after.items.filter(t=>changed(old.get(t.id),t))
 const ids=new Set(after.items.map(t=>t.id))
 const removed=before.items.filter(t=>!ids.has(t.id))
 if(updates.length+removed.length>450)throw Error('Make fewer changes in a single save.')
 await runTransaction(db,async tx=>{
  const snap=await tx.get(c.meta)
  if(snap.data().rev!==version)throw Error('Another editor saved first. Check the latest version and try again.')
  if(restoring){
   const targets=await Promise.all(updates.map(t=>tx.get(doc(c.content,String(t.id)))))
   if(targets.some(d=>d.exists()))throw Error('A date already exists. Nothing imported.')
  }
  if(c!==active)throw Error('Account changed. Reopen the dashboard.')
  tx.update(c.meta,metadata(after,version+1))
  for(const t of updates)tx.set(doc(c.content,String(t.id)),t)
  for(const t of removed)tx.delete(doc(c.content,String(t.id)))
 })
 return {rev:version+1}
}
export function explain(e){
 const code=e?.code||''
 if(code==='permission-denied')return 'Access denied. Use an invited Google account or ask the owner for access.'
 if(code==='auth/operation-not-allowed'||code==='auth/configuration-not-found')return 'Enable Google sign-in in Firebase Authentication.'
 if(code==='auth/popup-closed-by-user'||code==='auth/cancelled-popup-request')return 'Sign-in cancelled.'
 if(code==='auth/popup-blocked')return 'Allow pop-ups for this site and try again.'
 if(code==='resource-exhausted'||code==='auth/too-many-requests')return 'Firebase is limiting requests. Please try again later.'
 if(code==='unavailable'||code==='auth/network-request-failed')return 'Could not reach Firebase. Check your connection and try again.'
 return e.message||'Unable to connect to the dashboard.'
}
