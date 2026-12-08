import { describe, expect, it } from 'vitest'
import { withinBudget } from './budget.js'
import type { Note } from './note.js'

const doc = ['# One', 'alpha '.repeat(100), '', '# Two', 'beta '.repeat(100), ''].join('\n')
const two = doc.indexOf('# Two')

let n = 0
const note = (over: Partial<Note>): Note => ({
  id: `n${n++}`,
  kind: 'clarity',
  severity: 'low',
  quote: 'x',
  body: 'x',
  anchor: { from: 6, to: 7 },
  status: 'open',
  ...over,
})

describe('withinBudget', () => {
  it('holds a section at its budget, keeping the sharpest notes and their order', () => {
    const existing = [note({ anchor: { from: 6, to: 7 } })]
    const added = [
      note({ id: 'low1', severity: 'low' }),
      note({ id: 'high', severity: 'high', anchor: { from: 100, to: 101 } }),
      note({ id: 'low2', severity: 'low', anchor: { from: 50, to: 51 } }),
      note({ id: 'medium', severity: 'medium', anchor: { from: 200, to: 201 } }),
    ]
    // Line holds 3 clarity notes a section; one is already open, so two of the four fit: high, then medium.
    expect(withinBudget(doc, existing, added, 'line').map((x) => x.id)).toEqual(['high', 'medium'])
  })

  it('counts sections and the whole piece apart, and ignores notes that are not open', () => {
    const existing = [
      note({ status: 'dismissed' }),
      note({ status: 'resolved' }),
      note({ anchor: null }),
      note({ anchor: null }),
      note({ anchor: null }),
    ]
    const added = [
      note({ id: 'one-a' }),
      note({ id: 'one-b', anchor: { from: 20, to: 21 } }),
      note({ id: 'one-c', anchor: { from: 30, to: 31 } }),
      note({ id: 'one-d', anchor: { from: 40, to: 41 } }),
      note({ id: 'two-a', anchor: { from: two + 10, to: two + 11 } }),
      note({ id: 'whole', anchor: null }),
    ]
    expect(withinBudget(doc, existing, added, 'line').map((x) => x.id)).toEqual(['one-a', 'one-b', 'one-c', 'two-a'])
  })

  it('gives clarity and copy their own room at Line, so copy cannot crowd out clarity', () => {
    const at = (i: number) => ({ from: 10 + i, to: 11 + i })
    const copy = [0, 1, 2, 3].map((i) => note({ id: `copy${i}`, kind: 'copy', severity: 'high', anchor: at(i) }))
    const clarity = [4, 5, 6].map((i) => note({ id: `clarity${i}`, kind: 'clarity', severity: 'low', anchor: at(i) }))
    expect(withinBudget(doc, [], [...copy, ...clarity], 'line').map((x) => x.id)).toEqual(['copy0', 'copy1', 'copy2', 'clarity4', 'clarity5', 'clarity6'])
  })

  it('caps the open notes across the whole piece, sharpest first wherever they sit', () => {
    const long = [1, 2, 3, 4].map((i) => `# Part ${i}\n${'word '.repeat(100)}\n`).join('\n')
    const starts = [1, 2, 3, 4].map((i) => long.indexOf(`# Part ${i}`))
    // Three notes a section fit each section's budget: twelve in all. Part 4's are high, part 1's medium, the rest low.
    const severity = ['medium', 'low', 'low', 'high'] as const
    const added = starts.flatMap((s, p) => [10, 20, 30].map((d) => note({ id: `p${p + 1}-${d}`, severity: severity[p], anchor: { from: s + d, to: s + d + 1 } })))
    const kept = withinBudget(long, [note({ anchor: null })], added, 'line').map((x) => x.id)
    // One open note about the whole piece leaves seven: part 4's three, part 1's three, then the earliest low.
    expect(kept).toEqual(['p1-10', 'p1-20', 'p1-30', 'p2-10', 'p4-10', 'p4-20', 'p4-30'])
  })

  it('passes notes of another depth through untouched', () => {
    const added = [note({ kind: 'flow' }), note({ kind: 'flow' }), note({ kind: 'flow' }), note({ kind: 'flow' })]
    expect(withinBudget(doc, [], added, 'line')).toEqual(added)
  })
})
