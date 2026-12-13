import type { Draft, Note, Range } from './note.js'
import { noteId } from './note.js'

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Find where `quote` appears in `doc`. Prefers an exact match; falls back to
 * a whitespace-insensitive match so a quote that spans a reflowed line still
 * lands. When the quote appears more than once, picks the occurrence nearest
 * `hint`. Returns null when the quote is empty or absent.
 */
export function findQuote(doc: string, quote: string, hint = 0): Range | null {
  const q = quote.trim()
  if (q === '') return null

  const exact = allIndices(doc, q).map((i) => ({ from: i, to: i + q.length }))
  if (exact.length > 0) return nearest(exact, hint)

  // A value's name reaches the model as `[NAME]` (`proseOf`), so a quote holding one still finds `{NAME}` in the draft.
  const pattern = q.split(/\s+/).map((w) => escapeRegExp(w).replace(/\\\[/g, '[[{]').replace(/\\\]/g, '[\\]}]')).join('\\s+')
  const loose: Range[] = []
  const re = new RegExp(pattern, 'g')
  for (let m = re.exec(doc); m !== null; m = re.exec(doc)) {
    loose.push({ from: m.index, to: m.index + m[0].length })
    if (m[0].length === 0) re.lastIndex++
  }
  return loose.length > 0 ? nearest(loose, hint) : null
}

function allIndices(hay: string, needle: string): number[] {
  const out: number[] = []
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) out.push(i)
  return out
}

function nearest(ranges: Range[], hint: number): Range {
  let best = ranges[0]!
  for (const r of ranges) if (Math.abs(r.from - hint) < Math.abs(best.from - hint)) best = r
  return best
}

/**
 * Turn critic drafts into notes anchored in `doc`. Drafts whose quote is not
 * in the document are dropped: a critic quoting text that does not exist is
 * either hallucinating or describing a rewrite, and both are out of bounds.
 * Whole-document drafts (empty quote) are kept with a null anchor.
 *
 * `previous` carries status forward so a dismissed or resolved note stays
 * that way when the critic raises it again. The same observation raised again on text the
 * writer has since edited (same kind and body, quote overlapping the earlier
 * note's span) is the same note: it keeps its id, and with it its status and
 * the conversation about it.
 */
export function anchorDrafts(doc: string, drafts: Draft[], previous: Note[] = []): Note[] {
  const prior = new Map(previous.map((n) => [n.id, n]))
  const notes: Note[] = []
  for (const draft of drafts) {
    let id = noteId(draft)
    let old = prior.get(id)
    const anchor = draft.quote.trim() === '' ? null : findQuote(doc, draft.quote, old?.anchor?.from ?? 0)
    if (draft.quote.trim() !== '' && anchor === null) continue
    if (!old && anchor) {
      const same = previous.find((n) => n.kind === draft.kind && n.body === draft.body && n.anchor && overlaps(n.anchor, anchor))
      if (same) {
        id = same.id
        old = same
      }
    }
    const reader = draft.mechanical ? undefined : old?.reader ?? draft.reader
    notes.push({ ...draft, reader, id, anchor, status: old?.status === 'dismissed' || old?.status === 'resolved' ? old.status : 'open' })
  }
  return notes
}

const overlaps = (a: Range, b: Range) => a.from < b.to && b.from < a.to
