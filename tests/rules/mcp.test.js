// Signs in to the bundled MCP server and uses it against the local demo project. Run with: npm run test:rules
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { deleteApp, initializeApp } from 'firebase/app'
import { connectAuthEmulator, GoogleAuthProvider, initializeAuth, signInWithCredential } from 'firebase/auth'
import { connectFirestoreEmulator, deleteDoc, doc, getDocFromServer, getFirestore, setDoc, updateDoc, writeBatch } from 'firebase/firestore'
import { afterAll, beforeAll, test } from 'vitest'

const OWNER = 'test@example.com', VIEWER = 'viewer@example.com'
const emptyDatabase = () =>
  fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-datehub/databases/(default)/documents', { method: 'DELETE' })
const apps = []
let server, logs = ''

async function session(email) {
  const app = initializeApp({ apiKey: 'demo-datehub', projectId: 'demo-datehub' }, `mcp-test-${email}`)
  apps.push(app)
  const auth = initializeAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  const db = getFirestore(app)
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  const name = email.split('@')[0]
  const { user } = await signInWithCredential(auth, GoogleAuthProvider.credential(
    JSON.stringify({ sub: email, email, email_verified: true, name })))
  return { uid: user.uid, root: doc(db, 'planners/main') }
}

const PORT = 18787, SERVER = `http://127.0.0.1:${PORT}`
const verifier = 'v'.repeat(43)
const APP = 'http://localhost/callback'

async function startServer() {
  execFileSync(process.execPath, ['scripts/build-mcp.mjs'])
  server = spawn(process.execPath, ['dist/mcp/server.mjs'], {
    env: { ...process.env, DATEHUB_EMULATOR: '1', PORT }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  for (const stream of [server.stdout, server.stderr]) stream.on('data', text => { logs += text })
  await once(server.stdout, 'data')
}

/** Signs in the way an AI app and a browser would. Returns the redirect to the app. */
async function signIn(email) {
  const post = (path, body, headers) => fetch(SERVER + path, { method: 'POST', body, headers, redirect: 'manual' })
  const { client_id } = await (await post('/register', JSON.stringify({ redirect_uris: [APP] }))).json()
  const page = await fetch(`${SERVER}/authorize?${new URLSearchParams({
    client_id, redirect_uri: APP, response_type: 'code', state: 's', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  })}`)
  const cookie = response => response.headers.get('set-cookie').split(';')[0]
  const request = /name="request" value="([^"]+)"/.exec(await page.text())[1]
  const google = await post('/consent', new URLSearchParams({ request }), { cookie: cookie(page) })
  const next = new URL(google.headers.get('location'))
  next.searchParams.set('code', email)
  return { client_id, post, answer: await fetch(next, { headers: { cookie: cookie(google) }, redirect: 'manual' }) }
}

async function assistant(email) {
  const { client_id, post, answer } = await signIn(email)
  const code = new URL(answer.headers.get('location')).searchParams.get('code')
  const token = async form => (await post('/token', new URLSearchParams({ client_id, ...form }))).json()
  const first = await token({ grant_type: 'authorization_code', code, redirect_uri: APP, code_verifier: verifier })
  // Work with a renewed token, which also proves that renewing works.
  const { access_token } = await token({ grant_type: 'refresh_token', refresh_token: first.refresh_token })
  let id = 1
  async function request(method, params) {
    const response = await post('/mcp', JSON.stringify({ jsonrpc: '2.0', id: id++, method, params }), {
      authorization: `Bearer ${access_token}`, 'content-type': 'application/json',
      accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18',
    })
    const text = await response.text()
    return JSON.parse(/^data: (\{.*)$/m.exec(text)?.[1] ?? text)
  }
  const { result } = await request('initialize', {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' },
  })
  assert.equal(result.serverInfo.name, 'datehub')
  assert.ok(result.instructions.length > 0 && result.instructions.length < 512, 'Keep shared instructions under 512 characters')
  return {
    request,
    async call(name, args = {}) {
      const { result, error } = await request('tools/call', { name, arguments: args })
      if (error) return { error: error.message }
      const text = result.content[0].text
      return result.isError ? { error: text } : JSON.parse(text)
    },
  }
}

beforeAll(async () => {
  await emptyDatabase()
  // The emulator keeps accounts, and their names, from other test files.
  await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-datehub/accounts', { method: 'DELETE' })
  await startServer()
})
afterAll(async () => {
  server?.kill()
  await Promise.all(apps.map(app => deleteApp(app)))
  await emptyDatabase()
})

test('an assistant reads and changes dates with the access of its user', async () => {
  const owner = await session(OWNER), viewer = await session(VIEWER)
  const meta = doc(owner.root, 'content/meta')
  await setDoc(owner.root, { ownerUid: owner.uid })
  await setDoc(meta, { name: 'Weekends', next: 1, catalog: [], rev: 1 })

  const mine = await assistant(OWNER)
  const { result } = await mine.request('tools/list')
  assert.deepEqual(result.tools.map(t => t.name), ['list_dates', 'get_date', 'add_date', 'edit_date', 'add_comment', 'edit_comment', 'get_edit_history', 'set_reaction'])

  const added = await mine.call('add_date', { title: 'Picnic', date: '2030-01-09', place: 'Park' })
  assert.equal(added.status, 'scheduled')
  assert.equal(added.added_by, 'test')
  // Requests that arrive together must not overwrite each other.
  await Promise.all(['Museum', 'Cinema', 'Hike'].map(title => mine.call('add_date', { title })))
  const all = await mine.call('list_dates')
  assert.equal(all.planner, 'Weekends')
  assert.deepEqual(all.dates.map(t => t.title).sort(), ['Cinema', 'Hike', 'Museum', 'Picnic'])
  assert.equal(new Set(all.dates.map(t => t.id)).size, 4)

  const first = await mine.call('list_dates', { status: 'backlog', limit: 2 })
  const last = await mine.call('list_dates', { status: 'backlog', limit: 2, page: first.next_page })
  assert.equal(first.next_page, 2)
  assert.equal(last.total, 3)
  assert.equal(last.next_page, null)
  assert.deepEqual([...first.dates, ...last.dates], all.dates.filter(t => t.status === 'backlog'))
  assert.ok((await mine.call('list_dates', { page: 0 })).error)
  assert.equal(added.url, 'http://127.0.0.1:5000/#/dates/' + added.id)
  assert.equal(added.description_edited, false)

  // A comment written by someone else in the meantime stays.
  const stored = doc(owner.root, 'content', String(added.id))
  const comments = [{ author: 'Sam', msg: 'Yes', date: '2026-01-01', reactions: {} }]
  await updateDoc(stored, { comments })
  await updateDoc(meta, { rev: (await getDocFromServer(meta)).data().rev + 1 })
  const edited = await mine.call('edit_date', { id: added.id, date: '2030-01-10', description: 'Bring cake' })
  assert.equal(edited.date, '2030-01-10')
  assert.equal(edited.place, 'Park')
  assert.deepEqual(edited.history.map(h => h.change), ['rescheduled this for Jan 10, 2030', 'edited the description'])
  const saved = (await getDocFromServer(stored)).data()
  assert.deepEqual(saved.comments, comments)
  assert.equal(saved.date, '2030-01-10')

  const reply = await mine.call('add_comment', { id: added.id, text: '  Bring **tea**  ' })
  const thread = (await getDocFromServer(stored)).data().comments
  assert.deepEqual(thread.slice(0, -1), comments)
  const { at, date } = thread.at(-1)
  assert.equal(new Date(at).toISOString(), at)
  assert.match(date, /^\d{4}-\d\d-\d\d$/)
  const id = added.id, comment_id = reply.comments.at(-1).comment_id
  assert.ok(comment_id)
  assert.deepEqual(thread.at(-1), { id: comment_id, authorUid: owner.uid, author: 'test', msg: 'Bring **tea**', date, at, reactions: {} })
  assert.deepEqual(reply.comments.at(-1), { comment_id, by: 'test', text: 'Bring **tea**', at, mine: true, edited: false, reactions: [] })
  assert.equal(reply.description_edited, true)
  const changes = await mine.call('get_edit_history', { id })
  assert.deepEqual(changes.versions.map(v => v.text), ['', 'Bring cake'])
  assert.ok(changes.history[1].at)
  assert.deepEqual(reply.history, edited.history)
  for (const text of ['   ', 'x'.repeat(4001)]) {
    assert.ok((await mine.call('add_comment', { id: added.id, text })).error)
  }
  assert.match((await mine.call('add_comment', { id: 99, text: 'Hello' })).error, /no date with id 99/)

  const legacy = reply.comments[0].comment_id
  assert.match((await mine.call('edit_comment', { id, comment_id: legacy, text: 'No' })).error, /own comments/)
  assert.ok((await mine.call('edit_comment', { id, comment_id, text: '  ' })).error)
  assert.ok((await mine.call('edit_comment', { id, comment_id, text: 'x'.repeat(4001) })).error)
  const edit = { id, comment_id, text: 'Bring juice' }
  const revised = await mine.call('edit_comment', edit)
  assert.equal(revised.comments.at(-1).edited, true)
  assert.equal(revised.comments.at(-1).comment_id, comment_id)
  assert.deepEqual(revised.history, reply.history)
  await mine.call('edit_comment', edit)
  const previous = await mine.call('get_edit_history', { id, comment_id })
  assert.deepEqual(previous.versions.map(v => [v.text, v.current]), [['Bring **tea**', false], ['Bring juice', true]])
  assert.equal(previous.versions[0].at, at)
  assert.ok(previous.versions[1].at)
  const reaction = { id, emoji: '👍', active: true }
  const reacted = await mine.call('set_reaction', reaction)
  assert.deepEqual(reacted.reactions, [{ emoji: '👍', count: 1, mine: true }])
  const beforeRetry = (await getDocFromServer(meta)).data().rev
  await mine.call('set_reaction', reaction)
  assert.equal((await getDocFromServer(meta)).data().rev, beforeRetry)
  assert.ok((await mine.call('set_reaction', { ...reaction, emoji: 'x' })).error)
  assert.ok((await mine.call('set_reaction', { ...reaction, comment_id: 'missing' })).error)
  const liked = await mine.call('set_reaction', { ...reaction, comment_id: legacy })
  assert.deepEqual(liked.comments[0].reactions, reacted.reactions)
  assert.deepEqual((await mine.call('set_reaction', { ...reaction, comment_id: legacy, active: false })).comments[0].reactions, [])

  // The pin and location can come from a code and a link.
  const pinned = await mine.call('edit_date', {
    id: added.id, emoji: ':ramen:', maps_link: 'https://www.google.com/maps/place/Ueno+Zoo/@35.7,139.7,17z',
  })
  assert.equal(pinned.emoji, '🍜')
  assert.equal(pinned.place, 'Ueno Zoo')
  assert.equal(pinned.coordinates, '35.7, 139.7')
  assert.match(pinned.note, /approximate/)
  assert.deepEqual(pinned.history.slice(-2).map(h => h.change), ['updated the location', 'changed the map pin to 🍜'])
  assert.equal((await getDocFromServer(stored)).data().emoji, '🍜')
  assert.equal((await mine.call('list_dates')).dates.find(t => t.id === added.id).emoji, '🍜')
  assert.match((await mine.call('edit_date', { id: added.id, emoji: 'noodles' })).error, /one emoji/)

  // Repeating an edit changes nothing.
  const { rev } = (await getDocFromServer(meta)).data()
  await mine.call('edit_date', { id: added.id, date: '2030-01-10' })
  assert.equal((await getDocFromServer(meta)).data().rev, rev)
  assert.match((await mine.call('edit_date', { id: 99, title: 'X' })).error, /no date with id 99/)
  assert.match((await mine.call('edit_date', { id: added.id })).error, /which fields/)
  assert.ok((await mine.call('add_date', { title: '' })).error)

  const refused = await signIn(VIEWER)
  assert.equal(refused.answer.status, 403)
  await setDoc(doc(owner.root, 'invitations', VIEWER), { role: 'viewer' })
  assert.equal((await signIn(VIEWER)).answer.status, 403)
  const accept = writeBatch(viewer.root.firestore)
  accept.set(doc(viewer.root, 'members', viewer.uid), { email: VIEWER, role: 'viewer' })
  accept.delete(doc(viewer.root, 'invitations', VIEWER))
  await accept.commit()
  const theirs = await assistant(VIEWER)
  assert.equal((await theirs.call('get_date', { id: added.id })).description, 'Bring cake')
  assert.match((await theirs.call('edit_date', { id: added.id, title: 'Changed' })).error, /Access denied/)
  assert.match((await theirs.call('add_date', { title: 'New' })).error, /Access denied/)
  assert.equal((await getDocFromServer(stored)).data().title, 'Picnic')
  assert.equal((await mine.call('list_dates')).total, 4)

  assert.match((await theirs.call('add_comment', { id: added.id, text: 'Coffee' })).error, /Access denied/)
  const shared = await theirs.call('get_date', { id })
  assert.equal(shared.comments.at(-1).mine, false)
  assert.equal(shared.reactions[0].mine, false)
  assert.deepEqual(await theirs.call('get_edit_history', { id, comment_id }), previous)
  assert.match((await theirs.call('set_reaction', reaction)).error, /Access denied/)
  assert.match((await theirs.call('edit_comment', edit)).error, /own comments/)
  await updateDoc(doc(owner.root, 'members', viewer.uid), { role: 'editor' })
  const response = await theirs.call('add_comment', { id: added.id, text: 'Coffee' })
  assert.equal(response.comments.at(-1).by, 'viewer')

  assert.match((await theirs.call('edit_comment', { ...edit, text: 'Changed' })).error, /own comments/)
  const theirId = response.comments.at(-1).comment_id
  assert.equal((await theirs.call('edit_comment', { id, comment_id: theirId, text: 'Coffee and milk' })).comments.at(-1).text, 'Coffee and milk')
  assert.match((await mine.call('edit_comment', { ...edit, comment_id: theirId })).error, /own comments/)
  await theirs.call('set_reaction', reaction)
  const remaining = await mine.call('set_reaction', { ...reaction, active: false })
  assert.deepEqual(remaining.reactions, [{ emoji: '👍', count: 1, mine: false }])
  await updateDoc(doc(owner.root, 'members', viewer.uid), { role: 'viewer' })
  assert.match((await theirs.call('edit_comment', { ...edit, comment_id: theirId })).error, /Access denied/)
  assert.match((await theirs.call('set_reaction', { ...reaction, active: false })).error, /Access denied/)

  // Removing someone in the app ends the access of their assistant at once.
  await deleteDoc(doc(owner.root, 'members', viewer.uid))
  assert.match((await theirs.call('list_dates')).error, /Access denied/)

  // Refused requests must not put dates in the logs.
  assert.doesNotMatch(logs, /Picnic|Changed|cake|Coffee|@example/)
})
