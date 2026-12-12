export const NOTE_KINDS = ['purpose', 'audience', 'flow', 'clarity', 'question', 'copy'] as const
export type NoteKind = (typeof NOTE_KINDS)[number]

export const SEVERITIES = ['low', 'medium', 'high'] as const
export type Severity = (typeof SEVERITIES)[number]

/** A position range in the document, in UTF-16 code units. */
export interface Range {
  from: number
  to: number
}

/**
 * What a critic is allowed to say: an observation or question about a span of
 * the writer's text. Never a rewrite. A critic that wants to suggest wording
 * has no field to put it in.
 */
export interface Draft {
  kind: NoteKind
  severity: Severity
  /** Verbatim text the note refers to. Empty for a whole-document note. */
  quote: string
  /** The observation or question, addressed to the writer. */
  body: string
  /**
   * A mechanical check (word counts and the like) rather than a reading.
   * Withdrawn by itself once the condition is gone; a reading stays until
   * the writer dismisses it.
   */
  mechanical?: boolean
}

/**
 * open: on screen, waiting on the writer. dismissed: the writer marked it
 * done; remembered so it cannot come back. resolved: the reader saw the
 * writer's change and is satisfied. Both stay beside their line, muted, as
 * the history of the draft, and either can be reopened. stale: its quoted
 * text is gone.
 */
export type NoteStatus = 'open' | 'dismissed' | 'resolved' | 'stale'

/** Done with, by the writer or the reader: still shown, muted, but no longer asking for anything. */
export const isClosed = (note: { status: NoteStatus }): boolean => note.status === 'dismissed' || note.status === 'resolved'

export interface Note extends Draft {
  /** Stable across critic runs so dismissals survive. Derived from content. */
  id: string
  /** Where `quote` currently lives, or null for whole-document notes. */
  anchor: Range | null
  status: NoteStatus
  /** The Shape pass that raised it. Absent on Line notes and the offline checks, which show in every pass. */
  pass?: string
  /** A person's comment from the post's pull request, not the reader's: who left it. Its body is their words, anchored by the line they commented on. */
  by?: Reviewer
}

/** Someone who commented on the pull request, as GitHub shows them, and what was said under their comment there. */
export interface Reviewer {
  login: string
  avatar: string
  /** The comment on GitHub. */
  url: string
  /** Replies to it on GitHub, oldest first. Read only: Stet never writes to the pull request. */
  replies?: { login: string; avatar: string; body: string }[]
}

/** Content-derived id: the same observation about the same text is the same note. */
export function noteId(draft: Draft): string {
  return hashId(`${draft.kind}\u0000${draft.quote}\u0000${draft.body}`)
}

/** FNV-1a, 32-bit, as 8 hex digits. Collisions only cost a merged dismissal. */
export function hashId(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}
