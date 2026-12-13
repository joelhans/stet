import { findQuote, offersWording, MAX_POINTS, type Brief, type ReaderName } from '@stet/core'
import type { JsonSchema, ModelClient } from './client.js'
import { attribution, briefToText, guideToText } from './prompts.js'
import { parseReader, readerSchema } from './schemas.js'

/** How the new draft did on one ask of the feedback it answers. */
export type DraftVerdict = 'met' | 'partly' | 'not'

/** One thing the feedback asked for, and how the new draft did on it, with where (verbatim, in the new draft). */
export interface Answered {
  ask: string
  verdict: DraftVerdict
  quotes: string[]
}

/** Something the comparison found: what it is, and where (verbatim, in the draft it names). */
export interface Finding {
  text: string
  quotes: string[]
}

/** A point to work on the new draft: where it lands there (`quotes`), and for something lost, where it was in the old one (`was`). */
export interface ComparePoint extends Finding {
  was: string[]
  reader?: ReaderName
}

/** The comparison letter: the new draft read against the last one and the feedback it answers. */
export interface Comparison {
  score: number
  summary: string
  answered: Answered[]
  lost: Finding[]
  added: Finding[]
  points: ComparePoint[]
}

/** The most new problems a comparison names; it is about the rewrite, not a fresh critique. */
export const MAX_ADDED = 3
/** The most points a comparison gives: everything not met, lost, or new, but still one pass. */
export const MAX_COMPARE_POINTS = MAX_POINTS + 2

/** The feedback a new draft answers: one of Stet's letters on the old draft, or what a person said. */
export type Yardstick =
  | { kind: 'stet'; score: number; summary: string; works: string[]; points: { text: string; status: 'open' | 'done' }[] }
  | { kind: 'person'; name: string; said: string }
  | { kind: 'plan'; why: string; passes: { label: string; points: string[] }[] }

export const COMPARE_INSTRUCTIONS = `A writer rewrote their draft in answer to feedback. You are the reader who judges the rewrite: read the old draft and the new one on behalf of the intended audience, against the brief and the feedback the new draft answers, and say how the rewrite went.

Rules you never break:
- You never write, rewrite, or suggest wording for either draft. Not a sentence, not a phrase. Say what the reader runs into and the move to try, never the words.
- The voice is the writer's, and so is their sense of their reader.
- This is a Shape read: the big picture, what the piece says and in what order. Typos, grammar, spelling, stray dates, and sentence polish belong to the later Line step; leave them out of answered, lost, added, and points, unless the feedback itself asked for them.
- Judge the new draft for what it is now, not for how much changed. A rewrite can be bolder and weaker, or smaller and better.

Report:
- score: a whole number out of five for the new draft (1 interchangeable copy; 2 some substance, still generic or centered on the author; 3 recognizably on its principles but uneven, a major gap remains; 4 strong for this audience and format, one specific change would improve it; 5 distinctly itself for its audience and purpose). A 5 has no points.
- summary: one sentence, under twenty-five words, on what the rewrite changed for the reader.
- answered: each separate thing the feedback asked for, in the feedback's order, one short sentence leading with the ask (in the reviewer's sense, never softened), with a verdict: met, partly, or not. Give the passages of the new draft that bear on it, verbatim. A person's praise is not an ask; a letter's point already done on the old draft is still an ask.
- lost: what the old draft did well (the letters' "what works", or what you see) that the new draft no longer does, each one short sentence, with the old draft's passages verbatim. Nothing lost: none.
- added: at most ${MAX_ADDED} problems the new draft has that the old one did not, each one short sentence, with the new draft's passages verbatim. Not a fresh critique: only what the rewrite introduced.
- points: what to work next on the new draft, in the order to work it, at most ${MAX_COMPARE_POINTS}: every ask not met or partly met, everything lost, every new problem. Each is one sentence of about eighteen words that leads with the move and says what it gains the reader. Give quotes (passages of the new draft, verbatim) and was (passages of the old draft it recalls, verbatim, for something lost; otherwise none).
- Copy every passage exactly, including punctuation; a sentence or a phrase. Old-draft passages only in lost and was; new-draft passages everywhere else.

${attribution('set reader on each point.')}`

const finding = (old: boolean) => ({
  type: 'object',
  additionalProperties: false,
  required: ['text', 'quotes'],
  properties: {
    text: { type: 'string', description: 'One short sentence. Never wording for the draft.' },
    quotes: { type: 'array', items: { type: 'string' }, description: `Verbatim passages of the ${old ? 'old' : 'new'} draft.` },
  },
})

export const compareSchema: JsonSchema = {
  name: 'draft_comparison',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['score', 'summary', 'answered', 'lost', 'added', 'points'],
    properties: {
      score: { type: 'integer', minimum: 1, maximum: 5, description: 'The new draft, out of five.' },
      summary: { type: 'string', description: 'One sentence on what the rewrite changed for the reader.' },
      answered: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['ask', 'verdict', 'quotes'],
          properties: {
            ask: { type: 'string', description: 'What the feedback asked, one short sentence.' },
            verdict: { type: 'string', enum: ['met', 'partly', 'not'] },
            quotes: { type: 'array', items: { type: 'string' }, description: 'Verbatim passages of the new draft.' },
          },
        },
      },
      lost: { type: 'array', items: finding(true) },
      added: { type: 'array', maxItems: MAX_ADDED, items: finding(false) },
      points: {
        type: 'array',
        maxItems: MAX_COMPARE_POINTS,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'quotes', 'was', 'reader'],
          properties: {
            text: { type: 'string', description: 'One sentence leading with the move. Never wording.' },
            quotes: { type: 'array', items: { type: 'string' }, description: 'Verbatim passages of the new draft.' },
            was: { type: 'array', items: { type: 'string' }, description: 'Verbatim passages of the old draft it recalls, or none.' },
            reader: readerSchema,
          },
        },
      },
    },
  },
}

/** The feedback a new draft answers, as the model reads it. */
export const yardstickText = (y: Yardstick): string =>
  y.kind === 'person'
    ? `### What ${y.name} said\n${y.said}`
    : y.kind === 'plan'
      ? `### The plan you and the writer agreed on for a rewrite\n${y.why}\n${y.passes.map((p, i) => `Pass ${i + 1} · ${p.label}\n${p.points.map((x) => `- ${x}`).join('\n')}`).join('\n')}`
      : `### Your letter on the old draft (score ${y.score} of 5)\n${y.summary}\nWhat works:\n${y.works.map((w) => `- ${w}`).join('\n') || '- (none listed)'}\nPoints:\n${y.points.map((p) => `- [${p.status}] ${p.text}`).join('\n') || '- (none)'}`

/**
 * Read the new draft against the last one and the feedback it answers, in
 * one call. A passage not found in the draft it should come from is dropped
 * and its item kept; an item that hands the writer wording nobody wrote
 * (neither draft, nor the feedback) is dropped. A 5 keeps no points.
 */
export async function compareDrafts(
  client: ModelClient,
  opts: { before: string; after: string; beforeN: number; afterN: number; answers: Yardstick[]; brief: Brief | null; guide?: string; signal?: AbortSignal },
): Promise<Comparison> {
  const feedback = opts.answers.length ? opts.answers.map(yardstickText).join('\n\n') : 'None named: judge the rewrite on its own and against the brief.'
  const raw = (await client.generateJson({
    instructions: COMPARE_INSTRUCTIONS,
    input: [
      {
        role: 'user',
        content: `## Brief\n${briefToText(opts.brief)}${guideToText(opts.guide)}\n\n## The feedback the new draft answers\n${feedback}\n\n## Old draft (Draft ${opts.beforeN})\n${opts.before}\n\n## New draft (Draft ${opts.afterN})\n${opts.after}`,
      },
    ],
    schema: compareSchema,
    signal: opts.signal,
  })) as Record<string, unknown> | null
  const score = raw?.score
  if (!raw || typeof score !== 'number' || score < 1 || score > 5 || typeof raw.summary !== 'string') throw new Error('Stet could not compare the drafts')
  const corpus = [opts.before, opts.after, ...opts.answers.map((y) => (y.kind === 'person' ? y.said : ''))].join('\n')
  const clean = (text: unknown) => (typeof text === 'string' && text.trim() && !offersWording(corpus, text) ? text.trim() : null)
  const found = (doc: string, quotes: unknown) =>
    (Array.isArray(quotes) ? quotes : []).filter((q): q is string => typeof q === 'string' && q.trim() !== '' && findQuote(doc, q) !== null)
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((o) => o && typeof o === 'object') : [])
  const findings = (v: unknown, doc: string): Finding[] =>
    list(v).flatMap((o) => {
      const text = clean(o.text)
      return text ? [{ text, quotes: found(doc, o.quotes) }] : []
    })
  return {
    score: Math.round(score),
    summary: clean(raw.summary) ?? '',
    answered: list(raw.answered).flatMap((o) => {
      const ask = clean(o.ask)
      const verdict = o.verdict
      return ask && (verdict === 'met' || verdict === 'partly' || verdict === 'not') ? [{ ask, verdict, quotes: found(opts.after, o.quotes) }] : []
    }),
    lost: findings(raw.lost, opts.before),
    added: findings(raw.added, opts.after).slice(0, MAX_ADDED),
    points:
      score === 5
        ? []
        : list(raw.points)
            .flatMap((o) => {
              const text = clean(o.text)
              return text ? [{ text, quotes: found(opts.after, o.quotes), was: found(opts.before, o.was), reader: parseReader(o.reader) }] : []
            })
            .slice(0, MAX_COMPARE_POINTS),
  }
}
