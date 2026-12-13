import { describe, expect, it } from 'vitest'
import type { GenerateJsonRequest, ModelClient } from './client.js'
import { MAX_FEEDBACK_POINTS, splitFeedback } from './feedback.js'

/** Dana's review of a post about guest checkout, the plan's fixture. */
const DANA =
  'Couple things! Fraud actually comes from members more often than guests, so the guest-checkout framing is backwards. I’d love more on the fraud check: walk through one anonymized order from flag to refund. Also, throw some shade? Other shops report way more chargebacks than we let through. And I wanted stats on how fast we refund, but couldn’t find them anywhere.'
const DOC = 'So guest checkout is where the fraud lives.\n\nThe fraud check blocks stolen cards before an order ships.\n'

describe('splitFeedback', () => {
  it("keeps the reviewer's points in order, with the passages that are really in the draft", async () => {
    const calls: GenerateJsonRequest[] = []
    const client: ModelClient = {
      generateJson: async (req) => (
        calls.push(req),
        {
          points: [
            { text: 'Correct who commits the fraud: Dana says members, not guests.', quotes: ['So guest checkout is where the fraud lives.', 'guest checkout is where the risk lives'] },
            { text: 'Expand the fraud check into one anonymized order from flag to refund.', quotes: ['The fraud check blocks stolen cards before an order ships.'] },
            { text: 'Decide whether to compare chargebacks with other shops.', quotes: [], reader: 'Pip' },
            { text: 'Find the stats on how fast refunds happen, which Dana could not.', quotes: [] },
            { text: '  ', quotes: [] },
          ],
        }
      ),
    }
    const { points } = await splitFeedback(client, { name: 'Dana', feedback: DANA, doc: DOC, brief: null })
    expect(points).toEqual([
      { text: 'Correct who commits the fraud: Dana says members, not guests.', quotes: ['So guest checkout is where the fraud lives.'] },
      { text: 'Expand the fraud check into one anonymized order from flag to refund.', quotes: ['The fraud check blocks stolen cards before an order ships.'] },
      { text: 'Decide whether to compare chargebacks with other shops.', quotes: [] },
      { text: 'Find the stats on how fast refunds happen, which Dana could not.', quotes: [] },
    ])
    expect(calls[0]!.input[0]!.content).toContain(`## What Dana said\n${DANA}`)
  })

  it('drops a point that hands the writer wording, and keeps one that quotes the reviewer', async () => {
    const client: ModelClient = {
      generateJson: async () => ({
        points: [
          { text: 'Open with "Members are where most of our fraud lives today."', quotes: [] },
          { text: 'Dana asks you to "walk through one anonymized order from flag to refund".', quotes: [] },
        ],
      }),
    }
    const { points } = await splitFeedback(client, { name: 'Dana', feedback: DANA, doc: DOC, brief: null })
    expect(points.map((p) => p.text)).toEqual(['Dana asks you to "walk through one anonymized order from flag to refund".'])
  })

  it('caps a long review', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ text: `Point ${i + 1}.`, quotes: [] }))
    const { points } = await splitFeedback({ generateJson: async () => ({ points: many }) }, { name: 'Sam', feedback: 'Lots.', doc: DOC, brief: null })
    expect(points).toHaveLength(MAX_FEEDBACK_POINTS)
    expect(points[0]!.text).toBe('Point 1.')
  })

  it('says when the feedback asks for a new draft, only when it does and without wording', async () => {
    const split = (out: object) => splitFeedback({ generateJson: async () => ({ points: [], ...out }) }, { name: 'Theo', feedback: 'Tell it as a story.', doc: DOC, brief: null })
    expect((await split({ rewrite: true, why: 'Theo is asking for a new telling, not fixes in places.' })).rewrite).toBe('Theo is asking for a new telling, not fixes in places.')
    expect((await split({ rewrite: false, why: 'Theo is asking for a new telling.' })).rewrite).toBeNull()
    expect((await split({ rewrite: true, why: 'Open with "We launched guest checkout and regretted it for a decade."' })).rewrite).toBeNull()
    expect((await split({})).rewrite).toBeNull()
  })
})
