import { useState, type ReactNode } from 'react'
import { isClosed, type Note } from '@stet/core'
import type { DiscussionMessage } from '@stet/ai'
import { Check } from 'lucide-react'
import { Thread } from './Thread.js'

/** What every note card needs from the app, in its bubble beside the draft. */
export interface NoteContext {
  /** Notes whose quoted text has been edited since the reader raised them. */
  editedIds: Set<string>
  /** Notes the reader is looking at again right now because their text changed. */
  revisitingIds: Set<string>
  /** Conversations keyed by note id. */
  discussions: Record<string, DiscussionMessage[]>
  busyKey: string | null
  errors: Record<string, string>
  canDiscuss: boolean
  onDiscuss: (key: string, note: Note | null, text: string) => void
  /** The thread a lookup is running in, if any. */
  researchKey: string | null
  /** Stop the lookup that is running. */
  onStopLookup: () => void
  /** The writer is done with an open note; it stays, muted, as history. */
  onDone: (note: Note) => void
  /** A done or resolved note asks for attention again. */
  onReopen: (note: Note) => void
}

/** The kind tag carries the weight of a note in its color: a high note reads as a warning, a medium one as a caution. */
const severityTag: Record<Note['severity'], string> = {
  high: 'bg-warn/10 text-warn',
  medium: 'bg-caution/10 text-caution',
  low: 'bg-accent-soft text-accent-deep',
}

const tag = 'inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[9px] font-semibold tracking-[0.08em] uppercase'

/** The quoted words as the reader of the post sees them: links, emphasis and code marks dropped, then cut to one line. */
function shortQuote(q: string): string {
  const words = q
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|[^\w*])[*_](?=\S)(.+?)(?<=\S)[*_](?![\w*])/g, '$1$2')
  return words.length > 80 ? words.slice(0, 77) + '…' : words
}

/** A closed note keeps its kind, in gray, after a mint check. */
export const NoteBadge = ({ note }: { note: Note }) =>
  isClosed(note) ? (
    <span className={`${tag} bg-wash text-muted`} title={note.status === 'resolved' ? 'Resolved: the reader saw your change' : 'Done'}>
      <Check size={10} strokeWidth={3} className="text-done" aria-hidden="true" /> {note.kind}
    </span>
  ) : (
    <span className={`${tag} ${severityTag[note.severity]}`}>{note.kind}</span>
  )

/** The words the note is about, on their own line under the tag, in the draft's own face (Manrope has no italic of its own). */
const NoteQuote = ({ note, ctx }: { note: Note; ctx: NoteContext }) =>
  note.quote ? (
    <p className="mt-1 mb-0 leading-[1.4]">
      <q className="font-prose text-[12px] text-muted italic before:content-none after:content-none">{shortQuote(note.quote)}</q>
      {ctx.revisitingIds.has(note.id) ? (
        <span className="ml-1.5 text-[11px] text-accent-deep" title="You changed this text. The reader is looking at it again.">
          · reading again…
        </span>
      ) : (
        ctx.editedIds.has(note.id) && (
          <span className="ml-1.5 text-[11px] text-muted" title="You have changed this text since the reader saw it. The reader looks again after you pause.">
            · edited
          </span>
        )
      )}
    </p>
  ) : (
    <p className="mt-1 mb-0 leading-[1.4]">
      <em className="text-muted">whole piece</em>
    </p>
  )

/** The thread under a note: folded to the reader's latest word, or open with the reply box. */
function NoteReplies({ note, ctx, aside }: { note: Note; ctx: NoteContext; aside?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const messages = ctx.discussions[note.id] ?? []
  const last = messages[messages.length - 1]
  return (
    <>
      {!open && last?.role === 'reader' && (
        <p className="mt-1 mb-2 border-l-2 border-line pl-2 text-[12px] leading-[1.4] break-words text-muted">{last.text}</p>
      )}
      <div className="flex items-baseline gap-3">
        <button
          className="mb-2 border-0 bg-transparent px-0 py-0 text-[11px] text-muted hover:border-0 hover:text-fg"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
        >
          {open ? 'Hide replies' : messages.length ? `Replies (${messages.length})` : 'Reply'}
        </button>
        {aside}
      </div>
      {open && (
        <div className="pb-1">
          <Thread
            messages={messages}
            busy={ctx.busyKey === note.id || ctx.revisitingIds.has(note.id)}
            error={ctx.errors[note.id] ?? null}
            canSend={ctx.canDiscuss}
            placeholder="Talk back about this note. Enter to send."
            onSend={(text) => ctx.onDiscuss(note.id, note, text)}
            researching={ctx.researchKey === note.id}
            onStopLookup={ctx.onStopLookup}
          />
        </div>
      )}
    </>
  )
}

/** A note inside a bubble beside its line: no jump (it is already there), Done or Reopen as a text button. */
export function NoteSection({ note, ctx, first }: { note: Note; ctx: NoteContext; first: boolean }) {
  const closed = isClosed(note)
  return (
    <section className={`min-w-0 px-3.5 pt-2.5 ${closed ? 'text-muted' : ''} ${first ? '' : 'border-t border-t-line'}`}>
      <div className="pr-5 break-words">
        <NoteBadge note={note} />
        <NoteQuote note={note} ctx={ctx} />
      </div>
      <p className="mt-1.5 mb-1.5 leading-[1.45] break-words">{note.body}</p>
      <NoteReplies
        note={note}
        ctx={ctx}
        aside={
          <button
            className="mb-2 border-0 bg-transparent px-0 py-0 text-[11px] text-muted hover:border-0 hover:text-fg"
            onClick={() => (closed ? ctx.onReopen(note) : ctx.onDone(note))}
          >
            {closed ? 'Reopen' : 'Done'}
          </button>
        }
      />
    </section>
  )
}
