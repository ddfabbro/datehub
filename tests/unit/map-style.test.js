import { describe, expect, it } from 'vitest'
import { mapStyle } from '../../src/map-style.js'

describe.each(['light', 'dark'])('%s basemap', theme => {
  const style = mapStyle(theme === 'dark')
  const layers = new Map(style.layers.map(layer => [layer.id, layer]))

  it('uses only the existing vector tiles and omits absent filter keys', () => {
    expect(Object.keys(style.sources)).toEqual(['planet'])
    expect(style.sources.planet.url).toBe('https://tiles.openfreemap.org/planet')
    expect(layers.size).toBe(style.layers.length)
    for (const layer of layers.values()) {
      if (layer.type !== 'background') expect(layer.source).toBe('planet')
      if ('filter' in layer) expect(Array.isArray(layer.filter)).toBe(true)
    }
  })

  it('introduces major roads and transit before local details', () => {
    const start = id => layers.get(id).minzoom
    expect(start('motorway')).toBeLessThan(start('avenues'))
    expect(start('avenues')).toBeLessThan(start('streets'))
    expect(start('stations')).toBeLessThan(start('landmarks'))
    expect(start('landmarks')).toBeLessThan(start('dining'))
    expect(layers.get('districts').layout['text-transform']).toBe('uppercase')
    for (const layer of layers.values()) {
      if (layer['source-layer'] === 'poi') {
        expect(layer.layout['text-allow-overlap']).not.toBe(true)
        expect(layer.layout['text-padding']).toContainEqual(['zoom'])
      }
    }
  })
})
