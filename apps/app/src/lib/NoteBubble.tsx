import { useLayoutEffect, useRef } from 'react'
import { isClosed, type Note } from '@stet/core'
import { X } from 'lucide-react'
import { NoteBadge, NoteSection, type NoteContext } from './NoteCard.js'

/** Width of the strip to the right of the draft that bubbles sit in, in pins view. */
export const BUBBLE_STRIP = 360
const BUBBLE_MARGIN = 8
/** Space kept between stacked bubbles. */
const GAP = 6
/** Space an open bubble keeps above the editor's foot, so its Reply and Done stay clear of the window's edge. */
const PILL_CLEARANCE = 24

/** The notes starting on one line, and where that line sits relative to the editor's box. */
export interface LineBubble {
  notes: Note[]
  /** The line's top edge, relative to the editor box. */
  top: number
}

export interface NoteMarginProps {
  /** One entry per line with notes, in document order. */
  lines: LineBubble[]
  /** The right edge of the pin gutter, relative to the editor box; bubbles start just after it. */
  left: number
  /** The note whose bubble is open; its line's bubble shows every note in full. */
  selectedId: string | null
  ctx: NoteContext
  /** A collapsed bubble was clicked: open its line's notes. */
  onOpen: (noteIds: string[]) => void
  onClose: () => void
}

const shortBody = (text: string) => (text.length > 110 ? text.slice(0, 107) + '…' : text)

/**
 * The margin of a shared document: every line's notes as a small bubble
 * level with that line, the clicked one open in full. Bubbles never
 * overlap: each sits at its line or just under the one above; the open one
 * stays level with its line (higher only when it would run past the foot of
 * the editor) and pushes the ones above it up. Heights come
 * from the DOM, so positions are set after each render rather than computed
 * in it. The parent re-renders on every layout change, so the bubbles
 * scroll with their lines.
 */
export function NoteMargin(p: NoteMarginProps) {
  const refs = useRef<(HTMLDivElement | null)[]>([])
  const openIndex = p.lines.findIndex((l) => l.notes.some((n) => n.id === p.selectedId))

  useLayoutEffect(() => {
    const els = p.lines.map((_, i) => refs.current[i])
    // A line scrolled off the top takes its bubble with it; the box clips them.
    const tops = p.lines.map((l) => l.top)
    // Down the page: nothing may start above the bubble before it ends.
    for (let i = 1; i < tops.length; i++) {
      const above = els[i - 1]
      if (above) tops[i] = Math.max(tops[i]!, tops[i - 1]! + above.offsetHeight + GAP)
    }
    // The open bubble stays level with its line, or rises just enough to end above the reader pill at the box's foot; whatever that displaces moves up.
    if (openIndex >= 0) {
      const open = els[openIndex]
      const box = open?.offsetParent?.clientHeight ?? Infinity
      // Held there only while its line is in sight above the pill; once the line scrolls under the pill the bubble goes with it,
      // so it never sits pinned at the foot stacking every bubble above it.
      const line = p.lines[openIndex]!.top
      const lifted = box - (open?.offsetHeight ?? 0) - PILL_CLEARANCE
      const hidden = box - PILL_CLEARANCE
      tops[openIndex] = line <= lifted ? line : line <= hidden ? lifted : lifted + (line - hidden)
      for (let i = openIndex - 1; i >= 0; i--) {
        const el = els[i]
        if (el) tops[i] = Math.min(tops[i]!, tops[i + 1]! - el.offsetHeight - GAP)
      }
      for (let i = openIndex + 1; i < tops.length; i++) {
        const above = els[i - 1]
        if (above) tops[i] = Math.max(tops[i]!, tops[i - 1]! + above.offsetHeight + GAP)
      }
    }
    els.forEach((el, i) => {
      if (el) el.style.top = `${tops[i]}px`
    })
  })

  return (
    <>
      {p.lines.map((line, i) => {
        const open = i === openIndex
        const lead = line.notes[0]!
        const settled = line.notes.every(isClosed)
        return (
          <div
            key={line.notes.map((n) => n.id).join(' ')}
            ref={(el) => {
              refs.current[i] = el
            }}
            className={`absolute rounded-md border border-line bg-bg text-[13px] ${open ? 'z-[2] flex max-h-[60%] flex-col overflow-hidden shadow-md' : 'z-[1] shadow-sm'}`}
            style={{ left: p.left, width: BUBBLE_STRIP - BUBBLE_MARGIN * 2 }}
            role={open ? 'dialog' : undefined}
            aria-label={open ? 'Notes on this line' : undefined}
          >
            {open ? (
              <>
                <button
                  className="absolute top-0 right-2 z-[1] rounded-md border-0 bg-bg px-2 py-1.5 text-muted hover:border-0"
                  onClick={p.onClose}
                  title="Close"
                  aria-label="Close"
                >
                  <X size={14} aria-hidden="true" />
                </button>
                {/* A long thread scrolls inside the bubble; the close button stays put above it. */}
                <div className="stet-scroll min-h-0">
                  {line.notes.map((note, j) => (
                    <NoteSection key={note.id} note={note} ctx={p.ctx} first={j === 0} />
                  ))}
                </div>
              </>
            ) : (
              <button
                className={`block w-full rounded-md border-0 bg-transparent px-3.5 py-2 text-left leading-[1.4] break-words hover:border-0 hover:bg-wash ${settled ? 'opacity-60' : ''}`}
                onClick={() => p.onOpen(line.notes.map((n) => n.id))}
                aria-label={`Open ${line.notes.length === 1 ? 'note' : `${line.notes.length} notes`} on this line`}
              >
                <span className="flex items-center gap-1.5">
                  <NoteBadge note={lead} />
                  {line.notes.length > 1 && <span className="text-[11px] text-muted">+{line.notes.length - 1}</span>}
                </span>
                <span className="mt-1 block text-muted">{shortBody(lead.body)}</span>
              </button>
            )}
          </div>
        )
      })}
    </>
  )
}
