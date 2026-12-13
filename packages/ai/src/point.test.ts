import { describe, expect, it } from 'vitest'
import type { GenerateJsonRequest, ModelClient } from './client.js'
import { HELD_BACK, pointTurn, rescore, scorePass, type PointSubject } from './point.js'

const DOC = 'Guests are where the fraud lives.\n\nWe refunded 412 orders last year, mostly from members.\n'
const POINT: PointSubject = { text: 'Make the opening agree with the number.', spots: ['Guests are where the fraud lives.', 'mostly from members'], at: 0 }
const answer = (o: Record<string, unknown>): ModelClient => ({
  generateJson: async () => ({ reply: 'That reads true now.', done: false, offer: '', lookup: '', choices: [], ...o }),
})
const turn = (client: ModelClient, why: Parameters<typeof pointTurn>[1]['why'] = 'check') => pointTurn(client, { point: POINT, why, transcript: [], doc: DOC, brief: null, canLookUp: true })

describe('pointTurn', () => {
  it('offers a passage only when its words are in the draft', async () => {
    expect((await turn(answer({ offer: 'mostly from members' }))).offer).toBe('mostly from members')
    expect(await turn(answer({ offer: 'mostly from guests' }))).toEqual({ role: 'reader', text: 'That reads true now.' })
  })

  it('carries one suggestion at most', async () => {
    const msg = await turn(answer({ offer: 'mostly from members', lookup: 'How many were guests?', choices: ['Yes', 'No'] }))
    expect(msg).toEqual({ role: 'reader', text: 'That reads true now.', offer: 'mostly from members' })
    expect(await turn(answer({ lookup: 'How many were guests?', choices: ['Yes', 'No'] }))).toMatchObject({ suggestLookup: 'How many were guests?' })
    expect((await turn(answer({ choices: ['Compare, with a number', 'Leave it out'] }))).choices).toEqual(['Compare, with a number', 'Leave it out'])
    // Half a decision is no decision.
    expect((await turn(answer({ choices: ['Compare'] }))).choices).toBeUndefined()
  })

  it('never offers answers to a question about the brief, which would put its words there', async () => {
    const calls: GenerateJsonRequest[] = []
    const client: ModelClient = {
      generateJson: async (req) => (calls.push(req), { reply: 'Which reader comes first?', done: false, offer: '', lookup: '', choices: ['Developers', 'Security teams'] }),
    }
    const msg = await pointTurn(client, { point: { text: 'Who leads?', spots: [], at: 0, brief: 'audience' }, why: 'open', transcript: [], doc: DOC, brief: null })
    expect(msg).toEqual({ role: 'reader', text: 'Which reader comes first?' })
    expect(calls[0]!.input[0]!.content).toContain('## About the brief\nThis point is your question about who it is for')
  })

  it('closes the point with no suggestion when it is done', async () => {
    expect(await turn(answer({ done: true, offer: 'mostly from members' }))).toEqual({ role: 'reader', text: 'That reads true now.', resolved: true })
  })

  it('never shows wording nobody asked for, and shows it when the writer did', async () => {
    const wording = answer({ reply: 'Open with "Members are where most of the fraud actually lives today."' })
    expect((await turn(wording)).text).toBe(HELD_BACK)
    expect((await turn(wording, 'reply')).text).toContain('Members are')
  })

  it('asks once more when a turn quotes words the writer never wrote, and shows the second answer', async () => {
    const calls: GenerateJsonRequest[] = []
    const replies = ['Start at "We refunded 412 orders last year, most of them from members."', 'Start at the second paragraph: its number argues against your opening.']
    const client: ModelClient = { generateJson: async (req) => (calls.push(req), { reply: replies[calls.length - 1], done: false, offer: '', lookup: '', choices: [] }) }
    expect((await turn(client, 'open')).text).toBe(replies[1])
    expect(calls).toHaveLength(2)
    expect(calls[1]!.input.at(-1)!.content).toContain('"We refunded 412 orders last year, most of them from members."')
    // A turn that quotes the writer faithfully costs one call.
    calls.length = 0
    replies[0] = 'Start at "We refunded 412 orders last year, mostly from members."'
    expect((await turn(client, 'open')).text).toBe(replies[0])
    expect(calls).toHaveLength(1)
  })

  it('lets Stet quote what the writer just cut', async () => {
    const cut = 'Guests are where the fraud lives.\n\nMost of them were placed in one week.\n'
    const said = answer({ reply: 'You cut "We refunded 412 orders last year, mostly from members." and the section reads straight through now.' })
    const check = (earlier?: string[]) => pointTurn(said, { point: POINT, why: 'check', transcript: [], doc: cut, brief: null, earlier })
    expect((await check([DOC])).text).toContain('You cut')
    expect((await check()).text).toBe(HELD_BACK)
  })

  it('accepts the writer marking it done, whatever the model says', async () => {
    const calls: GenerateJsonRequest[] = []
    const client: ModelClient = {
      generateJson: async (req) => (calls.push(req), { reply: 'A reader may still trip on the opening, but it is your call.', done: false, offer: 'mostly from members', lookup: '', choices: [] }),
    }
    // No suggestion rides on it, and it is not marked as Stet's doing.
    expect(await turn(client, 'overrule')).toEqual({ role: 'reader', text: 'A reader may still trip on the opening, but it is your call.' })
    expect(calls[0]!.input[0]!.content).toContain('1. "Guests are where the fraud lives." (in hand)\n2. "mostly from members"')
    expect(calls[0]!.input[0]!.content).toContain('## The point being worked\nMake the opening agree with the number.')
  })
})

describe('rescore', () => {
  const impression = { depth: 'shape' as const, score: 3 as const, summary: 'Uneven.', works: ['The opening.'], points: [] }
  const client = (o: unknown): ModelClient => ({ generateJson: async () => o })
  const run = (o: unknown) => rescore(client(o), { doc: DOC, brief: null, impression, points: [{ text: 'Agree with the number.', status: 'done' }] })

  it('returns the new score and sentence', async () => {
    expect(await run({ score: 4, summary: 'Tells one story now.', held: '' })).toEqual({ score: 4, summary: 'Tells one story now.' })
  })

  it('says what holds a score below 5, and nothing at 5', async () => {
    const held = 'Show one fraud case end to end, so the reader sees the cost instead of hearing it.'
    expect((await run({ score: 3, summary: 'Uneven still.', held })).held).toBe(held)
    const next = await run({ score: 3, summary: 'Uneven still.', held, heldReader: 'Lou' })
    expect(next.heldReader).toBe('Lou')
    const again = await rescore(client({ ...next, heldReader: 'Moss' }), { doc: DOC, brief: null, impression: { ...impression, ...next }, points: [] })
    expect(again.heldReader).toBe('Lou')
    const done = await run({ score: 5, summary: 'Distinctly itself.', held, heldReader: 'Lou' })
    expect(done.held).toBeUndefined()
    expect(done.heldReader).toBeUndefined()
  })

  it('holds a draft over the length its pass asked for below 5, and says what is left', async () => {
    const calls: GenerateJsonRequest[] = []
    const long = DOC.repeat(20) // 300 words
    const said = (o: unknown): ModelClient => ({ generateJson: async (req) => (calls.push(req), o) })
    const over = await rescore(said({ score: 5, summary: 'Tight and itself.', held: '' }), { doc: long, brief: null, impression, points: [], focus: 'Cut to 200 words', target: 200 })
    expect(over).toEqual({ score: 4, summary: 'Tight and itself.', held: expect.stringContaining('Cut about 100 more words') })
    expect(calls[0]!.input[0]!.content).toContain('## What the writer asked for in this pass\nCut to 200 words')
    expect(calls[0]!.input[0]!.content).toContain('runs 300 words of prose and the writer wants about 200: about 100 words have to go')
    // Within a few percent of the target is at length: the 5 stands.
    expect((await rescore(said({ score: 5, summary: 'Tight.', held: '' }), { doc: long, brief: null, impression, points: [], focus: 'Cut to 290 words', target: 290 })).score).toBe(5)
  })

  it('refuses a score off the scale rather than showing it', async () => {
    await expect(run({ score: 6, summary: 'Great.' })).rejects.toThrow()
    await expect(run({ score: 4, summary: '' })).rejects.toThrow()
  })
})

describe("pointTurn on a person's point", () => {
  it('tells Stet whose point it is and lets it quote them', async () => {
    const calls: GenerateJsonRequest[] = []
    const said = 'Please walk through one anonymized order from flag to refund.'
    const client: ModelClient = {
      generateJson: async (req) => (calls.push(req), { reply: `She asked you to "walk through one anonymized order from flag to refund".`, done: false, offer: '', lookup: '', choices: [] }),
    }
    const msg = await pointTurn(client, { point: { ...POINT, from: { name: 'Dana', said } }, why: 'open', transcript: [], doc: DOC, brief: null })
    expect(calls[0]!.input[0]!.content).toContain(`## What Dana said\n${said}\nThis point comes from Dana's feedback, not from you.`)
    expect(msg.text).toContain('walk through one anonymized order')
  })
})


describe('scorePass', () => {
  const said = (o: Record<string, unknown>, sent: string[] = []): ModelClient => ({
    generateJson: async (req) => (sent.push(String(req.input[0]!.content)), { score: 5, summary: 'The opening agrees with the number.', held: '', ...o }),
  })
  const points = (status: 'open' | 'done') => [{ text: 'Make the opening agree with the number.', status }]

  it('scores the pass alone: the other passes are named as left out, and a worked pass can reach 5', async () => {
    const sent: string[] = []
    const r = await scorePass(said({}, sent), { doc: DOC, brief: null, focus: 'The opening', points: points('done'), others: ['Cuts: shorten the history'] })
    expect(r.score).toBe(5)
    expect(sent[0]).toContain("## The plan's other passes (not scored here)\n- Cuts: shorten the history")
  })

  it('holds a pass with a point still to do under 5', async () => {
    expect((await scorePass(said({}), { doc: DOC, brief: null, focus: 'The opening', points: points('open') })).score).toBe(4)
  })
})
