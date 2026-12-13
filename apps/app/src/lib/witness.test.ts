import { describe, expect, it } from 'vitest'
import { dressQuartet, looks, newQuartet, readQuartet, shuffleQuartet } from './quartet.js'

describe('Witness quartet', () => {
  it('starts with a recognizable room and keeps looks and locks across sessions', () => {
    const initial = newQuartet()
    expect(initial).toHaveLength(4)
    expect(new Set(initial.map(r => r.name)).size).toBe(4)
    expect(initial.map(r => r.name)).toEqual(['Moss', 'Pip', 'Lou', 'Kit'])
    expect(new Set(initial.map(r => r.look)).size).toBe(4)
    const mixed = initial.map((r, i) => ({ ...r, locked: i === 1 }))
    for (const look of looks) {
      const dressed = dressQuartet(mixed, look)
      expect(dressed[0]?.look).toBe(look)
      expect(dressed[1]).toEqual({ ...initial[1], locked: true })
      expect(readQuartet(JSON.parse(JSON.stringify(dressed)))).toEqual(dressed)
    }
  })

  it('keeps existing members and all customizations when retiring old names', () => {
    const old = ['Dot', 'Lou', 'Moss', 'Scout'].map((name, i) => ({ name, look: looks[i], locked: i === 0 }))
    const next = readQuartet(old)
    expect(next).toEqual([{ ...old[0], name: 'Pip' }, old[1], old[2], { ...old[3], name: 'Kit' }])
    expect(readQuartet(next)).toEqual(next)
  })

  it('changes every unlocked look without changing who owns feedback', () => {
    const value = dressQuartet(newQuartet(), 'Noir')
    for (let mask = 0; mask < 16; mask++) {
      const before = value.map((r, i) => ({ ...r, locked: Boolean(mask & (1 << i)) }))
      const after = shuffleQuartet(before)
      expect(new Set(after.map(r => r.name)).size).toBe(4)
      before.forEach((r, i) => {
        expect(after[i]?.name).toBe(r.name)
        if (r.locked) expect(after[i]).toEqual(r)
        else expect(after[i]?.look).not.toBe('Noir')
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
      expect(fresh).toEqual(newQuartet())
    }
  })
})
