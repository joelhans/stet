import { useEffect, useRef } from 'react'
import { EditorView, keymap } from '@codemirror/view'
import { EditorState } from '@codemirror/state'
import { defaultKeymap } from '@codemirror/commands'
import { X } from 'lucide-react'
import { syntax } from '../editor/syntax.js'
import { liveMarkdown, setLiveMarkdown } from '../editor/liveMarkdown.js'
import { foldPreamble, preambleExtension } from '../editor/preamble.js'
import { findExtension } from '../editor/find.js'
import { readingExtension, setHere } from '../editor/reading.js'
import { askExtension } from '../editor/ask.js'
import { contextMenuExtension } from '../editor/contextMenu.js'
import { findQuote } from '@stet/core'
import { draftLabel, type Draft } from './drafts.js'

export interface DraftPaneProps {
  /** The earlier draft on show. Remount (change the `key`) to show another. */
  draft: Draft
  liveMarkdown: boolean
  /** Every earlier draft, to pick another once there are several. */
  drafts: Draft[]
  onPick: (n: number) => void
  onClose: () => void
  /** Where to open it, the first time: the place the writer was when they set it aside. Taken once. */
  takeStart: () => number | null
  /** A passage of this draft the point on screen recalls, marked "was" and scrolled to; null for none. */
  was: string | null
  /** Ask Stet about the selected passage; null when no model is set up. */
  onAsk: ((quote: string) => void) | null
}

/**
 * An earlier draft beside the working one, read only: the writer's own
 * text, to select, copy, and search (⌘F) while they rewrite. No pins, notes,
 * or braces; the draft font a size smaller and in muted ink, so the live
 * side is the one that looks live.
 */
export function DraftPane(p: DraftPaneProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef(p)
  latest.current = p
  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: latest.current.draft.text,
        extensions: [
          EditorState.readOnly.of(true),
          keymap.of(defaultKeymap),
          syntax(),
          liveMarkdown(latest.current.liveMarkdown),
          EditorView.lineWrapping,
          preambleExtension(),
          findExtension(),
          readingExtension(),
          askExtension(() => latest.current.onAsk),
          contextMenuExtension(() => latest.current.onAsk),
        ],
      }),
    })
    foldPreamble(v)
    const at = latest.current.takeStart()
    if (at !== null && at <= v.state.doc.length) v.dispatch({ effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 24 }) })
    view.current = v
    return () => v.destroy()
  }, [])

  useEffect(() => {
    if (view.current) setLiveMarkdown(view.current, p.liveMarkdown)
  }, [p.liveMarkdown])

  useEffect(() => {
    const v = view.current
    if (!v) return
    const at = p.was ? findQuote(v.state.doc.toString(), p.was) : null
    v.dispatch({ effects: [setHere.of(at && { spots: [{ quote: p.was!, anchor: at }], at: 0, label: 'was' }), ...(at ? [EditorView.scrollIntoView(at.from, { y: 'center' })] : [])] })
  }, [p.was])

  return (
    <section className="stet-old flex h-full min-w-0 flex-col bg-bg" aria-label={`Draft ${p.draft.n}, read only`}>
      <div className="flex items-center gap-1.5 border-b border-line px-3 py-1.5 text-[12px] text-muted">
        {p.drafts.length > 1 ? (
          <select
            className="min-w-0 border-transparent bg-transparent py-0 pl-1 text-[12px] text-muted hover:border-line"
            value={p.draft.n}
            onChange={(e) => p.onPick(Number(e.currentTarget.value))}
            aria-label="Earlier draft"
          >
            {p.drafts.map((d) => (
              <option key={d.n} value={d.n}>
                {draftLabel(d)}
              </option>
            ))}
          </select>
        ) : (
          <span className="truncate">{draftLabel(p.draft)}</span>
        )}
        <span className="shrink-0">· read only</span>
        <span className="flex-1" />
        <button className="shrink-0 border-transparent bg-transparent px-1 py-0.5 text-muted hover:border-line" onClick={p.onClose} title="Put away (⌘⇧D)" aria-label="Put away">
          <X size={13} aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1" ref={host} />
    </section>
  )
}
