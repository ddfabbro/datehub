import { hash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'

const clean = text => text.replaceAll('\r\n', '\n').trim()
const read = path => clean(readFileSync(path, 'utf8'))
const json = path => JSON.parse(read(path))
const styleSpec = '@maplibre/maplibre-gl-style-spec'
// Declared by style-spec, but absent from the MapLibre bundle. It states no license.
const unshipped = '@mapbox/jsonlint-lines-primitives'

// esbuild reports unused imports too. Keep only contributing package roots.
export function packageRoots({ outputs }) {
  let roots = new Set()
  for (const { inputs } of Object.values(outputs)) {
    for (const [path, { bytesInOutput }] of Object.entries(inputs)) {
      const root = path.replaceAll('\\', '/').match(/^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]
      if (!root || !bytesInOutput || roots.has(root)) continue
      roots.add(root)
      if (root.endsWith('/maplibre-gl')) roots = roots.union(dependencyRoots(root))
    }
  }
  return roots
}

// MapLibre ships precompiled, so esbuild cannot see the packages inside it.
// List everything it declares, using the versions in the lockfile.
function dependencyRoots(root) {
  const { packages } = json('package-lock.json')
  const roots = new Set()
  function collect(parent) {
    for (const name of Object.keys(packages[parent].dependencies || {})) {
      if (name.startsWith('@types/') || name === unshipped) continue
      let dir = parent
      while (dir && !packages[dir + '/node_modules/' + name]) dir = dir.slice(0, Math.max(0, dir.lastIndexOf('/node_modules/')))
      const path = (dir ? dir + '/' : '') + 'node_modules/' + name
      if (!packages[path]) throw Error('Missing dependency: ' + name)
      if (roots.has(path)) continue
      roots.add(path)
      collect(path)
    }
  }
  collect(root)
  return roots
}

function licenseFiles(root) {
  return readdirSync(root, { withFileTypes: true })
    .filter(file => file.isFile() && /^(licen[cs]e(?:-MIT)?|notice|copying)(?:\.(txt|md))?$/i.test(file.name))
    .map(file => file.name).sort()
}

// Match reviewed terms independently of line wrapping and package attribution.
function standardTerms() {
  const expected = {
    'Apache-2.0': '0ffddef9e48f8a09aed5caf2d44f7ba1c1be2d9b8e0a6f693b1635b2d5566645',
    MIT: 'fe2a9817987f862eaced948f0468c7f51d2fedfc48c5c505b246a49a3870e9a5',
  }
  const found = {}
  for (const [root, { license }] of Object.entries(json('package-lock.json').packages)) {
    if (!expected[license] || found[license] || !existsSync(root)) continue
    for (const file of licenseFiles(root)) {
      const text = read(root + '/' + file)
      const terms = license === 'MIT' ? text.match(/Permission is hereby granted.*/s)?.[0] : text
      if (terms && hash('sha256', terms.replace(/\s+/g, ' ')) === expected[license]) found[license] = terms
    }
    if (found.MIT && found['Apache-2.0']) return found
  }
  throw Error('Missing reviewed MIT or Apache-2.0 terms')
}

function credit(parent, name, license, repo, text, version) {
  return { name, version, parent, license, url: 'https://github.com/' + repo, text }
}

// Verify both MapLibre licenses, allowing year, whitespace and section order changes.
export function mapLibreSections(text) {
  const sections = text.split(/^-{20,}$/m).map(part => part.trim())
  const normalized = sections.map(part => part
    .replace(/^Copyright \(c\) [\d-]+, MapLibre contributors/, 'MapLibre contributors')
    .replace(/\s+/g, ' ')).sort().join('\n')
  if (hash('sha256', normalized) !== 'e39a512f08dcc2b2846b2da45b14b55670d5fda70f3a78930af4ac4acb622aaf') {
    throw Error('MapLibre license terms or included notices changed')
  }
  const notice = heading => sections.find(section => section.includes(heading))
  return [
    credit('maplibre-gl', 'Mapbox GL JS', 'BSD-3-Clause', 'mapbox/mapbox-gl-js', notice('Contains code from mapbox-gl-js'), '1.13 and earlier'),
    credit('maplibre-gl', 'glfx.js', 'MIT', 'evanw/glfx.js', notice('Contains code from glfx.js')),
    credit('maplibre-gl', 'd3-color', 'BSD-3-Clause', 'd3/d3-color', notice('Contains a portion of d3-color')),
  ]
}

function packageEntries(root, { MIT, 'Apache-2.0': apache }) {
  const { name, version, repository, homepage, license: declared } = json(root + '/package.json')
  if (!version) throw Error('Missing version for ' + root)
  const repo = repository?.url || repository || homepage || ''
  const url = repo.replace(/^git\+/, '').replace(/^(git|http):/, 'https:').replace(/\.git$/, '')
    .replace(/^git@github.com:|^github:|^(?=[\w.-]+\/[\w.-]+$)/, 'https://github.com/')
  const files = licenseFiles(root)
  const texts = files.map(file => read(root + '/' + file))
  let license = declared
  const credits = []
  if (name === 'firebase' || name.startsWith('@firebase/')) {
    if (license !== 'Apache-2.0') throw Error('Review the updated license for ' + name)
    texts.push('Copyright 2017–2026 Google LLC\nCopyright 2021 M.Vokhmentsev\n\n' + apache)
    if (name === '@firebase/webchannel-wrapper') {
      credits.push(credit(name, 'Google Closure Library', license, 'google/closure-library', 'Copyright The Closure Library Authors.\n\n' + apache))
    }
  } else if (name === 'murmurhash-js') {
    texts.push(read(root + '/README.md').split('## License (MIT)')[1]?.trim())
  } else if (!files.some(file => /^(licen[cs]e|copying)/i.test(file))) {
    throw Error('Missing license file for ' + root)
  }
  if (name === 'lucide') {
    credits.push(credit(name, 'Feather', 'MIT', 'feathericons/feather', 'The MIT License (MIT)\n\nCopyright (c) 2013-2023 Cole Bemis\n\n' + MIT))
  }
  if (name === styleSpec || name === 'maplibre-gl') {
    const sections = mapLibreSections(texts[0])
    if (name === styleSpec) license = 'BSD-3-Clause' // Distributed terms differ from metadata.
    else if (license !== 'BSD-3-Clause') throw Error('MapLibre license metadata changed')
    else credits.push(...sections)
  }
  return [{ name, version, license, url, text: texts.join('\n\n') }, ...credits]
}

export function inventory(metafile) {
  const terms = standardTerms()
  const entries = [...packageRoots(metafile)].flatMap(root => packageEntries(root, terms))
  entries.sort((a, b) => a.name.localeCompare(b.name, 'en', { ignorePunctuation: true }) ||
    (a.version || '').localeCompare(b.version || '', 'en', { numeric: true }))
  const notices = [read('LICENSE')]
  const libraries = entries.map(({ text, ...entry }) => {
    if (!entry.name || !entry.license || !text?.trim() || !/^https:\/\//.test(entry.url)) {
      throw Error('Incomplete library metadata or notice for ' + entry.name)
    }
    if (!notices.includes(text)) notices.push(text)
    return { ...entry, notice: notices.indexOf(text) }
  })
  return { libraries, notices }
}

export function writeLicenses(metafile) {
  writeFileSync('public/licenses.json', JSON.stringify(inventory(metafile)) + '\n')
}
