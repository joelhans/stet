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

export const BRIEF_FIELDS = ['purpose', 'audience', 'promise', 'flow'] as const
export type BriefField = (typeof BRIEF_FIELDS)[number]

/** Whether the writer has said anything for this part of the brief. */
export const briefHas = (brief: Brief, field: BriefField): boolean => (field === 'flow' ? brief.flow.length > 0 : brief[field].trim() !== '')

/** Whether the writer has said anything in the brief at all. */
export const briefSaid = (brief: Brief): boolean => BRIEF_FIELDS.some((f) => briefHas(brief, f))

/** The writer's answer to a question about one part, as that part of the brief, word for word (the flow: one beat per line). */
export function answerBrief(brief: Brief, field: BriefField, answer: string): Brief {
  const text = answer.trim()
  const value = field === 'flow' ? { flow: text.split('\n').map((b) => b.trim()).filter(Boolean) } : { [field]: text }
  return { ...brief, ...value, updatedAt: new Date().toISOString() }
}
