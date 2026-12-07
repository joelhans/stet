import { findQuote, offersWording, type Brief, type LetterPoint } from '@stet/core'
import type { JsonSchema, ModelClient } from './client.js'
import { briefToText } from './prompts.js'

/** The most points one person's feedback becomes; past this the rest of what they said waits for another pass. */
export const MAX_FEEDBACK_POINTS = 8

export const FEEDBACK_INSTRUCTIONS = `A writer got feedback on their draft from another person and pasted it here. Split it into the separate things that person asked for, so the writer can work through them one at a time.

Rules you never break:
- You are sorting someone else's feedback, not giving your own. Never add a concern they did not raise, never drop one they did, never judge whether they are right, and never soften or sharpen what they said.
- Keep their order. One point per separate request: a correction of fact, a part to expand, an angle to decide on, something they looked for and could not find. Praise and pleasantries are not points.
- Each point is one sentence of at most about eighteen words, addressed to the writer, that leads with what to do (correct, expand, decide, add, cut, check), in the reviewer's sense of it. Name the reviewer's reason in a few words when they gave one. Their words are shown above the points, so never restate their examples or questions at length. Never write wording for the draft.
- For each point, copy the passages of the draft it bears on, verbatim (exactly, including punctuation; a sentence or a phrase), in the order to work them. Give none when it is about the piece as a whole or about something the draft does not have yet.
- rewrite: true only when the feedback, taken as a whole, asks for a different piece rather than changes to this one: a new structure, a new telling, a new angle the whole draft would have to be rebuilt around. Changes in places, however many, are not a rewrite. When true, say why in one sentence in why, in the reviewer's sense and naming them (like "Theo is asking for a new telling, a story of what you learned, not fixes in four places."), never wording for the draft; otherwise leave why empty. Split the points either way.`

export const feedbackSchema: JsonSchema = {
  name: 'feedback_points',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['points', 'rewrite', 'why'],
    properties: {
      rewrite: { type: 'boolean', description: 'True only when the feedback asks for a different piece, not changes to this one.' },
      why: { type: 'string', description: 'When rewrite is true, one sentence on why, naming the reviewer; otherwise empty. Never wording for the draft.' },
      points: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'quotes'],
          properties: {
            text: { type: 'string', description: "One sentence of at most about eighteen words, leading with what to do, faithful to the reviewer. Never wording for the draft." },
            quotes: { type: 'array', items: { type: 'string' }, description: 'Verbatim passages of the draft this point bears on, or none.' },
          },
        },
      },
    },
  },
}

/** A person's feedback, split: their points in order, and when it asks for a different piece rather than changes, why (one sentence). */
export interface SplitFeedback {
  points: LetterPoint[]
  rewrite: string | null
}

/**
 * Split a person's pasted feedback into points for a Shape pass, in their
 * order, each with the passages of the draft it bears on. Stet sorts the
 * feedback and does not judge it or add its own. A passage the writer never
 * wrote is dropped and its point kept; a point that hands the writer
 * wording nobody wrote (not the draft, not the reviewer) is dropped. When
 * the feedback asks for a new draft, `rewrite` says why; a reason that hands
 * over wording is dropped, and with it the suggestion.
 */
export async function splitFeedback(
  client: ModelClient,
  opts: { name: string; feedback: string; doc: string; brief: Brief | null; signal?: AbortSignal },
): Promise<SplitFeedback> {
  const raw = (await client.generateJson({
    instructions: FEEDBACK_INSTRUCTIONS,
    input: [
      {
        role: 'user',
        content: `## Brief\n${briefToText(opts.brief)}\n\n## What ${opts.name.trim() || 'the reviewer'} said\n${opts.feedback.trim()}\n\n## Draft\n${opts.doc}`,
      },
    ],
    schema: feedbackSchema,
    signal: opts.signal,
  })) as { points?: unknown; rewrite?: unknown; why?: unknown } | null
  if (!Array.isArray(raw?.points)) throw new Error('Stet could not split the feedback')
  const corpus = [opts.doc, opts.feedback].join('\n')
  const why = raw.rewrite === true && typeof raw.why === 'string' ? raw.why.trim() : ''
  const points = raw.points
    .flatMap((p): LetterPoint[] => {
      const o = p as Record<string, unknown> | null
      const text = typeof o?.text === 'string' ? o.text.trim() : ''
      if (!text || offersWording(corpus, text)) return []
      const quotes = (Array.isArray(o!.quotes) ? o!.quotes : []).filter((q): q is string => typeof q === 'string' && q.trim() !== '' && findQuote(opts.doc, q) !== null)
      return [{ text, quotes }]
    })
    .slice(0, MAX_FEEDBACK_POINTS)
  return { points, rewrite: why && !offersWording(corpus, why) ? why : null }
}
