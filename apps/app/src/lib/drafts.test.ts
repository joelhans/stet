import { describe, expect, it } from 'vitest'
import { draftsOf, startDraft } from './drafts.js'
import type { Session, ShapePass } from './sessionStore.js'

const pass = (id: string): ShapePass => ({ id, focus: '', createdAt: '2026-11-20T00:00:00Z', points: [] })
const session = (over: Partial<Session> = {}): Session => ({
  notes: [{ id: 'n1' } as Session['notes'][number]],
  discussions: { n1: [{ role: 'writer', text: 'hm' }] },
  depth: 'line',
  passes: [pass('stet'), pass('theo')],
  activePass: 'theo',
  briefReview: { reviewed: 'b', questions: [] },
  read: { line: 'b' },
  ...draftsOf({}),
  ...over,
})

describe('drafts', () => {
  it('reads a session saved before drafts as Draft 1, pane open', () => {
    expect(draftsOf({})).toEqual({ drafts: [], draft: 1, answers: [], pane: { open: true } })
  })

  it('never numbers the working draft at or below one already kept', () => {
    const kept = startDraft(session(), { text: 'one', answers: [], first: pass('x'), at: '2026-11-24T00:00:00Z' })
    expect(draftsOf({ ...kept, draft: 1 }).draft).toBe(2)
  })

  it('keeps the working draft as it stood and starts the next clean, against passes that exist', () => {
    const next = startDraft(session({ pane: { open: false, width: 400 } }), { text: 'Draft one text', answers: ['theo', 'gone'], first: pass('p'), at: '2026-11-24T00:00:00Z' })
    expect(next.drafts).toHaveLength(1)
    expect(next.drafts[0]).toMatchObject({ n: 1, text: 'Draft one text', activePass: 'theo', read: { line: 'b' }, answers: [] })
    expect(next.drafts[0]!.passes.map((p) => p.id)).toEqual(['stet', 'theo'])
    expect(next.drafts[0]!.discussions.n1).toHaveLength(1)
    expect(next).toMatchObject({ draft: 2, answers: ['theo'], notes: [], discussions: {}, read: {}, depth: 'shape', activePass: 'p', pane: { open: true, width: 400 } })
    expect(next.briefReview.reviewed).toBe('b')

    const third = startDraft(next, { text: 'Draft two text', answers: ['p'], first: pass('q'), at: '2026-11-25T00:00:00Z' })
    expect(third.drafts.map((d) => [d.n, d.text, d.answers])).toEqual([
      [1, 'Draft one text', []],
      [2, 'Draft two text', ['theo']],
    ])
    expect(third.draft).toBe(3)
  })
})
