import { Decoration, EditorView, GutterMarker, gutter, type DecorationSet } from '@codemirror/view'
import { RangeSet, StateEffect, StateField, type Extension, type Transaction } from '@codemirror/state'
import { atDepth, findQuote, type Depth, type Note } from '@stet/core'
import { Check, MessageSquare, createElement } from 'lucide'

/** Replace the note set (after a critic run). Anchors are relative to the doc at dispatch time. */
export const setNotes = StateEffect.define<Note[]>()
/** Highlight one note's quote (the one open in its bubble), or none. */
export const setSelectedNote = StateEffect.define<string | null>()
/** Change one note's status, e.g. dismiss it. */
export const setNoteStatus = StateEffect.define<{ id: string; status: Note['status'] }>()
/** How closely the writer is reading now; notes of other depths stay in the set but are not drawn. */
export const setNotesDepth = StateEffect.define<Depth>()
/** The Shape pass on screen; other passes' notes stay in the set but are not drawn. */
export const setNotesPass = StateEffect.define<string | null>()

export interface NotesState {
  notes: Note[]
  selectedId: string | null
  depth: Depth
  pass: string | null
  /** What each note was before an edit removed its text, so pasting the text back restores it as it was. */
  lost: Record<string, Note['status']>
}

/** Whether a note shows at this step and Shape pass. A note with no pass (Line, the offline checks) shows in every pass. */
export const visibleAt = (note: Note, depth: Depth, pass: string | null): boolean =>
  atDepth(note.kind, depth) && (depth !== 'shape' || !note.pass || note.pass === pass)

/** The notes in view at the current step and pass. The rest are kept for when the writer steps there. */
export const shownNotes = (state: NotesState): Note[] => state.notes.filter((n) => visibleAt(n, state.depth, state.pass))

/** Anchored notes on screen (open, or closed and kept as history) grouped by the line their quote starts on, in document order. */
export function notesByLine(state: NotesState, doc: { lineAt(pos: number): { from: number } }): Array<{ line: number; notes: Note[] }> {
  const groups = new Map<number, Note[]>()
  for (const note of shownNotes(state)) {
    if (note.status === 'stale' || !note.anchor) continue
    const line = doc.lineAt(note.anchor.from).from
    const group = groups.get(line)
    if (group) group.push(note)
    else groups.set(line, [note])
  }
  return [...groups].sort((a, b) => a[0] - b[0]).map(([line, notes]) => ({ line, notes }))
}

const severityRank: Record<Note['severity'], number> = { high: 0, medium: 1, low: 2 }

/**
 * A comment icon in the margin for every note starting on one line; the
 * colour is the most severe open note's kind. A line whose notes are all
 * closed (done or resolved) gets a mint check instead: the history stays.
 */
class PinMarker extends GutterMarker {
  constructor(private readonly notes: Note[], private readonly selected: boolean) {
    super()
  }
  override eq(other: PinMarker): boolean {
    return (
      other.selected === this.selected &&
      other.notes.length === this.notes.length &&
      other.notes.every((n, i) => n.id === this.notes[i]!.id && n.kind === this.notes[i]!.kind && n.status === this.notes[i]!.status && n.by?.avatar === this.notes[i]!.by?.avatar)
    )
  }
  override toDOM(): HTMLElement {
    const open = this.notes.filter((n) => n.status === 'open')
    const settled = open.length === 0
    const lead = [...(settled ? this.notes : open)].sort((a, b) => severityRank[a.severity] - severityRank[b.severity])[0]!
    // A reviewer's open comment shows their face, so a line a person commented on is told from the reader's at a glance.
    const person = settled ? undefined : open.find((n) => n.by)?.by
    const el = document.createElement('button')
    el.className = `mn-pin mn-${lead.kind}${person ? ' mn-pin-person' : ''}${this.selected ? ' mn-pin-selected' : ''}${settled ? ' mn-pin-settled' : ''}`
    el.type = 'button'
    el.dataset.noteIds = this.notes.map((n) => n.id).join(' ')
    el.title = this.notes.length === 1 ? `${settled ? 'done' : (lead.by?.login ?? lead.kind)}: ${lead.body}` : `${this.notes.length} notes`
    el.setAttribute('aria-label', el.title)
    if (person) {
      const img = document.createElement('img')
      img.src = person.avatar
      img.alt = ''
      img.className = 'mn-avatar'
      el.append(img)
    } else el.append(createElement(settled ? Check : MessageSquare, { width: 14, height: 14, 'stroke-width': 2, 'aria-hidden': 'true' }))
    if (this.notes.length > 1) {
      const count = document.createElement('span')
      count.className = 'mn-pin-count'
      count.textContent = String(this.notes.length)
      el.append(count)
    }
    return el
  }
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim()

/** The note's quote no longer reads as it did when the note was raised; the reader has not seen this version. */
export function isEdited(note: Note, doc: { sliceString(from: number, to: number): string }): boolean {
  return note.anchor !== null && squash(doc.sliceString(note.anchor.from, note.anchor.to)) !== squash(note.quote)
}

/**
 * Move a note's anchor through a document change, the way a comment in a
 * shared document follows the text it is attached to. Editing inside the
 * quoted span keeps the note on the span (the panel shows it as edited, and
 * the next critic run decides whether it still holds); only deleting or
 * replacing the whole span makes the note stale.
 */
function mapNote(note: Note, tr: Transaction): Note {
  if (!note.anchor || !tr.docChanged) return note
  // Text typed right before or after the quote stays outside the range.
  const from = tr.changes.mapPos(note.anchor.from, 1)
  const to = tr.changes.mapPos(note.anchor.to, -1)
  if (to <= from) return { ...note, anchor: null, status: 'stale' }
  return { ...note, anchor: { from, to } }
}

/**
 * A stale note whose quote arrives in inserted text (the writer cut the
 * passage and pasted it elsewhere, or dragged it) goes with it, back to the
 * status it had before.
 */
function reattach(note: Note, tr: Transaction, lost: NotesState['lost']): Note {
  if (note.status !== 'stale' || !note.quote.trim()) return note
  let anchor: Note['anchor'] = null
  tr.changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
    if (anchor || inserted.length < note.quote.trim().length) return
    const at = findQuote(inserted.toString(), note.quote)
    if (at) anchor = { from: fromB + at.from, to: fromB + at.to }
  })
  if (!anchor) return note
  const status = lost[note.id] ?? 'open'
  delete lost[note.id]
  return { ...note, anchor, status }
}

function buildDecorations(state: NotesState): DecorationSet {
  const ranges = []
  for (const note of shownNotes(state)) {
    if (note.status !== 'open' || !note.anchor) continue
    const active = note.id === state.selectedId ? ' mn-active' : ''
    ranges.push(
      Decoration.mark({ class: `mn-mark mn-${note.kind} mn-sev-${note.severity}${note.by ? ' mn-by' : ''}${active}`, attributes: { 'data-note-id': note.id } }).range(
        note.anchor.from,
        note.anchor.to,
      ),
    )
  }
  return Decoration.set(ranges, true)
}

function buildPins(state: NotesState, doc: { lineAt(pos: number): { from: number } }): RangeSet<GutterMarker> {
  return RangeSet.of(
    notesByLine(state, doc).map(({ line, notes }) =>
      new PinMarker(
        notes,
        notes.some((n) => n.id === state.selectedId),
      ).range(line),
    ),
  )
}

export const notesField = StateField.define<NotesState>({
  create: () => ({ notes: [], selectedId: null, depth: 'line', pass: null, lost: {} }),
  update(value, tr) {
    let next: NotesState = value
    if (tr.docChanged) {
      const lost = { ...next.lost }
      const notes = next.notes.map((n) => {
        const moved = mapNote(n, tr)
        if (moved.status === 'stale' && n.status !== 'stale') lost[n.id] = n.status
        return reattach(moved, tr, lost)
      })
      next = { ...next, notes, lost }
    }
    for (const effect of tr.effects) {
      if (effect.is(setNotes)) next = { ...next, notes: effect.value }
      else if (effect.is(setSelectedNote)) next = { ...next, selectedId: effect.value }
      else if (effect.is(setNotesDepth)) next = { ...next, depth: effect.value }
      else if (effect.is(setNotesPass)) next = { ...next, pass: effect.value }
      else if (effect.is(setNoteStatus)) {
        next = {
          ...next,
          notes: next.notes.map((n) => (n.id === effect.value.id ? { ...n, status: effect.value.status } : n)),
        }
      }
    }
    return next
  },
})

const decorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    const before = tr.startState.field(notesField)
    const after = tr.state.field(notesField)
    if (before === after) return deco.map(tr.changes)
    return buildDecorations(after)
  },
  provide: (f) => EditorView.decorations.from(f),
})

const pinsField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(pins, tr) {
    const before = tr.startState.field(notesField)
    const after = tr.state.field(notesField)
    if (before === after) return pins.map(tr.changes)
    return buildPins(after, tr.state.doc)
  },
})

const pinGutter = gutter({
  class: 'mn-pins',
  side: 'after',
  markers: (view) => view.state.field(pinsField),
})

const theme = EditorView.baseTheme({
  '.cm-gutters': { background: 'transparent', border: 'none' },
  '.mn-pins': { minWidth: '28px' },
  '.mn-pins .cm-gutterElement': { padding: '2px 4px 0 6px' },
  '.mn-pin': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '2px',
    margin: '0',
    padding: '2px',
    border: 'none',
    borderRadius: '4px',
    background: 'transparent',
    cursor: 'pointer',
    opacity: '0.75',
    color: 'var(--color-accent)',
    fontFamily: 'var(--font-sans)',
  },
  '.mn-pin:hover, .mn-pin.mn-pin-selected': { opacity: '1', background: 'var(--color-accent-soft)' },
  '.mn-pin.mn-pin-settled': { color: 'var(--color-done)', opacity: '0.7' },
  '.mn-pin.mn-pin-settled:hover, .mn-pin.mn-pin-settled.mn-pin-selected': { opacity: '1', background: 'var(--color-done-soft)' },
  '.mn-pin svg': { display: 'block' },
  '.mn-pin.mn-pin-person': { opacity: '1', padding: '1px' },
  '.mn-pin.mn-pin-person:hover, .mn-pin.mn-pin-person.mn-pin-selected': { background: 'var(--color-wash)' },
  '.mn-avatar': { display: 'block', width: '16px', height: '16px', borderRadius: '50%', boxShadow: '0 0 0 1.5px var(--color-bg), 0 0 0 2.5px var(--color-line)' },
  '.mn-pin-selected .mn-avatar': { boxShadow: '0 0 0 1.5px var(--color-bg), 0 0 0 2.5px var(--color-fg)' },
  '.mn-pin-count': { fontSize: '10px', lineHeight: '1' },
  // Every mark is the reader's color; the dotted underline is the stet mark itself.
  '.mn-mark': {
    textDecoration: 'underline',
    textDecorationStyle: 'dotted',
    textDecorationThickness: '2px',
    textUnderlineOffset: '4px',
    textDecorationColor: 'color-mix(in oklch, var(--color-accent) 70%, transparent)',
  },
  '.mn-mark.mn-sev-high': { textDecorationColor: 'var(--color-accent)' },
  '.mn-mark.mn-sev-low': { textDecorationColor: 'color-mix(in oklch, var(--color-accent) 45%, transparent)' },
  '.mn-mark.mn-active': { background: 'var(--color-accent-soft)' },
  // A reviewer's comment is a person's, not the reader's: underlined in ink, and marked in the wash when open.
  '.mn-mark.mn-by': { textDecorationStyle: 'solid', textDecorationThickness: '1px', textDecorationColor: 'color-mix(in oklch, var(--color-fg) 40%, transparent)' },
  '.mn-mark.mn-by.mn-active': { background: 'var(--color-wash)' },
})

export function notesExtension(): Extension {
  return [notesField, decorationsField, pinsField, pinGutter, theme]
}
