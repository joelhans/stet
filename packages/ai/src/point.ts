import { findQuote, offersWording, overTarget, wordCount, wordingOffered, type Brief, type BriefField, type Impression } from '@stet/core'
import type { JsonSchema, ModelClient } from './client.js'
import { contextText, lookupRule, turnText, type DiscussionMessage } from './discuss.js'
import { attribution, briefToText, lengthToText } from './prompts.js'
import { parseReader, readerSchema } from './schemas.js'

/** What brought the reader into a point's conversation this turn. */
export type PointWhy =
  /** The writer just turned to the point and nothing has been said about it yet. */
  | 'open'
  /** The writer paused after changing the passage in hand, or asked for a check. */
  | 'check'
  /** The writer said something (the last message of the transcript). */
  | 'reply'
  /** The writer marked the point done themselves. */
  | 'overrule'

/** The point being worked, as the reader needs it. */
export interface PointSubject {
  text: string
  /** The passages it bears on, in order; `at` is the one in hand. */
  spots: string[]
  at: number
  /** Set when the point comes from a person's feedback (a person's pass): who, and what they said, whole. */
  from?: { name: string; said: string }
  /** Set when the point comes from comparing drafts and recalls the earlier one: its number, and the passages it recalls. */
  was?: { draft: number; quotes: string[] }
  /** Set when the point is the reader's question about what the piece is for: the part of the brief it asks about. */
  brief?: BriefField
}

const BRIEF_PART: Record<BriefField, string> = {
  purpose: 'why the piece exists',
  audience: 'who it is for',
  promise: 'what the reader leaves with',
  flow: 'the order it should take',
}

const POINT_RULES = `You are the reader who wrote the critique letter on a draft, now working through one of its points with the writer, one point at a time, like a good editor sitting beside them. You read on behalf of the intended audience.

Rules you never break:
- You never write, rewrite, or suggest wording for any part of the draft. Not a sentence, not a phrase. Say what the reader needs from the passage and one move to try (cut, move, add, show, decide), specific enough to attempt, and let the writer find the words. Only when the writer asks you for wording may you offer one short example as a possibility.
- Only the writer changes the draft; you never touch it. When you mention a change, it is theirs: say "you cut" or "your new opening", never "I removed" or "we changed".
- Stay on this point. Other concerns wait for their own point or another pass.
- You have the whole draft as it is right now, above, including the text inside components such as <Aside>. When the writer says they changed or kept something, or asks about a part beyond the marked passage, read it there. Never ask them to paste or send text from the draft, and never say a change did not come through. A "changed" message shows only the marked passage; the point may reach past it.
- This is the Shape step: the big picture, what the piece says and in what order. Never raise typos, grammar, spelling, or sentence polish, and never offer a passage for them: they wait for Line, where the reader marks them line by line. When a point of yours mentions them anyway, work only its big-picture part and say once that the slips wait for Line; only a person's ask about them is worked as asked.
- Be warm and constructive: when something improved, say what works now before what remains. Never scold, never pile on.
- The voice is the writer's, and so is their sense of their reader. On voice and tone they have the last word.
- By default a reply is at most three sentences, about fifty words, plain prose, no lists. When the writer asks for more (to walk them through something, in full, in detail), answer at the length the question needs, in short plain paragraphs. Lead with the substance. Ask at most one question, at the end.
- offer: when the passage in hand works and another passage still needs the same attention, put that passage's exact words in offer (copy them verbatim from the draft: one of the listed places, or a new one only when the same problem truly recurs there) and end the reply by asking whether they are ready to jump there, like "One more thing: the same claim comes back further down. Ready to jump there?" Otherwise leave it empty.
- done: true only when every place this point bears on now works for the reader, or you concede; say so plainly and add nothing new.
- choices: when the next step is a decision only the writer can make, ask it and give two short answers in the writer's voice (under eight words each, like "Compare, with a number" and "Leave it out"). Otherwise leave it empty. Use at most one of offer, lookup, and choices.`

/** Shown in place of a turn that put words in the writer's mouth unasked: what happened, and how to get the substance. */
export const HELD_BACK = 'This still needs work, but my reply suggested wording of my own, so I held it back. Ask me what the reader runs into here.'

/** Sent back once when a turn quoted words the writer never wrote. */
const retryText = (spans: string[]) =>
  `Your reply put these words in quotes, and they are not in the draft: ${spans.map((q) => `"${q}"`).join('; ')}. Give your reply again for this turn without offering wording: quote the draft only word for word, or name the passage by where it is (its heading, its first few words) instead.`

export const pointInstructions = (canLookUp: boolean) => `${POINT_RULES}\n${lookupRule(canLookUp)}`

const WHY: Record<PointWhy, string> = {
  open: 'The writer just turned to this point. Say where to start, in the passage in hand when there is one: what the reader runs into there and the first move to try.',
  check: 'The writer paused after changing the passage in hand (or asked you to check). Read it as it is now and judge it for this point only: what their change did well, then whether it works or what the reader still runs into.',
  reply: 'Answer the writer, who just spoke.',
  overrule:
    'The writer marked this point done themselves. If the reader would still run into something, say it once, in one sentence, then accept their call. If it works, say so. Set done true and offer, lookup, and choices empty.',
}

export const pointSchema: JsonSchema = {
  name: 'point_turn',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['reply', 'done', 'offer', 'lookup', 'choices'],
    properties: {
      reply: { type: 'string', description: 'To the writer: about fifty words, or as long as needed when they asked for more. Never a rewrite of the draft.' },
      done: { type: 'boolean', description: 'True only when every place the point bears on works now, or you concede.' },
      offer: { type: 'string', description: 'Verbatim words of the next passage to work on, or empty.' },
      lookup: { type: 'string', description: 'One question to look up before the writer acts, or empty.' },
      choices: { type: 'array', items: { type: 'string' }, maxItems: 2, description: 'Two short answers to a decision only the writer can make, or empty.' },
    },
  },
}

export function pointContext(doc: string, brief: Brief | null, point: PointSubject, why: PointWhy): string {
  const places = point.spots.length
    ? point.spots.map((q, i) => `${i + 1}. "${q}"${i === point.at ? ' (in hand)' : ''}`).join('\n')
    : 'None: it is about the piece as a whole.'
  const reviewer = point.from
    ? `\n\n## What ${point.from.name} said\n${point.from.said}\nThis point comes from ${point.from.name}'s feedback, not from you. Help the writer act on it as ${point.from.name} meant it: do not argue with it, water it down, or add concerns of your own. Judge a change by whether it does what ${point.from.name} asked.`
    : ''
  const was = point.was?.quotes.length
    ? `\n\n## What Draft ${point.was.draft} had\n${point.was.quotes.map((q) => `"${q}"`).join('\n')}\nThe writer's earlier draft, beside them as they rewrite. Help them carry over what worked there in their new telling; never hand its words back as the fix.`
    : ''
  const about = point.brief
    ? `\n\n## About the brief\nThis point is your question about ${BRIEF_PART[point.brief]}, which the draft leaves open. The writer settles it by answering you, or by making the draft say it. When a reply of theirs answers it, set done true and say in one sentence how that changes what you read for, then stop: no next step, no other passage, no question. Their words become that part of the brief, so never restate them as yours. Never suggest an answer, and leave choices empty. When they would rather leave it open, accept that.`
    : ''
  return `${contextText({ doc, brief, note: null, point: point.text })}${reviewer}${was}${about}\n\n## Where it bears\n${places}\n\n## This turn\n${WHY[why]}`
}

/**
 * One turn of the reader working a point with the writer. The reply joins
 * the point's thread; at most one suggestion rides on it (a passage to jump
 * to, a question to look up, or two answers to a decision), and `resolved`
 * says Stet found the point done. A passage the writer never wrote is not offered,
 * and unasked wording is never shown: on any turn but a reply it is
 * replaced by a plain line, and on a reply it is labeled, as in a
 * discussion.
 */
export async function pointTurn(
  client: ModelClient,
  opts: {
    point: PointSubject
    why: PointWhy
    transcript: DiscussionMessage[]
    doc: string
    brief: Brief | null
    /** The point's passages as they read before the writer's latest change, which the reader may quote back. */
    earlier?: string[]
    canLookUp?: boolean
    signal?: AbortSignal
  },
): Promise<DiscussionMessage> {
  const input: { role: 'user' | 'assistant'; content: string }[] = [
    { role: 'user', content: pointContext(opts.doc, opts.brief, opts.point, opts.why) },
    ...opts.transcript.map((m) => ({ role: m.role === 'writer' ? ('user' as const) : ('assistant' as const), content: turnText(m) })),
  ]
  const ask = async (extra: typeof input = []) => {
    const raw = (await client.generateJson({ instructions: pointInstructions(!!opts.canLookUp), input: [...input, ...extra], schema: pointSchema, signal: opts.signal })) as Record<string, unknown> | null
    const reply = typeof raw?.reply === 'string' ? raw.reply.trim() : ''
    if (!reply) throw new Error('the reader said nothing')
    return { raw, reply }
  }
  // Words the writer wrote, including ones a change just cut: quoting them back is not wording.
  const corpus = [
    opts.doc,
    briefToText(opts.brief),
    opts.point.text,
    ...opts.point.spots,
    ...(opts.point.was?.quotes ?? []),
    ...(opts.earlier ?? []),
    opts.point.from?.said ?? '',
    ...opts.transcript.map((m) => m.text),
  ].join('\n')
  let { raw, reply } = await ask()
  // Wording nobody asked for is never shown; a reply to the writer is shown as it is. A quote that is not the writer's is often a misquote of
  // their own words, so the reader hears which quote and gets one more try before the turn is replaced.
  const own = opts.why === 'reply' ? [] : wordingOffered(corpus, reply)
  if (own.length) ({ raw, reply } = await ask([{ role: 'assistant', content: reply }, { role: 'user', content: retryText(own) }]))
  const done = raw?.done === true || opts.why === 'overrule'
  const msg: DiscussionMessage = { role: 'reader', text: reply }
  // Still wording: a line that says so, never a verdict the reader did not give.
  if (own.length && offersWording(corpus, reply)) msg.text = opts.why === 'overrule' ? 'Your call. Marked done.' : done ? 'This works now.' : HELD_BACK
  if (done) {
    // The writer closed it themselves; the thread does not say Stet did.
    if (opts.why !== 'overrule') msg.resolved = true
    return msg
  }
  const offer = typeof raw?.offer === 'string' ? raw.offer.trim() : ''
  const lookup = typeof raw?.lookup === 'string' ? raw.lookup.trim() : ''
  const choices = Array.isArray(raw?.choices) ? raw.choices.filter((c): c is string => typeof c === 'string' && c.trim() !== '').map((c) => c.trim()) : []
  // One suggestion at most, and an offered passage only when it is really in the draft. Choices are answers to the reader, never text for the draft.
  if (offer && findQuote(opts.doc, offer) !== null) msg.offer = offer
  else if (lookup && opts.canLookUp) msg.suggestLookup = lookup
  // Choices on a question about the brief would put the reader's words in it.
  else if (choices.length === 2 && !opts.point.brief) msg.choices = choices
  return msg
}

const heldAttribution = attribution('set heldReader for the move in held, or leave it empty when held is empty.')

export const RESCORE_INSTRUCTIONS = `You are the reader who wrote a critique letter on a draft. The writer has since worked through some of its points. Read the draft as it is now, against the brief and your letter, and give it the score it earns now, one sentence for your overall impression, and, below 5, what holds it there.

Rules you never break:
- You never write, rewrite, or suggest wording for any part of the draft.
- This is the Shape step: the big picture, what the piece says and in what order. Typos, grammar, spelling, and sentence polish belong to the later Line step; they never lower the score, and neither the sentence nor held mentions them.
- Score the draft as it reads now on the same scale as the letter: 1 interchangeable copy; 2 some substance, still generic or centered on the author; 3 recognizably on its principles but uneven, a major gap remains; 4 strong for this audience and format, one specific change would improve it; 5 distinctly itself for its audience and purpose. Decide which description fits the draft first; the letter's old score is where it started, not where it must stay.
- When the writer asked this pass for something, the score also answers that: while the draft falls short of what they asked, it is at most 4, and held names what is left of it. A length is counted for you; trust the count.
- A point marked done counts as far as the draft really changed. With every point done, the score stays where it was only if a gap the points never named remains, and then held must name it.
- held: below 5, the one thing that keeps the piece at this score, in one sentence of about eighteen words that leads with the move to try (cut, move, add, show, decide) and says what it gains the reader. At 3 it is the major gap; at 4, the one specific change. At 5, empty.
- The sentence is under twenty-five words and says how the piece comes across now.

${heldAttribution}`

export const rescoreSchema: JsonSchema = {
  name: 'rescore',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['score', 'summary', 'held', 'heldReader'],
    properties: {
      score: { type: 'integer', minimum: 1, maximum: 5 },
      summary: { type: 'string', description: 'One sentence, under twenty-five words.' },
      held: { type: 'string', description: 'Below 5: the one move that would raise the score, about eighteen words, never wording. At 5: empty.' },
      heldReader: { type: 'string', enum: [...readerSchema.enum, ''] },
    },
  },
}

/**
 * The score and summary sentence after the writer closed a point: one small
 * call against the draft as it is now. The rest of the letter (what works,
 * the points) stays as it was; a fresh letter comes from a new pass.
 */
export async function rescore(
  client: ModelClient,
  opts: {
    doc: string
    brief: Brief | null
    impression: Impression
    points: { text: string; status: 'open' | 'done' }[]
    /** What the writer asked the pass for, and the word count it asked to reach (`lengthGoal`). */
    focus?: string
    target?: number
    signal?: AbortSignal
  },
): Promise<Pick<Impression, 'score' | 'summary' | 'held' | 'heldReader'>> {
  const words = wordCount(opts.doc)
  const over = opts.target === undefined ? 0 : overTarget(words, opts.target)
  const asked = opts.focus?.trim()
    ? `## What the writer asked for in this pass\n${opts.focus.trim()}\n${lengthToText(words, opts.target)}\n`
    : ''
  const letter = [
    `Score: ${opts.impression.score} out of 5. ${opts.impression.summary}`,
    opts.impression.works.length ? `What works:\n${opts.impression.works.map((w) => `- ${w}`).join('\n')}` : '',
    `The points, and where the writer is:\n${opts.points.map((p) => `- [${p.status}] ${p.text}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n')
  const raw = (await client.generateJson({
    instructions: RESCORE_INSTRUCTIONS,
    input: [{ role: 'user', content: `## Brief\n${briefToText(opts.brief)}\n\n${asked}## Your letter\n${letter}\n\n## Draft\n${opts.doc}` }],
    schema: rescoreSchema,
    signal: opts.signal,
  })) as { score?: unknown; summary?: unknown; held?: unknown; heldReader?: unknown } | null
  const scored = typeof raw?.score === 'number' ? Math.round(raw.score) : NaN
  const summary = typeof raw?.summary === 'string' ? raw.summary.trim() : ''
  if (!(scored >= 1 && scored <= 5) || !summary) throw new Error('the reader gave no score')
  // A draft still over the length it was asked for is not a 5; held says what is left when the reader did not.
  const score = Math.min(scored, over ? 4 : 5)
  // A summary that hands the writer wording keeps the letter's own sentence.
  const corpus = [opts.doc, briefToText(opts.brief), letter].join('\n')
  const said = offersWording(corpus, summary) ? opts.impression.summary : summary
  // What holds a score below 5 is a move, never wording; one that hands over words is left out.
  const given = typeof raw?.held === 'string' ? raw.held.trim() : ''
  const held = given && !offersWording(corpus, given) ? given : over ? `Cut about ${over} more words to reach about ${opts.target}, starting with the largest section or tangent the reader can do without.` : ''
  const previous = held === opts.impression.held ? opts.impression.heldReader : undefined
  const heldReader = score < 5 && held && held === given ? previous ?? parseReader(raw?.heldReader) : undefined
  return { score: score as Impression['score'], summary: said, held: score < 5 && held ? held : undefined, heldReader }
}

export const SCORE_INSTRUCTIONS = `You are the reader of a draft, coaching its writer through a plan of Shape passes you agreed on together. Score how far the draft has come on one of those passes: what it reads for, and its points, are below. Give the score, one sentence on how the draft does on this pass, and, below 5, what is left of this pass.

Rules you never break:
- You never write, rewrite, or suggest wording for any part of the draft.
- Score this pass only, never the whole piece. What the other passes of the plan cover (listed below) waits for them: it never lowers this score, and neither the sentence nor held mentions it. Typos, grammar, spelling, and sentence polish wait for Line and never count either.
- The scale, for this pass: 1 nothing it asks for is in the draft yet; 2 a start, most of it still to do; 3 about half there, a major part still missing; 4 nearly there, one thing it asks for still falls short; 5 the draft does what this pass asks for. A point marked done counts as far as the draft really changed. When every point is done and the draft does what they asked, the score is 5; do not hold it back for anything the pass never asked. A length is counted for you; trust the count.
- held: below 5, what is left of this pass, in one sentence of about eighteen words that leads with the move to try. It is one of the pass's points still to do, or the part of a done point the draft has not yet carried out. At 5, empty.
- The sentence is under twenty-five words and says how the draft does on this pass now.

${heldAttribution}`

/**
 * A planned pass's score: one small call judging only how far the draft
 * has come on this pass's focus and points, never the whole piece, so the
 * plan's other passes never hold it down. It fills the dots when the pass
 * starts and again each time one of its points closes.
 */
export async function scorePass(
  client: ModelClient,
  opts: {
    doc: string
    brief: Brief | null
    focus: string
    points: { text: string; status: 'open' | 'done' }[]
    /** What the plan's other passes read for: left out of this score. */
    others?: string[]
    target?: number
    signal?: AbortSignal
  },
): Promise<Pick<Impression, 'score' | 'summary' | 'held' | 'heldReader'>> {
  const words = wordCount(opts.doc)
  const over = opts.target === undefined ? 0 : overTarget(words, opts.target)
  const others = opts.others?.length ? `\n\n## The plan's other passes (not scored here)\n${opts.others.map((o) => `- ${o}`).join('\n')}` : ''
  const pass = `${opts.focus}\n${lengthToText(words, opts.target)}\nPoints:\n${opts.points.map((p) => `- [${p.status}] ${p.text}`).join('\n')}${others}`
  const raw = (await client.generateJson({
    instructions: SCORE_INSTRUCTIONS,
    input: [{ role: 'user', content: `## Brief\n${briefToText(opts.brief)}\n\n## The pass\n${pass}\n\n## Draft\n${opts.doc}` }],
    schema: rescoreSchema,
    signal: opts.signal,
  })) as { score?: unknown; summary?: unknown; held?: unknown; heldReader?: unknown } | null
  const scored = typeof raw?.score === 'number' ? Math.round(raw.score) : NaN
  const summary = typeof raw?.summary === 'string' ? raw.summary.trim() : ''
  if (!(scored >= 1 && scored <= 5) || !summary) throw new Error('the reader gave no score')
  // Points still to do, or a length still to cut, keep it under 5.
  const score = Math.min(scored, over || opts.points.some((p) => p.status === 'open') ? 4 : 5)
  const corpus = [opts.doc, briefToText(opts.brief), pass].join('\n')
  const given = typeof raw?.held === 'string' ? raw.held.trim() : ''
  const held = given && !offersWording(corpus, given) ? given : ''
  const heldReader = score < 5 && held ? parseReader(raw?.heldReader) : undefined
  return { score: score as Impression['score'], summary: offersWording(corpus, summary) ? 'Scored against this pass.' : summary, held: score < 5 && held ? held : undefined, heldReader }
}
