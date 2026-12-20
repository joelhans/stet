import type { Answered, Finding } from '@stet/ai'
import { atDepth, BRIEF_FIELDS, findQuote, hashId, lengthGoal, notesIntoPoints, DEPTHS, type BriefField, type Depth, type Impression, type LetterPoint, type Note, type Point } from '@stet/core'
import type { DiscussionMessage } from '@stet/ai'
import { platform } from '../platform/index.js'
import { draftsOf, type Draft, type DraftPane } from './drafts.js'

/** What the reader said about a file and what the writer said back, kept across launches. */
export interface Session {
  notes: Note[]
  /** One draft conversation under TALK_KEY and separate threads by note or point id. */
  discussions: Record<string, DiscussionMessage[]>
  /** Last reader step, even when the writer has returned to Write. */
  depth: Depth
  /** Older sessions recorded only depth, so they cannot distinguish Write from Shape or Line. */
  cardOpen?: boolean
  /** Every Shape pass, oldest first; never empty. */
  passes: ShapePass[]
  /** The pass on screen at Shape. */
  activePass: string
  /**
   * Steps the model has read (`readKey`), each with the `briefKey` it read
   * against. A step reads once; after that the reader only follows up on its
   * notes until the writer asks for another read. A brief answered since
   * does not read again on its own: the letter says it was read against an
   * earlier brief.
   */
  read: Record<string, string>
  /** Earlier drafts, set aside as they stood, oldest first; the fields above are the working draft's. */
  drafts: Draft[]
  /** The working draft's number: 1 until the writer starts another. */
  draft: number
  /** The passes of the draft before this one that this draft answers. */
  answers: string[]
  /** The earlier draft beside this one. */
  pane: DraftPane
}

/** What a brief says, without when it was edited: what a read was read against. */
export const briefKey = (b: { purpose: string; audience: string; promise: string; flow: string[] }): string => JSON.stringify([b.purpose, b.audience, b.promise, b.flow])

/**
 * One Shape read with one purpose: what the writer asked it for, the
 * letter it gave, and its points. A new focus is a new pass; earlier ones stay.
 */
export interface ShapePass {
  id: string
  /** In the writer's words; empty for the default editorial read. */
  focus: string
  createdAt: string
  /** The critique letter from the pass's last whole-piece read. */
  impression?: Impression
  /** What would raise the piece, in the order to work it: the letter's points, and what were Shape notes before points. */
  points: Point[]
  /** The reader's few words for `focus`, from the pass's first letter that had one; kept so the name does not change between reads. */
  label?: string
  /** The word count the pass asked to reach, fixed when it began ("cut by 500 words" counts from the draft as it stood then). */
  target?: number
  /** A file's first pass before the writer has said what they want from it; the model does not read it until they do. */
  unasked?: boolean
  /** The point the writer last opened in the card; unset until they start working the points. */
  current?: string
  /** A person's pass: whose feedback it is and what they said, whole. Its points are theirs, split by Stet; it has no letter and no score. */
  source?: { name: string; feedback: string; rewrite?: string }
  /**
   * A comparison pass: the working draft read against an earlier one
   * (`against`, with its score then) and the feedback it answers. Its
   * `impression` holds the new score and sentence; these are what replace
   * "What works" on its letter. The model never reads for it again.
   */
  compare?: { against: number; before: number | null; answered: Answered[]; lost: Finding[]; added: Finding[] }
  /**
   * A planned pass: the id of the plan (talk.ts) it came from, agreed in a
   * talk. Its points are fixed: the model never reads for it, and its score
   * comes from `scorePass` when the writer first opens one of its points.
   */
  plan?: string
}

/** The discussion key of the talk that plans the passes; one per draft. */
export const TALK_KEY = 'talk'

/** Continue in plan order, then circle back to any pass the writer skipped. */
export const nextPlanned = (pass: ShapePass, passes: ShapePass[]): ShapePass | undefined => {
  if (!pass.plan) return undefined
  const at = passes.indexOf(pass)
  return [...passes.slice(at + 1), ...passes.slice(0, at)].find((p) => p.plan === pass.plan && p.points.some((x) => x.status === 'open'))
}

/** The point the card works on: the one last opened while it is open, else the first open one, else the first. */
export const currentPoint = (pass: ShapePass): Point | undefined => {
  const at = pass.points.find((x) => x.id === pass.current)
  return at?.status === 'open' ? at : (pass.points.find((x) => x.status === 'open') ?? at ?? pass.points[0])
}

/** This pass is finished: Stet's own pass, scored 5 with every point done. A person's pass has no score, so it is never done this way. */
export const passDone = (pass: ShapePass): boolean => !pass.source && pass.impression?.score === 5 && pass.points.every((x) => x.status === 'done')

/** Nothing stands between the piece and its reader at Shape: this pass is done and no pass on the draft, Stet's or a person's, has a point left open. */
export const isReady = (pass: ShapePass, passes: ShapePass[]): boolean => passDone(pass) && passes.every((p) => p.points.every((x) => x.status === 'done'))

/** The word count a pass asked for: fixed when it began, or for a pass from before that, a total its request names. */
export const passTarget = (pass: ShapePass): number | undefined => {
  if (pass.target !== undefined) return pass.target
  const goal = lengthGoal(pass.focus)
  return goal && 'to' in goal ? goal.to : undefined
}

/** A pass for what the writer asked (empty for the editorial read); with no `focus` at all, a first pass still waiting to be asked. */
export const newPass = (focus?: string): ShapePass => ({
  id: Math.random().toString(36).slice(2, 10),
  focus: (focus ?? '').trim(),
  createdAt: new Date().toISOString(),
  points: [],
  ...(focus === undefined ? { unasked: true } : {}),
})

/** What `Session.read` records for a step: Line, or one Shape pass. */
export const readKey = (depth: Depth, pass: string): string => (depth === 'shape' ? `shape:${pass}` : depth)

/** What a pass is called in the card: whose review it is, the reader's short name for the writer's request (the request itself until the first letter), or what it reads for without one. */
export const passLabel = (pass: ShapePass): string =>
  pass.source ? `${pass.source.name}’s review` : pass.compare ? `Against Draft ${pass.compare.against}` : pass.focus ? pass.label || pass.focus : 'Editorial read'

/** A letter's points; a letter saved before points had `moves`, which become points about the whole piece. */
const letterPoints = (i: Impression & { moves?: unknown }): LetterPoint[] =>
  Array.isArray(i.points)
    ? i.points
    : Array.isArray(i.moves)
      ? i.moves.filter((m): m is string => typeof m === 'string').map((text) => ({ text, quotes: [] }))
      : []

const validImpression = (i: Impression | null | undefined): Impression | undefined =>
  i && typeof i.summary === 'string' && i.score >= 1 && i.score <= 5
    ? { ...i, depth: 'shape', works: Array.isArray(i.works) ? i.works : [], points: letterPoints(i) }
    : undefined

/** A file the reader has not seen starts with the big picture. */
export const DEFAULT_DEPTH: Depth = 'shape'

/**
 * What a file's brief and session are stored under: its path on desktop, so
 * two posts named index.mdx in different repos stay apart; its name in the
 * browser build, which has no paths. Stored in the app's data directory,
 * not next to the document.
 */
export const fileKey = (handle: unknown, name: string): string => (typeof handle === 'string' ? handle : name)

const key = (file: string) => `session:${file}`

/** What earlier builds saved in place of a reply that offered wording. Not something the reader said, so not replayed to it. */
const DROPPED_REPLY = '(The reader tried to suggest wording. Stet dropped that reply; ask again a different way.)'

/** `brief` is the `briefKey` of the file's brief now, for sessions saved before steps read once. */
export async function loadSession(file: string, brief: string): Promise<Session | null> {
  const raw = await platform.store.get(key(file))
  if (!raw) return null
  try {
    const s = JSON.parse(raw) as Partial<Session> & {
      impression?: Impression | null
      impressions?: { shape?: Impression }
      /** Before the brief was asked about in points: the reader's questions about it, and the brief they were about. */
      briefReview?: { reviewed?: string; questions?: { field?: unknown; text?: unknown }[] }
    }
    const discussions = Object.fromEntries(
      Object.entries(s.discussions ?? {}).map(([k, msgs]) => [k, msgs.filter((m) => m.text !== DROPPED_REPLY)]),
    )
    let notes: Note[] = Array.isArray(s.notes) ? s.notes : []
    // Passes saved before points have none; the migration below gives them some.
    type Saved = Omit<ShapePass, 'points'> & { points?: Point[] }
    let saved: Saved[] = Array.isArray(s.passes)
      ? (s.passes as Saved[]).filter((p) => typeof p?.id === 'string').map((p) => ({ ...p, impression: validImpression(p.impression), points: Array.isArray(p.points) ? p.points : undefined }))
      : []
    if (saved.length === 0) {
      // Before passes: one impression (once one per depth; only Shape's is kept), Shape notes with no pass, one conversation about the piece.
      const { points: _none, ...first }: ShapePass = { ...newPass(''), impression: validImpression(s.impressions?.shape ?? s.impression) }
      saved = [first]
      notes = notes.map((n) => (atDepth(n.kind, 'shape') && !n.mechanical && !n.pass ? { ...n, pass: first.id } : n))
    }
    // Old messages have no timestamps. Keep each thread intact in the order
    // it first appeared, including conversations whose pass was replaced.
    const threads = Object.keys(discussions).filter((k) => k === TALK_KEY || k === 'piece' || k.startsWith('piece:'))
    if (threads.length) {
      discussions[TALK_KEY] = threads.flatMap((k) => discussions[k]!)
      for (const k of threads) if (k !== TALK_KEY) delete discussions[k]
    }
    // Shape works through points now: its notes, and its letters' moves, become each pass's points. A note's thread stays under its id.
    const migrated = notesIntoPoints(saved, notes)
    let passes: ShapePass[] = migrated.passes
    notes = migrated.notes
    const activePass = passes.some((p) => p.id === s.activePass) ? s.activePass! : passes[passes.length - 1]!.id
    // Questions about the brief as it still reads lead the active pass's points now, worked like any point.
    const asked = s.briefReview?.reviewed === brief ? (s.briefReview.questions ?? []) : []
    const asks: Point[] = asked.flatMap((q) =>
      BRIEF_FIELDS.includes(q.field as BriefField) && typeof q.text === 'string' && q.text.trim()
        ? [{ id: hashId(`brief\u0000${q.text}`), text: q.text.trim(), status: 'open' as const, spots: [], brief: q.field as BriefField }]
        : [],
    )
    if (asks.length) passes = passes.map((p) => (p.id === activePass ? { ...p, points: [...asks.filter((a) => !p.points.some((x) => x.id === a.id)), ...p.points] } : p))
    return {
      notes,
      discussions,
      depth: stepOf(s.depth),
      cardOpen: s.cardOpen === true,
      passes,
      activePass,
      ...draftsOf(s),
      // Saved before steps read once: a pass with a letter has been read against the brief as it is, and so has Line when it has notes.
      read:
        s.read && typeof s.read === 'object'
          ? s.read
          : Object.fromEntries([
              ...passes.filter((p) => p.impression).map((p) => [readKey('shape', p.id), brief]),
              ...(notes.some((n) => !n.mechanical && atDepth(n.kind, 'line')) ? [[readKey('line', ''), brief]] : []),
            ]),
    }
  } catch {
    return null
  }
}

/** The step a saved depth is now: Flow folded into Shape, Sentences and Copy into Line, and Brief is no longer a step. */
function stepOf(saved: unknown): Depth {
  if (saved === 'flow' || saved === 'brief') return 'shape'
  if (saved === 'sentence' || saved === 'copy') return 'line'
  return DEPTHS.includes(saved as Depth) ? (saved as Depth) : DEFAULT_DEPTH
}

export async function saveSession(file: string, session: Session): Promise<void> {
  await platform.store.set(key(file), JSON.stringify(session))
}

/**
 * Re-anchor saved notes in the document as it is now. The file may have
 * changed outside the app, so a quote is looked up again rather than trusted;
 * one that is gone makes its note stale, as an edit inside the app would.
 */
export function reanchor(doc: string, notes: Note[]): Note[] {
  return notes.map((n) => {
    if (!n.anchor) return n
    const anchor = findQuote(doc, n.quote, n.anchor.from)
    return anchor ? { ...n, anchor } : { ...n, anchor: null, status: 'stale' }
  })
}

/** The file moved: its drafts, passes, notes and conversations go with it. */
export async function moveSession(from: string, to: string): Promise<void> {
  const raw = await platform.store.get(key(from))
  if (raw === null) return
  await platform.store.set(key(to), raw)
  await platform.store.delete(key(from))
}
