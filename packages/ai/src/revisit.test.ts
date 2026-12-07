import { describe, expect, it } from 'vitest'
import type { Note } from '@stet/core'
import type { GenerateJsonRequest, ModelClient } from './client.js'
import { UNRESOLVED_FALLBACK, revisitNotes, type RevisitNote } from './revisit.js'

const DOC = 'Tunnels drop for three reasons. None of them are yours. The docs say which.'
const note = (id: string, quote: string, body: string): Note => ({
  id,
  kind: 'clarity',
  severity: 'medium',
  quote,
  body,
  anchor: { from: 0, to: 1 },
  status: 'open',
})
const changed: RevisitNote[] = [
  {
    note: note('n1', 'Tunnels drop.', 'Why do they drop?'),
    now: 'Tunnels drop for three reasons.',
    replies: [],
  },
  {
    note: note('n2', 'Nobody knows why.', 'Which docs?'),
    now: 'The docs say which.',
    replies: [{ role: 'writer', text: 'The vendor docs.' }],
  },
]

function stub(verdicts: unknown) {
  const calls: GenerateJsonRequest[] = []
  const client: ModelClient = {
    async generateJson(req) {
      calls.push(req)
      return { verdicts }
    },
  }
  return { client, calls }
}

describe('revisitNotes', () => {
  it('sends the whole draft with each note, what it quoted, what the text says now, and the replies', async () => {
    const { client, calls } = stub([])
    await revisitNotes(client, { doc: DOC, brief: null, notes: changed })
    const content = calls[0]!.input[0]!.content
    expect(content).toContain(DOC)
    expect(content).toContain('1. (clarity) was: "Tunnels drop."\n   now reads: "Tunnels drop for three reasons."\n   Note: Why do they drop?')
    expect(content).toContain('2. (clarity) was: "Nobody knows why."')
    expect(content).toContain('Writer: The vendor docs.')
  })

  it('maps verdicts back to notes by number and keeps the reply', async () => {
    const { client } = stub([
      { note: 2, resolved: true, reply: 'Naming the docs settles it.' },
      {
        note: 1,
        resolved: false,
        reply: 'Three reasons are promised; the reader still does not get them.',
      },
    ])
    const verdicts = await revisitNotes(client, {
      doc: DOC,
      brief: null,
      notes: changed,
    })
    expect(verdicts).toEqual([
      { id: 'n2', resolved: true, reply: 'Naming the docs settles it.' },
      {
        id: 'n1',
        resolved: false,
        reply: 'Three reasons are promised; the reader still does not get them.',
      },
    ])
  })

  it('drops verdicts for numbers that are not notes, and repeats', async () => {
    const { client } = stub([
      { note: 7, resolved: true, reply: 'x' },
      { note: 1, resolved: false, reply: 'First.' },
      { note: 1, resolved: true, reply: 'Second.' },
    ])
    const verdicts = await revisitNotes(client, {
      doc: DOC,
      brief: null,
      notes: changed,
    })
    expect(verdicts.map((v) => v.id)).toEqual(['n1'])
    expect(verdicts[0]!.reply).toBe('First.')
  })

  it('replaces a reply that offers wording, since nobody asked for words', async () => {
    const { client } = stub([
      {
        note: 1,
        resolved: false,
        reply: 'Try "Tunnels drop for three reasons, and here is each one in turn."',
      },
    ])
    const verdicts = await revisitNotes(client, {
      doc: DOC,
      brief: null,
      notes: changed,
    })
    expect(verdicts[0]).toEqual({
      id: 'n1',
      resolved: false,
      reply: UNRESOLVED_FALLBACK,
    })
  })

  it('makes no call when there is nothing to revisit', async () => {
    const { client, calls } = stub([])
    expect(await revisitNotes(client, { doc: DOC, brief: null, notes: [] })).toEqual([])
    expect(calls).toHaveLength(0)
  })
})
