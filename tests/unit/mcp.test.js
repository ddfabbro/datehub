import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createIdentity } from '../../mcp/identity.js'
import { createApp } from '../../mcp/app.js'
import { applyChanges, filterDates, openPlanner } from '../../mcp/planner.js'
import { createSeal } from '../../mcp/seal.js'
import { loadSettings } from '../../mcp/settings.js'

const ENV = {
  DATEHUB_MCP_URL: 'https://mcp.example.com', DATEHUB_MCP_KEY: 'k'.repeat(43), DATEHUB_PROJECT_ID: 'demo-host',
  DATEHUB_API_KEY: 'demo', GOOGLE_CLIENT_ID: 'web-client', GOOGLE_CLIENT_SECRET: 'web-secret',
}
const URL_ = ENV.DATEHUB_MCP_URL
const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
const TODAY = '2026-06-15'
const idea = { id: 1, title: 'Picnic', s: 0, date: '', place: 'Park', coords: '', labels: 'Food', desc: 'Bring cake', comments: [] }
const trip = { ...idea, id: 2, title: 'Trip', s: 1, date: '2026-07-10', end: '2026-07-12' }

describe('changing a date', () => {
  it('schedules an idea when it gets a date and keeps the other fields', () => {
    expect(applyChanges(idea, { date: '2026-07-01' }, TODAY)).toEqual({
      title: 'Picnic', s: 1, date: '2026-07-01', end: '', place: 'Park', coords: '', desc: 'Bring cake', labels: 'Food', emoji: '',
    })
  })

  it('reads emoji codes and keeps the emoji when it is left out', () => {
    expect(applyChanges(idea, { emoji: ':ramen:' }, TODAY).emoji).toBe('🍜')
    expect(applyChanges(idea, { emoji: '🎡' }, TODAY).emoji).toBe('🎡')
    expect(applyChanges({ ...idea, emoji: '🎡' }, { title: 'Fair' }, TODAY).emoji).toBe('🎡')
    expect(applyChanges({ ...idea, emoji: '🎡' }, { emoji: '' }, TODAY).emoji).toBe('')
  })

  it('fills in the location from a Google Maps link unless it is given', () => {
    const maps_link = 'https://www.google.com/maps/place/Ueno+Zoo/@35.7,139.7,17z/data=!8m2!3d35.71!4d139.77'
    expect(applyChanges(idea, { maps_link }, TODAY)).toMatchObject({ place: 'Ueno Zoo', coords: '35.71, 139.77' })
    expect(applyChanges(idea, { maps_link, place: 'Zoo', coordinates: '1, 2' }, TODAY)).toMatchObject({ place: 'Zoo', coords: '1, 2' })
    expect(applyChanges(idea, { maps_link: 'https://www.google.com/maps/@35.7,139.7,17z' }, TODAY)).toMatchObject({ place: 'Park', coords: '35.7, 139.7' })
  })

  it('keeps the length of a trip when it moves', () => {
    expect(applyChanges(trip, { date: '2026-08-30' }, TODAY)).toMatchObject({ date: '2026-08-30', end: '2026-09-01' })
    expect(applyChanges(trip, { end_date: '' }, TODAY)).toMatchObject({ date: '2026-07-10', end: '' })
    expect(applyChanges(trip, { status: 'backlog' }, TODAY)).toMatchObject({ s: 0, date: '', end: '' })
  })

  it.each([
    [idea, { status: 'scheduled' }, /needs a date/],
    [idea, { status: 'backlog', date: '2026-07-01' }, /no date/],
    [idea, { date: '2026-02-30' }, /not a real day/],
    [trip, { end_date: '2026-07-10' }, /after date/],
    [trip, { status: 'completed' }, /today or earlier/],
    [idea, { title: '  ' }, /needs a title/],
    [idea, { coordinates: '200,10' }, /latitude/],
    [idea, { emoji: ':nothing_here:' }, /one emoji/],
    [idea, { maps_link: 'https://maps.app.goo.gl/abc' }, /full link/],
    [idea, { maps_link: 'https://example.com/' }, /no location/],
  ])('rejects %#', (date, input, message) => {
    expect(() => applyChanges(date, input, TODAY)).toThrow(message)
  })

  it('finds dates by status, overlapping days and words', () => {
    const ids = filters => filterDates([idea, trip], filters).map(t => t.id)
    expect(ids()).toEqual([2, 1])
    expect(ids({ status: 'backlog' })).toEqual([1])
    expect(ids({ from: '2026-07-12', to: '2026-07-20' })).toEqual([2])
    expect(ids({ from: '2026-07-13' })).toEqual([])
    expect(ids({ search: 'PARK picnic' })).toEqual([1])
  })
})

describe('settings', () => {
  it('lists what is missing and rejects weak or wrong values', () => {
    expect(() => loadSettings({})).toThrow(/DATEHUB_MCP_URL.*GOOGLE_CLIENT_SECRET/)
    expect(() => loadSettings({ ...ENV, DATEHUB_MCP_URL: 'http://mcp.example.com' })).toThrow('https://')
    expect(() => loadSettings({ ...ENV, DATEHUB_MCP_URL: 'https://example.com/mcp' })).toThrow('without a path')
    expect(() => loadSettings({ ...ENV, DATEHUB_MCP_KEY: 'short' })).toThrow('too short')
    expect(loadSettings(ENV).url).toBe(URL_)
  })

  it('uses a configurable site for links and keeps demo links local', () => {
    expect(loadSettings(ENV).siteUrl).toBe('https://demo-host.web.app/')
    const config = { ...ENV, DATEHUB_SITE_URL: 'https://example.com/plans/' }
    expect(loadSettings(config).siteUrl).toBe(config.DATEHUB_SITE_URL)
    expect(loadSettings({ ...config, DATEHUB_EMULATOR: '1' }).siteUrl).toBe('http://127.0.0.1:5000/')
    for (const url of ['http://example.com', 'https://user@example.com', 'https://example.com/?key=test', 'https://example.com/#test']) {
      expect(() => loadSettings({ ...ENV, DATEHUB_SITE_URL: url })).toThrow(/DATEHUB_SITE_URL/)
    }
  })

  it('keeps the test sign-in on this computer and the demo project', () => {
    const settings = loadSettings({ ...ENV, DATEHUB_EMULATOR: '1' })
    expect(settings).toMatchObject({ host: '127.0.0.1', url: 'http://127.0.0.1:8787', projectId: 'demo-datehub' })
  })
})

describe('sealed values', () => {
  it('opens only unchanged values of the same type, key and time', () => {
    let time = 0
    const { seal, unseal } = createSeal('secret', () => time)
    const value = seal('code', { a: 1 }, 60)
    expect(unseal('code', value)).toEqual({ a: 1 })
    expect(unseal('access', value)).toBeNull()
    expect(createSeal('other').unseal('code', value)).toBeNull()
    expect(unseal('code', value.slice(0, 20) + (value[20] === 'A' ? 'B' : 'A') + value.slice(21))).toBeNull()
    for (const bad of ['', 'x', undefined, null]) expect(unseal('code', bad)).toBeNull()
    time = 60_000
    expect(unseal('code', value)).toBeNull()
  })
})

it('never shares a session between people whose tokens look alike to Firebase', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const settings = { projectId: 'demo-datehub', apiKey: 'demo', emulator: { auth: '127.0.0.1:1', firestore: '127.0.0.1:1' } }
  // Firebase names its sessions with a 32-bit hash, and these two have the same one.
  const results = await Promise.allSettled([openPlanner(settings, 'Aa'), openPlanner(settings, 'BB')])
  expect(results[1].reason.message).toBe('DateHub is busy. Try again.')
  vi.restoreAllMocks()
})

describe('sign-in for AI apps', () => {
  const verifier = 'v'.repeat(43)
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  let app, identity, planner, open, time
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    time = Date.now()
    identity = {
      googleUrl: state => 'https://accounts.google.com/?state=' + state,
      signIn: vi.fn(async () => ({ idToken: 'firebase-id', refreshToken: 'firebase-refresh' })),
      refresh: vi.fn(async () => ({ idToken: 'firebase-id', refreshToken: 'firebase-refresh', seconds: 3600 })),
    }
    planner = { check: vi.fn(), list: vi.fn(async () => ({ total: 0 })), close: vi.fn() }
    open = vi.fn(async () => planner)
    app = createApp(loadSettings(ENV), { identity, open, now: () => time })
  })
  afterEach(() => vi.restoreAllMocks())

  const get = (path, headers) => app(new Request(URL_ + path, { headers }))
  const post = (path, body, headers) => app(new Request(URL_ + path, { method: 'POST', body, headers }))
  const register = async (...uris) =>
    (await (await post('/register', JSON.stringify({ redirect_uris: uris.length ? uris : [CLAUDE] }))).json()).client_id
  const query = (client_id, extra) => String(new URLSearchParams({
    client_id, redirect_uri: CLAUDE, response_type: 'code', state: 'app-state', code_challenge: challenge,
    code_challenge_method: 'S256', resource: URL_ + '/mcp', ...extra,
  }))
  const cookie = response => response.headers.get('set-cookie').split(';')[0]
  /** Goes through the pages and returns the final redirect to the app. */
  async function approve(client, extra) {
    const shown = await get('/authorize?' + query(client, extra))
    const sealed = /name="request" value="([^"]+)"/.exec(await shown.text())[1]
    const google = await post('/consent', new URLSearchParams({ request: sealed }), { cookie: cookie(shown) })
    const state = new URL(google.headers.get('location')).searchParams.get('state')
    return { state, cookie: cookie(google), answer: () => get('/callback?' + new URLSearchParams({ state, code: 'google-code' }), { cookie: cookie(google) }) }
  }
  const exchange = (client_id, code, extra) => post('/token', new URLSearchParams({
    grant_type: 'authorization_code', client_id, code, redirect_uri: CLAUDE, code_verifier: verifier, ...extra,
  }))
  const renew = (client_id, refresh_token) => post('/token', new URLSearchParams({ grant_type: 'refresh_token', client_id, refresh_token }))
  async function connect() {
    const client = await register()
    const back = new URL((await (await approve(client)).answer()).headers.get('location'))
    return { client, back, code: back.searchParams.get('code') }
  }

  it('tells apps where to sign in', async () => {
    const response = await post('/mcp', '{}')
    expect(response.status).toBe(401)
    const where = /resource_metadata="([^"]+)"/.exec(response.headers.get('www-authenticate'))[1]
    const resource = await (await get(new URL(where).pathname)).json()
    expect(resource).toMatchObject({ resource: URL_ + '/mcp', authorization_servers: [URL_] })
    const server = await (await get('/.well-known/oauth-authorization-server')).json()
    expect(server).toMatchObject({ issuer: URL_, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['planner', 'offline_access'] })
  })

  it('accepts apps that ask to stay signed in', async () => {
    const client = await register()
    const back = new URL((await (await approve(client, { scope: 'planner offline_access' })).answer()).headers.get('location'))
    const { refresh_token } = await (await exchange(client, back.searchParams.get('code'))).json()
    expect(refresh_token).toBeTruthy()
  })

  it('connects an app and renews its access', async () => {
    const { client, back, code } = await connect()
    expect(back.origin + back.pathname).toBe(CLAUDE)
    expect(back.searchParams.get('state')).toBe('app-state')
    expect(back.searchParams.get('iss')).toBe(URL_)
    const tokens = await (await exchange(client, code)).json()
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3540 })
    expect(JSON.stringify(tokens)).not.toContain('firebase')
    const list = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_dates', arguments: {} } })
    const headers = { authorization: 'Bearer ' + tokens.access_token, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
    expect(await (await post('/mcp', list, headers)).text()).toContain('total')
    expect(open).toHaveBeenLastCalledWith(expect.anything(), 'firebase-id')
    expect(planner.close).toHaveBeenCalledTimes(2)
    time += 3540_000
    expect((await post('/mcp', list, headers)).status).toBe(401)
    expect((await renew(client, tokens.refresh_token)).status).toBe(200)
    expect(await (await renew(await register(), tokens.refresh_token)).json()).toMatchObject({ error: 'invalid_grant' })
    identity.refresh.mockResolvedValueOnce(null)
    expect(await (await renew(client, tokens.refresh_token)).json()).toMatchObject({ error: 'invalid_grant' })
  })

  it('ends a sign-in after 30 days without use, and after 90 days in any case', async () => {
    const DAY = 86_400_000
    const { client, code } = await connect()
    let tokens = await (await exchange(client, code)).json()
    const next = async () => (tokens = await (await renew(client, tokens.refresh_token)).json())
    for (const days of [29, 29, 29]) {
      time += days * DAY
      expect(await next()).toHaveProperty('access_token')
    }
    time += 3 * DAY - 60_000
    expect((await next()).expires_in).toBe(60)
    time += 60_000
    expect(await next()).toMatchObject({ error: 'invalid_grant' })

    const idle = await connect()
    tokens = await (await exchange(idle.client, idle.code)).json()
    time += 30 * DAY
    expect(await (await renew(idle.client, tokens.refresh_token)).json()).toMatchObject({ error: 'invalid_grant' })
  })

  it('accepts a code once, and only from the app that asked', async () => {
    const { client, code } = await connect()
    for (const [who, extra] of [[await register(), {}], [client, { code_verifier: 'w'.repeat(43) }], [client, { redirect_uri: CLAUDE + '2' }], [client, { code: 'fake' }]]) {
      expect(await (await exchange(who, code, extra)).json()).toMatchObject({ error: 'invalid_grant' })
    }
    expect((await exchange(client, code)).status).toBe(200)
    expect((await exchange(client, code)).status).toBe(400)
    const late = await connect()
    time += 61_000
    expect((await exchange(late.client, late.code)).status).toBe(400)
  })

  it.each([
    'https://evil.example/callback', 'https://claude.ai/redirect', 'https://claude.ai.evil.example/callback', 'https://claude.ai:8443/callback', 'http://claude.ai/callback',
    'https://user@claude.ai/callback', 'javascript:alert(1)', 'http://192.168.0.2/callback', 'nonsense',
  ])('does not register %s', async uri => {
    expect((await post('/register', JSON.stringify({ redirect_uris: [uri] }))).status).toBe(400)
  })

  it('never redirects to an address that was not registered', async () => {
    const client = await register()
    for (const extra of [{ redirect_uri: 'https://evil.example/' }, { redirect_uri: CLAUDE + '/more' }, { client_id: 'fake' }]) {
      const response = await get('/authorize?' + query(client, extra))
      expect(response.status).toBe(400)
      expect(response.headers.get('location')).toBeNull()
    }
    const unsafe = await get('/authorize?' + query(client, { code_challenge_method: 'plain' }))
    expect(new URL(unsafe.headers.get('location')).searchParams.get('error')).toBe('invalid_request')
    const other = await get('/authorize?' + query(client, { resource: 'https://other.example/mcp' }))
    expect(new URL(other.headers.get('location')).searchParams.get('error')).toBe('invalid_target')
  })

  it('lets programs on this computer use any port', async () => {
    const client = await register('http://localhost/callback')
    expect((await get('/authorize?' + query(client, { redirect_uri: 'http://localhost:3118/callback' }))).status).toBe(200)
    expect((await get('/authorize?' + query(client, { redirect_uri: 'http://localhost:3118/other' }))).status).toBe(400)
  })

  it('only continues in the browser that saw the consent page, which cannot be framed', async () => {
    const client = await register()
    const shown = await get('/authorize?' + query(client))
    expect(shown.headers.get('x-frame-options')).toBe('DENY')
    expect(shown.headers.get('set-cookie')).toMatch(/^__Host-.*Secure; HttpOnly; SameSite=Lax$/)
    const html = await shown.text()
    expect(html).toContain('claude.ai')
    const sealed = /name="request" value="([^"]+)"/.exec(html)[1]
    expect((await post('/consent', new URLSearchParams({ request: sealed }))).status).toBe(400)
    expect((await post('/consent', new URLSearchParams({ request: sealed }), { cookie: '__Host-datehub=other' })).status).toBe(400)
    const { state } = await approve(client)
    expect((await get('/callback?' + new URLSearchParams({ state, code: 'x' }))).status).toBe(400)
    expect(identity.signIn).not.toHaveBeenCalled()
  })

  it('refuses people without access to the planner', async () => {
    planner.check.mockRejectedValue(Object.assign(new Error('no'), { code: 'permission-denied' }))
    const response = await (await approve(await register())).answer()
    expect(response.status).toBe(403)
    expect(await response.text()).toContain('cannot open the planner')
  })

  it('does not accept tokens it did not issue', async () => {
    const { client, code } = await connect()
    const { refresh_token } = await (await exchange(client, code)).json()
    for (const token of ['firebase-id', refresh_token, code, client]) {
      expect((await post('/mcp', '{}', { authorization: 'Bearer ' + token })).status).toBe(401)
    }
  })

  it('sends Google the code with its verifier, and never repeats secrets in errors', async () => {
    const calls = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id_token: 'google-id' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ idToken: 'a', refreshToken: 'b', expiresIn: '3600' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'USER_DISABLED' } }), { status: 400 }))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
    const real = createIdentity(loadSettings(ENV), calls)
    expect(await real.signIn('code', 'verifier')).toEqual({ idToken: 'a', refreshToken: 'b' })
    expect(calls.mock.calls[0][1].body.get('code_verifier')).toBe('verifier')
    expect(calls.mock.calls[0][1].body.get('redirect_uri')).toBe(URL_ + '/callback')
    expect(await real.refresh('b')).toBeNull()
    await expect(real.refresh('top-secret')).rejects.toThrow(/^Sign-in service answered 503$/)
  })
})
