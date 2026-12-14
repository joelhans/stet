import { describe, expect, it } from 'vitest'
import { anchorSpots, locatePoint, notesIntoPoints, pointsFromLetter, withLetter } from './point.js'
import type { Note } from './note.js'

const note = (over: Partial<Note>): Note => ({
  id: 'n',
  kind: 'flow',
  severity: 'medium',
  quote: 'the scanner looks first',
  body: 'The scanner arrives after the suspensions it explains.',
  anchor: { from: 40, to: 63 },
  status: 'open',
  ...over,
})

describe('notesIntoPoints', () => {
  it('turns Shape readings into points on their pass and leaves Line notes and offline checks alone', () => {
    const passes = [
      { id: 'a', impression: { points: [{ text: 'Tell one incident from detection to ban.', quotes: [] }] } },
      { id: 'b', impression: { points: [] } },
    ]
    const notes = [
      note({ id: 'flow-b', pass: 'b' }),
      note({ id: 'done-a', kind: 'audience', pass: 'a', status: 'dismissed' }),
      note({ id: 'resolved-a', kind: 'purpose', pass: 'a', status: 'resolved' }),
      note({ id: 'whole', kind: 'question', pass: 'a', quote: '', anchor: null }),
      note({ id: 'gone', kind: 'question', pass: 'nowhere', status: 'stale', anchor: null }),
      note({ id: 'line', kind: 'clarity' }),
      note({ id: 'check', kind: 'flow', mechanical: true }),
    ]
    const out = notesIntoPoints(passes, notes)

    expect(out.notes.map((n) => n.id)).toEqual(['line', 'check'])
    const [a, b] = out.passes
    // The letter's move comes first, then the notes in the order they were saved; a note on a pass that no longer exists joins the first.
    expect(a!.points.map((p) => [p.id, p.status, p.from])).toEqual([
      [pointsFromLetter([{ text: 'Tell one incident from detection to ban.', quotes: [] }])[0]!.id, 'open', undefined],
      ['done-a', 'done', 'note'],
      ['resolved-a', 'done', 'note'],
      ['whole', 'open', 'note'],
      ['gone', 'open', 'note'],
    ])
    expect(a!.points.find((p) => p.id === 'whole')!.spots).toEqual([])
    // A note whose text was deleted keeps its quote, unanchored, so pasting it back can find it.
    expect(a!.points.find((p) => p.id === 'gone')!.spots).toEqual([{ quote: 'the scanner looks first', anchor: null }])
    expect(b!.points).toEqual([
      { id: 'flow-b', text: 'The scanner arrives after the suspensions it explains.', status: 'open', spots: [{ quote: 'the scanner looks first', anchor: { from: 40, to: 63 } }], from: 'note' },
    ])
  })

  it('keeps points a pass already has and does not add a note twice', () => {
    const migrated = notesIntoPoints([{ id: 'a', impression: { points: [{ text: 'Cut the pricing aside.', quotes: [] }] } }], [note({ id: 'x', pass: 'a' })])
    const again = notesIntoPoints(migrated.passes, [note({ id: 'x', pass: 'a', status: 'dismissed' }), note({ id: 'y', pass: 'a' })])
    expect(again.passes[0]!.points.map((p) => [p.id, p.status])).toEqual([
      [migrated.passes[0]!.points[0]!.id, 'open'],
      ['x', 'open'],
      ['y', 'open'],
    ])
  })
})

const letter = (...texts: string[]) => texts.map((text) => ({ text, quotes: [] }))

describe('withLetter', () => {
  it('keeps the first reader of an identical point and accepts a reader for an unattributed one', () => {
    const move = { text: 'Show who was affected.', quotes: [] }
    const legacy = pointsFromLetter([move])
    const first = withLetter(legacy, [{ ...move, reader: 'Lou' }])
    expect(first[0]).toMatchObject({ id: legacy[0]!.id, reader: 'Lou' })
    expect(withLetter(first, [{ ...move, reader: 'Pip' }])).toEqual(first)
  })

  it('follows the new letter, keeps the status of a point it repeats, and keeps points from notes', () => {
    const [keep, drop] = pointsFromLetter(letter('Keep this move.', 'Drop this move.'))
    const fromNote = { id: 'n', text: 'From a note.', status: 'open' as const, spots: [], from: 'note' as const }
    const next = withLetter([{ ...keep!, status: 'done' }, drop!, fromNote], letter('A new move.', 'Keep this move.'))
    expect(next.map((p) => [p.text, p.status])).toEqual([
      ['A new move.', 'open'],
      ['Keep this move.', 'done'],
      ['From a note.', 'open'],
    ])
  })
})

describe('locatePoint', () => {
  const [point] = pointsFromLetter([{ text: 'Connect the two.', quotes: ['Without that, the cost of abuse goes to everyone else.', 'The public pays.'] }])

  it('keeps the first passage in hand after its opening changes, without marking the intervening prose', () => {
    const doc = 'But now the cost of _abuse_ goes to everyone else.\n\nUnrelated.\n\nThe public pays.'
    const found = locatePoint(doc, point!)
    expect(found.at).toBe(0)
    expect(found.spots.map((s) => s.quote)).toEqual(['goes to everyone else.', 'The public pays.'])
    expect(locatePoint(doc, { ...point!, at: 1 }).at).toBe(1)
  })

  it('skips ambiguous remnants and makes the actual fallback the passage in hand', () => {
    const found = locatePoint('It goes to everyone else. It goes to everyone else. The public pays.', point!)
    expect(found.spots[0]!.anchor).toBeNull()
    expect(found.at).toBe(1)
  })
})

describe('anchorSpots', () => {
  it('finds each spot nearest where it was, and unplaces one whose words are gone', () => {
    const doc = 'Free accounts. Then more. Free accounts.'
    const [p] = pointsFromLetter([{ text: 'Correct the plan claim.', quotes: ['Free accounts', 'Paid accounts'] }])
    const near = { ...p!, spots: [{ quote: 'Free accounts', anchor: { from: 27, to: 40 } }, p!.spots[1]!] }
    expect(anchorSpots(doc, [near])[0]!.spots).toEqual([
      { quote: 'Free accounts', anchor: { from: 26, to: 39 } },
      { quote: 'Paid accounts', anchor: null },
    ])
  })
})
