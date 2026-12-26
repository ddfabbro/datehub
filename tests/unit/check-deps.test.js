import { describe, expect, it } from 'vitest'
import {
  looseDependencies,
  unpinnedWorkflow,
  unreviewedScripts,
  unverifiedPackages,
} from '../../scripts/check-deps.mjs'

const SHA = 'a'.repeat(40)
const entry = (version, extra = {}) => ({
  version,
  resolved: `https://registry.npmjs.org/x/-/x-${version}.tgz`,
  integrity: 'sha512-abc',
  ...extra,
})

describe('looseDependencies', () => {
  it('accepts exact versions', () => {
    expect(looseDependencies({ dependencies: { a: '1.2.3' }, devDependencies: { b: '2.0.0-beta.1' } })).toEqual([])
  })

  it.each(['^1.2.3', '~1.2.3', '>=1', '*', 'latest', '1.x', 'github:a/b', 'https://x.test/a.tgz'])(
    'rejects %s',
    spec => {
      expect(looseDependencies({ devDependencies: { a: spec } })).toHaveLength(1)
    },
  )
})

describe('unverifiedPackages', () => {
  const lock = packages => ({ lockfileVersion: 3, packages: { '': {}, ...packages } })

  it('accepts registry packages with sha512 hashes', () => {
    expect(unverifiedPackages(lock({ 'node_modules/a': entry('1.0.0') }))).toEqual([])
  })

  it('rejects missing hashes, weak hashes and other sources', () => {
    const problems = unverifiedPackages(
      lock({
        'node_modules/a': entry('1.0.0', { integrity: undefined }),
        'node_modules/b': entry('1.0.0', { integrity: 'sha1-abc' }),
        'node_modules/c': entry('1.0.0', { resolved: 'git+https://github.com/x/c.git' }),
      }),
    )
    expect(problems).toHaveLength(3)
  })

  it('rejects old lockfile versions', () => {
    expect(unverifiedPackages({ lockfileVersion: 2, packages: {} })).toHaveLength(1)
  })
})

describe('unreviewedScripts', () => {
  const lock = { packages: { 'node_modules/a': entry('1.0.0', { hasInstallScript: true }) } }

  it('accepts exact approvals and denials', () => {
    expect(unreviewedScripts({ allowScripts: { 'a@1.0.0': true } }, lock)).toEqual([])
    expect(unreviewedScripts({ allowScripts: { a: false } }, lock)).toEqual([])
  })

  it('rejects missing, stale and unversioned approvals', () => {
    expect(unreviewedScripts({ allowScripts: {} }, lock)).toHaveLength(1)
    expect(unreviewedScripts({ allowScripts: { 'a@0.9.0': true } }, lock)).toHaveLength(1)
    expect(unreviewedScripts({ allowScripts: { a: true } }, lock)[0]).toMatch('pin it')
  })

  it('handles scoped packages', () => {
    const scoped = { packages: { 'node_modules/@s/a': entry('2.0.0', { hasInstallScript: true }) } }
    expect(unreviewedScripts({ allowScripts: { '@s/a@2.0.0': true } }, scoped)).toEqual([])
  })
})

describe('unpinnedWorkflow', () => {
  it('accepts SHA-pinned actions with a version comment and local workflows', () => {
    const yml = [
      `      - uses: actions/checkout@${SHA} # v7.0.1`,
      '    uses: ./.github/workflows/ci.yml',
      '    runs-on: ubuntu-24.04',
    ].join('\n')
    expect(unpinnedWorkflow('ci.yml', yml)).toEqual([])
  })

  it('rejects tags, branches, missing comments and floating runners', () => {
    const yml = [
      '      - uses: actions/checkout@v7',
      '      - uses: actions/setup-node@main',
      `      - uses: actions/cache@${SHA}`,
      '    runs-on: ubuntu-latest',
    ].join('\n')
    expect(unpinnedWorkflow('ci.yml', yml)).toHaveLength(4)
  })
})
