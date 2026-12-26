#!/usr/bin/env node
// Dependency policy. Fails when anything that runs in the build or CI is not pinned.
//
//   package.json   direct dependencies use exact versions (no ^, ~, ranges, git or URLs)
//   lockfile       every package comes from registry.npmjs.org with a sha512 integrity hash
//   allowScripts   every package with an install script is approved for its exact version, or denied
//   workflows      every action is pinned to a full commit SHA; runners use a fixed image
//
// Usage: node scripts/check-deps.mjs   (npm run deps:check)

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const EXACT = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/
const REGISTRY = 'https://registry.npmjs.org/'

/** Direct dependencies that are not pinned to an exact version. */
export function looseDependencies(pkg) {
  const problems = []
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [name, spec] of Object.entries(pkg[field] ?? {})) {
      if (!EXACT.test(spec)) problems.push(`${field}.${name} is "${spec}": use an exact version`)
    }
  }
  return problems
}

const nameOf = path => path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)

/** Lockfile entries without a registry source and a sha512 hash. */
export function unverifiedPackages(lock) {
  const problems = []
  if (lock.lockfileVersion !== 3) problems.push(`lockfileVersion is ${lock.lockfileVersion}: expected 3`)
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (path === '' || entry.link) continue
    const id = `${nameOf(path)}@${entry.version}`
    if (!entry.resolved?.startsWith(REGISTRY)) problems.push(`${id} is not resolved from ${REGISTRY}`)
    if (!entry.integrity?.startsWith('sha512-')) problems.push(`${id} has no sha512 integrity hash`)
  }
  return problems
}

/** Installed packages with install scripts that are neither approved at their exact version nor denied. */
export function unreviewedScripts(pkg, lock) {
  const allow = pkg.allowScripts ?? {}
  const problems = []
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (!entry.hasInstallScript || path === '') continue
    const name = nameOf(path)
    const exact = `${name}@${entry.version}`
    if (allow[exact] === true || allow[exact] === false || allow[name] === false) continue
    const hint = allow[name] === true ? ' (approved without a version: pin it)' : ''
    problems.push(`${exact} has an install script that is not reviewed${hint}`)
  }
  for (const [key, value] of Object.entries(allow)) {
    if (value === true && !/@\d/.test(key.slice(1))) problems.push(`allowScripts "${key}" must name an exact version`)
  }
  return problems
}

/** Actions not pinned to a commit SHA, and floating runner images, in one workflow file. */
export function unpinnedWorkflow(file, text) {
  const problems = []
  text.split('\n').forEach((line, i) => {
    const where = `${file}:${i + 1}`
    const uses = /^\s*(?:-\s*)?uses:\s*['"]?([^'"\s#]+)/.exec(line)
    if (uses && !uses[1].startsWith('./')) {
      if (!/@[0-9a-f]{40}$/.test(uses[1])) problems.push(`${where} ${uses[1]} is not pinned to a commit SHA`)
      else if (!/#\s*v?\d/.test(line)) problems.push(`${where} ${uses[1]} needs a "# vX.Y.Z" comment`)
    }
    const runner = /^\s*runs-on:\s*(\S+)/.exec(line)
    if (runner && runner[1].endsWith('-latest')) problems.push(`${where} runs-on ${runner[1]}: use a fixed image`)
  })
  return problems
}

function main() {
  const read = path => JSON.parse(readFileSync(path, 'utf8'))
  const pkg = read('package.json')
  const lock = read('package-lock.json')
  const dir = '.github/workflows'
  const problems = [
    ...looseDependencies(pkg),
    ...unverifiedPackages(lock),
    ...unreviewedScripts(pkg, lock),
    ...readdirSync(dir)
      .filter(f => /\.ya?ml$/.test(f))
      .flatMap(f => unpinnedWorkflow(join(dir, f), readFileSync(join(dir, f), 'utf8'))),
  ]
  if (problems.length) {
    for (const p of problems) console.error(`::error::${p}`)
    console.error(`\n${problems.length} dependency policy problem(s). See CONTRIBUTING.md#dependencies.`)
    process.exit(1)
  }
  const count = Object.keys(lock.packages).length - 1
  console.log(`Dependency policy OK: ${count} locked packages, all hashed; actions pinned to SHAs.`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
