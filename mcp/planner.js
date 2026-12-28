// Reads and changes the planner as the signed-in user. firestore.rules decides what is allowed.
import { createHash } from 'node:crypto'
import { deleteApp, initializeServerApp } from 'firebase/app'
import { connectAuthEmulator, inMemoryPersistence, initializeAuth } from 'firebase/auth'
import { collection, connectFirestoreEmulator, doc, documentId, getDocs, getFirestore, query, runTransaction, setLogLevel, where } from 'firebase/firestore/lite'
import { valid } from '../src/backup.js'
import { addComment, addDate, compareDates, finish, key, mapLink, nights, point, reactionEmoji, reactionIndex, recordEdit, reviseText, setReaction, shiftDay, states, toDay } from '../src/dates.js'
import { readEmoji } from '../src/emoji.js'
import { readBoard, saveBoard } from '../src/store.js'

export const STATUSES = states.map(s => s.toLowerCase())

// Firebase logs whole requests when they fail, and those contain people's dates.
setLogLevel('silent')

/** Reads a Google Maps link, or explains to the assistant why it can't be used. */
function readLink(link) {
  if (!link) return {}
  const found = mapLink(link)
  if (found?.short) throw new Error('Short Google Maps links hide the location. Ask for the full link from the address bar, or give place and coordinates.')
  if (!found) throw new Error('maps_link has no location. Use the full link of a place in Google Maps, or give place and coordinates.')
  return found
}

function pin(text) {
  const emoji = readEmoji(text)
  if (text.trim() && !emoji) throw new Error('emoji must be one emoji, or a Slack code such as ":ramen:".')
  return emoji
}

/** Works out the stored fields after a change, with the same limits as the app's form. */
export function applyChanges(date, input, today = key(new Date())) {
  for (const field of ['date', 'end_date']) {
    const value = input[field]
    if (value && key(toDay(value)) !== value) {
      throw new Error(`${field} is not a real day. Use YYYY-MM-DD.`)
    }
  }
  const s = input.status ? STATUSES.indexOf(input.status) : input.date && date.s === 0 ? 1 : date.s
  const link = readLink(input.maps_link)
  const next = {
    title: (input.title ?? date.title).trim(),
    s,
    date: '',
    end: '',
    place: (input.place ?? (link.place || date.place)).trim(),
    coords: (input.coordinates ?? link.coords ?? date.coords).trim(),
    desc: (input.description ?? date.desc).trim(),
    labels: date.labels,
    emoji: input.emoji === undefined ? date.emoji || '' : pin(input.emoji),
  }
  if (!next.title) throw new Error('A date needs a title.')
  if (next.coords && !point(next.coords)) throw new Error('coordinates must be "latitude, longitude", such as "35.67, 139.69".')
  if (s === 0) {
    if (input.date || input.end_date) throw new Error('Backlog ideas have no date. Use status "scheduled" or leave the date out.')
    return next
  }
  next.date = input.date ?? date.date
  if (!next.date) throw new Error(`A ${STATUSES[s]} date needs a date.`)
  if (input.end_date !== undefined) next.end = input.end_date
  else if (date.end) {
    // Moving a trip keeps its length.
    next.end = shiftDay(date.end, nights(date.date, next.date))
  }
  if (next.end && next.end <= next.date) throw new Error('end_date must be after date.')
  if (s === 2 && finish(next) > today) throw new Error('A completed date must be today or earlier. Give the day it took place.')
  return next
}

const summary = t => ({
  id: t.id,
  title: t.title,
  status: STATUSES[t.s],
  ...(t.date && { date: t.date }),
  ...(t.end && { end_date: t.end }),
  ...(t.place && { place: t.place }),
  ...(t.emoji && { emoji: t.emoji }),
})

// A legacy comment has no stored ID. Its original text survives later edits.
function commentId(date, comment) {
  if (comment.id) return comment.id
  const original = comment.versions?.[0]?.text ?? comment.msg
  const key = JSON.stringify([date.id, comment.author, comment.at || comment.date, original])
  return 'legacy-' + createHash('sha256').update(key).digest('hex').slice(0, 32)
}

function findComment(date, id) {
  const matches = date.comments.filter(c => commentId(date, c) === id)
  if (matches.length !== 1) throw new Error('Comment missing or ambiguous. Use get_date to check the discussion.')
  return matches[0]
}

const timeline = date => (date.history || []).map(h => ({
  by: h.by, on: h.day, ...(h.at && { at: h.at }), change: h.message,
}))

function versions(post, description) {
  const edits = post.versions || []
  const texts = [...edits.map(v => v.text), description ? post.desc : post.msg]
  return texts.map((text, i) => ({
    text, current: i === edits.length,
    by: i ? edits[i - 1].by : post.author,
    at: i ? edits[i - 1].at : description ? post.opened : post.at || post.date,
  }))
}

// Some links hold only the center of the map view.
const approximate = input => input.maps_link && input.coordinates === undefined && !mapLink(input.maps_link).exact
  ? { note: 'The coordinates are approximate, because the link has no exact pin. Tell the user.' }
  : {}

export function filterDates(items, { status, from, to, search } = {}) {
  const words = (search ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  return items
    .filter(t => {
      if (status && STATUSES[t.s] !== status) return false
      if ((from || to) && !t.date) return false
      if ((from && finish(t) < from) || (to && t.date > to)) return false
      const text = [t.title, t.place, t.labels, t.desc, t.author].join(' ').toLowerCase()
      return words.every(w => text.includes(w))
    })
    .sort(compareDates)
}

export function explain(error) {
  const code = error?.code || ''
  if (code === 'permission-denied') {
    return 'Access denied. Viewers cannot change dates or post comments. If you were just invited, open DateHub in your browser and sign in there once.'
  }
  if (code === 'unavailable' || code === 'auth/network-request-failed') return 'Could not reach Firebase. Check your connection.'
  return error?.message || 'Something went wrong.'
}

// One change at a time, so requests that arrive together don't compete.
let queue = Promise.resolve()

/** Opens the planner as the user of a Firebase ID token. Close it after use. */
export async function openPlanner(settings, idToken) {
  const { emulator, projectId, apiKey } = settings
  const app = initializeServerApp({ projectId, apiKey, authDomain: `${projectId}.firebaseapp.com` }, { authIdToken: idToken })
  // Firebase reuses a session when a short hash of the token matches. Never use someone else's.
  if (app.settings.authIdToken !== idToken) {
    await deleteApp(app)
    throw new Error('DateHub is busy. Try again.')
  }
  const auth = initializeAuth(app, { persistence: inMemoryPersistence })
  const db = getFirestore(app)
  if (emulator) {
    connectAuthEmulator(auth, `http://${emulator.auth}`, { disableWarnings: true })
    const [host, port] = emulator.firestore.split(':')
    connectFirestoreEmulator(db, host, Number(port))
  }
  await auth.authStateReady()
  if (!auth.currentUser) {
    await deleteApp(app)
    throw new Error('Your sign-in has ended. Connect DateHub again.')
  }
  const me = auth.currentUser.displayName || 'Member'
  const uid = auth.currentUser.uid
  const reactions = post => reactionEmoji.filter(x => post.reactions?.[x]?.length).map(emoji => ({
    emoji, count: post.reactions[emoji].length, mine: reactionIndex(post, emoji, uid) >= 0,
  }))
  const details = t => ({
    ...summary(t),
    url: settings.siteUrl + '#/dates/' + t.id,
    ...(t.coords && { coordinates: t.coords }),
    description: t.desc,
    description_edited: !!t.versions?.length,
    reactions: reactions(t),
    ...(t.author && { added_by: t.author }),
    ...(t.opened && { added_on: t.opened }),
    comments: t.comments.map(c => ({
      comment_id: commentId(t, c), by: c.author, at: c.at || c.date, text: c.msg,
      mine: c.authorUid === uid, edited: !!c.versions?.length, reactions: reactions(c),
    })),
    history: timeline(t),
  })
  const content = collection(db, 'planners', 'main', 'content')

  // Reads the given dates, or all of them. One query, so the dates belong to the revision that is read with them.
  async function read(ids) {
    const snap = await getDocs(ids ? query(content, where(documentId(), 'in', ['meta', ...ids.map(String)])) : content)
    const planner = readBoard(snap.docs.map(d => [d.id, d.data()]))
    if (!planner) throw new Error('This planner is empty. Open DateHub in your browser as the owner first.')
    if (!valid(planner.board)) throw new Error('This planner contains invalid date data.')
    return planner
  }
  const find = (board, id) => {
    const date = board.items.find(t => t.id === id)
    if (!date) throw new Error(`There is no date with id ${id}. Use list_dates to find it.`)
    return date
  }

  // When someone else saves first, apply the change to their version.
  function change(ids, fn) {
    const result = queue.then(async () => {
      for (let attempt = 1; ; attempt++) {
        const { board, rev } = await read(ids)
        const draft = structuredClone(board)
        const { date, unchanged } = fn(draft)
        if (unchanged) return details(date)
        if (!valid(draft)) throw new Error('That change would make the planner invalid.')
        try {
          await saveBoard({ db, content, doc, runTransaction }, board, draft, rev)
          return details(date)
        } catch (error) {
          if (error.code !== 'conflict' || attempt === 3) throw error
        }
      }
    })
    queue = result.catch(() => {})
    return result
  }

  return {
    close: () => deleteApp(app),
    /** Fails when this person has no access. */
    check: () => read([]),
    async list(filters = {}) {
      const { board } = await read()
      const found = filterDates(board.items, filters)
      const limit = filters.limit ?? 50
      const page = filters.page ?? 1
      const start = (page - 1) * limit
      return {
        planner: board.name, today: key(new Date()), total: found.length, page, limit,
        next_page: start + limit < found.length ? page + 1 : null,
        dates: found.slice(start, start + limit).map(summary),
      }
    },
    async get(id) {
      return details(find((await read([id])).board, id))
    },
    async add(input) {
      // Reads everything, so a wrong counter can't make the new date replace an existing one.
      const added = await change(undefined, board => {
        const blank = { title: '', s: 0, date: '', place: '', coords: '', desc: '', labels: '' }
        return { date: find(board, addDate(board, applyChanges(blank, input), me)) }
      })
      return { ...added, ...approximate(input) }
    },
    comment(id, text) {
      return change([id], board => {
        const date = find(board, id)
        addComment(date, text, me, uid)
        return { date }
      })
    },
    async history(id, comment_id) {
      const date = find((await read([id])).board, id)
      if (comment_id) return { id, comment_id, versions: versions(findComment(date, comment_id), false) }
      return { id, history: timeline(date), versions: versions(date, true) }
    },
    editComment(id, comment_id, text) {
      return change([id], board => {
        const date = find(board, id)
        const comment = findComment(date, comment_id)
        if (comment.authorUid !== uid) throw new Error('Only your own comments with a verified author can be edited.')
        if (comment.msg === text) return { date, unchanged: true }
        reviseText(comment, text, me)
        return { date }
      })
    },
    react(id, comment_id, emoji, active) {
      return change([id], board => {
        const date = find(board, id)
        const post = comment_id ? findComment(date, comment_id) : date
        const changed = setReaction(post, emoji, uid, me, active)
        return { date, unchanged: !changed }
      })
    },
    async edit(id, input) {
      const edited = await change([id], board => {
        const date = find(board, id)
        const next = applyChanges(date, input)
        if (Object.keys(next).every(k => (date[k] || '') === (next[k] || ''))) return { date, unchanged: true }
        recordEdit(date, next, me)
        return { date: Object.assign(date, next) }
      })
      return { ...edited, ...approximate(input) }
    },
  }
}
