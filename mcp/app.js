// The MCP server: sign-in for AI apps, and the planner tools at /mcp.
import { createServer as createHttpServer } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { createIdentity } from './identity.js'
import { createOAuth, json } from './oauth.js'
import { openPlanner } from './planner.js'
import { createSeal } from './seal.js'
import { createServer } from './server.js'

export const version = typeof __DATEHUB_VERSION__ === 'undefined' ? '0.0.0' : __DATEHUB_VERSION__
const MAX_BODY = 256 * 1024

/** Answers web requests. Everything it needs is passed in, so tests can replace it. */
export function createApp(settings, { identity = createIdentity(settings), open = openPlanner, now } = {}) {
  async function hasAccess(idToken) {
    const planner = await open(settings, idToken)
    try {
      await planner.check()
      return true
    } catch (error) {
      if (error.code === 'permission-denied') return false
      throw error
    } finally {
      await planner.close()
    }
  }
  const oauth = createOAuth({ settings, seal: createSeal(settings.key, now), identity, hasAccess, now })
  const mcp = createMcpHandler(({ authInfo }) => createServer(() => open(settings, authInfo.extra.idToken), version), {
    maxRequestBodySize: MAX_BODY, onerror: error => console.error(error.message),
  })
  return async request => {
    try {
      const { pathname } = new URL(request.url)
      if (pathname === '/mcp') {
        const user = oauth.authenticate(request)
        if (!user) return oauth.challenge(request)
        return await mcp.fetch(request, { authInfo: { token: '', clientId: user.clientId, scopes: ['planner'], extra: { idToken: user.idToken } } })
      }
      if (pathname === '/') return new Response(`DateHub MCP server ${version}. Add ${settings.url}/mcp to your AI app.\n`)
      return (await oauth.handle(request)) ?? json({ error: 'not_found' }, 404)
    } catch (error) {
      console.error(error.message)
      return json({ error: 'server_error', error_description: 'Something went wrong. Try again.' }, 500)
    }
  }
}

async function readBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/** Connects a request handler to Node's HTTP server. */
export function serve(app, { host, port, url }) {
  const server = createHttpServer(async (request, response) => {
    const controller = new AbortController()
    response.on('close', () => controller.abort())
    try {
      const hasBody = !['GET', 'HEAD'].includes(request.method)
      const body = hasBody ? await readBody(request) : undefined
      if (body === null) return response.writeHead(413, { Connection: 'close' }).end()
      // Use the configured address. The Host header comes from the caller.
      const answer = await app(new Request(url + request.url, { method: request.method, headers: request.headers, body, signal: controller.signal }))
      response.writeHead(answer.status, Object.fromEntries(answer.headers))
      if (answer.body) await pipeline(answer.body, response)
      else response.end()
    } catch (error) {
      if (!controller.signal.aborted) console.error(error.message)
      if (!response.headersSent) response.writeHead(400)
      response.end()
    }
  })
  return new Promise((resolve, reject) => server.once('error', reject).listen(port, host, () => resolve(server)))
}
