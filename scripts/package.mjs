// Packs the site and the MCP server into one release file. Run both builds first, without any settings.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isConfigured } from './configure.mjs'

const { version, license } = JSON.parse(readFileSync('package.json', 'utf8'))
if (isConfigured(readFileSync('public/app.bundle.js', 'utf8'))) {
  throw Error('This build contains your settings. Run npm run build without DATEHUB_WEB_CONFIG.')
}
const out = 'dist/release'
const name = `datehub-${version}`
const root = `${out}/${name}`
const files = {
  LICENSE: 'LICENSE',
  'docs/HOSTING.md': 'docs/HOSTING.md',
  'docs/MCP.md': 'docs/MCP.md',
  public: 'site/public',
  'firebase.json': 'site/firebase.json',
  'firestore.rules': 'site/firestore.rules',
  'scripts/configure.mjs': 'site/scripts/configure.mjs',
  'scripts/web-config.mjs': 'site/scripts/web-config.mjs',
  'scripts/prepare-auth.mjs': 'site/scripts/prepare-auth.mjs',
  'dist/mcp/server.mjs': 'mcp/server.mjs',
}

rmSync(out, { recursive: true, force: true })
mkdirSync(root, { recursive: true })
for (const [from, to] of Object.entries(files)) cpSync(from, `${root}/${to}`, { recursive: true })
writeFileSync(`${root}/mcp/package.json`, JSON.stringify({
  name: 'datehub-mcp', version, license, private: true, type: 'module', engines: { node: '24' }, scripts: { start: 'node server.mjs' },
}, null, 2) + '\n')
execFileSync('tar', ['-czf', `${name}.tar.gz`, name], { cwd: out })
rmSync(root, { recursive: true })
