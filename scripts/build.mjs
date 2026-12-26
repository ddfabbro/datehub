import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { webConfig } from './web-config.mjs'

const path = process.env.DATEHUB_WEB_CONFIG
if (!path && process.env.DATEHUB_DOMAINS) throw Error('DATEHUB_DOMAINS needs DATEHUB_WEB_CONFIG.')
const config = path ? webConfig(JSON.parse(readFileSync(path, 'utf8')), process.env.DATEHUB_DOMAINS) : null
await build({
  entryPoints: ['src/app.js'], bundle: true, minify: true, outfile: 'public/app.bundle.js',
  define: { __DATEHUB_WEB_CONFIG__: JSON.stringify(config) },
})
