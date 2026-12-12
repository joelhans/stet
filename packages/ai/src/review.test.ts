import { describe, expect, it } from 'vitest'
import type { GenerateJsonRequest, ModelClient } from './client.js'
import { sortReview, type LineComment } from './review.js'

const COMMENTS: LineComment[] = [
  { id: 'gh:1', login: 'dana', quote: 'So guest checkout is where the fraud lives.', body: 'This whole section reads more like a body of evidence than a story.' },
  { id: 'gh:2', login: 'dana', quote: 'The fraud check blocks stolen cards.', body: 'Typo: "stolne" above.' },
  { id: 'gh:3', login: 'theo', quote: 'We refunded 412 orders.', body: 'Is it 412 or 421?' },
]

describe('sortReview', () => {
  it('takes the kind for each id it knows and leaves the rest clarity notes on their lines', async () => {
    const calls: GenerateJsonRequest[] = []
    const client: ModelClient = {
      generateJson: async (req) => (
        calls.push(req),
        {
          comments: [
            { id: 'gh:1', kind: 'shape' },
            { id: 'gh:2', kind: 'copy' },
            { id: 'gh:9', kind: 'shape' },
            { id: 'gh:3', kind: 'purpose' },
          ],
        }
      ),
    }
    expect(await sortReview(client, { comments: COMMENTS, brief: null })).toEqual({ 'gh:1': 'shape', 'gh:2': 'copy', 'gh:3': 'clarity' })
    expect(calls[0]!.input[0]!.content).toContain('### gh:3 (from theo)\nOn: "We refunded 412 orders."\nIs it 412 or 421?')
  })

  it('asks nothing when there is nothing to sort', async () => {
    const client: ModelClient = { generateJson: async () => expect.unreachable() }
    expect(await sortReview(client, { comments: [], brief: null })).toEqual({})
  })
})
