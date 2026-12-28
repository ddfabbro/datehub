import codes from 'emojibase-data/en/shortcodes/iamcal.json'
import { describe, expect, it } from 'vitest'
import { valid } from '../../src/backup.js'
import { isEmoji, recordEdit } from '../../src/dates.js'
import { finishCode, readEmoji } from '../../src/emoji.js'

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
