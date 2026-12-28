import codes from 'emojibase-data/en/shortcodes/iamcal.json'
import { describe, expect, it } from 'vitest'
import { valid } from '../../src/backup.js'
import { isEmoji, mapLink, reactionIndex, recordEdit, setReaction } from '../../src/dates.js'
import { finishCode, readEmoji } from '../../src/emoji.js'

describe('reaction ownership', () => {
  it('keeps namesakes and legacy reactions separate', () => {
    const post = { reactions: { '👍': ['Sam'] } }
    expect(setReaction(post, '👍', 'a', 'Sam', false)).toBe(false)
    setReaction(post, '👍', 'a', 'Sam', true)
    setReaction(post, '👍', 'b', 'Sam', true)
    setReaction(post, '👍', 'a', 'Sam', false)
    expect(post.reactions['👍']).toEqual(['Sam', 'Sam'])
    expect(reactionIndex(post, '👍', 'b')).toBe(1)
    post.reactions['👍'].shift()
    expect(setReaction(post, '👍', 'b', 'Sam', false)).toBe(false)
    expect(post.reactions['👍']).toEqual(['Sam'])
  })
})

describe('emoji codes', () => {
  it('reads codes, aliases, new emoji and pasted emoji', () => {
    const codes = {
      ':ramen:': '🍜', ' :HAHA: ': '😆', 'tada': '🎉', ':+1:': '👍', ':hotsprings:': '♨️', ':heart:': '❤️',
      ':distorted_face:': '🫪', ':jp:': '🇯🇵', '👍🏽': '👍🏽',
    }
    for (const [text, char] of Object.entries(codes)) expect(readEmoji(text), text).toBe(char)
    for (const x of ['', ':', ':nothing_here:', 'constructor']) expect(readEmoji(x)).toBe('')
  })

  it('waits for the closing colon while typing', () => {
    expect(finishCode(':ramen:')).toBe('🍜')
    for (const x of [':ramen', 'ramen', '::', ':nothing_here:']) expect(finishCode(x)).toBe('')
  })

  it('reads every code except the bare skin tones', () => {
    const chars = Object.values(codes).flat().filter(name => !name.startsWith('skin-tone')).map(readEmoji)
    expect(chars.length).toBeGreaterThan(1900)
    expect(chars.filter(x => !isEmoji(x))).toEqual([])
  })
})

describe('pin emoji', () => {
  it('accepts exactly one emoji', () => {
    for (const x of ['❤️', '❤', '🌸', '♨️', '👍🏽', '👩‍❤️‍👨', '👩🏽‍🚀', '🇯🇵', '🏴󠁧󠁢󠁳󠁣󠁴󠁿', '1️⃣']) expect(isEmoji(x), x).toBe(true)
    for (const x of ['', 'a', '1', '🌸🌸', '🌸 ', '<b>', '🇯🇵🇯🇵']) expect(isEmoji(x), x).toBe(false)
  })

  it('accepts dates with and without an emoji', () => {
    const date = { id: 1, s: 0, title: 'A', place: '', desc: '', labels: '', coords: '', date: '', comments: [] }
    const check = extra => valid({ name: 'P', next: 2, items: [{ ...date, ...extra }] })
    expect(check({})).toBe(true)
    expect(check({ emoji: '🌸' })).toBe(true)
    expect(check({ emoji: 5 })).toBe(false)
    expect(check({ emoji: 'x'.repeat(41) })).toBe(false)
  })

  it('records only real changes', () => {
    const date = { s: 0, title: 'A', place: '', desc: '', coords: '', date: '', emoji: '🌸', comments: [] }
    const same = { ...date, end: '' }
    recordEdit(date, same, 'Sam')
    expect(date.history).toBeUndefined()
    recordEdit(date, { ...same, emoji: '' }, 'Sam')
    expect(date.history[0].message).toBe('reset the map pin')
  })
})

describe('Google Maps links', () => {
  const maps = 'https://www.google.com/maps'

  it('reads the name and the pin, not the center of the view', () => {
    expect(mapLink(maps + '/place/Caf%C3%A9+de+Flore/@48.85,2.33,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x1!8m2!3d48.8541!4d2.3326!16s%2Fm%2F1?entry=ttu'))
      .toEqual({ place: 'Café de Flore', coords: '48.8541, 2.3326', exact: true })
    expect(mapLink('https://www.google.co.jp/maps/place/A%2FB/data=!4m2!3m1!8m2!3d-33.87!4d151.21!3d1!4d2'))
      .toEqual({ place: 'A/B', coords: '-33.87, 151.21', exact: true })
  })

  it('marks the center of the view as approximate', () => {
    expect(mapLink(maps + '/place/Park/@35.1,139.2,17z')).toEqual({ place: 'Park', coords: '35.1, 139.2', exact: false })
    expect(mapLink(maps + '/@35.1,139.2,17z')).toEqual({ place: '', coords: '35.1, 139.2', exact: false })
  })

  it('leaves the name empty for coordinates and dropped pins', () => {
    for (const link of [
      maps + '?q=35.1,139.2',
      'https://maps.google.com/?q=35.1,139.2',
      maps + '/search/?api=1&query=35.1%2C139.2',
      maps + '/search/35.1,+139.2',
      maps + `/place/35%C2%B006'00.0%22N+139%C2%B012'00.0%22E/@35,139,17z/data=!8m2!3d35.1!4d139.2`,
    ]) expect(mapLink(link), link).toEqual({ place: '', coords: '35.1, 139.2', exact: true })
  })

  it('recognizes short links and rejects everything else', () => {
    expect(mapLink('https://maps.app.goo.gl/abc')).toEqual({ short: true })
    expect(mapLink('https://goo.gl/maps/abc')).toEqual({ short: true })
    for (const link of [
      '', 'Park', maps, maps + '?q=Park', maps + '/place/%E0%A4%A/@35,139,17z', maps + '/dir/A/B/@35,139,17z',
      maps + '/@95,139,17z', 'https://www.google.com/search?q=35,139', 'https://google.com.example.com/maps/@35,139,17z',
    ]) expect(mapLink(link), link).toBeUndefined()
  })
})
