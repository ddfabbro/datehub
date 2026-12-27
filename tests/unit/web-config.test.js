import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { webConfig } from '../../scripts/web-config.mjs'

const site = { projectId: 'demo-host', apiKey: 'demo', authDomain: 'demo-host.firebaseapp.com', appId: '1:1:web:1' }

describe('web configuration', () => {
  it('defaults to the Firebase domains of the project', () => {
    expect(webConfig({ ...site, extra: 'dropped' })).toEqual({
      ...site, hosts: ['demo-host.web.app', 'demo-host.firebaseapp.com'],
    })
  })

  it('runs only on the listed domains when they are set', () => {
    expect(webConfig(site, ' Dates.Example.com, example.org,example.org ').hosts).toEqual(['dates.example.com', 'example.org'])
  })

  it.each(['https://example.com', 'example.com/dates', 'example.com:8443', '*.example.com', 'exa mple.com', '-a.com', 'localhost'])(
    'rejects %s as a domain', domain => {
      expect(() => webConfig(site, domain)).toThrow()
    },
  )

  it('rejects incomplete or mismatched projects', () => {
    expect(() => webConfig({ ...site, apiKey: '' })).toThrow(/Firebase web app/)
    expect(() => webConfig({ ...site, authDomain: 'other.firebaseapp.com' })).toThrow(/Firebase web app/)
  })
})

it('loads page assets relative to the page, so any folder works', () => {
  const html = readFileSync('public/index.html', 'utf8')
  expect(html).toContain('href="app.bundle.css"')
  expect(html).toContain('href="styles.css"')
  expect(html).toContain('src="app.bundle.js"')
})
