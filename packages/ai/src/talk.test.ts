import { describe, expect, it } from 'vitest'
import { emptyBrief, type Brief } from '@stet/core'
import type { ModelClient } from './client.js'
import type { DiscussionMessage } from './discuss.js'
import { proposePlan, talkTurn } from './talk.js'

const DOC = 'Standups waste the morning, and we should know.\n\nMeetings by week, 2021 to 2026. Other teams went the other way.\n'
const TALK: DiscussionMessage[] = [
  { role: 'writer', text: 'Sam said "we used to meet a lot more" and would drop the chart for a total.' },
  { role: 'reader', text: 'Then the reader is a manager who stopped meeting around 2021.' },
]
const BRIEF: Brief = { ...emptyBrief(), audience: 'Engineers choosing a meeting format' }
const answer = (o: Record<string, unknown>): ModelClient => ({
  generateJson: async () => ({ reply: 'Here is the plan.', why: 'Thesis first.', passes: [], brief: [], rewrite: false, rewriteWhy: '', ...o }),
})
const plan = async (o: Record<string, unknown>, brief: Brief | null = BRIEF) => (await proposePlan(answer(o), { transcript: TALK, doc: DOC, brief })).plan!

describe('proposePlan', () => {
  it('keeps a point whose passage is not in the draft, without the passage', async () => {
    const p = await plan({ passes: [{ label: 'Evidence', focus: 'The numbers', points: [{ text: 'Swap the chart for a total.', quotes: ['Meetings by week, 2021 to 2026.', 'Meetings per person'], reader: 'Kit' }] }] })
    expect(p.passes[0]!.points).toEqual([{ text: 'Swap the chart for a total.', quotes: ['Meetings by week, 2021 to 2026.'], reader: 'Kit' }])
  })

  it('drops a point that hands over wording, and a pass left with none', async () => {
    const p = await plan({
      passes: [
        { label: 'Thesis', focus: 'The reader', points: [{ text: 'Open with "Every standup has someone behind it now."', quotes: [] }] },
        // Quoting what the writer pasted is not wording.
        { label: 'Evidence', focus: 'The numbers', points: [{ text: 'Use Sam\'s line, "we used to meet a lot more", for the chart.', quotes: [] }] },
      ],
    })
    expect(p.passes.map((x) => x.label)).toEqual(['Evidence'])
  })

  it('fails when nothing is left to plan', async () => {
    await expect(plan({ passes: [{ label: 'Thesis', focus: '', points: [] }] })).rejects.toThrow()
  })

  it('points to a part of the brief only when the brief has it', async () => {
    const nudges = [
      { part: 'audience', text: 'Your brief says developers; you settled on managers.' },
      { part: 'purpose', text: 'Your brief gives no purpose.' },
    ]
    const pass = [{ label: 'Thesis', focus: 'x', points: [{ text: 'Share the premise, then argue how this team differs.', quotes: [] }] }]
    expect((await plan({ passes: pass, brief: nudges })).brief.map((b) => b.part)).toEqual(['audience'])
    expect((await plan({ passes: pass, brief: nudges }, null)).brief).toEqual([])
  })

  it('calls for a rewrite only with a reason that hands over no wording', async () => {
    const pass = [{ label: 'Thesis', focus: 'x', points: [{ text: 'Rebuild around accountability.', quotes: [] }] }]
    expect((await plan({ passes: pass, rewrite: true, rewriteWhy: 'Accountability becomes the thesis the whole draft rebuilds around.' })).rewrite).toContain('Accountability')
    expect((await plan({ passes: pass, rewrite: true, rewriteWhy: 'Retitle it "A meeting with an owner is a meeting you can trust."' })).rewrite).toBeNull()
    expect((await plan({ passes: pass, rewrite: false, rewriteWhy: 'Accountability is the thesis.' })).rewrite).toBeNull()
  })
})

describe('talkTurn', () => {
  it('turns a request to plan the rewrite into real passes, carrying the same context into planning', async () => {
    const calls: string[] = []
    const client: ModelClient = {
      async generateJson({ schema, input }) {
        calls.push(schema.name)
        expect(input[0]!.content).toContain('We tried daily standups.')
        expect(input[0]!.content).toContain('Explain the tradeoff.')
        expect(input[0]!.content).toContain(DOC.trim())
        expect(input[1]!.content).toContain('About this passage of Draft 2')
        expect(input[2]!.content).toBe('Build the passes here in Stet.')
        if (schema.name === 'talk_reply') return { plan: true, reply: '' }
        return {
          passes: ['Opening', 'Evidence', 'Close', 'Cleanup', 'Overflow'].map((label) => ({
            label, focus: label, points: [{ text: 'Show the cost.', quotes: ['We tried daily standups.', 'Standups waste the morning'] }],
          })),
        }
      },
    }
    const reply = await talkTurn(client, {
      doc: DOC, brief: null,
      rewrite: { before: 'We tried daily standups.', beforeN: 2, afterN: 3, answers: [{ kind: 'person', name: 'Sam', said: 'Explain the tradeoff.' }] },
      transcript: [
        { role: 'writer', text: 'Keep this idea.', about: { draft: 2, quote: 'daily standups' } },
        { role: 'writer', text: 'Build the passes here in Stet.' },
      ],
    })
    expect(calls).toEqual(['talk_reply', 'plan'])
    expect(reply.plan?.passes.map((p) => p.label)).toEqual(['Opening', 'Evidence', 'Close', 'Cleanup'])
    expect(reply.plan?.passes[0]!.points[0]!.quotes).toEqual(['Standups waste the morning'])
  })

  const reply = (o: Record<string, unknown>, canLookUp: boolean) =>
    talkTurn({ generateJson: async () => ({ reply: 'Keep the thesis.', ready: false, lookup: '', ...o }) }, { transcript: TALK, doc: DOC, brief: null, canLookUp })

  it('offers to plan only when nothing is being looked up first', async () => {
    expect(await reply({ ready: true }, true)).toEqual({ role: 'reader', text: 'Keep the thesis.', ready: true })
    expect(await reply({ ready: true, lookup: 'How many meetings were cut?' }, true)).toEqual({ role: 'reader', text: 'Keep the thesis.', suggestLookup: 'How many meetings were cut?' })
    // A lookup that cannot run is not promised.
    expect((await reply({ lookup: 'How many meetings were cut?' }, false)).suggestLookup).toBeUndefined()
  })

  it("takes pasted feedback from where the person's words start, and only words the writer sent", async () => {
    const pasted: DiscussionMessage[] = [{ role: 'writer', text: 'Wendy gave me this. I disagree with her last point.\n\nLove the premise. 1. The history slows the opening.' }]
    const turn = (o: Record<string, unknown>) =>
      talkTurn({ generateJson: async () => ({ reply: 'Wendy asked for one thing. One at a time?', ready: true, lookup: '', read: false, ...o }) }, { transcript: pasted, doc: DOC, brief: null })
    const split = await turn({ feedbackFrom: 'Wendy', feedbackStart: 'Love the premise.' })
    expect(split.feedback).toEqual({ name: 'Wendy', text: 'Love the premise. 1. The history slows the opening.' })
    expect(split.ready).toBeUndefined()
    // A start the writer never sent keeps their whole message rather than words the model made up.
    expect((await turn({ feedbackFrom: 'Wendy', feedbackStart: 'Loved the premise' })).feedback!.text).toBe(pasted[0]!.text)
  })

  it('starts a read only for a message that asks for one', async () => {
    const asked: DiscussionMessage[] = [{ role: 'writer', text: 'Three structural concerns' }]
    const msg = await talkTurn({ generateJson: async () => ({ reply: 'Reading for structure.', ready: false, lookup: '', read: true, feedbackFrom: '', feedbackStart: '' }) }, { transcript: asked, doc: DOC, brief: null })
    expect(msg).toEqual({ role: 'reader', text: 'Reading for structure.', read: true })
  })
})
