import { atDepth, laneOf, PIECE_BUDGET, SECTION_BUDGET, WHOLE_BUDGET, type Depth } from './depth.js'
import type { Note } from './note.js'
import { splitSections } from './sections.js'

const rank: Record<Note['severity'], number> = { high: 0, medium: 1, low: 2 }

/**
 * Which of the notes a read just raised fit beside the ones already open: at
 * most `SECTION_BUDGET[lane]` open notes of each lane at this depth in any
 * one section of `doc`, `WHOLE_BUDGET` about the piece as a whole, and
 * `PIECE_BUDGET` open across the draft in all. Within a budget the
 * highest severity wins, then the earliest in the draft. Notes of another
 * depth pass through untouched: they are out of sight until the writer
 * steps there, and that step reads afresh. The ones that return keep the
 * order they came in.
 */
export function withinBudget(doc: string, existing: Note[], added: Note[], depth: Depth): Note[] {
  const sections = splitSections(doc)
  const placeOf = (note: Note): string => {
    if (!note.anchor) return 'whole'
    const at = note.anchor.from
    let i = 0
    sections.forEach((s, j) => {
      if (s.from <= at) i = j
    })
    return `section:${i}:${laneOf(note.kind)}`
  }
  const room = new Map<string, number>()
  let total = PIECE_BUDGET
  const roomAt = (place: string) => room.get(place) ?? (place === 'whole' ? WHOLE_BUDGET : SECTION_BUDGET[place.split(':')[2] as keyof typeof SECTION_BUDGET])
  for (const n of existing) {
    if (n.status !== 'open' || !atDepth(n.kind, depth)) continue
    const place = placeOf(n)
    room.set(place, roomAt(place) - 1)
    total--
  }
  const candidates = added
    .filter((n) => atDepth(n.kind, depth))
    .sort((a, b) => rank[a.severity] - rank[b.severity] || (a.anchor?.from ?? -1) - (b.anchor?.from ?? -1))
  const kept = new Set<string>()
  for (const n of candidates) {
    const place = placeOf(n)
    const left = roomAt(place)
    if (left <= 0 || total <= 0) continue
    room.set(place, left - 1)
    total--
    kept.add(n.id)
  }
  return added.filter((n) => !atDepth(n.kind, depth) || kept.has(n.id))
}
