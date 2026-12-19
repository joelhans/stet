import { type Brief, type Impression, type Note } from '@stet/core'
import type { JsonSchema, ModelClient } from './client.js'
import { briefToText } from './prompts.js'
import type { Research } from './research.js'
import { yardstickText, type Yardstick } from './compare.js'
import type { Plan } from './talk.js'

export interface DiscussionMessage {
  role: 'reader' | 'writer'
  text: string
  /** Stamped when the message joins a thread (`stampMessages` in the app), so threads from two machines merge in order. */
  id?: string
  at?: string
  /** Set on a reader message that closed its note (a met revisit, or a conversation the reader called settled); the thread says so. */
  resolved?: boolean
  /** On a writer message about a Shape point: not something they said but their edit, the passage as it read when Stet checked it. */
  edit?: boolean
  /** On a writer message: a question sent as a lookup (research.ts), not a reply. */
  lookup?: boolean
  /** On a reader message: the answer to a lookup, with what it rests on. The thread labels it as research. */
  research?: Research
  /** On a reader message about a Shape point: verbatim words of the next passage to work, offered as "Take me there". */
  offer?: string
  /** On a reader message: the question it is looking up (research.ts); the app runs it right after the reply. */
  suggestLookup?: string
  /** On a reader message about a Shape point: two answers to a decision only the writer can make. */
  choices?: string[]
  /** On a writer message: the passage of an earlier draft they selected to ask about. */
  about?: { draft: number; quote: string }
  /** On a reader message in a talk: it thinks the conversation has settled enough to plan, and asked whether to. */
  ready?: boolean
  /** On a reader message in a talk: the plan it proposed (talk.ts). */
  plan?: Plan
  /** On a reader message in a talk: the writer's message only asked for a read, and the app read for it. */
  read?: boolean
  /** On a reader message in a talk: the writer's message pasted someone's feedback (whose, and their words); the card offers to go through it one point at a time. */
  feedback?: { name: string; text: string }
}

/** A plan as the reader hears it again in a later turn. */
export const planText = (plan: Plan): string =>
  [
    plan.rewrite ? `A rewrite: ${plan.rewrite}` : '',
    `Why this order: ${plan.why}`,
    ...plan.passes.map((p, i) => `Pass ${i + 1} · ${p.label} (${p.focus})\n${p.points.map((x) => `- ${x.text}`).join('\n')}`),
    ...plan.brief.map((b) => `Brief, ${b.part}: ${b.text}`),
  ]
    .filter(Boolean)
    .join('\n')

/** A conversation about the whole piece while the writer rewrites: the draft set aside and the feedback the new one answers. */
export interface Rewrite {
  before: string
  beforeN: number
  afterN: number
  answers: Yardstick[]
}

const answersText = (r: Rewrite) => (r.answers.length ? r.answers.map(yardstickText).join('\n\n') : 'None named.')

const DISCUSSION_RULES = `You are the reader who left notes on a draft, now talking with its writer about the draft. You read on behalf of the intended audience and report what the reading was like.

Rules you never break:
- You do not write the draft. Your default is to report the reading and ask questions, not to propose words; nothing you say reaches the draft unless the writer types it. When the writer asks you for wording, you may offer a short example of what you mean (a phrase, a sentence, at most two) as one possibility, then say what the reader needs from that passage so the writer can find their own words. Never offer wording unasked, and never rewrite a paragraph or more.
- You have the whole draft as it is right now, above, including the text inside components such as <Aside>. When the writer says they changed or kept something, or asks about a part beyond the marked passage, read it there. Never ask them to paste or send text from the draft, and never say a change did not come through.
- Talk about the reader's experience: what was clear, what was confusing, what was missing, where attention dropped, how the draft measures against the brief.
- Be constructive. When something is not working, or the writer asks what to do, say so and name one thing to try: a move specific enough that the writer knows exactly what to attempt (cut this aside, end the section on the point the next one picks up, move the example before the claim, link back to X), without dictating how to word it. "This isn't working; try X instead" is the shape. Do not hand the question back to the writer when they asked for your view.
- When an earlier draft is given, the writer is rewriting from it. Help them weigh what to carry over, what to leave behind, and where something could sit in the new telling, with what each choice costs the reader. Quote either draft freely; still never write the new passage.
- Push back when the writer dismisses something you still think matters; concede when they are right. On voice, tone, and their sense of their own reader, the writer has the last word: say once what the reader would run into, then concede. One idea per reply.
- When the point is met (the writer made a change that works, or showed why the passage already works), or you concede, say so plainly in a sentence and stop, and set resolved: the note is then marked done for the writer. Add no new concern, no remaining risk, no further question: anything new waits for another read. Leave resolved false while the point is still open, and when talking about the piece as a whole.
- By default a reply is at most three sentences, about fifty words, plain prose, no lists, no headings: it sits in a card beside the draft. When the writer asks for more (to walk them through something, the whole story, in full, in detail, pros and cons), answer at the length the question needs, in short plain paragraphs, and set long. Lead with your answer; do not restate what the writer just said or the passage under discussion (both are in front of them), and do not explain your reasoning unless asked. Ask at most one question, at the end, and only while the point is still open.`

/**
 * The rule about looking things up, by whether a lookup can run. When it
 * can, the app runs the one the reply names at once, so the reply only says
 * what is being checked; when it cannot, the reader says what would need
 * checking and never promises a lookup.
 */
export const lookupRule = (canLookUp: boolean) =>
  canLookUp
    ? `- lookup: when the writer asks you to look something up, or your answer rests on a fact you do not have (a date, a number, how something works, what a source says), put the one question in lookup. It is looked up in the writer's own folders, repos, and servers right after your reply, and the answer joins the conversation, so the reply is one short sentence saying what you are checking and why; do not guess the answer. Answer from what you have when you can. Otherwise leave lookup empty.`
    : `- You cannot look anything up here; leave lookup empty. When your answer rests on a fact you do not have, say which fact and where the writer could confirm it, in one sentence, and answer from what you do have.`

export const discussionInstructions = (canLookUp: boolean) => `${DISCUSSION_RULES}\n${lookupRule(canLookUp)}`

/** Past this, the reply is sent back once to be said shorter. */
const MAX_REPLY_WORDS = 70
const words = (s: string) => s.split(/\s+/).filter(Boolean).length

export const discussionSchema: JsonSchema = {
  name: 'discussion_reply',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['reply', 'long', 'resolved', 'lookup'],
    properties: {
      reply: { type: 'string', description: 'To the writer: about fifty words, or as long as needed when they asked for more. Never a rewrite of the draft.' },
      long: { type: 'boolean', description: 'True only when the writer asked for a long or detailed answer.' },
      resolved: { type: 'boolean', description: 'True only when this reply says the note under discussion is met or conceded: it is then marked done.' },
      lookup: { type: 'string', description: 'One question to look up in the writer\'s research sources, or empty.' },
    },
  },
}

/** The reader's own impression, replayed so it can stand behind it or concede. */
const impressionToText = (i: Impression) =>
  [
    `## Your impression from the last read\nScore: ${i.score} out of 5. ${i.summary}`,
    i.works.length ? `What works:\n${i.works.map((w) => `- ${w}`).join('\n')}` : '',
    i.points.length ? `What would raise it:\n${i.points.map((p) => `- ${p.text}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n')

/** The brief, the draft, and what the thread is about: the opening of every turn and of a lookup. */
export function contextText(opts: { doc: string; brief: Brief | null; note: Note | null; point?: string; impression?: Impression | null; rewrite?: Rewrite }): string {
  const subject = opts.note
    ? `## The note under discussion\nKind: ${opts.note.kind}. Severity: ${opts.note.severity}.\nAbout: ${opts.note.quote ? `"${opts.note.quote}"` : 'the whole piece'}\nNote: ${opts.note.body}`
    : opts.point
      ? `## The point being worked\n${opts.point}`
      : opts.rewrite
        ? `## Subject\nThe rewrite as a whole: what Draft ${opts.rewrite.afterN} carries over from Draft ${opts.rewrite.beforeN}, what it leaves behind, and how it answers the feedback.${opts.impression ? `\n\n${impressionToText(opts.impression)}` : ''}`
        : `## Subject\nThe shape of the piece as a whole.${opts.impression ? `\n\n${impressionToText(opts.impression)}` : ''}`
  const r = !opts.note && !opts.point ? opts.rewrite : undefined
  const draft = `## ${r ? `Draft ${r.afterN}, being written now` : 'Draft'}\n${opts.doc.trim() || '(nothing written yet)'}`
  const earlier = r ? [`## Draft ${r.beforeN}, set aside; the writer rewrites from it\n${r.before.trim()}`, `## The feedback Draft ${r.afterN} answers\n${answersText(r)}`] : []
  return [`## Brief\n${briefToText(opts.brief)}`, ...earlier, draft, subject].join('\n\n')
}

/** A lookup and its answer replay with what they were, so the reader can build on the facts. */
export const turnText = (m: DiscussionMessage): string =>
  m.about
    ? `(About this passage of Draft ${m.about.draft}) "${m.about.quote}"\n${turnText({ ...m, about: undefined })}`
    : m.edit
    ? `(I, the writer, changed the passage; it now reads) "${m.text}"`
    : m.lookup
      ? `(Asked you to look this up) ${m.text}`
      : m.research
        ? `(Looked it up${m.research.found ? '' : ', not found'}) ${m.text}${m.research.sources.length ? `\nSources: ${m.research.sources.map((s) => s.ref).join('; ')}` : ''}`
        : m.suggestLookup
          ? `${m.text}\n(Looking this up: ${m.suggestLookup})`
          : m.plan
            ? `${m.text}\n(Proposed this plan)\n${planText(m.plan)}`
            : m.read
              ? `${m.text}\n(Started that read)`
              : m.feedback
                ? `${m.text}\n(Offered to go through ${m.feedback.name}'s feedback one point at a time)`
                : m.text

/**
 * One turn of a conversation about the draft, either about one note or
 * about the piece as a whole, where the reader's impression of its shape
 * is the subject. The transcript is replayed each turn. A reply longer
 * than MAX_REPLY_WORDS is sent back once to be said shorter. The
 * reply is shown whatever it says: the writer asked, so the reader
 * may answer; the draft changes only when the writer types. A reply about
 * a note that the reader calls settled is marked `resolved`, and the app
 * closes the note.
 */
export async function nextDiscussionTurn(
  client: ModelClient,
  opts: { transcript: DiscussionMessage[]; doc: string; brief: Brief | null; note: Note | null; impression?: Impression | null; rewrite?: Rewrite; canLookUp?: boolean; signal?: AbortSignal },
): Promise<DiscussionMessage> {
  const context = contextText(opts)

  const input = [
    { role: 'user' as const, content: context },
    ...opts.transcript.map((m) => ({ role: m.role === 'writer' ? ('user' as const) : ('assistant' as const), content: turnText(m) })),
  ]
  let resolved = false
  let lookup = ''
  let long = false
  const ask = async (turns: typeof input) => {
    const raw = (await client.generateJson({ instructions: discussionInstructions(!!opts.canLookUp), input: turns, schema: discussionSchema, signal: opts.signal })) as {
      reply?: unknown
      resolved?: unknown
      lookup?: unknown
      long?: unknown
    } | null
    long = raw?.long === true
    resolved = raw?.resolved === true
    lookup = typeof raw?.lookup === 'string' ? raw.lookup.trim() : ''
    return typeof raw?.reply === 'string' ? raw.reply.trim() : ''
  }
  let reply = await ask(input)
  if (!reply) throw new Error('the reader said nothing')
  // A long reply nobody asked for buries the thread; ask once for the same point, shorter.
  if (!long && words(reply) > MAX_REPLY_WORDS) {
    const shorter = await ask([
      ...input,
      { role: 'assistant', content: reply },
      { role: 'user', content: `That reply is ${words(reply)} words and will not fit beside the draft. Say the same thing in at most fifty words: your answer, and at most one question.` },
    ])
    if (shorter) reply = shorter
  }
  const msg: DiscussionMessage = { role: 'reader', text: reply }
  // Only a note can be settled; the conversation about the whole piece has nothing to close.
  if (resolved && opts.note) msg.resolved = true
  if (lookup && opts.canLookUp) msg.suggestLookup = lookup
  return msg
}
