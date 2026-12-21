import { useEffect, useRef, type MouseEvent } from 'react'
import { EditorView, keymap, highlightActiveLine } from '@codemirror/view'
import { EditorState, type Transaction } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { syntax } from '../editor/syntax.js'
import { draftProse, liveMarkdown, setLiveMarkdown } from '../editor/liveMarkdown.js'
import { notesExtension, notesField, type NotesState } from '../editor/notes.js'
import { readingExtension } from '../editor/reading.js'
import { fromDisk, prBase, prBaseHistory, type Outside } from '../editor/reload.js'
import type { PrFile } from './github.js'
import { foldPreamble, preambleExtension } from '../editor/preamble.js'
import { findExtension } from '../editor/find.js'
import { askExtension } from '../editor/ask.js'
import { contextMenuExtension, spellcheck } from '../editor/contextMenu.js'
import { conflictsExtension } from '../editor/conflicts.js'
import { wordCount } from '@stet/core'

export interface EditorProps {
  /** Initial document. Remount (change the `key`) to load another one. */
  doc: string
  liveMarkdown: boolean
  onReady: (view: EditorView) => void
  /** The writer changed the document. Not called for a reload from disk (see `replaceDoc`). */
  onDocChange: () => void
  /** Every transaction that changed the document, for the session recording, with where it came from when the writer did not type it. */
  onEdit: (tr: Transaction, from: Outside | undefined) => void
  onNotesChange: (state: NotesState) => void
  /** A margin pin was clicked; it carries every note that starts on its line. */
  onPinClick: (noteIds: string[]) => void
  /** Lines moved on screen (scroll, edits, resize), so anything aligned to a line should re-measure. */
  onLayout: () => void
  /** Undo or redo moved the PR's base back or forward with the text (see `prBase`). */
  onPrBase: (pr: PrFile) => void
  /** Ask Stet about the selected passage; null while asking is off. */
  onAsk: ((quote: string) => void) | null
  /** Words of prose in the draft and in the selection (0 without one), on load and whenever either changes. */
  onWords: (words: number, selected: number) => void
}

export function Editor(props: EditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  // CodeMirror holds its own state; the view is built once per mount and
  // reads the latest callbacks through a ref so they never go stale.
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    // Only prose counts: frontmatter, imports and tags are masked out. The mask keeps offsets, so a selection slices it.
    const countWords = (state: EditorState) => {
      const prose = state.field(draftProse)
      const selected = state.selection.ranges.reduce((n, r) => n + (r.empty ? 0 : wordCount(prose.slice(r.from, r.to))), 0)
      latest.current.onWords(wordCount(prose), selected)
    }
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: latest.current.doc,
        extensions: [
          history(),
          prBaseHistory,
          keymap.of([...defaultKeymap, ...historyKeymap]),
          syntax(),
          liveMarkdown(latest.current.liveMarkdown),
          highlightActiveLine(),
          EditorView.lineWrapping,
          notesExtension(),
          readingExtension(),
          preambleExtension(),
          findExtension(),
          conflictsExtension(),
          askExtension(() => latest.current.onAsk),
          contextMenuExtension(() => latest.current.onAsk),
          spellcheck,
          EditorView.updateListener.of((update) => {
            for (const tr of update.transactions) if (tr.docChanged) latest.current.onEdit(tr, tr.annotation(fromDisk))
            // Before onDocChange, so it weighs the text against the base that goes with it.
            for (const tr of update.transactions)
              if (!tr.annotation(fromDisk)) for (const e of tr.effects) if (e.is(prBase)) latest.current.onPrBase(e.value.after)
            if (update.docChanged && !update.transactions.some((tr) => tr.annotation(fromDisk))) latest.current.onDocChange()
            const before = update.startState.field(notesField)
            const after = update.state.field(notesField)
            if (before !== after) latest.current.onNotesChange(after)
            if (update.docChanged || update.geometryChanged || update.viewportChanged) latest.current.onLayout()
            if (update.docChanged || update.selectionSet) countWords(update.state)
          }),
        ],
      }),
    })
    // Frontmatter and MDX imports start folded; the writer is here for the prose.
    foldPreamble(view)
    countWords(view.state)
    // Scrolling does not go through the update listener.
    const onScroll = () => latest.current.onLayout()
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true })
    editor.current = view
    latest.current.onReady(view)
    return () => {
      view.scrollDOM.removeEventListener('scroll', onScroll)
      view.destroy()
    }
  }, [])

  useEffect(() => {
    if (editor.current) setLiveMarkdown(editor.current, props.liveMarkdown)
  }, [props.liveMarkdown])

  // Pins live in a gutter outside the content DOM, so their clicks come up through React.
  function onClick(event: MouseEvent<HTMLDivElement>) {
    const pin = (event.target as HTMLElement).closest?.('.mn-pin') as HTMLElement | null
    if (pin?.dataset.noteIds) latest.current.onPinClick(pin.dataset.noteIds.split(' '))
  }

  return <div className="h-full overflow-hidden" ref={host} onClick={onClick} />
}
