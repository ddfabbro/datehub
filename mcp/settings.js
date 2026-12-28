// Reads the server's settings from environment variables. See docs/MCP.md.
const REQUIRED = ['DATEHUB_MCP_URL', 'DATEHUB_MCP_KEY', 'DATEHUB_PROJECT_ID', 'DATEHUB_API_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']
// Websites that may connect: a host, or a host and the exact path it returns to.
const APPS = 'claude.ai/api/mcp/auth_callback,claude.com/api/mcp/auth_callback,chatgpt.com'

export function loadSettings(env = process.env) {
  const port = Number(env.PORT || 8787)
  const apps = (env.DATEHUB_MCP_APPS || APPS).split(',').map(h => h.trim()).filter(Boolean)
  // Test sign-in without a password. It only ever listens on this computer and uses the demo project.
  if (env.DATEHUB_EMULATOR === '1') {
    return {
      port, apps, host: '127.0.0.1', url: `http://127.0.0.1:${port}`, key: 'only for the local emulators, never online',
      projectId: 'demo-datehub', apiKey: 'demo-datehub', siteUrl: 'http://127.0.0.1:5000/',
      emulator: {
        auth: env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099',
        firestore: env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080',
      },
    }
  }
  const missing = REQUIRED.filter(k => !env[k]?.trim())
  if (missing.length) throw new Error(`Set ${missing.join(', ')}. See docs/MCP.md.`)
  const url = new URL(env.DATEHUB_MCP_URL)
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username) {
    throw new Error('DATEHUB_MCP_URL must look like https://mcp.example.com, without a path.')
  }
  if (env.DATEHUB_MCP_KEY.trim().length < 43) throw new Error('DATEHUB_MCP_KEY is too short. Use 32 random bytes in base64.')
  if (!/^[a-z][a-z0-9-]+$/.test(env.DATEHUB_PROJECT_ID)) throw new Error('DATEHUB_PROJECT_ID is not valid.')
  const site = new URL(env.DATEHUB_SITE_URL || `https://${env.DATEHUB_PROJECT_ID}.web.app/`)
  if (site.protocol !== 'https:' || site.username || site.password || site.search || site.hash) {
    throw new Error('DATEHUB_SITE_URL must be an HTTPS site address without credentials, query or fragment.')
  }
  return {
    siteUrl: site.href,
    port, apps, host: '0.0.0.0', url: url.origin, key: env.DATEHUB_MCP_KEY.trim(),
    projectId: env.DATEHUB_PROJECT_ID, apiKey: env.DATEHUB_API_KEY.trim(),
    googleClientId: env.GOOGLE_CLIENT_ID.trim(), googleClientSecret: env.GOOGLE_CLIENT_SECRET.trim(),
  }
}
