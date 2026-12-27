import { expect, it } from 'vitest'
import { configure, isConfigured } from '../../scripts/configure.mjs'

it('adds the settings to a built site and replaces earlier ones', () => {
  const read = bundle => new Function(bundle + ';return typeof __DATEHUB_WEB_CONFIG__==="undefined"?null:__DATEHUB_WEB_CONFIG__')()
  const built = '"use strict";(()=>{})();\n'
  expect(read(built)).toBeNull()
  expect(isConfigured(built)).toBe(false)
  const first = configure(built, { projectId: 'one', apiKey: '$&' })
  expect(read(first)).toEqual({ projectId: 'one', apiKey: '$&' })
  expect(isConfigured(first)).toBe(true)
  expect(configure(first, { projectId: 'two' })).toBe(configure(built, { projectId: 'two' }))
})
