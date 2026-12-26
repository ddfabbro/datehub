#!/usr/bin/env node
// Plan a stable release for a version bump on main.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export function parse(version) {
  const match = typeof version === 'string' && VERSION.exec(version)
  if (!match || !match.slice(1).every(n => Number.isSafeInteger(Number(n)))) return null
  return { major: +match[1], minor: +match[2], patch: +match[3] }
}

export function compare(a, b) {
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) throw new Error(`Cannot compare "${a}" and "${b}".`)
  for (const k of ['major', 'minor', 'patch']) {
    if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1
  }
  return 0
}

/**
 * Plans a release. Returns { tag, reason }; tag is '' when there is nothing to release.
 * @param {object} p
 * @param {string|null|undefined} p.base  version before the change:
 *   null when the previous commit has no package.json (the first release),
 *   undefined when the previous commit is unknown (nothing is released)
 * @param {string} p.head        version after the change
 * @param {string[]} p.tags      existing git tags
 * @param {'check'|'release'} p.mode
 *   check: validation for pull requests, throws on any problem
 *   release: on main, an existing tag means it was already released (safe re-runs)
 */
export function plan({ base, head, tags = [], mode = 'check' }) {
  if (!parse(head)) throw new Error('Use a stable version X.Y.Z.')
  const none = { tag: '' }
  if (base === head) return { ...none, reason: `Version unchanged (${head}). No release.` }
  if (base === undefined) {
    return { ...none, reason: 'Previous commit unknown. No release.' }
  }

  const tag = `v${head}`
  if (parse(base) && compare(head, base) <= 0) {
    throw new Error(`Version must increase: ${base} -> ${head}.`)
  }
  if (tags.includes(tag)) {
    if (mode === 'release') return { ...none, reason: `${tag} already exists. Nothing to do.` }
    throw new Error(`Tag ${tag} already exists. Pick a new version.`)
  }
  return { tag, reason: `Releases ${tag}.` }
}

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

function versionAt(ref) {
  if (!ref || /^0+$/.test(ref)) return undefined
  try {
    git('cat-file', '-e', `${ref}^{commit}`)
  } catch {
    return undefined
  }
  try {
    return JSON.parse(git('show', `${ref}:package.json`)).version ?? null
  } catch {
    return null
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      mode: { type: 'string', default: 'check' },
      base: { type: 'string' },
    },
  })
  if (!['check', 'release'].includes(values.mode)) throw new Error('--mode must be check or release')

  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version) {
    throw new Error(
      `package-lock.json (${lock.version}) does not match package.json (${pkg.version}). ` +
        'Bump with `npm version <version> --no-git-tag-version`.',
    )
  }

  const result = plan({
    base: versionAt(values.base),
    head: pkg.version,
    tags: git('tag', '--list').split('\n').filter(Boolean),
    mode: values.mode,
  })

  console.log(result.reason)
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `tag=${result.tag}\n`)
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Release plan\n\n${result.reason}\n`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exit(1)
  }
}
