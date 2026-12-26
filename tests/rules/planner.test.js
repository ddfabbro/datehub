// Runs only against the local demo project (Auth + Firestore emulators). Run with: npm run test:rules
import { initializeApp, deleteApp, getApp } from 'firebase/app'
import { initializeAuth, getAuth, connectAuthEmulator, GoogleAuthProvider, signInWithCredential, signInAnonymously } from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator, doc, getDocFromServer, setDoc, updateDoc, deleteDoc, collection, getDocsFromServer, writeBatch } from 'firebase/firestore'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test, vi } from 'vitest'
import { rehearseRestore } from './restore.js'

test('the single dashboard is restricted to its configured Google owner and members', async () => {
  const apps = []
  async function session(google = true, isOwner = false) {
    const app = initializeApp({ apiKey: 'demo-datehub', projectId: 'demo-datehub' }, randomUUID())
    apps.push(app)
    const auth = initializeAuth(app)
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    const db = getFirestore(app)
    connectFirestoreEmulator(db, '127.0.0.1', 8080)
    const sub = isOwner ? 'test@example.com' : randomUUID()
    const token = JSON.stringify({ sub, email: isOwner ? sub : sub + '@gmail.com', email_verified: true })
    const { user } = google
      ? await signInWithCredential(auth, GoogleAuthProvider.credential(token))
      : await signInAnonymously(auth)
    const root = doc(db, 'planners', 'main')
    return { uid: user.uid, email: user.email, token, root, meta: doc(root, 'content/meta'), date: doc(root, 'content/1') }
  }
  const deny = promise => assert.rejects(promise, e => e.code === 'permission-denied')
  try {
    const [owner, member, anonymous, stranger] = await Promise.all([session(true, true), session(), session(false), session()])
    const meta = { name: 'Datehub', next: 2, rev: 1, catalog: [] }
    const date = { id: 1, title: 'Picnic', s: 0, date: '', place: '', coords: '', labels: '', desc: '', comments: [] }
    const grant = doc(owner.root, 'members', member.uid)
    await deny(setDoc(stranger.root, { ownerUid: stranger.uid }))
    await deny(setDoc(anonymous.root, { ownerUid: anonymous.uid }))
    await deny(setDoc(owner.root, { ownerUid: stranger.uid }))
    await deny(setDoc(owner.root, { ownerUid: owner.uid, extra: true }))
    await deny(setDoc(owner.meta, meta))
    // Use the application subscriber and save transaction against the same emulators.
    vi.stubGlobal('location', { hostname: 'localhost' })
    const cloud = await import('../../src/cloud.js')
    const unobserve = cloud.observe(() => {}, e => { throw e })
    const app = getApp()
    apps.push(app)
    await cloud.login()
    const user = getAuth(app).currentUser
    assert.equal(user.uid, owner.uid)
    const open = () => new Promise((resolve, reject) => {
      cloud.subscribe(user, resolve, reject).catch(reject)
    })
    const empty = await open()
    assert.deepEqual((await getDocFromServer(owner.root)).data(), { ownerUid: owner.uid })
    await deny(updateDoc(owner.root, { ownerUid: stranger.uid }))
    await deny(deleteDoc(owner.root))
    assert.equal(empty.board.name, 'Datehub')
    assert.equal(empty.rev, 1)
    assert.deepEqual(empty.board.items, [])
    const rev = await rehearseRestore(cloud, open, empty, date)
    await setDoc(owner.date, date)
    await deny(setDoc(doc(owner.root.firestore, 'planners', 'second', 'content', 'meta'), meta))
    const unknown = doc(owner.root.firestore, 'other', 'main')
    await deny(getDocFromServer(unknown))
    await deny(setDoc(unknown, { ownerUid: owner.uid }))
    await deny(getDocFromServer(member.root))
    await deny(getDocFromServer(member.date))
    await deny(setDoc(doc(member.root, 'members', member.uid), { role: 'editor' }))
    await deny(setDoc(grant, { role: 'owner' }))
    const invite = doc(owner.root, 'invitations', member.email)
    const ownInvite = doc(member.root, 'invitations', member.email)
    const self = doc(member.root, 'members', member.uid)
    await deny(setDoc(doc(owner.root, 'members', anonymous.uid), { role: 'editor' }))
    await deny(setDoc(ownInvite, { role: 'editor' }))
    await deny(setDoc(invite, { role: 'owner' }))
    await deny(getDocsFromServer(collection(member.root, 'invitations')))
    await deny(getDocsFromServer(collection(member.root, 'members')))
    let people = []
    const unwatch = cloud.watchSharing(rows => { people = rows }, e => { throw e })
    await assert.rejects(cloud.invite(owner.email, 'viewer'), /already own/)
    await cloud.invite(member.email.toUpperCase(), 'viewer')
    await assert.rejects(cloud.invite(member.email, 'editor'), /already pending/)
    await vi.waitFor(() => assert.equal(people[0]?.kind, 'invitations'))
    await cloud.changeAccess(people[0], 'editor')
    await vi.waitFor(() => assert.equal(people[0]?.role, 'editor'))
    await cloud.changeAccess(people[0], null)
    await deny(getDocFromServer(member.root))
    await cloud.invite(member.email, 'viewer')
    await deny(getDocFromServer(doc(anonymous.root, 'invitations', member.email)))
    const wrongInvite = doc(stranger.root, 'invitations', member.email)
    await deny(getDocFromServer(wrongInvite))
    const wrongAccount = writeBatch(stranger.root.firestore)
    wrongAccount.set(doc(stranger.root, 'members', stranger.uid), { email: member.email, role: 'viewer' })
    wrongAccount.delete(wrongInvite)
    await deny(wrongAccount.commit())
    await deny(deleteDoc(ownInvite))
    await deny(setDoc(self, { email: member.email, role: 'viewer' }))
    const accept = (role, email = member.email) => {
      const batch = writeBatch(member.root.firestore)
      batch.set(self, { role, email })
      batch.delete(ownInvite)
      return batch.commit()
    }
    await deny(accept('editor'))
    await deny(accept('viewer', 'other@example.com'))
    await accept('viewer')
    assert.equal((await getDocFromServer(invite)).exists(), false)
    await vi.waitFor(() => assert.equal(people[0]?.kind, 'members'))
    await deny(getDocsFromServer(collection(member.root, 'members')))
    await deny(getDocsFromServer(collection(member.root, 'invitations')))
    await deny(updateDoc(self, { role: 'editor' }))
    assert.equal((await getDocsFromServer(collection(member.root, 'content'))).size, 2)
    await deny(updateDoc(member.date, { title: 'Denied' }))
    await deny(deleteDoc(member.date))
    await cloud.changeAccess(people[0], 'editor')
    await deny(setDoc(doc(member.root, 'invitations', stranger.email), { role: 'editor' }))
    await updateDoc(member.date, { title: 'Walk' })
    await updateDoc(member.meta, { rev: rev + 1 })
    await deny(updateDoc(member.meta, { rev: rev + 2, name: 'Changed' }))
    await deny(updateDoc(member.meta, { rev: rev + 3 }))
    await deny(updateDoc(member.meta, { rev: rev + 2, catalog: 'invalid' }))
    await deny(deleteDoc(member.meta))
    await deny(updateDoc(member.date, { s: 5 }))
    await deny(setDoc(doc(member.root, 'members', owner.uid), { role: 'viewer' }))
    await vi.waitFor(() => assert.equal(people[0].role, 'editor'))
    await cloud.changeAccess(people[0], null)
    unwatch()
    await deny(accept('viewer'))
    await deny(getDocFromServer(member.date))

    const first = await open()
    assert.equal(first.role, 'owner')
    assert.equal(first.board.items[0].title, 'Walk')
    const updated = { ...first.board, name: 'Weekends' }
    await cloud.save(first.board, updated, first.rev)
    assert.equal((await getDocFromServer(owner.meta)).data().name, 'Weekends')
    await assert.rejects(cloud.save(first.board, updated, first.rev), /Another editor/)
    await cloud.invite(member.email, 'editor')
    cloud.stop()
    await cloud.logout()
    const signedIn = await signInWithCredential(getAuth(app), GoogleAuthProvider.credential(member.token))
    const roles = []
    const revoked = new Promise(resolve => {
      cloud.subscribe(signedIn.user, data => roles.push(data.role), resolve).catch(resolve)
    })
    await vi.waitFor(() => assert.equal(roles.at(-1), 'editor'), { timeout: 5000 })
    assert.equal((await getDocFromServer(invite)).exists(), false)
    await updateDoc(grant, { role: 'viewer' })
    await vi.waitFor(() => assert.equal(roles.at(-1), 'viewer'), { timeout: 5000 })
    await deleteDoc(grant)
    assert.equal((await revoked).code, 'permission-denied')
    unobserve()
    await cloud.logout()
  } finally {
    await Promise.all(apps.map(app => deleteApp(app)))
  }
})
