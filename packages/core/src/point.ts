import { findQuote } from './anchor.js'
import type { BriefField } from './brief.js'
import { atDepth, type LetterPoint } from './depth.js'
import { hashId, isClosed, type Note, type Range, type ReaderName } from './note.js'

/**
 * A Shape point: one thing that would raise the piece, from a Stet read or
 * a person's feedback, worked one at a time beside the draft. Unlike a note
 * it can bear on several places, and it is never drawn as a pin.
 */
export interface Point {
  reader?: ReaderName
  /** Stable, so its conversation (keyed by id) survives. A point from an old note keeps the note's id. */
  id: string
  /** What would raise the piece, addressed to the writer. Never wording. */
  text: string
  /** open: still to work; done: the writer or the reader closed it. */
  status: 'open' | 'done'
  /** The places in the draft it bears on, in the order to work them. Empty when it is about the whole piece. */
  spots: Spot[]
  /** The spot being worked now; the first until the writer moves on. */
  at?: number
  /** For a point from comparing drafts: the passages of the earlier draft it recalls, such as something the rewrite lost. */
  was?: string[]
  /** Set when the point was a Shape note before points existed. */
  from?: 'note'
  /** Set on a question about what the piece is for: the part of the brief it asks about. The writer's reply that settles it becomes that part. */
  brief?: BriefField
}

/** A passage a point bears on: the writer's own words, found again as the draft changes. */
export interface Spot {
  quote: string
  /** Where `quote` lives now; null when the text is gone. */
  anchor: Range | null
}

/** Points from a letter, in its order. Spots start unplaced; `anchorSpots` finds them in the draft. The id is the text's, so the same point read again keeps its status. */
export const pointsFromLetter = (points: LetterPoint[]): Point[] =>
  points.map(({ text, quotes, brief, reader }) => ({
    id: hashId(`move\u0000${text}`),
    text,
    ...(reader ? { reader } : {}),
    status: 'open',
    spots: quotes.map((quote) => ({ quote, anchor: null })),
    ...(brief ? { brief } : {}),
  }))

/** Find each spot's words in the draft as it is now, near where they were; a spot whose words are gone is unplaced. */
export const anchorSpots = (doc: string, points: Point[]): Point[] =>
  points.map((p) => ({ ...p, spots: p.spots.map((s) => ({ ...s, anchor: findQuote(doc, s.quote, s.anchor?.from ?? 0) })) }))

/** A saved passage may have changed while another point was in hand. Only
 * recover a surviving edge when it singles out one place in the draft. */
function survivingEdge(doc: string, quote: string): Range | null {
  const words = quote.trim().split(/\s+/)
  for (let n = Math.min(10, words.length - 1); n >= 4; n--) {
    const edges = [words.slice(0, n), words.slice(-n)]
    const matches: Range[] = []
    for (const edge of edges) {
      const text = edge.join(' ')
      const at = findQuote(doc, text)
      if (!at) continue
      if (findQuote(doc, text, doc.length)?.from !== at.from) return null
      matches.push(at)
    }
    if (matches.length === 1) return matches[0]!
    if (matches.length === 2) {
      const from = matches[0]!.from, to = matches[1]!.to
      return from < to && !doc.slice(from, to).includes('\n') ? { from, to } : null
    }
  }
  return null
}

export function locatePoint(doc: string, point: Point): Point {
  const spots = point.spots.map((s) => {
    const anchor = findQuote(doc, s.quote, s.anchor?.from) ?? survivingEdge(doc, s.quote)
    return { quote: anchor ? doc.slice(anchor.from, anchor.to) : s.quote, anchor }
  })
  const at = point.at ?? 0
  const first = spots.findIndex((s) => s.anchor)
  return { ...point, spots, at: spots[at]?.anchor || first < 0 ? at : first }
}

/** A Shape note as a point: its id (and so its thread), its words, whether it was closed, and its quote as the one spot. */
export function pointFromNote(note: Note): Point {
  return {
    id: note.id,
    text: note.body,
    ...(note.reader ? { reader: note.reader } : {}),
    status: isClosed(note) ? 'done' : 'open',
    spots: note.quote ? [{ quote: note.quote, anchor: note.anchor }] : [],
    from: 'note',
  }
}

/** Whether a note is one that Shape now raises as a point: a reading at Shape, not an offline check. */
export const isShapeReading = (note: Note): boolean => atDepth(note.kind, 'shape') && !note.mechanical

/**
 * A pass's points after a new letter: the letter's points in its order,
 * each keeping its status when the same point was there before, then the
 * points that came from notes. Points an earlier letter made that this one
 * does not are dropped.
 */
export function withLetter(points: Point[], letter: LetterPoint[]): Point[] {
  const before = new Map(points.map((p) => [p.id, p]))
  const fromMoves = pointsFromLetter(letter).map((p) => {
    const old = before.get(p.id)
    return old ? { ...p, status: old.status, reader: old.reader ?? p.reader } : p
  })
  return [...fromMoves, ...points.filter((p) => p.from === 'note' && !fromMoves.some((m) => m.id === p.id))]
}

/**
 * Move a file's Shape readings out of its notes and into its passes'
 * points. A pass without points starts from its letter's points; each Shape
 * note joins the pass that raised it (the first pass when it names none
 * that exists), unless that pass already has a point with its id. Line
 * notes and the offline checks stay notes.
 */
export function notesIntoPoints<P extends { id: string; points?: Point[]; impression?: { points: LetterPoint[] } }>(
  passes: P[],
  notes: Note[],
): { passes: (P & { points: Point[] })[]; notes: Note[] } {
  const home = (n: Note) => (passes.some((p) => p.id === n.pass) ? n.pass : passes[0]?.id)
  const shape = notes.filter(isShapeReading)
  return {
    passes: passes.map((p) => {
      const points = p.points ?? pointsFromLetter(p.impression?.points ?? [])
      const added = shape.filter((n) => home(n) === p.id && !points.some((x) => x.id === n.id)).map(pointFromNote)
      return { ...p, points: [...points, ...added] }
    }),
    notes: passes.length ? notes.filter((n) => !isShapeReading(n)) : notes,
  }
}
