import type { Note } from '@stet/core'
import type { DiscussionMessage } from '@stet/ai'
import type { Session, ShapePass } from './sessionStore.js'

/**
 * An earlier draft of the file, set aside when the writer started the next
 * one: its text as it stood, and everything the reader said about it then.
 * Never read again; the pane beside the working draft shows it read only.
 */
export interface Draft {
  n: number
  /** When the writer set it aside and started the next draft. */
  keptAt: string
  text: string
  notes: Note[]
  discussions: Record<string, DiscussionMessage[]>
  passes: ShapePass[]
  activePass: string
  read: Record<string, string>
  /** The passes (of the draft before it) this draft was started to answer; empty for Draft 1. */
  answers: string[]
}

/** The earlier draft beside the working one: open, and how wide (px; unset for the default share). Kept per file. */
export interface DraftPane {
  open: boolean
  width?: number
}

/** The drafts part of a saved session, whatever was saved: a session from before drafts is Draft 1. */
export function draftsOf(saved: { drafts?: unknown; draft?: unknown; answers?: unknown; pane?: unknown }): Pick<Session, 'drafts' | 'draft' | 'answers' | 'pane'> {
  const drafts = Array.isArray(saved.drafts) ? (saved.drafts as Draft[]).filter((d) => typeof d?.n === 'number' && typeof d.text === 'string') : []
  const last = drafts.length ? drafts[drafts.length - 1]!.n : 0
  const pane = saved.pane as Partial<DraftPane> | undefined
  return {
    drafts,
    draft: typeof saved.draft === 'number' && saved.draft > last ? saved.draft : last + 1,
    answers: Array.isArray(saved.answers) ? saved.answers.filter((a): a is string => typeof a === 'string') : [],
    pane: { open: pane?.open !== false, ...(typeof pane?.width === 'number' ? { width: pane.width } : {}) },
  }
}

/**
 * Set the working draft aside as it stands and start the next one against
 * the passes it answers. The new draft keeps the text (the writer rewrites
 * in place, from their own words) and the brief's review, and starts with
 * no notes, no conversations, nothing read, and `first` as its only pass.
 * The pane beside it opens on the draft just kept.
 */
export function startDraft(session: Session, opts: { text: string; answers: string[]; first: ShapePass; at: string }): Session {
  const kept: Draft = {
    n: session.draft,
    keptAt: opts.at,
    text: opts.text,
    notes: session.notes,
    discussions: session.discussions,
    passes: session.passes,
    activePass: session.activePass,
    read: session.read,
    answers: session.answers,
  }
  return {
    ...session,
    notes: [],
    discussions: {},
    depth: 'shape',
    passes: [opts.first],
    activePass: opts.first.id,
    read: {},
    drafts: [...session.drafts, kept],
    draft: session.draft + 1,
    answers: opts.answers.filter((id) => session.passes.some((p) => p.id === id)),
    pane: { ...session.pane, open: true },
  }
}

/** How many words one text has that the other does not, counted both ways (a word diff, ignoring order). */
export function wordsChanged(a: string, b: string): number {
  const count = new Map<string, number>()
  for (const w of a.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []) count.set(w, (count.get(w) ?? 0) + 1)
  let added = 0
  for (const w of b.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []) {
    const n = count.get(w) ?? 0
    if (n > 0) count.set(w, n - 1)
    else added++
  }
  let removed = 0
  for (const n of count.values()) removed += n
  return added + removed
}

/** A draft has moved on from the last one once more than a sentence or two changed, and has that much prose of its own: then the card offers to compare them. */
export const MOVED_WORDS = 25

export { wordCount } from '@stet/core'

/** How an earlier draft is named in the pane and the card: "Draft 1 · Nov 24". */
export const draftLabel = (d: Draft): string =>
  `Draft ${d.n} · ${new Date(d.keptAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
