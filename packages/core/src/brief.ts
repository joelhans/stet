/**
 * What the writer decided about a piece before (or while) writing it.
 * Written by the writer; the critic judges the draft against it.
 */
export interface Brief {
  /** Why this piece exists. What changes in the world once it is read. */
  purpose: string
  /** Who it is for, what they already know, what they are trying to do. */
  audience: string
  /** The one thing the reader should walk away with. */
  promise: string
  /** Intended order of ideas, one entry per section or beat. */
  flow: string[]
  /** ISO timestamp of the last edit. */
  updatedAt: string
}

export function emptyBrief(): Brief {
  return { purpose: '', audience: '', promise: '', flow: [], updatedAt: new Date(0).toISOString() }
}

export function isBriefComplete(brief: Brief | null): brief is Brief {
  return !!brief && brief.purpose.trim() !== '' && brief.audience.trim() !== ''
}
