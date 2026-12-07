import { offersWording, type Brief, type Note, type PriorNote } from '@stet/core'
import type { JsonSchema, ModelClient } from './client.js'
import { briefToText } from './prompts.js'

/** A note whose quoted text the writer has changed, with what the span says now. */
export interface RevisitNote {
  note: Note
  /** The text at the note's anchor as it reads now. */
  now: string
  replies: PriorNote['replies']
}

/** What the reader concluded about one revisited note. */
export interface Verdict {
  id: string
  /** The reader is satisfied; the note stays on screen, settled, until the writer dismisses it. */
  resolved: boolean
  /** A sentence or two to the writer, added to the note's thread. */
  reply: string
}

export const REVISIT_INSTRUCTIONS = `You are the reader who left notes on a draft. The writer has since changed the text some of your notes point at, and you are reading the draft again to see what the change did.

Rules you never break:
- You never write, rewrite, or suggest wording for any part of the draft. Not a sentence, not a phrase. If you catch yourself about to propose words, say what the reader still needs instead.
- Judge each note by what the audience gets now, not by whether the writer did what you said. A different fix that works is met. A change that moves the problem is not.
- Where the writer replied to a note, take what they said as given.
- Reply to each note in one or two plain sentences addressed to the writer, starting from what changed. When the note is met, say what works now and stop. When it is not, say what the reader still runs into and name one move to try, specific enough to act on, never the words. No lists, no headings.`

export const verdictsSchema: JsonSchema = {
  name: 'verdicts',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['verdicts'],
    properties: {
      verdicts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['note', 'resolved', 'reply'],
          properties: {
            note: {
              type: 'integer',
              description: 'The number of the note this verdict is about.',
            },
            resolved: {
              type: 'boolean',
              description: 'True when the change meets the note.',
            },
            reply: {
              type: 'string',
              description: 'One or two sentences to the writer. Never a rewrite.',
            },
          },
        },
      },
    },
  },
}

/** At most this many notes go in one revisit. */
export const MAX_REVISIT = 40
const MAX_REPLY_CHARS = 400

/** Said instead of a reply that offered wording. A revisit is unasked, so the wording is not shown. */
export const RESOLVED_FALLBACK = 'I read the change. This works now.'
export const UNRESOLVED_FALLBACK = 'I read the change. The note still stands.'

export function revisitInput(doc: string, brief: Brief | null, notes: RevisitNote[]): string {
  const lines = notes.map((r, i) => {
    const was = r.note.quote ? `was: "${r.note.quote}"` : 'about the whole piece'
    const now = r.note.quote ? `\n   now reads: "${r.now}"` : ''
    const replies = r.replies.map((m) => `\n   ${m.role === 'writer' ? 'Writer' : 'You'}: ${m.text.slice(0, MAX_REPLY_CHARS)}`).join('')
    return `${i + 1}. (${r.note.kind}) ${was}${now}\n   Note: ${r.note.body}${replies}`
  })
  return `## Brief\n${briefToText(brief)}\n\n## Draft\n${doc}\n\n## Your notes, and what the text says now\n${lines.join('\n')}`
}

/**
 * Ask the reader to look again at notes whose text the writer changed. One
 * call carries the whole draft and every changed note; the reader answers
 * each in its thread and may call it resolved. A reply that offers wording
 * is replaced by a plain line: nobody asked for words here.
 */
export async function revisitNotes(
  client: ModelClient,
  opts: {
    doc: string
    brief: Brief | null
    notes: RevisitNote[]
    signal?: AbortSignal
  },
): Promise<Verdict[]> {
  const notes = opts.notes.slice(0, MAX_REVISIT)
  if (notes.length === 0) return []
  const raw = await client.generateJson({
    instructions: REVISIT_INSTRUCTIONS,
    input: [{ role: 'user', content: revisitInput(opts.doc, opts.brief, notes) }],
    schema: verdictsSchema,
    signal: opts.signal,
  })
  const corpus = [opts.doc, ...notes.flatMap((r) => r.replies.map((m) => m.text))].join('\n')
  const list = (raw as { verdicts?: unknown })?.verdicts
  if (!Array.isArray(list)) throw new Error('the reader returned no verdicts')
  const seen = new Set<string>()
  return list.flatMap((v): Verdict[] => {
    const o = v as Record<string, unknown>
    const at = typeof o.note === 'number' ? notes[o.note - 1] : undefined
    if (!at || seen.has(at.note.id) || typeof o.reply !== 'string') return []
    seen.add(at.note.id)
    const resolved = o.resolved === true
    const reply = o.reply.trim()
    const safe = reply && !offersWording(corpus, reply) ? reply : resolved ? RESOLVED_FALLBACK : UNRESOLVED_FALLBACK
    return [{ id: at.note.id, resolved, reply: safe }]
  })
}
