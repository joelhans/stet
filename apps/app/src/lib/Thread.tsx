import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { DiscussionMessage } from '@stet/ai'
import { ArrowUp, Check, ChevronDown, PenLine, Search, X } from 'lucide-react'
import { ModelNotice } from './ModelNotice.js'
import { Dots } from './Wordmark'

export interface ThreadProps {
  messages: DiscussionMessage[]
  busy: boolean
  error: string | null
  /** False when no model is configured; the box explains instead of sending. */
  canSend: boolean
  placeholder: string
  onSend: (text: string) => void
  /** A lookup is running in this thread; it takes a while. */
  researching?: boolean
  /** Stop the running lookup. */
  onStopLookup?: () => void
  /** A passage of an earlier draft the writer picked to ask about: quoted over the box, sent with the next message. */
  about?: { draft: number; quote: string } | null
  onClearAbout?: () => void
  /** Fill the room it is given: the messages scroll in it, and the box stays at its foot, scrolled to the latest. */
  fill?: boolean
  /** Something Stet offers after the messages, such as a comparison read: list items, shown as the thread's last word. */
  footer?: ReactNode
}

const bubble: Record<DiscussionMessage['role'], string> = {
  reader: 'justify-self-start bg-bubble',
  // The accent at half strength: the writer's own words, quieter than the pins and callouts that use the full tint.
  writer: 'justify-self-end bg-accent-soft/50',
}

/** The reader signs its messages with the four dots; the writer's need no label. */
const Signature = () => <Dots label="Stet" className="mb-1.5 pt-0.5" />

/**
 * Scroll the nearest scrolling box (the bubble's, or the popover's) just far
 * enough to show `el`. Not `scrollIntoView`: that also scrolls every
 * ancestor, the editor box included, which shifts the whole draft up out of
 * reach whenever a bubble runs past the box's foot.
 */
function revealInScroller(el: HTMLElement) {
  for (let box = el.parentElement; box; box = box.parentElement) {
    const overflow = getComputedStyle(box).overflowY
    if (overflow !== 'auto' && overflow !== 'scroll') continue
    const below = el.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom
    if (below > 0) box.scrollTop += below
    return
  }
}

/** A back-and-forth with the reader: about one note, or about the piece. */
/** One line of Stet's Markdown: `code`, **bold**, and *italic* or _italic_. Display only; the text is unchanged. */
function inline(text: string, key = ''): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|\b_[^_\n]+_\b)/).map((part, i) => {
    const k = `${key}${i}`
    if (i % 2 === 0) return part
    if (part.startsWith('`'))
      return (
        <code key={k} className="rounded bg-wash px-1 font-mono text-[0.88em]">
          {part.slice(1, -1)}
        </code>
      )
    if (part.startsWith('**')) return <strong key={k} className="font-semibold">{inline(part.slice(2, -2), k)}</strong>
    return <em key={k}>{inline(part.slice(1, -1), k)}</em>
  })
}

const BULLET = /^\s*[-*•]\s+/
const NUMBERED = /^\s*(\d+)[.)]\s+/

/**
 * What Stet says, with its Markdown drawn: paragraphs, bulleted and
 * numbered lists (a line under an item continues it), headings as bold
 * lines, and the inline marks. The writer's own messages are shown as typed.
 */
function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  for (const [b, chunk] of text.trim().split(/\n\s*\n/).entries()) {
    const lines = chunk.split('\n')
    const kind = BULLET.test(lines[0]!) ? 'ul' : NUMBERED.test(lines[0]!) ? 'ol' : null
    if (!kind) {
      const heading = lines.length === 1 && /^#{1,6}\s+/.test(lines[0]!)
      blocks.push(
        <p key={b} className={`m-0 ${heading ? 'font-semibold' : ''}`}>
          {lines.flatMap((l, i) => [...(i ? [<br key={`br${i}`} />] : []), ...inline(heading ? l.replace(/^#+\s+/, '') : l, `${b}.${i}.`)])}
        </p>,
      )
      continue
    }
    const marker = kind === 'ul' ? BULLET : NUMBERED
    const items: string[] = []
    for (const l of lines) {
      if (marker.test(l) || !items.length) items.push(l.replace(marker, ''))
      else items[items.length - 1] += ` ${l.trim()}`
    }
    const List = kind
    blocks.push(
      <List key={b} start={kind === 'ol' ? Number(lines[0]!.match(NUMBERED)![1]) : undefined} className={`m-0 grid gap-1 pl-5 ${kind === 'ul' ? 'list-disc' : 'list-decimal'}`}>
        {items.map((item, i) => (
          <li key={i}>{inline(item, `${b}.${i}.`)}</li>
        ))}
      </List>,
    )
  }
  return <div className="grid gap-2 whitespace-normal">{blocks}</div>
}

/** What a lookup's answer rests on, folded under one line until the writer opens it: the sources it cites, then every lookup it made, folded again. Long tool names and paths wrap anywhere (the bubble sets it) so they never widen the bubble. */
function ResearchFooter({ research }: { research: NonNullable<DiscussionMessage['research']> }) {
  const n = research.sources.length
  const made = research.calls.length
  const count = [n ? `${n} ${n === 1 ? 'source' : 'sources'}` : '', made ? `${made} ${made === 1 ? 'lookup' : 'lookups'}` : ''].filter(Boolean).join(', ')
  return (
    <details className="mt-1.5 border-t border-line pt-1.5 text-[11px] leading-[1.35] text-muted">
      <summary className="flex cursor-pointer list-none items-center gap-1 select-none hover:text-fg [&::-webkit-details-marker]:hidden">
        <Search size={10} strokeWidth={2.5} aria-hidden="true" />
        <span className="font-semibold tracking-[0.06em] uppercase">{research.found ? 'Research' : 'Research · not found'}</span>
        {count && <span>· {count}</span>}
        <ChevronDown size={11} className="stet-fold" aria-hidden="true" />
      </summary>
      <div className="mt-1 grid gap-1">
        {n > 0 && (
          <ul className="grid gap-0.5">
            {research.sources.map((s, i) => (
              <li key={i}>
                <code className="font-mono text-[10.5px] text-fg">{s.ref}</code>
                {s.detail && <> · {s.detail}</>}
              </li>
            ))}
          </ul>
        )}
        {made > 0 && (
          <details>
            <summary className="cursor-pointer select-none">Every lookup made</summary>
            <ul className="mt-0.5 grid gap-0.5">
              {research.calls.map((c, i) => (
                <li key={i} className="font-mono text-[10.5px]">
                  {c}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </details>
  )
}

/** One message in a thread: the reader's on gray, signed with the dots; the writer's on the accent. */
export function ThreadMessage({ m, reader, onJump }: { m: DiscussionMessage; reader?: string; onJump?: (quote: string) => void }) {
  if (m.edit) {
    const short = m.text.length > 140 ? m.text.slice(0, 137) + '…' : m.text
    return (
      <li className={`max-w-[92%] min-w-0 rounded-lg leading-[1.45] ${bubble.writer}`}>
        <button
          className="block w-full rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-left hover:border-0 disabled:opacity-100"
          onClick={() => onJump?.(m.text)}
          disabled={!onJump}
          title={onJump ? 'Go to this passage' : undefined}
        >
          <span className="mb-0.5 flex items-center gap-1 text-[11px] leading-[1.35] text-accent-deep">
            <PenLine size={10} strokeWidth={2.5} aria-hidden="true" /> You changed
          </span>
          <span className="font-prose text-[12px] [overflow-wrap:anywhere]">{short}</span>
        </button>
      </li>
    )
  }
  return (
    <li className={`max-w-[92%] min-w-0 rounded-lg px-2.5 py-1.5 leading-[1.45] whitespace-pre-wrap [overflow-wrap:anywhere] ${bubble[m.role]}`}>
      {m.role === 'reader' && (reader && !m.research ? <span className="mb-1 block text-xs font-extrabold text-accent-deep">{reader}</span> : <Signature />)}
      {m.about && <About about={m.about} />}
      {m.lookup && (
        <span className="mb-0.5 flex items-center gap-1 text-[11px] leading-[1.35] text-accent-deep">
          <Search size={10} strokeWidth={2.5} aria-hidden="true" /> Look up
        </span>
      )}
      {m.role === 'reader' ? <Markdown text={m.text} /> : m.text}
      {m.research && <ResearchFooter research={m.research} />}
      {m.resolved && (
        <span className="mt-1 flex items-center gap-1 text-[11px] leading-[1.35] text-muted">
          <Check size={11} strokeWidth={3} className="text-done" aria-hidden="true" /> Stet marked as Done
        </span>
      )}
    </li>
  )
}

/** The passage of an earlier draft a message asks about, quoted short. */
function About({ about, onClear }: { about: { draft: number; quote: string }; onClear?: () => void }) {
  const short = about.quote.length > 160 ? about.quote.slice(0, 157) + '…' : about.quote
  return (
    <span className="mb-1 flex items-start gap-1.5 border-l-2 border-line-strong pl-2 text-[12px] leading-[1.4] text-muted">
      <span className="min-w-0 flex-1">
        <span className="text-[11px]">Draft {about.draft}: </span>
        <span className="font-prose [overflow-wrap:anywhere]">{short}</span>
      </span>
      {onClear && (
        <button className="shrink-0 border-0 bg-transparent p-0 text-muted hover:border-0 hover:text-fg" onClick={onClear} aria-label="Don’t quote this">
          <X size={12} aria-hidden="true" />
        </button>
      )}
    </span>
  )
}

/** The reader is replying, or looking something up, which takes longer. */
export function PendingMessage({ researching, label, onStop }: { researching: boolean; label?: string; onStop?: () => void }) {
  return (
    <li className={`max-w-[92%] rounded-lg px-2.5 py-2 ${bubble.reader}`}>
      {researching ? (
        <span className="flex items-center gap-2 text-[12px] text-muted">
          <Dots reading label="Stet, looking it up" className="py-1" /> Looking it up. This can take a few minutes.
          {onStop && (
            <button className="ml-auto border-0 bg-transparent p-0 text-[12px] text-muted underline hover:border-0 hover:text-fg" onClick={onStop}>
              Stop
            </button>
          )}
        </span>
      ) : label ? (
        <span className="flex items-center gap-2 text-[12px] text-muted">
          <Dots reading label={`Stet, ${label}`} className="py-1" /> {label}
        </span>
      ) : (
        <Dots reading label="Stet, replying" className="py-1" />
      )}
    </li>
  )
}

/** Lines the box shows before it scrolls; it starts at three. */
const COMPOSER_MAX_PX = 220

/**
 * The box the writer talks to Stet in, like Amp's own: three lines tall,
 * growing as they type (upward, where it sits at the foot of a column) until
 * COMPOSER_MAX_PX, then scrolling. Send sits inside it, at
 * its foot. Enter sends; Shift+Enter makes a new line.
 */
export function Composer(p: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  disabled?: boolean
  onSend: () => void
  boxRef?: RefObject<HTMLTextAreaElement | null>
}) {
  const own = useRef<HTMLTextAreaElement>(null)
  const box = p.boxRef ?? own
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_PX)}px`
    el.style.overflowY = el.scrollHeight > COMPOSER_MAX_PX ? 'auto' : 'hidden'
  }, [p.value, box])
  const has = !!p.value.trim()
  return (
    <div
      className={`flex shrink-0 flex-col rounded-xl border border-line bg-bg focus-within:border-accent ${p.disabled ? 'opacity-70' : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) box.current?.focus()
      }}
    >
      <textarea
        ref={box}
        className="block w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-[13px] leading-[1.45] outline-none focus:outline-none"
        rows={3}
        placeholder={p.placeholder}
        disabled={p.disabled}
        value={p.value}
        onChange={(e) => p.onChange(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            if (has && !p.disabled) p.onSend()
          }
        }}
      />
      <div className="flex items-center gap-1.5 px-2 pb-2">
        <span className="flex-1" />
        <button
          className="grid size-7 place-items-center rounded-full border-0 bg-accent p-0 text-white hover:border-0 hover:opacity-90 disabled:bg-line-strong"
          onClick={p.onSend}
          disabled={!has || p.disabled}
          aria-label="Send"
          title="Send (Enter)"
        >
          <ArrowUp size={15} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

export function Thread({ messages, busy, error, canSend, placeholder, onSend, researching, onStopLookup, about, onClearAbout, fill, footer }: ThreadProps) {
  const [draft, setDraft] = useState('')
  const tail = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // Filling its room, the thread opens on its latest message.
  useEffect(() => {
    if (fill && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [fill])
  // When the box grows into the messages' room, they move up with it instead of sliding under it. Read to the end, the thread stays
  // at its end whatever changes size (the box, a message arriving, a lookup's footer); scrolled back, its bottom edge stays put.
  const pinBottom = useCallback(
    (el: HTMLDivElement | null) => {
      list.current = el
      if (!fill || !el) return
      let height = el.clientHeight
      let atEnd = true
      const onScroll = () => {
        atEnd = el.scrollHeight - el.clientHeight - el.scrollTop < 4
      }
      const watch = new ResizeObserver(() => {
        if (atEnd) el.scrollTop = el.scrollHeight
        else el.scrollTop += height - el.clientHeight
        height = el.clientHeight
      })
      watch.observe(el)
      if (el.firstElementChild) watch.observe(el.firstElementChild)
      el.addEventListener('scroll', onScroll, { passive: true })
      return () => {
        watch.disconnect()
        el.removeEventListener('scroll', onScroll)
      }
    },
    [fill],
  )
  // A passage picked to ask about puts the writer in the box.
  useEffect(() => {
    if (about) box.current?.focus()
  }, [about])

  // Opening a thread shows it from the top. Only a message or a pending reply that arrives after that scrolls to the tail.
  const seen = useRef({ count: messages.length, busy, footer: !!footer })
  useEffect(() => {
    const pending = busy || !!researching
    const grew = messages.length > seen.current.count || (pending && !seen.current.busy) || (!!footer && !seen.current.footer)
    seen.current = { count: messages.length, busy: pending, footer: !!footer }
    if (grew && tail.current) revealInScroller(tail.current)
  }, [messages.length, busy, researching, !!footer])

  useEffect(() => {
    if (error && tail.current) revealInScroller(tail.current)
  }, [error])

  const pending = busy || !!researching
  function submit() {
    const text = draft.trim()
    if (!text || pending || !canSend) return
    setDraft('')
    onSend(text)
  }
  return (
    <div className={fill ? 'flex min-h-0 min-w-0 flex-col gap-2' : 'grid min-w-0 gap-2'}>
      {(messages.length > 0 || footer || error) && (
        <div className={fill ? 'stet-scroll -mr-2 min-h-[120px] shrink pr-2' : ''} ref={pinBottom}>
          <ol className="m-0 grid gap-1.5">
            {messages.map((m, i) => (
              <ThreadMessage key={i} m={m} />
            ))}
            {pending && <PendingMessage researching={!!researching} onStop={onStopLookup} />}
            {error && <li><ModelNotice text={error} className="py-1" /></li>}
            {!pending && footer}
          </ol>
          {fill && <div ref={tail} />}
        </div>
      )}
      {about && <About about={about} onClear={onClearAbout} />}
      <Composer
        boxRef={box}
        value={draft}
        onChange={setDraft}
        placeholder={canSend ? placeholder : 'Set up a model to talk with the reader.'}
        disabled={!canSend || pending}
        onSend={submit}
      />
      {!fill && <div ref={tail} />}
    </div>
  )
}
