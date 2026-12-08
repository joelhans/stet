import type { NoteKind } from './note.js'

/**
 * The steps the writer takes with the reader, in the order an editor works.
 * Brief: settle what the piece is for; the reader questions the brief and
 * reads nothing of the draft. Shape: the big picture (why it exists, who it
 * serves, its order), directed by the writer. Line: the reader leads,
 * sentence by sentence, through clarity and copy. Each reading step raises
 * and shows only its own kinds of note, so stepping to Line puts the Shape
 * notes away and stepping back brings them out again.
 */
export const DEPTHS = ['brief', 'shape', 'line'] as const
export type Depth = (typeof DEPTHS)[number]

export const DEPTH_LABEL: Record<Depth, string> = {
  brief: 'Brief',
  shape: 'Shape',
  line: 'Line',
}

export const DEPTH_HINT: Record<Depth, string> = {
  brief: 'Why the piece exists, who it is for, what it promises, and how it flows. The reader questions the brief, never writes it.',
  shape: 'The big picture: does it earn its place, does it serve the reader you named, does its order carry them?',
  line: 'Line by line: where the reader will misread or stall, and the slips a copy editor marks.',
}

/** The one step at which a kind of note is raised and shown. No kind belongs to Brief: its questions are about the brief, not the draft. */
export const DEPTH_OF_KIND: Record<NoteKind, Depth> = {
  purpose: 'shape',
  audience: 'shape',
  question: 'shape',
  flow: 'shape',
  clarity: 'line',
  copy: 'line',
}

/** The kinds of note each step raises and shows. */
export const KINDS_AT_DEPTH: Record<Depth, NoteKind[]> = {
  brief: [],
  shape: ['purpose', 'audience', 'flow', 'question'],
  line: ['clarity', 'copy'],
}

export const depthIndex = (d: Depth): number => DEPTHS.indexOf(d)

/** Whether a note of this kind belongs at this step. */
export const atDepth = (kind: NoteKind, depth: Depth): boolean => DEPTH_OF_KIND[kind] === depth

/**
 * How many open notes the reader may hold against one section, per lane,
 * and against the piece as a whole, at Line (Shape raises points, not
 * notes). Clarity and copy each have their own lane, so a run of copy slips
 * cannot crowd out the one sentence the reader misreads. The reader is told
 * the same numbers as the most it may return from a read, and the app drops
 * what a later read raises beyond them (highest severity first), so a long
 * session of pauses never piles notes up: the writer sees a few sharp notes
 * per section, and more only once they have closed those. `PIECE_BUDGET`
 * caps the open notes across the whole draft as well, so a long piece hands
 * back the set an editor would, not a few per section times eight sections.
 */
export const SECTION_BUDGET = { clarity: 3, copy: 3 } as const
export type Lane = keyof typeof SECTION_BUDGET
export const laneOf = (kind: NoteKind): Lane => (kind === 'copy' ? 'copy' : 'clarity')
export const WHOLE_BUDGET = 3
export const PIECE_BUDGET = 8

/**
 * The reader's impression of the whole piece from a Shape read (the critique
 * letter): a score out of five and a sentence, what already works and should
 * survive revision, and the points that would raise it, in the order to work
 * them, each with the passages it bears on.
 */
export interface Impression {
  depth: Depth
  score: 1 | 2 | 3 | 4 | 5
  summary: string
  works: string[]
  /** What would most raise the score (move, add, cut, show, decide), in the order to work it. Never wording. */
  points: LetterPoint[]
  /** A few words naming what the writer asked this Shape pass for. Only when they asked for something. */
  label?: string
  /** Set by a re-score below 5: the one thing that keeps the piece at its score now. Never wording. */
  held?: string
}

/** One point in a letter: what to do, and verbatim passages of the draft it bears on (none when it is about the whole piece). */
export interface LetterPoint {
  text: string
  quotes: string[]
}

/** The most points a Stet read hands the writer at once. */
export const MAX_POINTS = 4
