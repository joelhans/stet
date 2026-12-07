import { offersWording, type Brief } from '@stet/core'
import type { JsonSchema, ModelClient } from './client.js'
import { briefToText } from './prompts.js'

export const BRIEF_FIELDS = ['purpose', 'audience', 'promise', 'flow'] as const
export type BriefField = (typeof BRIEF_FIELDS)[number]

/** The reader's one question about one part of the brief. */
export interface BriefQuestion {
  field: BriefField
  text: string
}

export const BRIEF_INSTRUCTIONS = `You are the reader who will read a draft on behalf of its audience. Before you read it, the writer has told you what the piece is for: why it exists, who it is for, what they walk away with, and how it flows. You are checking that brief is something you can read the draft against.

Rules you never break:
- You never write the brief or any part of it. Not a phrase, not an example, not a suggested answer. You ask; the writer answers in their own words.
- Ask at most one question about each part, and only where the answer would change how you read the draft: a purpose that names a topic instead of a reason (what changes once someone has read it?), an audience too broad to judge against (two readers in it would want different things), a promise that does not follow from the purpose, a flow that never delivers the promise or has a beat that serves nothing. When the draft is given, ask where the brief and the draft disagree.
- A question is one sentence of at most twenty-five words, addressed to the writer. No preamble, no praise.
- Ask nothing about a part the writer left empty.
- Return no questions when the brief is ready to read against. It only has to be good enough to read the draft against, not complete or polished; never ask for more detail for its own sake. Most good briefs get none or one.`

export const briefQuestionsSchema: JsonSchema = {
  name: 'brief_questions',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['questions'],
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['field', 'question'],
          properties: {
            field: { type: 'string', enum: [...BRIEF_FIELDS] },
            question: { type: 'string', description: 'One sentence to the writer. A question, never wording for the brief.' },
          },
        },
      },
    },
  },
}

const filled = (brief: Brief, field: BriefField) => (field === 'flow' ? brief.flow.length > 0 : brief[field].trim() !== '')

/**
 * The reader's questions about the brief itself, before it reads the draft
 * against it: at most one per part, never about an empty part, and never
 * one that offers wording of its own (a quoted span the writer never wrote
 * is dropped, as a rewrite of a note would be). The draft goes along when
 * there is one, so the reader can ask where the two disagree.
 */
export async function reviewBrief(client: ModelClient, opts: { brief: Brief; doc: string; signal?: AbortSignal }): Promise<BriefQuestion[]> {
  const draft = opts.doc.trim()
  const raw = await client.generateJson({
    instructions: BRIEF_INSTRUCTIONS,
    input: [{ role: 'user', content: `## Brief\n${briefToText(opts.brief)}\n\n## Draft\n${draft || '(nothing written yet)'}` }],
    schema: briefQuestionsSchema,
    signal: opts.signal,
  })
  const list = (raw as { questions?: unknown })?.questions
  if (!Array.isArray(list)) return []
  const corpus = `${draft}\n${briefToText(opts.brief)}`
  const out: BriefQuestion[] = []
  for (const q of list) {
    const field = (q as { field?: unknown })?.field
    const text = typeof (q as { question?: unknown })?.question === 'string' ? (q as { question: string }).question.trim() : ''
    if (!BRIEF_FIELDS.includes(field as BriefField) || !text) continue
    if (!filled(opts.brief, field as BriefField) || out.some((o) => o.field === field) || offersWording(corpus, text)) continue
    out.push({ field: field as BriefField, text })
  }
  return out
}
