import type { ReactNode } from 'react'
import { isClosed, type Note, type ReaderName } from '@stet/core'
import { AlertCircle, RotateCcw } from 'lucide-react'
import { currentPoint, isReady, passDone, type ShapePass } from './sessionStore.js'
import { PassMark } from './ShapeCard.js'
import { Witness } from './Witness.js'
import type { Quartet } from './quartet.js'

export const places = ['Write', 'Shape', 'Line'] as const
export type Place = (typeof places)[number]

interface ReadingProps {
  quartet: Quartet
  active?: ReaderName
  busy: boolean
  reading: boolean
  error: { label: string; text: string } | null
  onReread: () => void
  waitingForDraft: boolean
}

function Reread(p: ReadingProps) {
  if (p.waitingForDraft) return <span>Waiting for a draft</span>
  return (
    <button className={`quiet-action ml-auto ${p.error ? 'text-warn' : ''}`} disabled={p.reading} onClick={p.onReread} title={p.error?.text ?? 'Read this step again (⌘R)'}>
      {p.error ? <AlertCircle size={13} /> : <RotateCcw size={13} />}
      {p.reading ? 'Reading…' : p.error?.label ?? 'Read again'}
    </button>
  )
}

/** At Line the whole margin belongs to the notes, even as they scroll past the top. */
export function LineReader(p: ReadingProps & { notes: Note[]; marginOpen: boolean; onToggleMargin: () => void; lineRead: boolean }) {
  const open = p.notes.filter((n) => n.status === 'open' && n.anchor).length
  const ready = p.lineRead && !p.reading && !p.error && p.notes.every(isClosed)
  return (
    <div className="flex items-center gap-1 text-xs font-semibold text-muted">
      <div className="w-[min(12vw,130px)]"><Witness line active={p.active} quartet={p.quartet} busy={p.busy} asleep={ready} /></div>
      <button className="quiet-action" aria-pressed={p.marginOpen} title="Show or hide all notes (⌘⇧M)" onClick={p.onToggleMargin}>
        {p.marginOpen ? 'Hide notes' : ready ? 'Ready to publish' : open ? `Show ${open} ${open === 1 ? 'note' : 'notes'}` : '0 notes'}
      </button>
      <Reread {...p} />
    </div>
  )
}

interface ReaderProps extends ReadingProps {
  editingPass: boolean
  comparing: boolean
  width: number
  onResize: (e: React.PointerEvent<HTMLDivElement>) => void
  pass: ShapePass
  passes: ShapePass[]
  children: ReactNode
}

export function Reader(p: ReaderProps) {
  const { pass } = p
  const point = currentPoint(pass)
  const finished = passDone(pass)
  const progress = isReady(pass, p.passes) ? 'Ready for Line' : finished ? 'Pass done'
    : point?.status === 'open' ? `Point ${pass.points.indexOf(point) + 1} of ${pass.points.length}`
    : pass.points.length ? 'All points done' : ''
  const showPass = p.editingPass && !pass.unasked
  return (
    <aside className="reader absolute inset-y-0 right-3 z-[3] flex flex-col" style={{ width: p.width }} aria-label="Reader">
      <div className="absolute inset-y-0 -left-1.5 w-3 cursor-col-resize hover:bg-line/30" role="separator" aria-orientation="vertical" aria-label="Resize the reader" onPointerDown={p.onResize} />
      <div className="shrink-0 px-4 pt-5">
        <div className="w-[min(60%,29vh,230px)]">
          <Witness active={p.active} quartet={p.quartet} busy={p.busy} comparing={p.comparing} asleep={showPass && finished} />
        </div>
        {showPass && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold text-muted">
            {(pass.source || pass.impression) && <PassMark pass={pass} />}
            {progress}
            {!pass.source && !pass.plan && !pass.compare && <Reread {...p} />}
          </div>
        )}
      </div>
      {p.children}
    </aside>
  )
}
