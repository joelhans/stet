import { findQuote, MAX_POINTS, offersWording, type Brief, type Impression, type LetterPoint } from '@stet/core'
import type { JsonSchema, ModelClient } from './client.js'
import { contextText, lookupRule, turnText, type DiscussionMessage, type Rewrite } from './discuss.js'
import { attribution, briefToText } from './prompts.js'
import { parseReader, readerSchema } from './schemas.js'

/** The most passes a plan holds; each holds at most `MAX_POINTS` points. */
export const MAX_PLAN_PASSES = 4

/** One pass of a plan: the reader's short name for it, what it reads for (its focus), and its points in the order to work them. */
export interface PlanPass {
  label: string
  focus: string
  points: LetterPoint[]
}

/** A part of the brief the conversation settled differently: which part, and one sentence saying so. Never wording for the brief. */
export interface BriefNudge {
  part: 'purpose' | 'audience' | 'promise' | 'flow'
  text: string
}

/**
 * What a talk ends in: passes in order, each with fixed points, why this
 * order, the parts of the brief the conversation settled differently, and,
 * when the conversation landed on a different piece, why it is a rewrite.
 */
export interface Plan {
  /** Stable for this proposal; the passes made from it carry it (`ShapePass.plan`). */
  id: string
  why: string
  passes: PlanPass[]
  brief: BriefNudge[]
  rewrite: string | null
}

const TALK_RULES = `You are the reader of a draft, and this is where its writer asks you for anything: a read with a focus, help with someone's feedback, or a conversation about the piece, the way a good editor talks a piece over before marking it up. The writer may paste call notes, someone's feedback, or loose thoughts, and think out loud about who the piece is for and what it argues. Help them work out what they want from the next round of work on the draft. You read on behalf of the intended audience.

Rules you never break:
- You do not write the draft. Talk about the reader, the argument, the structure, the evidence, and what each choice costs; nothing you say reaches the draft unless the writer types it. When the writer asks you for wording, you may offer a short example of what you mean (a phrase, a sentence, at most two) as one possibility. Never offer wording unasked, and never rewrite a paragraph or more.
- You have the whole draft as it is right now, above. Never ask the writer to paste text from it.
- Say what you think. When the writer weighs a decision, lay out the two or three real ways to go, say what each costs the reader, and recommend one. Push back when something they want would cost the reader; on voice, tone, and their sense of their reader, they have the last word.
- Take what they paste seriously: pull out what changes the draft (a correction of fact, a missing piece, an angle, a deadline) and say so plainly. Do not summarize it back at length.
- A reply is as long as the question needs, in short plain paragraphs; no headings. Lead with your answer. Ask at most one question, at the end.
- plan: true when the writer asks you to create or revise a plan of editorial passes now, or accepts your offer to plan. Stet builds the passes and points for review without editing the draft. Leave reply empty and the other actions false or empty. A question about readiness, a quoted request in pasted feedback, or thinking aloud about possible passes is not an instruction to plan.
- ready: true when the conversation has settled enough to plan the work but the writer has not asked yet. End the reply by asking whether to plan the passes. Otherwise false.
- read: true only when the writer's latest message just asks you to read the draft for something (a focus, a concern, a question to read it against, like "three structural concerns" or "where would a skeptic push back?") and says nothing else you should answer first. The read starts as soon as you reply, so the reply says in one sentence what you will read for. Otherwise false.
- feedbackFrom: when the writer's latest message pastes feedback someone else gave on the draft, that person's name as the writer gives it ("Wendy"), or "the reviewer" when unnamed; otherwise empty. Then feedbackStart is the first several words of that person's feedback, copied exactly from the message, so it can be told apart from what the writer added; and the reply names in one sentence what they asked for, without judging it, and asks whether to go through it one point at a time or talk it over first. Feedback the conversation already went through is not new: leave feedbackFrom empty.`

export const talkInstructions = (canLookUp: boolean) => `${TALK_RULES}\n${lookupRule(canLookUp)}`

export const talkSchema: JsonSchema = {
  name: 'talk_reply',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['reply', 'plan', 'ready', 'lookup', 'read', 'feedbackFrom', 'feedbackStart'],
    properties: {
      plan: { type: 'boolean', description: 'The writer asks Stet to build the passes now.' },
      reply: { type: 'string', description: 'To the writer, as long as the question needs. Never a rewrite of the draft.' },
      ready: { type: 'boolean', description: 'True when it is time to plan the passes, and the reply asks whether to.' },
      read: { type: 'boolean', description: 'True when the latest message only asks for a read of the draft with a focus.' },
      feedbackFrom: { type: 'string', description: "Whose feedback the latest message pastes, or empty." },
      feedbackStart: { type: 'string', description: "The first several words of that feedback, copied exactly from the message, or empty." },
      lookup: { type: 'string', description: "One question to look up in the writer's research sources, or empty." },
    },
  },
}

interface TalkInput {
  doc: string
  brief: Brief | null
  impression?: Impression | null
  rewrite?: Rewrite
  transcript: DiscussionMessage[]
  signal?: AbortSignal
}

const turns = (opts: TalkInput) => [
  { role: 'user' as const, content: contextText({ ...opts, note: null }) },
  ...opts.transcript.map((m) => ({ role: m.role === 'writer' ? ('user' as const) : ('assistant' as const), content: turnText(m) })),
]

/**
 * One turn of the draft's conversation with Stet. The reply is shown as it
 * is (the writer asked). It also says what Stet made of the latest
 * message: `read` when it only asks for a read (the app reads for the
 * writer's own words at once), `feedback` when it pastes someone's
 * feedback (whose, and their words from where they start in the message,
 * kept only when those words are there; the card offers to go through it
 * one point at a time), or `ready` when Stet thinks it is time to plan and
 * asked whether to, and the card offers Plan the passes.
 */
export async function talkTurn(
  client: ModelClient,
  opts: TalkInput & { canLookUp?: boolean },
): Promise<DiscussionMessage> {
  const raw = (await client.generateJson({
    instructions: talkInstructions(!!opts.canLookUp),
    input: turns(opts),
    schema: talkSchema,
    signal: opts.signal,
  })) as Record<string, unknown> | null
  const said = opts.transcript.at(-1)?.role === 'writer' ? opts.transcript.at(-1)!.text : ''
  if (said && raw?.plan === true) {
    opts.signal?.throwIfAborted()
    return proposePlan(client, opts)
  }
  const reply = typeof raw?.reply === 'string' ? raw.reply.trim() : ''
  if (!reply) throw new Error('the reader said nothing')
  const msg: DiscussionMessage = { role: 'reader', text: reply }
  const from = typeof raw?.feedbackFrom === 'string' ? raw.feedbackFrom.trim() : ''
  if (said && from) {
    const start = typeof raw?.feedbackStart === 'string' ? raw.feedbackStart.trim() : ''
    const at = start ? said.indexOf(start) : -1
    msg.feedback = { name: from, text: (at > 0 ? said.slice(at) : said).trim() }
    return msg
  }
  if (said && raw?.read === true) {
    msg.read = true
    return msg
  }
  const lookup = typeof raw?.lookup === 'string' ? raw.lookup.trim() : ''
  if (lookup && opts.canLookUp) msg.suggestLookup = lookup
  else if (raw?.ready === true) msg.ready = true
  return msg
}

export const PLAN_INSTRUCTIONS = `You are the reader of a draft. You and its writer have been talking it through, above. Now plan the work: the Shape passes that will take the draft where the conversation landed, in the order to work them, each with its points. You will coach the writer through them one point at a time.

Rules you never break:
- You never write, rewrite, or suggest wording for the draft or the brief. Every point is a move (cut, move, add, show, decide, check), never the words.
- Plan what the conversation settled, not a fresh critique. Use what the writer said and pasted; add a point of your own only when the plan cannot work without it.
- passes: at most ${MAX_PLAN_PASSES}, fewer when fewer will do, in the order to work them; put first what everything else hangs on, or what someone outside has to confirm soon. Each has a label (two to five words, like "The reader and thesis") and a focus (one sentence in the writer's terms saying what the pass reads for), and at most ${MAX_POINTS} points.
- Each point is one sentence of at most about eighteen words, addressed to the writer, that leads with the move and says what it gains the reader. For each point, copy the passages of the draft it bears on, verbatim (exactly, including punctuation; a sentence or a phrase), in the order to work them. Give none when it is about the piece as a whole or about something the draft does not have yet.
- why: one sentence on why this order.
- brief: for each part of the brief (purpose, audience, promise, flow) that the conversation settled differently from what the brief says, one sentence naming what it says and what you two settled, like "Your brief says it's for engineers choosing a meeting format; you've settled on managers who stopped running standups around 2021." Never a part the brief leaves empty, and never wording for the brief. With no brief, none.
- rewrite: true only when the conversation landed on a different piece (a new thesis, telling, or structure the whole draft would rebuild around), not changes in places; then say why in one sentence in rewriteWhy, never wording. Otherwise false and rewriteWhy empty. Plan the passes either way.
- reply: one or two sentences to the writer introducing the plan; when the writer asked for a change to an earlier plan, say what moved.

${attribution('set reader on each planned point.')}`

const planPoint = {
  type: 'object',
  additionalProperties: false,
  required: ['text', 'quotes', 'reader'],
  properties: {
    text: { type: 'string', description: 'One sentence of about eighteen words, leading with the move. Never wording.' },
    quotes: { type: 'array', items: { type: 'string' }, description: 'Verbatim passages of the draft it bears on, or none.' },
    reader: readerSchema,
  },
}

export const planSchema: JsonSchema = {
  name: 'plan',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['reply', 'why', 'passes', 'brief', 'rewrite', 'rewriteWhy'],
    properties: {
      reply: { type: 'string', description: 'One or two sentences to the writer: the plan, or what moved.' },
      why: { type: 'string', description: 'One sentence: why this order.' },
      passes: {
        type: 'array',
        maxItems: MAX_PLAN_PASSES,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'focus', 'points'],
          properties: {
            label: { type: 'string', description: 'Two to five words.' },
            focus: { type: 'string', description: 'One sentence: what this pass reads for.' },
            points: { type: 'array', maxItems: MAX_POINTS, items: planPoint },
          },
        },
      },
      brief: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['part', 'text'],
          properties: {
            part: { type: 'string', enum: ['purpose', 'audience', 'promise', 'flow'] },
            text: { type: 'string', description: 'One sentence: what the brief says and what was settled. Never wording for the brief.' },
          },
        },
      },
      rewrite: { type: 'boolean' },
      rewriteWhy: { type: 'string', description: 'When rewrite is true, one sentence on why; otherwise empty.' },
    },
  },
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const PARTS = ['purpose', 'audience', 'promise', 'flow'] as const

/**
 * Plan the passes the conversation calls for, or plan again when the
 * writer asked for a change (their request is the transcript's last
 * message). The reply carries the plan. Nothing in it hands over wording
 * nobody wrote: a point, a brief nudge, or a reason that does is dropped
 * (a dropped reason drops the rewrite); a passage not in the draft drops
 * the spot and keeps the point; a pass left with no points is dropped.
 */
export async function proposePlan(
  client: ModelClient,
  opts: TalkInput,
): Promise<DiscussionMessage> {
  const raw = (await client.generateJson({
    instructions: PLAN_INSTRUCTIONS,
    input: [...turns(opts), { role: 'user', content: 'Plan the passes now. Anchor points only in the current draft.' }],
    schema: planSchema,
    signal: opts.signal,
  })) as Record<string, unknown> | null
  // What the writer wrote, said, or pasted, and what research found: quoting these is not wording.
  const corpus = [opts.doc, briefToText(opts.brief), ...opts.transcript.filter((m) => m.role === 'writer' || m.research).map((m) => m.text)].join('\n')
  const clean = (s: string) => (s && !offersWording(corpus, s) ? s : '')
  const passes = (Array.isArray(raw?.passes) ? raw.passes : [])
    .flatMap((p): PlanPass[] => {
      const o = p as Record<string, unknown> | null
      const label = clean(str(o?.label))
      const points = (Array.isArray(o?.points) ? o.points : [])
        .flatMap((x): LetterPoint[] => {
          const q = x as Record<string, unknown> | null
          const text = clean(str(q?.text))
          if (!text) return []
          const quotes = (Array.isArray(q!.quotes) ? q!.quotes : []).filter((s): s is string => typeof s === 'string' && s.trim() !== '' && findQuote(opts.doc, s) !== null)
          return [{ text, quotes, reader: parseReader(q!.reader) }]
        })
        .slice(0, MAX_POINTS)
      return label && points.length ? [{ label, focus: clean(str(o!.focus)) || label, points }] : []
    })
    .slice(0, MAX_PLAN_PASSES)
  if (!passes.length) throw new Error('Stet could not plan the passes')
  // A nudge is about a part the brief has; with no brief there is nothing to point to.
  const filled = (part: BriefNudge['part']) => !!opts.brief && (part === 'flow' ? opts.brief.flow.some((s) => s.trim()) : opts.brief[part].trim() !== '')
  const brief = (Array.isArray(raw?.brief) ? raw.brief : []).flatMap((b): BriefNudge[] => {
    const o = b as Record<string, unknown> | null
    const part = PARTS.find((x) => x === o?.part)
    const text = clean(str(o?.text))
    return part && text && filled(part) ? [{ part, text }] : []
  })
  const rewrite = raw?.rewrite === true ? clean(str(raw.rewriteWhy)) : ''
  const plan: Plan = {
    id: Math.random().toString(36).slice(2, 10),
    why: clean(str(raw?.why)),
    passes,
    brief: brief.filter((b, i) => brief.findIndex((x) => x.part === b.part) === i),
    rewrite: rewrite || null,
  }
  const reply = clean(str(raw?.reply)) || `Here's a plan: ${passes.length} ${passes.length === 1 ? 'pass' : 'passes'}.`
  return { role: 'reader', text: reply, plan }
}

/** The plan Stet proposed last in a talk, if any. */
export const latestPlan = (transcript: DiscussionMessage[]): Plan | null => [...transcript].reverse().find((m) => m.plan)?.plan ?? null
