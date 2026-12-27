import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { expect, it } from 'vitest'
import { inventory, mapLibreSections, packageRoots } from '../../scripts/licenses.mjs'

it('accepts reordered MapLibre notices and detects missing or changed terms', () => {
  const text = readFileSync('node_modules/maplibre-gl/LICENSE.txt', 'utf8').replaceAll('\r\n', '\n')
  const sections = text.split(/^-{20,}$/m)
  const reordered = [...sections].reverse().join('\n' + '-'.repeat(30) + '\n')
  expect(mapLibreSections(reordered)).toEqual(mapLibreSections(text))
  expect(() => mapLibreSections(sections[0])).toThrow('license terms')
  expect(() => mapLibreSections(text + '\nExtra condition')).toThrow('license terms')
})

it('collects contributing package roots, preserving nested versions', () => {
  const inputs = {
    'src/app.js': { bytesInOutput: 20 },
    'node_modules/skipped/index.js': { bytesInOutput: 0 },
    'node_modules/@org/lib/index.js': { bytesInOutput: 15 },
    'node_modules/@org/lib/sub/file.js': { bytesInOutput: 3 },
    'node_modules/parent/node_modules/@org/lib/index.js': { bytesInOutput: 1 },
  }
  expect([...packageRoots({ outputs: { bundle: { inputs } } })]).toEqual([
    'node_modules/@org/lib', 'node_modules/parent/node_modules/@org/lib',
  ])
})

it('indexes the browser build, MapLibre components and shared license texts', async () => {
  const { metafile } = await build({
    entryPoints: ['src/app.js'], outfile: 'public/app.bundle.js', bundle: true, minify: true, write: false, metafile: true,
  })
  const { libraries, notices } = inventory(metafile)
  const names = libraries.map(entry => entry.name)
  expect(names).toEqual(expect.arrayContaining([
    'firebase', '@firebase/firestore', 'idb', 're2js', 'Google Closure Library',
    'maplibre-gl', 'lucide', 'quickselect', 'earcut', 'murmurhash-js', '@maplibre/mlt', 'Feather', 'markdown-it', 'linkify-it', 'glfx.js',
  ]))
  for (const name of ['vitest', 'esbuild', '@modelcontextprotocol/server']) expect(names).not.toContain(name)
  for (const entry of libraries) {
    expect(entry.url).toMatch(/^https:\/\//)
    expect(notices[entry.notice].length).toBeGreaterThan(400)
  }
  // Packages precompiled into MapLibre, including indirect ones.
  expect(names).toEqual(expect.arrayContaining(['kdbush', 'resolve-protobuf-schema', 'tslib']))
  expect(names).not.toContain('@types/geojson')
  const find = name => libraries.find(entry => entry.name === name)
  expect(find('@maplibre/maplibre-gl-style-spec').license).toBe('BSD-3-Clause')
  expect(find('@maplibre/mlt').license).toContain('MIT')
  expect(notices[find('murmurhash-js').notice]).toContain('Gary Court')
  const feather = notices[find('Feather').notice]
  const mlt = notices[find('@maplibre/mlt').notice]
  expect(feather).toContain('Copyright (c) 2013-2023 Cole Bemis')
  expect(mlt).toContain('Copyright (c) 2024 MapLibre contributors')
  expect(mlt.replace(/\s+/g, ' ')).toContain('Permission is hereby granted')
  expect(feather.replace(/\s+/g, ' ')).toMatch(/Permission is hereby granted[\s\S]+DEALINGS IN THE\s+SOFTWARE\.$/)
  const firebase = libraries.filter(entry => entry.name.startsWith('@firebase/'))
  expect(new Set(firebase.map(entry => entry.notice)).size).toBe(1)
  expect(notices[firebase[0].notice]).toMatch(/Google LLC[\s\S]+Apache License[\s\S]+END OF TERMS AND CONDITIONS/)
}, 20000)
