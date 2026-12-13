import { describe, expect, it } from 'vitest'
import { anchorDrafts, findQuote } from './anchor.js'
import type { Draft, Note } from './note.js'
import { noteId } from './note.js'

describe('findQuote', () => {
  const doc = 'The cat sat.\nThe cat\n  sat again. The cat sat.'

  it('finds an exact match', () => {
    expect(findQuote(doc, 'sat again')).toEqual({ from: 23, to: 32 })
  })

  it('picks the occurrence nearest the hint when a quote repeats', () => {
    expect(findQuote(doc, 'The cat sat.', 0)).toEqual({ from: 0, to: 12 })
    expect(findQuote(doc, 'The cat sat.', 40)).toEqual({ from: 34, to: 46 })
  })

  it('matches across reflowed whitespace when no exact match exists', () => {
    expect(findQuote(doc, 'The cat sat again.')).toEqual({ from: 13, to: 33 })
  })

  it('returns null for empty or absent quotes', () => {
    expect(findQuote(doc, '')).toBeNull()
    expect(findQuote(doc, 'The dog')).toBeNull()
  })
})

describe('anchorDrafts', () => {
  const doc = 'Alpha beta gamma.'
  const quoted: Draft = { kind: 'clarity', severity: 'low', quote: 'beta', body: 'Why beta?' }
  const whole: Draft = { kind: 'purpose', severity: 'high', quote: '', body: 'Who is this for?' }
  const absent: Draft = { kind: 'clarity', severity: 'low', quote: 'delta', body: 'Not in doc' }

  it('anchors quoted drafts, keeps whole-document drafts, drops absent ones', () => {
    const notes = anchorDrafts(doc, [quoted, whole, absent])
    expect(notes.map((n) => [n.body, n.anchor])).toEqual([
      ['Why beta?', { from: 6, to: 10 }],
      ['Who is this for?', null],
    ])
  })

  it('keeps the first reader across rereads, but never attributes mechanical checks', () => {
    const previous = anchorDrafts(doc, [{ ...quoted, reader: 'Kit' }])
    expect(anchorDrafts(doc, [{ ...quoted, reader: 'Pip' }], previous)).toEqual(previous)
    expect(anchorDrafts(doc, [{ ...quoted, mechanical: true }], previous)[0]!.reader).toBeUndefined()
  })

  it('carries a dismissal forward when the same note is raised again', () => {
    const previous: Note[] = [
      { ...quoted, id: noteId(quoted), anchor: { from: 6, to: 10 }, status: 'dismissed' },
    ]
    const notes = anchorDrafts(doc, [quoted, whole], previous)
    expect(notes.find((n) => n.body === 'Why beta?')?.status).toBe('dismissed')
    expect(notes.find((n) => n.body === 'Who is this for?')?.status).toBe('open')
  })

  it('keeps the id of an earlier note when the same observation is raised again on edited text', () => {
    // The writer changed "beta" to "beta-ish"; the note followed the edit and the reader raised it again with the new quote.
    const edited = 'Alpha beta-ish gamma.'
    const previous: Note[] = [{ ...quoted, id: noteId(quoted), anchor: { from: 6, to: 14 }, status: 'dismissed' }]
    const again: Draft = { ...quoted, quote: 'beta-ish' }
    const elsewhere: Draft = { ...quoted, quote: 'gamma' }
    const notes = anchorDrafts(edited, [again, elsewhere], previous)
    expect(notes[0]).toMatchObject({ id: noteId(quoted), quote: 'beta-ish', anchor: { from: 6, to: 14 }, status: 'dismissed' })
    // Same words about a span the earlier note never covered is a different note.
    expect(notes[1]).toMatchObject({ id: noteId(elsewhere), status: 'open' })
  })
})
