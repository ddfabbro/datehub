// Sign-in for AI apps: OAuth 2.1 with PKCE and dynamic registration, in front of Google sign-in.
// https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
//
// Nothing is stored. Registrations, codes and tokens are encrypted values that only this server can read.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const MINUTES = 60, DAYS = 86_400
// A sign-in ends after 30 days without use, and after 90 days in any case.
const IDLE = 30 * DAYS, LIMIT = 90 * DAYS
const COOKIE = '__Host-datehub'

const random = () => randomBytes(32).toString('base64url')
const sha256 = text => createHash('sha256').update(text).digest('base64url')
const same = (a, b) => {
  const [x, y] = [Buffer.from(a ?? ''), Buffer.from(b ?? '')]
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y)
}
const escape = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } })

function page(title, body, status = 200, headers = {}) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>DateHub</title><style>body{font:16px/1.5 system-ui;max-width:26rem;margin:15vh auto;padding:0 1rem;color:#17242b}
h1{font-size:1.4rem}button{font:inherit;padding:.6rem 1.2rem;border-radius:.4rem;border:1px solid #17242b;background:#17242b;color:#fff;cursor:pointer}
li{margin:.3rem 0}</style></head><body><h1>${title}</h1>${body}</body></html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      // No form-action: browsers also apply it to the redirects that follow, to Google and back to the app.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      ...headers,
    },
  })
}
const problem = (text, status = 400) =>
  page('Sign-in did not finish', `<p>${escape(text)}</p><p>Go back to your AI app and connect again.</p>`, status)

const goTo = (location, headers = {}) =>
  new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...headers } })

const setCookie = (value, seconds) => ({ 'Set-Cookie': `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax` })
const readCookie = request =>
  (request.headers.get('cookie') ?? '').split(/;\s*/).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)

const LOOPBACK = ['127.0.0.1', '[::1]', 'localhost']
function parse(uri) {
  try {
    const url = new URL(uri)
    return url.hash || url.username || url.password ? null : url
  } catch {
    return null
  }
}

export function createOAuth({ settings, seal: { seal, unseal }, identity, hasAccess, now = Date.now }) {
  const { url: issuer, apps } = settings
  const resource = `${issuer}/mcp`
  const wrongResource = value => value && value.replace(/\/$/, '') !== resource
  const metadataUrl = `${issuer}/.well-known/oauth-protected-resource/mcp`

  function allowedRedirect(uri) {
    const url = parse(uri)
    if (!url) return false
    return url.protocol === 'https:' ? !url.port && (apps.includes(url.hostname) || apps.includes(url.hostname + url.pathname)) : url.protocol === 'http:' && LOOPBACK.includes(url.hostname)
  }
  // Programs on the user's computer pick a free port each time (RFC 8252).
  function matches(registered, uri) {
    if (registered === uri) return true
    const a = parse(registered), b = parse(uri)
    if (!a || !b || a.protocol !== 'http:' || !LOOPBACK.includes(a.hostname)) return false
    a.port = b.port = ''
    return a.href === b.href
  }

  // Codes work once. Run a single instance, or a code could be used again on another one within its minute.
  const used = new Map()
  function useOnce(id) {
    for (const [key, expires] of used) if (expires < now()) used.delete(key)
    if (used.has(id)) return false
    used.set(id, now() + 2 * MINUTES * 1000)
    return true
  }

  function answer({ redirectUri, state }, params, headers) {
    const url = new URL(redirectUri)
    for (const [k, v] of Object.entries({ ...params, state, iss: issuer })) if (v) url.searchParams.set(k, v)
    return goTo(url.href, headers)
  }

  async function register(request) {
    const body = await request.json().catch(() => null)
    const uris = body?.redirect_uris
    if (!Array.isArray(uris) || !uris.length || uris.length > 5 || !uris.every(u => typeof u === 'string' && u.length < 300 && allowedRedirect(u))) {
      return json({ error: 'invalid_redirect_uri', error_description: 'This server does not know this app. See DATEHUB_MCP_APPS in docs/MCP.md.' }, 400)
    }
    return json({
      client_id: seal('client', uris), client_id_issued_at: Math.floor(now() / 1000), redirect_uris: uris,
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
      ...(typeof body.client_name === 'string' && { client_name: body.client_name.slice(0, 100) }),
    }, 201)
  }

  function authorize(query) {
    const get = k => query.get(k) ?? ''
    const uris = unseal('client', get('client_id'))
    const redirectUri = get('redirect_uri')
    // Never redirect to an address that was not registered.
    if (!uris?.some(u => matches(u, redirectUri)) || !allowedRedirect(redirectUri)) return problem('This app is not registered with this server.')
    const request = { clientId: sha256(get('client_id')), redirectUri, state: get('state'), challenge: get('code_challenge') }
    const fail = (error, text) => answer(request, { error, error_description: text })
    if (get('response_type') !== 'code') return fail('unsupported_response_type', 'Use response_type=code')
    if (get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(request.challenge)) return fail('invalid_request', 'PKCE with S256 is required')
    if (wrongResource(get('resource'))) return fail('invalid_target', 'Unknown resource')
    // Ask every time, so another site cannot use an earlier approval.
    const nonce = random()
    const app = new URL(redirectUri)
    const name = app.protocol === 'https:' ? `<strong>${escape(app.hostname)}</strong>` : 'A program on <strong>this computer</strong>'
    return page('Connect to DateHub', `<p>${name} wants to use your DateHub planner. It could:</p>
<ul><li>read all dates, comments and previous versions</li><li>add and edit dates, post and edit your own comments, and react if you are an editor or the owner</li></ul>
<p>It can’t delete dates, share the planner or change settings. Continue only if you just asked for this.</p>
<form method="post" action="/consent"><input type="hidden" name="request" value="${seal('consent', { ...request, nonce }, 10 * MINUTES)}">
<button>Continue with Google</button></form>`, 200, setCookie(nonce, 10 * MINUTES))
  }

  async function consent(request) {
    const pending = unseal('consent', new URLSearchParams(await request.text()).get('request') ?? '')
    if (!pending || !same(readCookie(request), pending.nonce)) return problem('This page has expired.')
    const nonce = random(), verifier = random()
    const state = seal('google', { ...pending, nonce, verifier }, 10 * MINUTES)
    return goTo(identity.googleUrl(state, sha256(verifier)), setCookie(nonce, 10 * MINUTES))
  }

  async function callback(request, query) {
    const pending = unseal('google', query.get('state') ?? '')
    if (!pending || !same(readCookie(request), pending.nonce)) return problem('This page has expired.')
    const clear = setCookie('', 0)
    if (!query.get('code')) return answer(pending, { error: 'access_denied' }, clear)
    let session, allowed
    try {
      session = await identity.signIn(query.get('code'), pending.verifier)
      allowed = await hasAccess(session.idToken)
    } catch (error) {
      console.error(error.message)
      return problem('Google sign-in or the planner did not answer as expected.', 502)
    }
    if (!allowed) {
      return problem('This Google account cannot open the planner. If you were invited, open DateHub in your browser and sign in there once.', 403)
    }
    const { clientId, redirectUri, challenge } = pending
    const code = seal('code', { id: random(), clientId, redirectUri, challenge, refreshToken: session.refreshToken, ends: now() + LIMIT * 1000 }, MINUTES)
    return answer(pending, { code }, clear)
  }

  const denied = (error, text) => json({ error, error_description: text }, 400)
  async function token(request) {
    const form = new URLSearchParams(await request.text())
    const get = k => form.get(k) ?? ''
    if (wrongResource(get('resource'))) return denied('invalid_target', 'Unknown resource')
    const clientId = sha256(get('client_id'))
    let grant
    if (get('grant_type') === 'authorization_code') {
      grant = unseal('code', get('code'))
      const good = grant && same(grant.clientId, clientId) && grant.redirectUri === get('redirect_uri') &&
        same(sha256(get('code_verifier')), grant.challenge)
      if (!good || !useOnce(grant.id)) return denied('invalid_grant', 'The code is not valid')
    } else if (get('grant_type') === 'refresh_token') {
      grant = unseal('refresh', get('refresh_token'))
      if (!grant || !same(grant.clientId, clientId)) return denied('invalid_grant', 'Connect again')
    } else return denied('unsupported_grant_type', 'Use authorization_code or refresh_token')
    const { ends } = grant
    const left = Math.floor((ends - now()) / 1000)
    // Also rejects grants without an end.
    if (!(left > 0)) return denied('invalid_grant', 'Connect again')
    const session = await identity.refresh(grant.refreshToken)
    if (!session) return denied('invalid_grant', 'Connect again')
    const seconds = Math.min(left, Math.max(MINUTES, session.seconds - MINUTES))
    return json({
      access_token: seal('access', { resource, clientId, idToken: session.idToken }, seconds),
      token_type: 'Bearer', expires_in: seconds, scope: 'planner',
      refresh_token: seal('refresh', { clientId, refreshToken: session.refreshToken, ends }, Math.min(left, IDLE)),
    })
  }

  const metadata = {
    '/.well-known/oauth-protected-resource': { resource, authorization_servers: [issuer], scopes_supported: ['planner'], bearer_methods_supported: ['header'], resource_name: 'DateHub' },
    '/.well-known/oauth-authorization-server': {
      issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, registration_endpoint: `${issuer}/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      // Some apps only renew a sign-in when they see offline_access here.
      scopes_supported: ['planner', 'offline_access'], authorization_response_iss_parameter_supported: true,
    },
  }
  metadata['/.well-known/oauth-protected-resource/mcp'] = metadata['/.well-known/oauth-protected-resource']

  return {
    /** Answers sign-in requests. Returns undefined for other paths. */
    async handle(request) {
      const { pathname, searchParams } = new URL(request.url)
      const route = `${request.method} ${pathname}`
      if (request.method === 'GET' && Object.hasOwn(metadata, pathname)) return json(metadata[pathname])
      if (route === 'POST /register') return register(request)
      if (route === 'GET /authorize') return authorize(searchParams)
      if (route === 'POST /consent') return consent(request)
      if (route === 'GET /callback') return callback(request, searchParams)
      if (route === 'POST /token') return token(request)
    },
    /** Returns the signed-in user of a request, or null. Accepts only tokens that this server issued. */
    authenticate(request) {
      const value = /^Bearer ([\w-]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
      const access = value && unseal('access', value)
      return access && access.resource === resource ? access : null
    },
    challenge: request => json({ error: 'invalid_token' }, 401, {
      'WWW-Authenticate': `Bearer ${request.headers.has('authorization') ? 'error="invalid_token", ' : ''}resource_metadata="${metadataUrl}", scope="planner"`,
    }),
  }
}
