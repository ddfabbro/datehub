// Adds your Firebase settings and domains to a built site. Needs no packages, so it also works on a released site.
// Usage: node --env-file=.env.deploy.local scripts/configure.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { webConfig } from './web-config.mjs'

const BUNDLE = 'public/app.bundle.js'
const LINE = /^var __DATEHUB_WEB_CONFIG__=.*\n/

/** Whether a built site already contains someone's settings. */
export const isConfigured = bundle => LINE.test(bundle)

export function configure(bundle, config) {
  return `var __DATEHUB_WEB_CONFIG__=${JSON.stringify(config)};\n${bundle.replace(LINE, '')}`
}

export function configureSite({ DATEHUB_WEB_CONFIG: path, DATEHUB_DOMAINS: domains }) {
  if (!path) throw Error(domains ? 'DATEHUB_DOMAINS needs DATEHUB_WEB_CONFIG.' : 'Set DATEHUB_WEB_CONFIG.')
  const config = webConfig(JSON.parse(readFileSync(path, 'utf8')), domains)
  writeFileSync(BUNDLE, configure(readFileSync(BUNDLE, 'utf8'), config))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) configureSite(process.env)
