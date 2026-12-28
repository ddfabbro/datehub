import { deleteApp, getApp } from 'firebase/app'
import { describe, expect, it, vi } from 'vitest'

const PRODUCTION_HOST = 'demo-host.web.app'
const CUSTOM_HOST = 'dates.example.com'
const PREVIEW_HOST = 'demo-host--pr-12-abc.web.app'

// cloud.js reads location when it is imported, so load it per hostname.
async function loadCloud(hostname) {
  vi.stubGlobal('__DATEHUB_WEB_CONFIG__', { projectId: 'demo-host', apiKey: 'demo', authDomain: 'demo-host.firebaseapp.com', hosts: [PRODUCTION_HOST, CUSTOM_HOST] })
  vi.stubGlobal('location', { hostname })
  vi.resetModules()
  return import('../../src/cloud.js')
}

const sample = (id, extra = {}) => ({
  id,
  title: 'Picnic',
  s: 0,
  date: '',
  place: '',
  coords: '',
  labels: '',
  desc: '',
  comments: [],
  ...extra,
})

describe('environment detection', () => {
  // The first test loads Firebase, which can take several seconds on a cold start.
  it('refuses hosted connections when the build has no site configuration', async () => {
    vi.stubGlobal('__DATEHUB_WEB_CONFIG__', null)
    vi.stubGlobal('location', { hostname: PRODUCTION_HOST })
    vi.resetModules()
    const cloud = await import('../../src/cloud.js')
    expect(() => cloud.observe(vi.fn(), vi.fn())).toThrow(/configured domains/)
  }, 20000)

  it.each([
    ['localhost', true],
    ['127.0.0.1', true],
    ['[::1]', true],
    [PRODUCTION_HOST, false],
    [CUSTOM_HOST, false],
  ])('%s -> emulated=%s', async (host, emulated) => {
    expect((await loadCloud(host)).emulated).toBe(emulated)
  })

  it.each([PREVIEW_HOST, PREVIEW_HOST + '.example.com', 'demo-host.firebaseapp.com', 'example.web.app', 'unknown.example.com', 'www.' + CUSTOM_HOST])(
    'rejects %s before connecting', async host => {
      const cloud = await loadCloud(host)
      expect(() => cloud.observe(vi.fn(), vi.fn())).toThrow(/configured domains/)
    },
  )
})

describe('login', () => {
  it.each([
    [PRODUCTION_HOST, 1, 0],
    [CUSTOM_HOST, 1, 0],
    ['localhost', 0, 1],
  ])('%s: %i Google pop-up, %i mock sign-in', async (host, popups, mocks) => {
    const signInWithPopup = vi.fn()
    const signInWithCredential = vi.fn()
    vi.doMock('firebase/auth', async original => ({
      ...(await original()), getAuth: () => ({}), connectAuthEmulator: vi.fn(), signInWithPopup, signInWithCredential,
    }))
    try {
      const cloud = await loadCloud(host)
      await cloud.login()
      await deleteApp(getApp())
    } finally {
      vi.doUnmock('firebase/auth')
    }
    expect(signInWithPopup).toHaveBeenCalledTimes(popups)
    expect(signInWithCredential).toHaveBeenCalledTimes(mocks)
  })
})

describe('explain', () => {
  it.each([
    ['permission-denied', /Access denied/],
    ['auth/operation-not-allowed', /Enable Google sign-in/],
    ['auth/configuration-not-found', /Enable Google sign-in/],
    ['resource-exhausted', /limiting requests/],
    ['auth/too-many-requests', /limiting requests/],
    ['unavailable', /Could not reach Firebase/],
    ['auth/network-request-failed', /Could not reach Firebase/],
  ])('maps %s to a friendly message', async (code, message) => {
    const { explain } = await loadCloud(PRODUCTION_HOST)
    expect(explain({ code })).toMatch(message)
  })

  it('falls back to the error message, then to a generic message', async () => {
    const { explain } = await loadCloud(PRODUCTION_HOST)
    expect(explain(new Error('Boom'))).toBe('Boom')
    expect(explain({})).toBe('Unable to connect to the dashboard.')
  })
})

describe('import validation (runs before any network call)', () => {
  const create = async items => {
    const cloud = await loadCloud('unknown.example.com')
    return cloud.validateImport({ name: 'Test', next: items.length + 1, items })
  }

  it('rejects duplicate date ids', async () => {
    await expect(create([sample(1), sample(1)])).rejects.toThrow('missing or repeated date IDs')
  })

  it('rejects non-positive date ids', async () => {
    await expect(create([sample(0)])).rejects.toThrow('missing or repeated date IDs')
  })

  it('rejects dates over 900,000 JSON bytes', async () => {
    await expect(create([sample(7, { desc: 'x'.repeat(900_000) })])).rejects.toThrow(
      'is too large',
    )
  })

  it('rejects imports over 450 dates', async () => {
    const items = Array.from({ length: 451 }, (_, i) => sample(i + 1))
    await expect(create(items)).rejects.toThrow('Import up to 450 dates')
  })

  it('preserves gaps, nested fields and next ID in older exports with no catalog', async () => {
    const { validateImport } = await loadCloud('localhost')
    const items = [sample(2), sample(8, { reactions: { heart: ['Sam'] } })]
    const backup = { name: 'Test', next: 12, items }
    expect(validateImport(backup)).toEqual({ ...backup, catalog: [], items: [items[1], items[0]] })
    expect(items[0].id).toBe(2)
  })

  it('rejects invalid counters and fields that would otherwise be discarded', async () => {
    const { validateImport } = await loadCloud('localhost')
    const backup = { name: 'Test', next: 2, items: [sample(1)] }
    expect(() => validateImport({ ...backup, next: 1 })).toThrow('Invalid backup')
    expect(() => validateImport({ ...backup, unknown: 'data' })).toThrow('Unsupported backup fields')
  })
})
