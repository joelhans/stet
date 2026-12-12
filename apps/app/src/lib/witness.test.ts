import { describe, expect, it } from 'vitest'
import { dressQuartet, looks, newQuartet, readQuartet, shuffleQuartet } from './quartet.js'

describe('Witness quartet', () => {
  it('starts with four distinct Inky readers and keeps looks and locks across sessions', () => {
    const initial = newQuartet()
    expect(initial).toHaveLength(4)
    expect(new Set(initial.map(r => r.name)).size).toBe(4)
    expect(initial.every(r => r.look === 'Inky' && !r.locked)).toBe(true)
    const mixed = initial.map((r, i) => ({ ...r, locked: i === 1 }))
    for (const look of looks) {
      const dressed = dressQuartet(mixed, look)
      expect(dressed[0]?.look).toBe(look)
      expect(dressed[1]).toEqual({ ...initial[1], locked: true })
      expect(readQuartet(JSON.parse(JSON.stringify(dressed)))).toEqual(dressed)
    }
  })

  it('changes every unlocked seat without duplicates, even with just one free seat', () => {
    const value = dressQuartet(newQuartet(), 'Noir')
    for (let mask = 0; mask < 16; mask++) {
      const before = value.map((r, i) => ({ ...r, locked: Boolean(mask & (1 << i)) }))
      const after = shuffleQuartet(before)
      expect(new Set(after.map(r => r.name)).size).toBe(4)
      before.forEach((r, i) => {
        expect(after[i]?.look).toBe('Noir')
        if (r.locked) expect(after[i]).toEqual(r)
        else expect(after[i]?.name).not.toBe(r.name)
      })
    }
  })

  it('regenerates on missing, incomplete, duplicate or unknown saved readers', () => {
    const value = dressQuartet(newQuartet(), 'Siren')
    const [first, ...rest] = value
    for (const bad of [undefined, null, {}, rest, [...value, first], [rest[0], ...rest],
      [null, ...rest], [{ ...first, look: 'unknown' }, ...rest],
      [{ ...first, name: 'constructor' }, ...rest], [{ ...first, locked: 'yes' }, ...rest]]) {
      const fresh = readQuartet(bad)
      expect(fresh).toHaveLength(4)
      expect(fresh.every(r => r.look === 'Inky' && !r.locked)).toBe(true)
    }
  })
})
