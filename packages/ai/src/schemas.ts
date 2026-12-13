import { BRIEF_FIELDS, MAX_BRIEF_ASKS, MAX_POINTS, NOTE_KINDS, READERS, SEVERITIES, type Depth, type Draft, type Impression, type LetterPoint } from '@stet/core'
import type { JsonSchema } from './client.js'

export const readerSchema = { type: 'string', enum: [...READERS] }
// Require the field on new reads, but keep the feedback even if a name is missing or unknown.
export const parseReader = (value: unknown) => READERS.find((name) => name === value)

/** The notes the critic may return. Nothing in here can hold a rewrite of the piece. */
const notesSchema = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'severity', 'quote', 'body', 'reader'],
    properties: {
      kind: { type: 'string', enum: [...NOTE_KINDS] },
      severity: { type: 'string', enum: [...SEVERITIES] },
      quote: { type: 'string', description: 'Verbatim text from the draft this note is about. Empty string for the whole piece.' },
      body: { type: 'string', description: 'One or two sentences. An observation or a question for the writer. Never a rewrite.' },
      reader: readerSchema,
    },
  },
}

export const draftsSchema: JsonSchema = {
  name: 'notes',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['notes'],
    properties: { notes: notesSchema },
  },
}

/** What a Shape read returns: the critique letter, its points in the order to work them, and nothing else. No notes. */
export const impressionSchema: JsonSchema = {
  name: 'impression',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['score', 'summary', 'works', 'readingFor', 'unclear', 'points', 'label'],
    properties: {
      score: { type: 'integer', minimum: 1, maximum: 5, description: 'The score out of five for what this read is judging.' },
      summary: { type: 'string', description: 'One sentence: the impression the piece leaves at this depth.' },
      works: { type: 'array', items: { type: 'string' }, description: 'What already works and should survive revision. Short specifics; may be empty.' },
      readingFor: {
        type: 'string',
        description: 'Who you read the piece as being for and what they leave with, under twenty words, from the brief where the writer answered and the draft otherwise. Describes the reader and what the piece sets out to give them, never how well it does. Never wording for the draft.',
      },
      unclear: {
        type: 'array',
        maxItems: MAX_BRIEF_ASKS,
        description: `Questions to the writer about what the piece is for, only where the draft leaves it open and your feedback depends on the answer. At most ${MAX_BRIEF_ASKS}; usually none.`,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['field', 'question', 'quotes', 'reader'],
          properties: {
            field: { type: 'string', enum: [...BRIEF_FIELDS] },
            question: { type: 'string', description: 'One sentence to the writer, at most twenty-five words, saying what hangs on the answer. Never a suggested answer.' },
            quotes: { type: 'array', items: { type: 'string' }, description: 'Verbatim passages of the draft that leave it open. May be empty.' },
            reader: readerSchema,
          },
        },
      },
      points: {
        type: 'array',
        maxItems: MAX_POINTS,
        description: `What would most raise the score, in the order the writer should work it: at most ${MAX_POINTS}, fewer when fewer matter. Never wording.`,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'quotes', 'reader'],
          properties: {
            text: { type: 'string', description: 'One sentence that leads with the move: what to move, add, cut, show, or decide.' },
            quotes: {
              type: 'array',
              items: { type: 'string' },
              description: 'Verbatim passages of the draft this point bears on, in the order to work them. Empty when it is about the whole piece.',
            },
            reader: readerSchema,
          },
        },
      },
      label: {
        type: 'string',
        description: 'Two to five words naming what the writer asked for in this pass, in their terms. Empty when they asked for nothing in particular.',
      },
    },
  },
}

export function parseImpression(value: unknown, depth: Depth): Impression | null {
  const o = value as Record<string, unknown> | null
  const score = Math.round(Number(o?.score))
  if (!o || !(score >= 1 && score <= 5) || typeof o.summary !== 'string' || o.summary.trim() === '') return null
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim()) : [])
  const label = typeof o.label === 'string' ? o.label.trim() : ''
  const readingFor = typeof o.readingFor === 'string' ? o.readingFor.trim() : ''
  const points = (Array.isArray(o.points) ? o.points : []).flatMap((p): LetterPoint[] => {
    const x = p as Record<string, unknown> | null
    const text = typeof x?.text === 'string' ? x.text.trim() : ''
    return text ? [{ text, quotes: strings(x!.quotes), reader: parseReader(x!.reader) }] : []
  })
  // Questions about what the piece is for lead the points: the answer changes how the rest reads. One per part.
  const asks = (Array.isArray(o.unclear) ? o.unclear : []).flatMap((q): LetterPoint[] => {
    const x = q as Record<string, unknown> | null
    const field = x?.field as LetterPoint['brief']
    const text = typeof x?.question === 'string' ? x.question.trim() : ''
    return field && BRIEF_FIELDS.includes(field) && text ? [{ text, quotes: strings(x!.quotes), brief: field, reader: parseReader(x!.reader) }] : []
  })
  // The cap (MAX_BRIEF_ASKS) is the critic's, once it has dropped the questions it does not keep.
  const unique = asks.filter((a, i) => asks.findIndex((b) => b.brief === a.brief) === i)
  return {
    depth,
    score: score as Impression['score'],
    summary: o.summary.trim(),
    works: strings(o.works),
    points: [...unique, ...points.slice(0, MAX_POINTS)],
    ...(label ? { label } : {}),
    ...(readingFor ? { readingFor } : {}),
  }
}

export function parseDrafts(value: unknown): Draft[] {
  const notes = (value as { notes?: unknown })?.notes
  if (!Array.isArray(notes)) throw new Error('critic output has no notes array')
  return notes.flatMap((n): Draft[] => {
    const o = n as Record<string, unknown>
    const kind = o.kind as Draft['kind']
    const severity = o.severity as Draft['severity']
    if (!NOTE_KINDS.includes(kind) || !SEVERITIES.includes(severity)) return []
    if (typeof o.quote !== 'string' || typeof o.body !== 'string' || o.body.trim() === '') return []
    return [{ kind, severity, quote: o.quote, body: o.body.trim(), reader: parseReader(o.reader) }]
  })
}
