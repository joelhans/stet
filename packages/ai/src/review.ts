import type { Brief } from '@stet/core'
import type { JsonSchema, ModelClient } from './client.js'
import { briefToText } from './prompts.js'

/**
 * Where a reviewer's comment on a pull request is worked: `shape` joins
 * their person's pass (the big picture, worked point by point); `clarity`
 * and `copy` stay anchored notes at Line on the line they commented on.
 */
export type ReviewSort = 'shape' | 'clarity' | 'copy'

/** A line comment from the post's pull request: the words it was left on and what the reviewer said. */
export interface LineComment {
  id: string
  login: string
  quote: string
  body: string
}

export const REVIEW_SORT_INSTRUCTIONS = `People reviewing a draft left comments on lines of it in a pull request. Sort each comment by the kind of feedback it is, so the writer can work the big picture and the line-level details at different times.

- shape: the comment is about the piece as a whole or a large part of it, even though it sits on one line: why it exists, who it is for, its argument, its order, its angle, its telling, what it should add or cut, how it comes across ("this reads more like a body of evidence than a story").
- copy: an error a copy editor would mark in the words it sits on: a typo, spelling, grammar, punctuation, a term written two ways, a link or a name that is wrong.
- clarity: anything else about the specific words it sits on: a sentence that is unclear, a fact or number to check, a claim to support, wording the reviewer would change.

Sort every comment by its id, once. You are only sorting: never judge the comment or reword it.`

export const reviewSortSchema: JsonSchema = {
  name: 'review_sort',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['comments'],
    properties: {
      comments: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'kind'],
          properties: {
            id: { type: 'string' },
            kind: { type: 'string', enum: ['shape', 'clarity', 'copy'] },
          },
        },
      },
    },
  },
}

/**
 * Sort reviewers' line comments into Shape (their pass) or Line (a note of
 * kind clarity or copy). The model returns only ids and kinds, so nothing
 * it says reaches the writer. A comment it leaves out, or sorts into a
 * kind it does not know, stays where GitHub put it: a clarity note on its line.
 */
export async function sortReview(
  client: ModelClient,
  opts: { comments: LineComment[]; brief: Brief | null; signal?: AbortSignal },
): Promise<Record<string, ReviewSort>> {
  const out: Record<string, ReviewSort> = Object.fromEntries(opts.comments.map((c) => [c.id, 'clarity' as const]))
  if (opts.comments.length === 0) return out
  const list = opts.comments.map((c) => `### ${c.id} (from ${c.login})\nOn: "${c.quote.trim()}"\n${c.body.trim()}`).join('\n\n')
  const raw = (await client.generateJson({
    instructions: REVIEW_SORT_INSTRUCTIONS,
    input: [{ role: 'user', content: `## Brief\n${briefToText(opts.brief)}\n\n## Comments\n${list}` }],
    schema: reviewSortSchema,
    signal: opts.signal,
  })) as { comments?: unknown } | null
  for (const c of Array.isArray(raw?.comments) ? raw.comments : []) {
    const o = c as Record<string, unknown> | null
    if (typeof o?.id === 'string' && o.id in out && (o.kind === 'shape' || o.kind === 'clarity' || o.kind === 'copy')) out[o.id] = o.kind
  }
  return out
}
