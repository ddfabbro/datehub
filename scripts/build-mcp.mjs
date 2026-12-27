// Bundles the MCP server into one file that needs only Node.js.
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
await build({
  entryPoints: ['mcp/main.js'], bundle: true, platform: 'node', target: 'node24', format: 'esm',
  outfile: 'dist/mcp/server.mjs', define: { __DATEHUB_VERSION__: JSON.stringify(version) }, logLevel: 'warning',
  // Some libraries are CommonJS and load Node's own modules with require.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
})
