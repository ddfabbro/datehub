import { expect, it } from 'vitest'
import { parse, compare, plan } from '../../scripts/release-info.mjs'

it('compares stable version numbers numerically', () => {
  expect(parse('0.2.0')).toEqual({ major: 0, minor: 2, patch: 0 })
  expect(compare('1.0.0', '0.99.0')).toBe(1)
  expect(compare('1.2.0', '1.11.0')).toBe(-1)
  expect(compare('1.2.9', '1.2.10')).toBe(-1)
  expect(compare('1.2.3', '1.2.3')).toBe(0)
  expect(() => compare('bad', '0.1.0')).toThrow()
})

it.each(['0.2.0-beta.1', '1.0.0-beta', '1.0.0+build', '01.2.3', 'v1.0.0', '1.0', '9007199254740992.0.0', '', null])(
  'rejects unsupported version %s', head => {
    expect(parse(head)).toBeNull()
    expect(() => plan({ base: '0.1.0', head })).toThrow(/stable/)
  },
)

it('creates one tag on a stable bump or initial release', () => {
  for (const base of [null, '0.1.0']) {
    expect(plan({ base, head: '0.2.0' }).tag).toBe('v0.2.0')
  }
})

it('skips unknown or unchanged revisions and rejects downgrades', () => {
  expect(plan({ head: '0.2.0' }).tag).toBe('')
  expect(plan({ base: '0.2.0', head: '0.2.0' }).tag).toBe('')
  expect(() => plan({ base: '0.2.0', head: '0.1.0' })).toThrow(/increase/)
})

it('blocks collisions in PRs and skips reruns on main', () => {
  const bump = { base: '0.1.0', head: '0.2.0', tags: ['v0.2.0'] }
  expect(() => plan(bump)).toThrow(/already exists/)
  expect(plan({ ...bump, mode: 'release' }).tag).toBe('')
})
