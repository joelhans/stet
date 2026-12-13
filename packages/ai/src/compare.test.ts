import { describe, expect, it } from 'vitest'
import type { GenerateJsonRequest, ModelClient } from './client.js'
import { compareDrafts, MAX_ADDED, type Yardstick } from './compare.js'

const BEFORE = 'Guest checkout is bad for the shop.\n\nWe refunded 412 orders last quarter.\n\nThe fraud check blocks stolen cards before an order ships.\n'
const AFTER = 'We launched guest checkout in 2013.\n\nBy 2014 we had learned why that was a mistake.\n\nWe refunded 412 orders last quarter.\n'
const THEO: Yardstick = { kind: 'person', name: 'Theo', said: 'Tell it as a story: our journey and the bad outcomes guest checkout has produced.' }

const client = (out: unknown, calls: GenerateJsonRequest[] = []): ModelClient => ({ generateJson: async (req) => (calls.push(req), out) })
const run = (out: unknown, calls?: GenerateJsonRequest[]) =>
  compareDrafts(client(out, calls), { before: BEFORE, after: AFTER, beforeN: 1, afterN: 2, answers: [THEO], brief: null })

describe('compareDrafts', () => {
  it("checks each passage against the draft it belongs to: new for asks, new problems and points, old for what was lost and a point's was", async () => {
    const c = await run({
      score: 4,
      summary: 'It reads as a story now, but the fraud evidence fell out.',
      answered: [{ ask: 'Tell it as a story of the journey.', verdict: 'met', quotes: ['By 2014 we had learned why that was a mistake.', 'Guest checkout is bad for the shop.'] }],
      lost: [{ text: 'The fraud check showed how the fraud is stopped.', quotes: ['The fraud check blocks stolen cards before an order ships.', 'We launched guest checkout in 2013.'] }],
      added: [{ text: 'The 2013 launch is never explained.', quotes: ['We launched guest checkout in 2013.', 'The fraud check blocks stolen cards before an order ships.'] }],
      points: [{ text: 'Bring back how the fraud check stops fraud, so the story has proof.', quotes: ['We refunded 412 orders last quarter.'], was: ['The fraud check blocks stolen cards before an order ships.', 'By 2014 we had learned why that was a mistake.'], reader: 'Moss' }],
    })
    expect(c.answered).toEqual([{ ask: 'Tell it as a story of the journey.', verdict: 'met', quotes: ['By 2014 we had learned why that was a mistake.'] }])
    expect(c.lost[0]!.quotes).toEqual(['The fraud check blocks stolen cards before an order ships.'])
    expect(c.added[0]!.quotes).toEqual(['We launched guest checkout in 2013.'])
    expect(c.points).toEqual([
      { text: 'Bring back how the fraud check stops fraud, so the story has proof.', quotes: ['We refunded 412 orders last quarter.'], was: ['The fraud check blocks stolen cards before an order ships.'], reader: 'Moss' },
    ])
  })

  it("drops items that hand over wording, keeps ones quoting Theo, and drops a verdict it does not know", async () => {
    const c = await run({
      score: 3,
      summary: 'Closer to a story.',
      answered: [
        { ask: 'Theo wants "our journey and the bad outcomes guest checkout has produced".', verdict: 'partly', quotes: [] },
        { ask: 'Address a counterargument.', verdict: 'maybe', quotes: [] },
      ],
      lost: [],
      added: [],
      points: [
        { text: 'Open with "Ten years ago we made a mistake we are still unwinding."', quotes: [], was: [] },
        { text: 'Show one bad outcome from start to end, so the stance feels earned.', quotes: [], was: [] },
      ],
    })
    expect(c.answered.map((a) => a.verdict)).toEqual(['partly'])
    expect(c.points.map((p) => p.text)).toEqual(['Show one bad outcome from start to end, so the stance feels earned.'])
  })

  it('gives a 5 no points, caps new problems, and sends both drafts and the feedback', async () => {
    const calls: GenerateJsonRequest[] = []
    const many = Array.from({ length: 5 }, (_, i) => ({ text: `Problem ${i + 1}.`, quotes: [] }))
    const c = await run({ score: 5, summary: 'A story now.', answered: [], lost: [], added: many, points: [{ text: 'Polish the ending.', quotes: [], was: [] }] }, calls)
    expect(c.points).toEqual([])
    expect(c.added).toHaveLength(MAX_ADDED)
    const sent = calls[0]!.input[0]!.content
    expect(sent).toContain(`## Old draft (Draft 1)\n${BEFORE}`)
    expect(sent).toContain(`## New draft (Draft 2)\n${AFTER}`)
    expect(sent).toContain(`### What Theo said\n${THEO.kind === 'person' ? THEO.said : ''}`)
  })

  it('fails loudly on an answer with no score', async () => {
    await expect(run({ summary: 'x' })).rejects.toThrow('could not compare')
  })
})
