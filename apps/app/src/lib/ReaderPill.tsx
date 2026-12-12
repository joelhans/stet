import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { DEPTHS, DEPTH_HINT, DEPTH_LABEL, isClosed, type Brief, type Depth, type Note } from '@stet/core'
import { AlertCircle, Check, ChevronDown, ChevronRight, ChevronUp, MessageSquare, RotateCcw, X } from 'lucide-react'
import { BriefLetter } from './BriefLetter.js'
import { PassMark } from './ShapeCard.js'
import { currentPoint, isReady, passDone, type ShapePass } from './sessionStore.js'

export interface ReaderPillProps {
  /** Notes at the current depth. Those of other depths are not shown until the writer steps there. */
  notes: Note[]
  brief: Brief
  onBriefChange: (brief: Brief) => void
  /** The brief is the dock's body, over the step's own, until the writer says Done (`onBriefDone`). It is not a step: nothing waits on it. */
  briefOpen: boolean
  onBriefDone: () => void
  /** The step the writer is on: Shape or Line. */
  depth: Depth
  onDepthChange: (depth: Depth) => void
  /** The Shape pass on screen; its score and where it is in its points sit beside Shape. */
  pass: ShapePass
  /** Every pass on the working draft: Shape is ready for Line only when none has a point left open. */
  passes: ShapePass[]
  /** The dock is open: its body shows the step's work (the brief, the Shape card, Line's notes). ⌘⇧L, the chevron, or the segment beside the step toggles it. */
  cardOpen: boolean
  onToggleCard: () => void
  /** How wide the open dock is: the room right of the draft. */
  width: number
  /** Drag the card's left edge to set its width. */
  onResize?: (e: React.PointerEvent<HTMLDivElement>) => void
  /** Every note is showing as a bubble in the margin; otherwise only the one whose pin was clicked. */
  marginOpen: boolean
  onToggleMargin: () => void
  /** The critic is reading now. */
  reading: boolean
  /** What went wrong on the last read, when something did: a short label in place of "Read again" ("Sign in again", "Limit reached", "Read failed") and the message with the fix, on hover. */
  error: { label: string; text: string } | null
  /** Read the whole piece again from scratch, with the notes so far and the replies in mind. */
  onReread: () => void
  /** A model is set up but has not read this: the draft is too short yet to read for anything. */
  waitingForDraft: boolean
  /** The Shape card's content, for the open dock's body at Shape. */
  shape: ReactNode
  /** A new draft not yet read, being rewritten against the last one: its number; null otherwise. */
  rewriting: number | null
  /** The model has read Line against the brief as it stands, so no notes means nothing left. */
  lineRead: boolean
  /** The Shape card is on the talk that plans the passes, or on its plan; null otherwise. */
  planning?: 'talk' | 'plan' | null
}

const segment = 'inline-flex items-center gap-1.5 rounded-full border-0 bg-transparent px-2 py-1 text-[12px] hover:border-0 hover:bg-wash'

/**
 * The reader's dock, in the top right corner: one card whose first row never
 * changes (the two steps, Shape and Line; at Shape the pass's score and
 * where the writer is in its points; at Line the count of open notes, which
 * shows or hides them in the margin; Read again, whose failure shows there
 * with the error on hover; and a chevron). Open, the card grows a body below
 * that row with the step's work: the Shape card or Line's notes, or the brief
 * while the writer has it open. Closed, it is only that row. Stepping opens it; the chevron, the
 * segment beside the step, and ⌘⇧L close and open it.
 */
export function ReaderPill(p: ReaderPillProps) {
  const pass = p.pass
  const impression = pass.impression ?? null
  const open = p.notes.filter((n) => n.status === 'open')
  const closed = p.notes.filter(isClosed)
  const lined = open.filter((n) => n.anchor)
  const resume = currentPoint(pass)
  /** Line has been read and nothing is open: the piece is ready to publish. */
  const publishable = p.lineRead && !p.reading && !p.error && open.length === 0
  /** Where the writer is in the pass's points, or what it waits on. */
  const where = p.planning ? (
    <span>{p.planning === 'talk' ? 'Talking it through' : 'The plan'}</span>
  ) : pass.unasked && p.rewriting !== null ? (
    <span>Rewriting</span>
  ) : pass.unasked ? (
    <span className="text-accent-deep">What should it read for?</span>
  ) : p.waitingForDraft && !impression && !pass.source && !pass.plan ? (
    <span>Waiting for a draft</span>
  ) : isReady(pass, p.passes) ? (
    <span className="text-fg">Ready for Line</span>
  ) : passDone(pass) ? (
    <span>Pass done</span>
  ) : pass.points.length === 0 ? null : resume?.status === 'open' ? (
    <span>
      {pass.source && `${pass.source.name} · `}Point {pass.points.indexOf(resume) + 1} of {pass.points.length}
    </span>
  ) : (
    <span>All points done</span>
  )
  const notesLabel = publishable ? <span className="text-fg">Ready to publish</span> : `${lined.length} ${lined.length === 1 ? 'note' : 'notes'}`

  // The row never clips its own labels: when it runs out of room, Read again
  // drops its label first (it keeps the icon, aria-label and tooltip), and
  // takes it back only once the spacer has room for it, so it does not flicker.
  const row = useRef<HTMLDivElement>(null)
  const spacer = useRef<HTMLSpanElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const labelWidth = useRef(0)
  const [rereadLabel, setRereadLabel] = useState(true)
  useLayoutEffect(() => {
    const r = row.current
    if (!r) return
    const fit = () => {
      if (label.current) {
        const clipped = r.scrollWidth > r.clientWidth || [...r.querySelectorAll<HTMLElement>('.truncate')].some((e) => e.scrollWidth > e.clientWidth)
        if (clipped) {
          labelWidth.current = label.current.getBoundingClientRect().width
          setRereadLabel(false)
        }
      } else if (spacer.current && spacer.current.getBoundingClientRect().width >= labelWidth.current + 10) setRereadLabel(true)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(r)
    return () => observer.disconnect()
  })

  return (
    <div
      className="absolute top-3 right-3 z-[3] flex max-h-[calc(100%-24px)] max-w-[calc(100%-24px)] flex-col rounded-xl border border-line bg-panel shadow-lg"
      style={{ width: p.width }}
      aria-label="Reader"
    >
      {p.onResize && (
        <div
          className="absolute inset-y-3 -left-1.5 z-[1] w-3 cursor-col-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the card"
          onPointerDown={p.onResize}
        />
      )}
      <div className="flex items-center gap-0.5 px-2 py-1 whitespace-nowrap" ref={row}>
        <span className="inline-flex min-w-0 items-center" role="radiogroup" aria-label="Step">
          {DEPTHS.map((d, i) => (
            <span key={d} className={`inline-flex items-center ${d === 'shape' && p.depth === 'shape' ? 'min-w-0' : 'shrink-0'}`}>
              {i > 0 && <ChevronRight size={11} className="shrink-0 text-line" aria-hidden="true" />}
              <button
                role="radio"
                aria-checked={p.depth === d}
                className={`${segment} shrink-0 px-1.5 ${d === p.depth ? 'font-semibold text-fg' : 'text-muted'}`}
                onClick={() => p.onDepthChange(d)}
                title={DEPTH_HINT[d]}
              >
                {DEPTH_LABEL[d]}
              </button>
              {d === 'shape' && p.depth === 'shape' && (
                <button
                  className={`${segment} stet-dots-arrive min-w-0 overflow-hidden px-1.5 text-muted`}
                  onClick={p.onToggleCard}
                  aria-expanded={p.cardOpen}
                  title={`${p.cardOpen ? 'Put away' : 'Bring out'} the letter and its points (⌘⇧L)`}
                >
                  {(pass.source || pass.impression) && !p.planning && <PassMark pass={pass} />}
                  <span className="truncate">{where}</span>
                </button>
              )}
              {/* Only Line raises notes; the count shows or hides them in the margin. */}
              {d === 'line' && p.depth === 'line' && (
                <button
                  className={`${segment} px-1.5 ${p.marginOpen ? 'bg-wash text-fg' : 'text-muted'}`}
                  onClick={p.onToggleMargin}
                  aria-pressed={p.marginOpen}
                  title={`${p.marginOpen ? 'Hide' : 'Show'} the notes in the margin (${open.length} open · ${closed.length} done). Pins open one at a time either way. ⌘⇧M`}
                >
                  {publishable ? (
                    <span className="inline-flex size-[15px] items-center justify-center rounded-full bg-done text-white">
                      <Check size={10} strokeWidth={3} aria-hidden="true" />
                    </span>
                  ) : (
                    <MessageSquare size={13} aria-hidden="true" />
                  )}
                  {notesLabel}
                </button>
              )}
            </span>
          ))}
        </span>
        <span className="min-w-1 flex-1" ref={spacer} />
        {/* Nothing reads a new draft until the writer compares or starts a pass. */}
        {p.rewriting === null && (
        <button
          className={`${segment} shrink-0 ${p.error && !p.reading ? 'text-warn' : 'text-muted'} disabled:opacity-60`}
          disabled={p.reading}
          onClick={p.onReread}
          aria-label={p.reading ? 'Reading' : p.error ? `${p.error.label}: ${p.error.text}` : 'Read again'}
          title={
            p.error && !p.reading
              ? p.error.label === 'Read failed'
                ? `The last read failed: ${p.error.text}. Click to try again.`
                : p.error.text
              : p.depth === 'shape'
                ? 'Read the whole piece again for a fresh letter, keeping the points so far in mind'
                : 'Read the whole piece again from the top, keeping the notes so far and your replies in mind'
          }
        >
          {p.error && !p.reading ? (
            <AlertCircle size={13} strokeWidth={2} aria-hidden />
          ) : (
            <RotateCcw size={13} strokeWidth={2} className={p.reading ? 'animate-spin [animation-direction:reverse]' : ''} aria-hidden />
          )}
          {rereadLabel && <span ref={label}>{p.reading ? 'Reading…' : p.error ? p.error.label : 'Read again'}</span>}
        </button>
        )}
        <button
          className={`${segment} shrink-0 px-1.5 text-muted`}
          onClick={p.onToggleCard}
          aria-expanded={p.cardOpen}
          aria-label={p.cardOpen ? 'Put away' : 'Bring out'}
          title={`${p.cardOpen ? 'Put away' : 'Bring out'} (⌘⇧L)`}
        >
          {p.cardOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
        </button>
      </div>
      {p.cardOpen && (
        <div className="stet-dock-in flex min-h-0 flex-col border-t border-line text-[14px]">
          {p.briefOpen ? (
            <div className="stet-scroll min-h-0">
              <BriefLetter brief={p.brief} onBriefChange={p.onBriefChange} onDone={p.onBriefDone} />
            </div>
          ) : p.depth === 'shape' ? (
            p.shape
          ) : (
            <div className="grid gap-2 px-4 py-3.5">
              <p className="m-0 leading-[1.5]">
                {publishable
                  ? 'Nothing open. Ready to publish.'
                  : open.length
                    ? `${open.length} open ${open.length === 1 ? 'note' : 'notes'} beside the draft${closed.length ? `, ${closed.length} done` : ''}. Click a pin to open one.`
                    : p.reading
                      ? 'Reading line by line…'
                      : 'No notes yet.'}
              </p>
              {open.length > 0 && (
                <span>
                  <button className="inline-flex items-center gap-1" onClick={p.onToggleMargin}>
                    {p.marginOpen ? <X size={12} aria-hidden="true" /> : <MessageSquare size={12} aria-hidden="true" />}
                    {p.marginOpen ? 'Hide them in the margin' : 'Show them all in the margin'}
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
