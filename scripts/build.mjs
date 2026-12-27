import { build } from 'esbuild'
import { configureSite } from './configure.mjs'

await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, outfile: 'public/app.bundle.js' })
// Without settings the site works only with the local emulators.
if (process.env.DATEHUB_WEB_CONFIG || process.env.DATEHUB_DOMAINS) configureSite(process.env)
