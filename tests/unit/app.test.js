// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const maplibregl = vi.hoisted(() => ({}))
vi.mock('maplibre-gl', () => ({ default: maplibregl }))

// Smoke tests: load the real app bundle entry in a DOM and check the first screen.
const listeners = []
async function loadApp(url) {
  // Every load adds document listeners. Drop those of the previous test.
  for (const [target, args] of listeners.splice(0)) target.removeEventListener(...args)
  jsdom.reconfigure({ url })
  localStorage.clear()
  document.body.innerHTML =
    '<div class="datehub" id="app"></div><dialog class="datehub" id="modal"></dialog><div id="toast" role="status"></div>'
  vi.resetModules()
  const spies = [document, window].map(target => {
    const add = target.addEventListener.bind(target)
    return vi.spyOn(target, 'addEventListener').mockImplementation((...args) => {
      listeners.push([target, args])
      add(...args)
    })
  })
  await import('../../src/app.js')
  spies.forEach(spy => spy.mockRestore())
  return document.querySelector('#app')
}

beforeEach(() => {
  // jsdom does not implement <dialog> methods.
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false
  }
})

describe('dates and comments', () => {
  const row = (id, title, date, extra) => ({
    id, title, date, s: date ? 1 : 0, place: '', coords: '', labels: '', desc: '', author: 'Owner', comments: [], ...extra,
  })
  const board = items => ({ name: 'Plans', next: Math.max(10, ...items.map(t => t.id + 1)), items, catalog: [] })
  let app, receive, save

  async function open(items, role = 'owner', displayName = 'Owner', url) {
    save = vi.fn(async (before, after, rev) => ({ rev: rev + 1 }))
    let accountChanged
    vi.doMock('../../src/cloud.js', () => ({
      observe: cb => { accountChanged = cb },
      subscribe: async (_, next) => { receive = next },
      save: (...args) => save(...args),
      emulated: true, stop: vi.fn(), logout: vi.fn(), explain: e => e.message,
    }))
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('confirm', () => true)
    vi.stubGlobal('scrollTo', vi.fn())
    vi.stubGlobal('requestAnimationFrame', vi.fn())
    app = await loadApp(url || 'http://localhost:5000/')
    accountChanged({ uid: 'one', email: 'owner@example.com', displayName })
    receive({ board: board(items), rev: 1, role })
    if (!url) app.querySelector('[data-key=dates]').click()
  }
  const click = key => app.querySelector(`[data-key="${key}"]`).click()
  const toast = () => document.querySelector('#toast').textContent
  const titles = () => [...app.querySelectorAll('.listTitle')].map(b => b.textContent)
  function comment(text) {
    const field = app.querySelector('[name=msg]')
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    app.querySelector('#comment').requestSubmit()
  }

  it('enables wheel and pinch zoom without rotating the map', async () => {
    await open([])
    const disableRotation = vi.fn()
    const setStyle = vi.fn()
    const MapView = vi.fn(class {
      touchZoomRotate = { disableRotation }
      setStyle = setStyle
      addControl() {}
      on() {}
      jumpTo() {}
    })
    Object.assign(maplibregl, { Map: MapView, AttributionControl: class {}, NavigationControl: class {} })
    try {
      click('home')
      expect(MapView).toHaveBeenCalledWith(expect.objectContaining({ scrollZoom: true, touchZoomRotate: true }))
      expect(disableRotation).toHaveBeenCalledOnce()
      const light = MapView.mock.calls[0][0].style
      click('settings')
      document.querySelector('[data-key="appearance:dark"]').click()
      const dark = setStyle.mock.calls[0][0]
      expect(dark.sources).toEqual(light.sources)
      const water = style => style.layers.find(layer => layer.id === 'lakes').paint['fill-color']
      expect(water(light)).toContain('#8ddbf6')
      expect(water(dark)).toContain('#12354d')
      document.querySelector('[data-key="appearance:light"]').click()
      expect(setStyle).toHaveBeenLastCalledWith(light)
      expect(app.querySelector('#live').textContent).not.toContain('Map unavailable')
    } finally {
      delete maplibregl.Map
      vi.unstubAllGlobals()
    }
  })

  it('saves a chosen pin emoji and shows it with a caption on the map', async () => {
    await open([row(1, 'Picnic', '2026-01-10', { coords: '10, 20' }), row(2, 'Old idea', '', { coords: '10, 20' }), row(3, 'Visited', '2026-01-02', { s: 2, coords: '11, 21' })])
    click('open:1')
    click('edit')
    const type = text => {
      const field = app.querySelector('#emojiCode')
      field.value = text
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const submit = () => app.querySelector('#editor').requestSubmit()
    const value = () => app.querySelector('#emojiCode').value
    type(':cherry')
    expect(value()).toBe(':cherry')
    submit()
    expect(toast()).toContain('Unknown emoji code')
    expect(save).not.toHaveBeenCalled()
    type(':haha:')
    expect(value()).toBe('😆')
    type(':cherry_blossom:')
    expect(value()).toBe('🌸')
    submit()
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
    const saved = save.mock.calls[0][1].items.find(t => t.id === 1)
    expect(saved.emoji).toBe('🌸')
    expect(saved.history.map(h => h.message)).toEqual(['changed the map pin to 🌸'])

    const pins = []
    // jsdom has no layout, so give captions a width.
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(80)
    Object.assign(maplibregl, {
      Map: class {
        touchZoomRotate = { disableRotation() {} }
        addControl() {}
        on() {}
        off() {}
        fitBounds() {}
        jumpTo() {}
        remove() {}
        project() { return { x: 0, y: 0 } }
      },
      LngLatBounds: class { extend() {} },
      Marker: class {
        constructor({ element }) { pins.push(element); this.element = element }
        remove() { pins.splice(pins.indexOf(this.element), 1) }
        setLngLat() { return this }
        addTo() {}
      },
      AttributionControl: class {}, NavigationControl: class {},
    })
    try {
      click('home')
      expect(pins.map(p => p.textContent)).toEqual(['🌸Jan 10 · Picnic', '❤️Old idea', '❤️Jan 2 · Visited'])
      expect(pins.map(p => p.classList.contains('quiet'))).toEqual([false, true, true])
      click('pins:scheduled')
      expect(pins.map(p => p.textContent)).toEqual(['🌸Jan 10 · Picnic'])
      expect(app.querySelector('#pinCount').textContent).toBe('1 pinned')
      expect(app.querySelector('[data-key="pins:scheduled"]').getAttribute('aria-pressed')).toBe('true')
      click('pins:all')
      expect(pins).toHaveLength(3)
    } finally {
      delete maplibregl.Map
      delete maplibregl.Marker
      delete maplibregl.LngLatBounds
      width.mockRestore()
    }
  })

  it('fills in the location from a Google Maps link', async () => {
    await open([row(1, 'Picnic', '2026-01-10', { place: 'Old', coords: '1, 2' })])
    click('open:1')
    click('edit')
    const { place, coords } = app.querySelector('#editor').elements
    const help = () => app.querySelector('#mapLinkHelp').textContent
    const paste = link => {
      const field = app.querySelector('#mapLink')
      field.value = link
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const fill = () => app.querySelector('#mapLinkFill').click()
    fill()
    expect(help()).toBe('Paste a Google Maps link first.')
    paste('https://maps.app.goo.gl/abc')
    fill()
    expect(help()).toContain('Short links hide the location.')
    expect([place.value, coords.value]).toEqual(['Old', '1, 2'])
    paste('https://www.google.com/maps/place/Example+Park/@10,20,17z/data=!8m2!3d10.5!4d20.5')
    expect([place.value, coords.value]).toEqual(['Old', '1, 2'])
    fill()
    expect([place.value, coords.value]).toEqual(['Example Park', '10.5, 20.5'])
    app.querySelector('#editor').requestSubmit()
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
    const saved = save.mock.calls[0][1].items[0]
    expect(saved).toMatchObject({ place: 'Example Park', coords: '10.5, 20.5' })
    expect(JSON.stringify(saved)).not.toContain('google')
  })

  it('blocks page zoom while keeping scrolling and passing pinches to the map', async () => {
    await open([])
    click('home')
    const target = app.querySelector('#live')
    const received = vi.fn()
    target.addEventListener('touchmove', received)
    const send = (type, touches) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      if (touches) event.touches = Array(touches).fill({})
      target.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(send('touchmove', 1)).toBe(false)
    expect(send('touchmove', 2)).toBe(true)
    expect(send('gesturestart')).toBe(true)
    expect(received).toHaveBeenCalledTimes(2)
    expect(readFileSync('public/styles.css', 'utf8')).toMatch(/^html,body,[^{]*\{touch-action:pan-x pan-y\}$/m)
  })

  it('keeps the icon-only header logo inert and preserves custom planner names', async () => {
    await open([])
    const logo = app.querySelector('header img[alt="DateHub"]')
    expect(logo.getAttribute('src')).toBe('./favicon.svg')
    expect(logo.closest('a, button, [data-key]')).toBeNull()
    const header = app.querySelector('header')
    expect(header.querySelector('[data-key=menu]')).toBeNull()
    expect(header.querySelector('[data-key=settings]').getAttribute('aria-haspopup')).toBe('dialog')
    expect(header.textContent).not.toContain('DateHub')
    logo.click()
    expect(app.querySelector('#rows')).not.toBeNull()
    click('home')
    expect(app.querySelector('.dashTitle h2').textContent).toBe('Plans')
  })

  it('saves and displays the exact dashboard name, including DateHub', async () => {
    await open([])
    click('home')
    for (const name of ['Our <weekends>', 'DateHub']) {
      click('settings')
      const form = document.querySelector('#settings')
      const input = form.querySelector('input')
      input.value = '   '
      expect(input.validity.valid).toBe(false)
      input.value = '  ' + name + '  '
      form.requestSubmit()
      expect(app.querySelector('.dashTitle h2').textContent).toBe(name)
      await vi.waitFor(() => expect(toast()).toBe('Dashboard name saved.'))
      expect(save.mock.lastCall[1].name).toBe(name)
      click('settings')
      expect(document.querySelector('#settings input').value).toBe(name)
      document.querySelector('#modal').close()
      document.querySelector('#toast').textContent = ''
    }
  })

  it('preserves unfinished date ranges when renaming the dashboard', async () => {
    await open([row(1, 'Trip', '2027-05-14')])
    click('open:1')
    click('edit')
    app.querySelector('#multi').click()
    app.querySelector('#editor').elements.title.value = 'Long trip'
    click('settings')
    const form = document.querySelector('#settings')
    form.elements.name.value = 'New name'
    form.requestSubmit()
    expect(app.querySelector('#multi').checked).toBe(true)
    expect(app.querySelector('#endField').hidden).toBe(false)
    expect(app.querySelector('#editor').elements.title.value).toBe('Long trip')
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(save.mock.lastCall[1].items[0].title).toBe('Trip')
  })

  it('restores the previous name if the dashboard save fails', async () => {
    await open([])
    save = vi.fn(async () => { throw Error('Offline') })
    click('home')
    click('settings')
    const form = document.querySelector('#settings')
    form.querySelector('input').value = 'New name'
    form.requestSubmit()
    await vi.waitFor(() => expect(toast()).toBe('Offline'))
    expect(app.querySelector('.dashTitle h2').textContent).toBe('Plans')
  })

  it('switches the header and favicon together between Apricot and Lagoon', async () => {
    const favicon = document.createElement('link')
    favicon.rel = 'icon'
    document.head.append(favicon)
    try {
      await open([])
      click('settings')
      for (const path of ['./favicon-lagoon.svg', './favicon.svg']) {
        const mode = path.includes('lagoon') ? 'dark' : 'light'
        document.querySelector('[data-key="appearance:' + mode + '"]').click()
        expect(favicon.getAttribute('href')).toBe(path)
        expect(app.querySelector('header img').getAttribute('src')).toBe(path)
      }
    } finally {
      favicon.remove()
    }
  })

  it('opens a private link for a viewer and shares only the URL in its hosting folder', async () => {
    const url = 'http://localhost:5000/plans/?as=viewer@example.com#/dates/4'
    await open([row(4, 'Picnic', '')], 'viewer', 'Darya', url)
    expect(app.querySelector('h2').textContent).toBe('Picnic')
    expect(app.querySelector('[data-key=edit]')).toBeNull()
    expect(app.querySelector('.issueTitle').textContent).not.toContain('#4')
    expect(app.querySelector('.discussion aside').textContent).toContain('Not set')
    expect(app.querySelectorAll('.threadActions button')).toHaveLength(1)
    expect(app.querySelector('.threadActions [data-key=copyDate]').textContent).toBe('Copy link')
    const writeText = vi.fn()
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      click('copyDate')
      expect(writeText).toHaveBeenCalledWith('http://localhost:5000/plans/#/dates/4')
    } finally {
      delete navigator.clipboard
    }
    click('copyDate')
    expect(document.querySelector('#modal input').value).toBe('http://localhost:5000/plans/#/dates/4')
    expect(save).not.toHaveBeenCalled()
  })

  it('puts Copy link beside Edit details in the title and keeps date details in the sidebar', async () => {
    await open([row(3, 'Dinner', '2027-05-14', { end: '2027-05-16', author: 'Alex', opened: '2027-05-01', place: 'Lake <Como>' })])
    click('open:3')
    expect(app.querySelector('.summary')).toBeNull()
    expect(app.querySelector('.discussionTabs .count').textContent).toBe('0')
    const facts = app.querySelectorAll('.discussion aside .fact')
    expect(facts[3].textContent).toContain('Opened byAlex')
    expect(facts[3].querySelector('small').textContent).toBe('May 1, 2027')
    expect(app.querySelector('#comment [data-key=done]').nextElementSibling.textContent).toBe('Comment')
    expect(facts[0].querySelector('.badge').textContent).toBe('Scheduled')
    expect(facts[1].textContent).toContain('When')
    expect(facts[1].textContent).toContain('3 days · 2 nights')
    expect(facts[2].textContent).toBe('LocationLake <Como>')
    const actions = app.querySelector('.issueTitle .threadActions')
    expect(actions.previousElementSibling.textContent).toBe('Dinner')
    expect(Array.from(actions.children, b => [b.dataset.key, b.textContent])).toEqual([
      ['edit', 'Edit details'], ['copyDate', 'Copy link'],
    ])
    expect(app.querySelector('.issue > :first-child').classList.contains('issueTitle')).toBe(true)
  })

  it('supports real links and browser back and forward', async () => {
    await open([row(1, 'Picnic', '')])
    expect(app.querySelector('.listTitle').hash).toBe('#/dates/1')
    click('open:1')
    expect(location.hash).toBe('#/dates/1')
    history.back()
    await vi.waitFor(() => expect(titles()).toEqual(['Picnic']))
    history.forward()
    await vi.waitFor(() => expect(app.querySelector('h2').textContent).toBe('Picnic'))
    receive({ board: board([]), rev: 2, role: 'owner' })
    expect(location.hash).toBe('#/dates')
    expect(toast()).toContain('no longer available')
  })

  it('rejects invalid date links and never opens an unrelated date', async () => {
    await open([row(1, 'Picnic', '')], 'editor', 'Owner', 'http://localhost:5000/#/dates/1x')
    expect(location.hash).toBe('#/dates')
    expect(app.querySelector('.thread')).toBeNull()
  })

  it('offers personal settings and licenses to viewers without administration controls', async () => {
    await open([row(2, 'Dinner', '2027-02-01')], 'viewer', 'First Last')
    click('settings')
    const modal = document.querySelector('#modal')
    expect(modal.open).toBe(true)
    expect(modal.querySelector('.accountFooter').textContent).toContain('First Last')
    expect(Array.from(modal.querySelectorAll('.settingsNav button'), b => b.textContent)).toEqual(['General', 'About DateHub'])
    expect(modal.querySelector('#settings input[name=name]')).toBeNull()
    expect(modal.querySelector('.settingsNav [data-key="panel:licenses"]')).toBeNull()
    expect(modal.querySelector('[data-key="panel:access"]')).toBeNull()
    const prefs = modal.querySelector('#settings')
    prefs.elements.week.value = 'monday'
    prefs.elements.format.value = 'iso'
    prefs.elements.start.value = 'dates'
    prefs.requestSubmit()
    expect(localStorage['datehub.start']).toBe('dates')
    expect(app.querySelector('#rows').textContent).toContain('2027-02-01')
    click('home')
    expect(app.querySelector('.days small').textContent).toBe('Mo')
    click('settings')
    expect(Array.from(modal.querySelectorAll('.themes button'), b => b.textContent)).toEqual(['Apricot', 'Lagoon', 'System'])
    modal.querySelector('[data-key="appearance:system"]').click()
    expect(localStorage['datehub.theme']).toBe('system')
    const fetchData = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        libraries: [
          { name: 'MapLibre GL JS', version: '5.24.2', license: 'BSD-3-Clause', url: 'https://maplibre.org/', notice: 1 },
          { name: 'Test <component>', parent: 'MapLibre GL JS', license: 'MIT', url: 'javascript:alert(1)', notice: 2 },
        ],
        notices: ['', 'Map license', '<b>Plain text</b>'],
      }),
    }))
    vi.stubGlobal('fetch', fetchData)
    try {
      modal.querySelector('[data-key="panel:about"]').click()
      expect(modal.querySelector('.about .licenses h3').textContent).toBe('Open-source licenses')
      expect(modal.querySelector('[data-key="panel:licenses"]')).toBeNull()
      await vi.waitFor(() => expect(modal.querySelectorAll('#libraries details')).toHaveLength(2))
      expect(fetchData).toHaveBeenCalledWith('./licenses.json')
      expect(modal.querySelector('.licenses input, .licenses [download], #libraryCount')).toBeNull()
      expect(modal.textContent).toContain('OpenStreetMap')
      const [first, second] = modal.querySelectorAll('#libraries details')
      expect(first.querySelector('summary').textContent).toContain('5.24.2')
      expect(first.querySelector('a').href).toBe('https://maplibre.org/')
      second.querySelector('summary').click()
      expect(second.open).toBe(true)
      expect(second.querySelector('pre').textContent).toBe('<b>Plain text</b>')
      expect(second.querySelector('component,b,a')).toBeNull()
      expect(modal.querySelector('.settingsNav [aria-current=page]').textContent).toBe('About DateHub')
    } finally {
      vi.unstubAllGlobals()
    }
    expect(save).not.toHaveBeenCalled()
  })

  it('shows retry instructions if the library list cannot load', async () => {
    await open([])
    vi.stubGlobal('fetch', async () => ({ ok: false }))
    try {
      click('settings')
      expect(document.querySelector('.settingsNav [data-key="panel:licenses"]')).toBeNull()
      document.querySelector('[data-key="panel:about"]').click()
      await vi.waitFor(() => expect(document.querySelector('#libraries').textContent).toContain('Could not load'))
      expect(document.querySelector('#libraries [role=status]').textContent).toContain('Reopen About DateHub')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('combines general settings without writing personal preferences to the dashboard', async () => {
    await open([])
    click('settings')
    const form = document.querySelector('#settings')
    expect(form.querySelectorAll('.themes button')).toHaveLength(3)
    expect(form.querySelector('input[name=name]').value).toBe('Plans')
    form.elements.week.value = 'monday'
    form.querySelector('[data-key="appearance:dark"]').click()
    form.requestSubmit()
    expect(localStorage['datehub.theme']).toBe('dark')
    expect(localStorage['datehub.week']).toBe('monday')
    expect(save).not.toHaveBeenCalled()
  })

  it('switches sections using the compact selector and respects account permissions', async () => {
    for (const role of ['owner', 'editor', 'viewer']) {
      await open([], role)
      click('settings')
      const modal = document.querySelector('#modal')
      const picker = modal.querySelector('#sectionPicker')
      const options = Array.from(picker.options, option => option.value)
      expect(options).toEqual(role === 'owner' ? ['general', 'access', 'backups', 'about'] : ['general', 'about'])
      expect(picker.value).toBe('general')
      if (role === 'owner') {
        picker.value = 'backups'
        picker.dispatchEvent(new Event('change'))
        expect(modal.querySelector('[data-key=export]')).toBeTruthy()
        expect(modal.querySelector('#sectionPicker').value).toBe('backups')
        modal.querySelector('[data-key="panel:general"]').click()
        expect(modal.querySelector('#sectionPicker').value).toBe('general')
      }
    }
  })

  it('keeps renaming and backups in separate owner sections', async () => {
    await open([])
    click('settings')
    const modal = document.querySelector('#modal')
    expect(modal.querySelector('#settings input').value).toBe('Plans')
    modal.querySelector('[data-key="panel:backups"]').click()
    expect(modal.querySelector('[data-key=export]')).toBeTruthy()
    expect(modal.querySelector('[data-key=import]')).toBeTruthy()
  })

  it('lists the latest date first, ideas last, without numbers or sort controls', async () => {
    await open([row(4, 'Idea', ''), row(3, 'Old', '2025-01-01'), row(2, 'Later', '2027-05-01'), row(1, 'Soon', '2027-01-01')])
    expect(titles()).toEqual(['Later', 'Soon', 'Old', 'Idea'])
    expect(app.querySelector('#rows').textContent).not.toMatch(/#\d/)
    expect(app.querySelector('select')).toBeNull()
    click('open:2')
    expect(app.querySelector('h2').textContent).toBe('Later')
  })

  it('only offers completion for scheduled dates and keeps unsent comment text', async () => {
    await open([row(1, 'Idea', ''), row(2, 'Dinner', '2025-01-01')])
    click('open:1')
    expect(app.querySelector('[data-key=done]')).toBeNull()
    click('dates')
    click('open:2')
    const field = app.querySelector('#comment textarea')
    field.value = 'Save this for later'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    click('done')
    expect(app.querySelector('aside .badge').textContent).toBe('Completed')
    expect(app.querySelector('[data-key=done]')).toBeNull()
    expect(app.querySelector('#comment textarea').value).toBe('Save this for later')
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(save.mock.calls[0][1].items[1].comments).toEqual([])
  })

  it('appends 30 sorted dates at a time and restores the expanded list and scroll position', async () => {
    const items = Array.from({ length: 63 }, (_, i) => row(i + 1, 'Idea ' + (i + 1), ''))
    await open(items)
    const sorted = items.map(t => t.title).reverse()
    const first = app.querySelector('.listTitle')
    expect(titles()).toEqual(sorted.slice(0, 30))
    expect(app.querySelector('.listMore small').textContent).toBe('Showing 30 of 63')
    expect(app.querySelector('[data-key=showMore]').textContent).toBe('Show more')
    window.scrollTo.mockClear()
    click('showMore')
    expect(window.scrollTo).not.toHaveBeenCalled()
    expect(app.querySelector('.listTitle')).toBe(first)
    expect(titles()).toEqual(sorted.slice(0, 60))
    expect(document.activeElement.textContent).toBe('Idea 33')
    expect(app.querySelector('.listMore small').textContent).toBe('Showing 60 of 63')
    vi.stubGlobal('scrollY', 1850)
    click('open:33')
    expect(app.querySelector('h2').textContent).toBe('Idea 33')
    click('dates')
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 1850)
    expect(titles()).toEqual(sorted.slice(0, 60))
    click('showMore')
    expect(titles()).toEqual(sorted)
    expect(document.activeElement.textContent).toBe('Idea 3')
    expect(app.querySelector('.listMore')).toBeNull()
  })

  it('searches all dates and resets the batch on search and filter changes', async () => {
    const items = Array.from({ length: 65 }, (_, i) => row(i + 1, i ? 'Idea ' + i : 'Picnic', ''))
    await open([...items, row(66, 'Dinner', '2027-05-01')])
    click('showMore')
    click('filter:1')
    expect(titles()).toHaveLength(30)
    expect(app.querySelector('.listMore small').textContent).toBe('Showing 30 of 65')
    click('showMore')
    const search = value => {
      const field = app.querySelector('.search')
      field.value = value
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
    search('Idea')
    expect(titles()).toHaveLength(30)
    expect(app.querySelector('.listMore small').textContent).toBe('Showing 30 of 64')
    search('Picnic')
    expect(titles()).toEqual(['Picnic'])
    expect(app.querySelector('.listMore')).toBeNull()
    search('')
    expect(titles()).toHaveLength(30)
  })

  it('shows the button only when more dates are available after a live update', async () => {
    const items = Array.from({ length: 31 }, (_, i) => row(i + 1, 'Idea ' + (i + 1), ''))
    await open(items.slice(0, 30))
    expect(titles()).toHaveLength(30)
    expect(app.querySelector('.listMore')).toBeNull()
    receive({ board: board(items), rev: 2, role: 'owner' })
    click('showMore')
    expect(titles()).toHaveLength(31)
    expect(app.querySelector('.listMore')).toBeNull()
    receive({ board: board(items.slice(0, 12)), rev: 3, role: 'owner' })
    expect(titles()).toHaveLength(12)
    expect(app.querySelector('.listMore')).toBeNull()
  })

  it('shows a comment with its time before the save finishes', async () => {
    await open([row(1, 'Picnic', '2027-01-01', { comments: [{ author: 'Sam', msg: 'Old one', date: '2026-01-02', reactions: {} }] })])
    let finish
    save = vi.fn(() => new Promise(resolve => { finish = resolve }))
    click('open:1')
    expect(app.querySelector('.thread').textContent).toContain('commented on Jan 2, 2026')
    comment('First')
    comment('Second')
    expect(app.querySelector('.thread').textContent).toMatch(/commented on \w+ \d+, \d{4}, \d+:\d\d\s[AP]M[^]*First[^]*Second/)
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    finish({ rev: 2 })
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    const [before, after, rev] = save.mock.calls[1]
    expect(rev).toBe(2)
    expect(before.items[0].comments).toHaveLength(2)
    expect(after.items[0].comments[2].at).toMatch(/^\d{4}-\d\d-\d\dT.*Z$/)
    finish({ rev: 3 })
  })

  it('undoes failed comments and keeps their text', async () => {
    await open([row(1, 'Picnic', '2027-01-01')])
    save = vi.fn(async () => { throw Error('Offline') })
    click('open:1')
    comment('Bring cake')
    comment('And tea')
    await vi.waitFor(() => expect(app.querySelector('[name=msg]').value).toContain('tea'))
    expect(app.querySelector('[name=msg]').value).toContain('Bring cake')
    expect(app.querySelectorAll('.entry .prose')).toHaveLength(2) // the date and the empty preview
    expect(save).toHaveBeenCalledOnce()
    expect(toast()).toBe('Offline')
  })

  it('reopens the form when a new date is not saved', async () => {
    await open([])
    save = vi.fn(async () => { throw Error('Offline') })
    click('new')
    app.querySelector('[name=title]').value = 'Museum'
    app.querySelector('[name=desc]').value = 'Book tickets'
    app.querySelector('#editor').requestSubmit()
    expect(app.querySelector('h2').textContent).toBe('Museum')
    await vi.waitFor(() => expect(app.querySelector('#editor')).toBeTruthy())
    expect(app.querySelector('[name=title]').value).toBe('Museum')
    expect(app.querySelector('[name=desc]').value).toBe('Book tickets')
    save = vi.fn(async () => ({ rev: 2 }))
    app.querySelector('#editor').requestSubmit()
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(save.mock.calls[0][1].items).toHaveLength(1)
    click('dates')
    expect(titles()).toEqual(['Museum'])
  })

  it('saves a form over unrelated changes but not over changes to the same date', async () => {
    const one = row(1, 'Picnic', '2027-01-01'), two = row(2, 'Movie', '2027-02-01')
    await open([one, two])
    click('open:1')
    click('edit')
    receive({ board: board([one, { ...two, title: 'Concert' }]), rev: 2, role: 'owner' })
    app.querySelector('[name=title]').value = 'Lunch'
    app.querySelector('#editor').requestSubmit()
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(save.mock.calls[0][1].items.map(t => t.title)).toEqual(['Lunch', 'Concert'])
    expect(save.mock.calls[0][2]).toBe(2)
    await vi.waitFor(() => { click('edit'); expect(app.querySelector('#editor')).toBeTruthy() })
    receive({ board: board([{ ...one, title: 'Dinner' }, two]), rev: 4, role: 'owner' })
    app.querySelector('#editor').requestSubmit()
    expect(toast()).toContain('Another editor changed this date')
    expect(save).toHaveBeenCalledOnce()
  })

  function revision(text) {
    const field = app.querySelector('#revise textarea')
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    app.querySelector('#revise').requestSubmit()
  }

  it('keeps date edits chronological and comment revisions in the discussion', async () => {
    await open([row(1, 'Picnic', '2027-01-01', { desc: 'Original', place: 'Park' })])
    click('open:1')
    click('revise:origin')
    click('preview')
    expect(app.querySelector('#revise .prose').textContent).toContain('Original')
    expect(app.querySelector('#comment textarea').hidden).toBe(false)
    click('write')
    revision('First version')
    comment('Tea')
    click('revise:origin')
    revision('Second version')
    click('revise:0')
    revision('Coffee')
    click('versions:0')
    expect(app.querySelector('.versions').textContent).toMatch(/Coffee.*Tea/s)
    click('thread:history')
    expect(app.querySelectorAll('.event')).toHaveLength(2)
    expect(app.querySelector('#comment')).toBeNull()
    expect(app.querySelector('.thread').textContent).not.toContain('Coffee')
    click('versions:origin')
    expect(app.querySelector('.versions').textContent).toMatch(/Second version.*First version.*Original/s)
    click('thread:comments')
    expect(app.querySelector('.event')).toBeNull()
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(4))
    const saved = save.mock.calls[3][1].items[0]
    expect(saved).toMatchObject({ place: 'Park', title: 'Picnic', desc: 'Second version' })
    expect(saved.history.map(h => h.after)).toEqual([0, 1])
    expect(saved.comments[0].versions[0]).toMatchObject({ text: 'Tea', by: 'Owner' })
    click('edit')
    expect(app.querySelector('#editor [name=desc]')).toBeNull()
  })

  it('keeps drafts after a failed save and protects a remotely updated post', async () => {
    const item = row(1, 'Picnic', '', { desc: 'Original' })
    await open([item])
    click('open:1')
    save = vi.fn(async () => { throw Error('Offline') })
    click('revise:origin')
    revision('Keep this')
    await vi.waitFor(() => expect(app.querySelector('#revise textarea')?.value).toBe('Keep this'))
    receive({ board: board([{ ...item, desc: 'Updated' }]), rev: 2, role: 'owner' })
    expect(app.querySelector('.stale textarea').value).toBe('Keep this')
    expect(app.querySelector('#revise')).toBeNull()
    click('discard')
    expect(app.querySelector('.origin').textContent).toContain('Updated')
  })

  it('lets authors and the owner delete comments', async () => {
    const said = (author, msg) => ({ author, msg, date: '2026-01-02', reactions: {} })
    const items = [row(1, 'Picnic', '2027-01-01', {
      comments: [said('Sam', 'One'), said('Alex', 'Two')],
      history: [{ by: 'Sam', message: 'edited', day: '2026-01-02', after: 0 }, { by: 'Sam', message: 'moved', day: '2026-01-02', after: 2 }],
    })]
    await open(items, 'editor', 'Alex')
    click('open:1')
    expect(app.querySelector('[data-key="revise:0"]')).toBeNull()
    expect(app.querySelector('[data-key="revise:1"]')).toBeTruthy()
    expect(app.querySelector('[data-key="uncomment:0"]')).toBeNull()
    expect(app.querySelector('[data-key="uncomment:1"]')).toBeTruthy()
    await open(items, 'viewer', 'Alex')
    click('open:1')
    expect(app.querySelector('[data-key^=uncomment]')).toBeNull()
    expect(app.querySelector('[data-key^=revise]')).toBeNull()
    click('thread:history')
    expect([...app.querySelectorAll('.event b')].map(b => b.parentNode.textContent.split(' ·')[0])).toEqual(['Sam edited', 'Sam moved'])
    await open(items)
    click('open:1')
    click('uncomment:0')
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
    const saved = save.mock.calls[0][1].items[0]
    expect(saved.comments.map(c => c.msg)).toEqual(['Two'])
    expect(saved.history.map(h => h.after)).toEqual([0, 1])
  })
})

describe('sign-in', () => {
  async function start(emulated) {
    const login = vi.fn(async () => {})
    let accountChanged
    vi.doMock('../../src/cloud.js', () => ({
      observe: cb => { accountChanged = cb }, subscribe: async () => {}, emulated, login, stop: vi.fn(), explain: e => e.message,
    }))
    const app = await loadApp('http://localhost:5000/')
    accountChanged(null)
    return { app, login, accountChanged }
  }

  it('waits for the Google button on a hosted site', async () => {
    const { app, login } = await start(false)
    expect(app.querySelector('[data-key=login]')).toBeTruthy()
    expect(login).not.toHaveBeenCalled()
  })

  it('skips the sign-in screen locally until the account signs out', async () => {
    const { app, login, accountChanged } = await start(true)
    expect(login).toHaveBeenCalledOnce()
    expect(app.querySelector('[data-key=login]')).toBeNull()
    accountChanged({ uid: 'one', email: 'test@example.com' })
    accountChanged(null)
    expect(app.querySelector('[data-key=login]')).toBeTruthy()
    expect(login).toHaveBeenCalledOnce()
  })
})

describe('personal dashboard', () => {
  it('waits for access and keeps the date link through an account switch', async () => {
    let accountChanged, receive, fail
    vi.doMock('../../src/cloud.js', () => ({
      observe: cb => { accountChanged = cb },
      subscribe: async (_, next, error) => { receive = next; fail = error },
      emulated: false, stop: vi.fn(), explain: () => 'Access denied.',
    }))
    const app = await loadApp('http://localhost:5000/planner/#/dates/42')
    accountChanged(null)
    expect(app.textContent).toContain('Sign in with Google')
    accountChanged({ uid: 'denied', email: 'other@example.com' })
    fail({ code: 'permission-denied' })
    expect(app.textContent).toContain('Switch Google account')
    expect(app.querySelector('.thread')).toBeNull()
    expect(location.hash).toBe('#/dates/42')
    accountChanged({ uid: 'allowed', email: 'viewer@example.com' })
    const date = { id: 42, title: 'Dinner', date: '', s: 0, place: '', coords: '', labels: '', desc: '', comments: [] }
    receive({ board: { name: 'Plans', next: 43, items: [date] }, rev: 1, role: 'viewer' })
    expect(app.querySelector('.issue h2').textContent).toBe('Dinner')
    expect(app.querySelector('[data-key=edit]')).toBeNull()
  })

  it('opens only through Google and follows the current role', async () => {
    let accountChanged, receive, fail, updateSharing
    const login = vi.fn()
    const invite = vi.fn()
    const changeAccess = vi.fn()
    const unwatch = vi.fn()
    vi.doMock('../../src/cloud.js', () => ({
      invite, changeAccess,
      watchSharing: cb => { updateSharing = cb; return unwatch },
      observe: cb => { accountChanged = cb },
      subscribe: async (_, next, error) => { receive = next; fail = error },
      emulated: false, login, stop: vi.fn(), explain: () => 'Access denied.',
    }))
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('scrollTo', vi.fn())
    const app = await loadApp('http://localhost:5000/')
    accountChanged(null)
    expect(app.textContent).toContain('Sign in with Google')
    expect(app.querySelector('form')).toBeNull()
    app.querySelector('[data-key=login]').click()
    expect(login).toHaveBeenCalledOnce()
    accountChanged({ uid: 'one', email: 'owner@example.com', displayName: 'Owner' })
    const data = { board: { name: 'Our weekends', next: 1, items: [], catalog: [] }, rev: 1 }
    receive({ ...data, role: 'owner' })
    expect(app.textContent).toContain('Our weekends')
    expect(app.querySelector('[data-key=settings]')).toBeTruthy()
    app.querySelector('[data-key=settings]').click()
    document.querySelector('[data-key="panel:access"]').click()
    const modal = document.querySelector('#modal')
    expect(modal.querySelector('input[readonly]').value).toBe('http://localhost:5000/')
    updateSharing([])
    const form = modal.querySelector('form')
    form.elements.email.value = 'Friend@example.com'
    form.requestSubmit()
    await vi.waitFor(() => expect(modal.textContent).toContain('Invitation saved'))
    expect(invite).toHaveBeenCalledWith('friend@example.com', 'viewer')
    const pending = { email: 'friend@example.com', role: 'viewer', kind: 'invitations', id: 'friend@example.com' }
    updateSharing([pending])
    expect(modal.textContent).toContain('Invitation pending')
    const select = modal.querySelector('#sharedPeople select')
    select.value = 'editor'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => expect(modal.textContent).toContain('Role updated'))
    expect(changeAccess).toHaveBeenCalledWith(pending, 'editor')
    const member = { ...pending, id: 'two', kind: 'members', role: 'editor' }
    updateSharing([member])
    vi.stubGlobal('confirm', () => true)
    modal.querySelector('[data-key=removeAccess]').click()
    await vi.waitFor(() => expect(modal.textContent).toContain('Access removed'))
    expect(changeAccess).toHaveBeenCalledWith(member, null)
    modal.close()
    modal.dispatchEvent(new Event('close'))
    expect(unwatch).toHaveBeenCalledOnce()
    receive({ ...data, role: 'editor' })
    app.querySelector('[data-key=settings]').click()
    expect(modal.querySelector('[data-key="panel:access"]')).toBeNull()
    modal.close()
    expect(app.querySelector('[data-key=settings]')).toBeTruthy()
    expect(app.querySelector('[data-key=new]')).toBeTruthy()
    const date = {
      id: 1, title: 'Picnic', s: 1, date: '2026-01-01', place: '', coords: '', labels: '', desc: '', author: 'Owner',
      reactions: { '👍': ['Owner'] }, comments: [],
    }
    const editing = ['[data-key=edit]', '[data-key=done]', '[data-key="pick:origin"]', '#comment', '.reactions .active']
    receive({ board: { ...data.board, next: 2, items: [date] }, rev: 2, role: 'editor' })
    const openDate = () => {
      app.querySelector('[data-key=dates]').click()
      app.querySelector('[data-key="open:1"]').click()
    }
    openDate()
    for (const s of editing) expect(app.querySelector(s), s).toBeTruthy()
    expect(app.querySelector('[data-key="react:origin:1"]').disabled).toBe(false)
    receive({ board: { ...data.board, next: 2, items: [date] }, rev: 2, role: 'viewer' })
    expect(app.querySelector('[data-key=new]')).toBeNull()
    openDate()
    for (const s of editing) expect(app.querySelector(s), s).toBeNull()
    const reaction = app.querySelector('[data-key="react:origin:1"]')
    expect(reaction.disabled).toBe(true)
    expect(reaction.getAttribute('aria-pressed')).toBe('true')
    app.querySelector('[data-key=settings]').click()
    expect(modal.querySelector('[data-key=logout]')).toBeTruthy()
    fail({ code: 'permission-denied' })
    expect(app.textContent).not.toContain('Our weekends')
    expect(app.textContent).toContain('Switch Google account')
    accountChanged(null)
    expect(app.textContent).toContain('Sign in with Google')
  })
})
