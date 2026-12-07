import { describe, expect, it } from 'vitest'
import type { ModelClient } from './client.js'
import { nextDiscussionTurn } from './discuss.js'

const DOC = 'Tunnels drop. Nobody knows why, and the docs do not say.'
const stub = (reply: string): ModelClient => ({ async generateJson() { return { reply } } })

describe('nextDiscussionTurn', () => {
  it('returns the reader reply', async () => {
    const msg = await nextDiscussionTurn(stub('I lost the thread after the first sentence.'), { transcript: [], doc: DOC, brief: null, note: null })
    expect(msg).toEqual({ role: 'reader', text: 'I lost the thread after the first sentence.' })
  })

  it('names a lookup only when one can run, and is told which', async () => {
    const instructions: string[] = []
    const client: ModelClient = {
      async generateJson(req) {
        instructions.push(req.instructions)
        return { reply: 'Checking when the block began.', lookup: 'When did the shop start blocking disposable emails?' }
      },
    }
    const opts = { transcript: [{ role: 'writer' as const, text: 'When did we start blocking them?' }], doc: DOC, brief: null, note: null }
    expect(await nextDiscussionTurn(client, { ...opts, canLookUp: true })).toEqual({ role: 'reader', text: 'Checking when the block began.', suggestLookup: 'When did the shop start blocking disposable emails?' })
    expect(await nextDiscussionTurn(client, opts)).toEqual({ role: 'reader', text: 'Checking when the block began.' })
    expect(instructions[0]).toContain('looked up in the writer')
    expect(instructions[1]).toContain('cannot look anything up')
  })

  it('sends a long reply back once and shows the shorter one', async () => {
    const long = Array.from({ length: 12 }, () => 'The reader stalls on this line and never finds out why.').join(' ')
    const replies = [long, 'The reader stalls here. Which docs do you mean?', 'never asked for']
    const inputs: unknown[][] = []
    const client: ModelClient = {
      async generateJson(req) {
        inputs.push(req.input)
        return { reply: replies.shift() }
      },
    }
    const msg = await nextDiscussionTurn(client, { transcript: [{ role: 'writer', text: 'Why?' }], doc: DOC, brief: null, note: null })
    expect(msg).toEqual({ role: 'reader', text: 'The reader stalls here. Which docs do you mean?' })
    const [first, second] = inputs
    expect(inputs).toHaveLength(2)
    expect(second?.slice(0, 2)).toEqual(first)
    expect(second?.[2]).toEqual({ role: 'assistant', content: long })
  })

  it('keeps a long reply the writer asked for', async () => {
    const long = Array.from({ length: 12 }, () => 'Windows builds are signed with a DigiCert certificate since 3.1.0.').join(' ')
    let calls = 0
    const client: ModelClient = { async generateJson() { calls++; return { reply: long, long: true } } }
    const msg = await nextDiscussionTurn(client, { transcript: [{ role: 'writer', text: 'Walk me through the signing in full.' }], doc: DOC, brief: null, note: null })
    expect(msg.text).toBe(long)
    expect(calls).toBe(1)
  })

  it('talks about a rewrite with the draft set aside and the feedback in view, ', async () => {
    const aside = 'As of today, every order requires a verified account and a real email.'
    const inputs: { content: string }[][] = []
    const client: ModelClient = {
      async generateJson(req) {
        inputs.push(req.input as { content: string }[])
        return { reply: `Draft 1 said "${aside}" and the story never lands on today; readers will think 2014 still holds.` }
      },
    }
    const msg = await nextDiscussionTurn(client, {
      transcript: [{ role: 'writer', text: 'Can I drop this?', about: { draft: 1, quote: aside } }],
      doc: 'In 2014 we started with guest checkout.',
      brief: null,
      note: null,
      rewrite: { before: `# Checkout\n\n${aside}`, beforeN: 1, afterN: 2, answers: [{ kind: 'person', name: 'Theo', said: 'Tell it as a story.' }] },
    })
    const [context, asked] = inputs[0]!
    expect(context!.content).toContain(`## Draft 1, set aside; the writer rewrites from it\n# Checkout\n\n${aside}`)
    expect(context!.content).toContain('### What Theo said\nTell it as a story.')
    expect(context!.content).toContain('## Draft 2, being written now\nIn 2014')
    expect(asked!.content).toBe(`(About this passage of Draft 1) "${aside}"\nCan I drop this?`)
  })

  it('marks a reply that settles a note, never one about the whole piece', async () => {
    const settled: ModelClient = { async generateJson() { return { reply: 'That works now. The note is done.', resolved: true } } }
    const note = { id: 'n1', kind: 'flow', severity: 'medium', quote: 'Tunnels drop.', body: 'Why?', anchor: { from: 0, to: 13 }, status: 'open' } as const
    const onNote = await nextDiscussionTurn(settled, { transcript: [{ role: 'writer', text: 'How about now?' }], doc: DOC, brief: null, note })
    expect(onNote.resolved).toBe(true)
    const onPiece = await nextDiscussionTurn(settled, { transcript: [{ role: 'writer', text: 'How about now?' }], doc: DOC, brief: null, note: null })
    expect(onPiece.resolved).toBeUndefined()
  })
})
