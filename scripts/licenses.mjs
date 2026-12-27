import { eachMapping, originalPositionFor, TraceMap } from '@jridgewell/trace-mapping'
import { hash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'

const clean = text => text.replaceAll('\r\n', '\n').trim()
const read = path => clean(readFileSync(path, 'utf8'))
const json = path => JSON.parse(read(path))
const styleSpec = '@maplibre/maplibre-gl-style-spec'

// esbuild reports unused imports too. Keep only contributing package roots.
export function packageRoots({ outputs }) {
  let roots = new Set()
  for (const { inputs } of Object.values(outputs)) {
    for (const [path, { bytesInOutput }] of Object.entries(inputs)) {
      const root = path.replaceAll('\\', '/').match(/^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]
      if (!root || !bytesInOutput || roots.has(root)) continue
      roots.add(root)
      if (root.endsWith('/maplibre-gl')) roots = roots.union(mapLibreRoots(root))
    }
  }
  return roots
}

// The published MapLibre bundle contains another bundle (style-spec).
// Trace only positions retained by MapLibre, excluding unused style-spec code.
function mapLibreRoots(root) {
  const bundle = new TraceMap(read(root + '/dist/maplibre-gl.js.map'))
  const roots = new Set()
  function collect(map, parent, used) {
    for (const [i, source] of map.sources.entries()) {
      if (!source.includes('node_modules') || (used && !used.has(source))) continue
      const match = source.match(/^\.\.\/node_modules\/((?:@[^/]+\/)?[^/]+)\/(.+)$/)
      if (!match || source.includes('\\') || source.slice(3).split('/').includes('..')) {
        throw Error('Unsupported MapLibre source path: ' + source)
      }
      const [, name, file] = match
      const dir = [parent + '/', root + '/', ''].map(prefix => prefix + 'node_modules/' + name)
        .find(path => existsSync(path + '/package.json'))
      if (!dir) throw Error('Missing MapLibre dependency: ' + name)
      const path = dir + '/' + file
      const actual = read(path)
      const bundled = clean(map.sourcesContent[i])
      // Some upstream comments encode UTF-8 as Latin-1.
      if (actual !== bundled && Buffer.from(actual).toString('latin1') !== bundled) {
        throw Error('Installed source differs from the MapLibre bundle: ' + source)
      }
      roots.add(dir)
      if (map !== bundle || name !== styleSpec || !file.startsWith('dist/')) continue
      const nested = new TraceMap(read(path + '.map'))
      const retained = new Set()
      eachMapping(bundle, ({ source: origin, originalLine: line, originalColumn: column }) => {
        if (origin === source) retained.add(originalPositionFor(nested, { line, column }).source)
      })
      retained.delete(null)
      if (!retained.size) throw Error('Missing MapLibre style-spec mappings')
      collect(nested, dir, retained)
    }
  }
  collect(bundle, root)
  if (!roots.size) throw Error('Missing MapLibre dependencies in source map')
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
  const url = repo.replace(/^git\+/, '').replace(/^git:/, 'https:').replace(/\.git$/, '')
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
