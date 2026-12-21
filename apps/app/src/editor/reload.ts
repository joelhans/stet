import { Annotation, StateEffect, type ChangeSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { invertedEffects } from '@codemirror/commands'
import type { PrFile } from '../lib/github.js'
import type { Note } from '@stet/core'
import { notesField, setNotes } from './notes.js'
import { reanchor } from '../lib/sessionStore.js'

/** Where the change came from: the file on disk, or Stet Sync bringing in what another computer did, as opposed to the writer typing. */
export type Outside = 'disk' | 'sync'

/** Marks a transaction that brings the editor up to date with the file on disk or another computer, as opposed to the writer typing. */
export const fromDisk = Annotation.define<Outside>()

/**
 * The PR's branch version the working copy counts from changed along with the
 * text (Merge, Take theirs). It rides in the same undo step, so ⌘Z puts the
 * old base back with the old text and the next commit cannot overwrite the
 * branch's changes the writer just undid; redo moves it forward again.
 */
export const prBase = StateEffect.define<{ before: PrFile; after: PrFile }>()

export const prBaseHistory = invertedEffects.of((tr) =>
  tr.effects.filter((e) => e.is(prBase)).map((e) => prBase.of({ before: e.value.after, after: e.value.before })),
)

/**
 * Replaces the document with `text`, touching only the span that differs so
 * the cursor, scroll position, and undo history around it survive. The notes
 * are re-anchored to the new text rather than mapped through the change: a
 * note whose quote is gone goes stale, as it would on reopening the file.
 */
export function replaceDoc(view: EditorView, text: string, base?: { before: PrFile; after: PrFile }, from: Outside = 'disk'): void {
  const doc = view.state.doc.toString()
  if (doc === text) return
  const notes: Note[] = view.state.field(notesField).notes
  view.dispatch({
    changes: minimalChange(doc, text),
    effects: base ? [setNotes.of(reanchor(text, notes)), prBase.of(base)] : setNotes.of(reanchor(text, notes)),
    annotations: fromDisk.of(from),
  })
}

/** The one replacement that turns `from` into `to`: common prefix and suffix left alone. */
export function minimalChange(from: string, to: string): ChangeSpec {
  let start = 0
  const max = Math.min(from.length, to.length)
  while (start < max && from.charCodeAt(start) === to.charCodeAt(start)) start++
  let end = 0
  while (end < max - start && from.charCodeAt(from.length - 1 - end) === to.charCodeAt(to.length - 1 - end)) end++
  return { from: start, to: from.length - end, insert: to.slice(start, to.length - end) }
}
