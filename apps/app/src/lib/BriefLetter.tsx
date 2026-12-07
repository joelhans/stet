import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type TextareaHTMLAttributes } from 'react'
import type { Brief } from '@stet/core'
import type { BriefField, BriefQuestion } from '@stet/ai'
import { Check, X } from 'lucide-react'
import { Dots } from './Wordmark.js'

export interface BriefLetterProps {
  brief: Brief
  onBriefChange: (brief: Brief) => void
  /** "Looks good": the reader looks at the brief once; with no questions (or past them) the letter closes and the reader reads for Shape. */
  onDone: () => void
  /** The reader's questions, at most one per part, shown in the margin beside it. */
  questions: BriefQuestion[]
  /** The reader is reading the brief now. */
  reviewing: boolean
  /** The reader looked at the brief as it is and has nothing to ask. */
  ready: boolean
  onDismissQuestion: (q: BriefQuestion) => void
}

/** The reader's question in the letter's margin: plain gray, signed with the four dots. */
function Aside({ q, onDismiss }: { q: BriefQuestion | undefined; onDismiss: (q: BriefQuestion) => void }) {
  if (!q) return <span />
  return (
    <aside className="relative rounded-lg bg-bubble px-2.5 py-1.5 pr-6 text-[12px] leading-[1.4]">
      <Dots label="Stet" className="mb-1 pt-0.5" />
      {q.text}
      <button
        className="absolute top-1 right-1 border-0 bg-transparent p-1 text-muted hover:border-0 hover:text-fg"
        onClick={() => onDismiss(q)}
        title="Done with this question"
        aria-label="Dismiss question"
      >
        <X size={12} aria-hidden="true" />
      </button>
    </aside>
  )
}

/** A blank in the letter: one line that grows with what the writer types, never dragged. */
function Blank({
  value,
  inputRef,
  className = '',
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; inputRef?: (el: HTMLTextAreaElement | null) => void }) {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const fit = () => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }
  useLayoutEffect(fit, [value])
  // Text rewraps when the blank's width changes (the reader's margin opens, the window narrows), so it fits again then too.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fit()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <textarea
      ref={(el) => {
        ref.current = el
        inputRef?.(el)
      }}
      rows={1}
      value={value}
      className={`brief-blank min-w-0 ${className}`}
      {...rest}
    />
  )
}

// Each label ends where its blank begins, so every blank (and every beat) starts at the same edge.
const sentence = 'grid gap-1 text-[14px] leading-[1.5]'

/**
 * The brief as a short letter the writer finishes in their own words: why
 * the piece exists, who it is for, what they walk away with, and how it
 * flows, one beat per line. The blanks grow as the writer types. Nothing
 * here is ever filled in by the reader.
 */
export function BriefLetter({ brief, onBriefChange, onDone, questions, reviewing, ready, onDismissQuestion }: BriefLetterProps) {
  // A margin for the reader's questions opens once it is reading or has asked something.
  const margin = reviewing || questions.length > 0
  // In the dock's width, a question sits under the part it is about.
  const row = margin ? 'grid gap-1.5' : ''
  const aside = (field: BriefField) => margin && <Aside q={questions.find((q) => q.field === field)} onDismiss={onDismissQuestion} />
  // The beats keep the writer's empty lines while they type; they only snap
  // to the brief when it changed elsewhere, e.g. another file was opened.
  const flowKey = brief.flow.join('\n')
  const [beats, setBeats] = useState<string[]>(brief.flow)
  const [seenFlow, setSeenFlow] = useState(flowKey)
  if (flowKey !== seenFlow) {
    setSeenFlow(flowKey)
    if (beats.filter((b) => b.trim()).join('\n') !== flowKey) setBeats(brief.flow)
  }
  const shown = beats.length && beats[beats.length - 1] === '' ? beats : [...beats, '']
  const beatRefs = useRef<(HTMLTextAreaElement | null)[]>([])
  // Focus moves in the same commit that adds or removes a beat, so keys typed right after Enter land in the new one.
  const pendingFocus = useRef<number | null>(null)
  const focusBeat = (i: number) => {
    pendingFocus.current = i
  }
  useLayoutEffect(() => {
    if (pendingFocus.current === null) return
    const el = beatRefs.current[pendingFocus.current]
    pendingFocus.current = null
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  })

  function update(patch: Partial<Brief>) {
    onBriefChange({ ...brief, ...patch, updatedAt: new Date().toISOString() })
  }
  function setFlow(next: string[]) {
    setBeats(next)
    const flow = next.map((b) => b.trim()).filter(Boolean)
    setSeenFlow(flow.join('\n'))
    update({ flow })
  }

  function onBeatKey(e: KeyboardEvent<HTMLTextAreaElement>, i: number) {
    if (e.key === 'Enter' && !e.shiftKey) {
      // A new beat after this one.
      e.preventDefault()
      const next = [...shown]
      next.splice(i + 1, 0, '')
      setFlow(next)
      focusBeat(i + 1)
    } else if (e.key === 'Backspace' && shown[i] === '' && i > 0) {
      e.preventDefault()
      setFlow(shown.filter((_, j) => j !== i))
      focusBeat(i - 1)
    }
  }

  return (
    <div className="px-4 pt-3.5 pb-4">
      <p className="m-0 text-[16px] leading-[1.3]">What is this piece for?</p>
      <p className="mt-1 mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
        The reader reads the draft against this. It asks about it; it never writes it.
        {reviewing ? (
          <span className="ml-auto inline-flex items-center gap-1.5">
            <Dots reading label="Stet, reading the brief" /> reading your brief…
          </span>
        ) : (
          ready && (
            <span className="ml-auto inline-flex items-center gap-1 text-fg">
              <Check size={13} strokeWidth={2.5} className="text-done" aria-hidden="true" /> Good enough to read against
            </span>
          )
        )}
      </p>

      <div className="grid gap-2.5">
        <div className={row}>
          <label className={sentence}>
            <span>This piece exists because</span>
            <Blank value={brief.purpose} placeholder="what changes once it is read" onChange={(e) => update({ purpose: e.currentTarget.value })} />
          </label>
          {aside('purpose')}
        </div>
        <div className={row}>
          <label className={sentence}>
            <span>It&rsquo;s for</span>
            <Blank value={brief.audience} placeholder="who, what they already know, what they are trying to do" onChange={(e) => update({ audience: e.currentTarget.value })} />
          </label>
          {aside('audience')}
        </div>
        <div className={row}>
          <label className={sentence}>
            <span>When they finish, they&rsquo;ll</span>
            <Blank value={brief.promise} placeholder="the one thing they walk away with" onChange={(e) => update({ promise: e.currentTarget.value })} />
          </label>
          {aside('promise')}
        </div>
      </div>

      <div className={`${row} mt-4`}>
        {/* A list gives the grid no usable baseline, so the label is set level with the first beat's text by hand. */}
        <div className={`${sentence} items-start`}>
          <p className="m-0">It should flow like this:</p>
          <ol className="m-0 grid list-none gap-1.5 p-0">
            {shown.map((beat, i) => (
              <li key={i} className="relative">
                {/* The beat's number sits inside its blank, at the line's start, so the blanks keep the same edge as the ones above. */}
                <span className="pointer-events-none absolute top-[5px] left-2 text-[13px] leading-[1.45] text-muted tabular-nums" aria-hidden="true">
                  {i + 1}.
                </span>
                <Blank
                  className={`w-full ${i < 9 ? 'pl-[26px]' : 'pl-[32px]'}`}
                  inputRef={(el) => {
                    beatRefs.current[i] = el
                  }}
                  value={beat}
                  placeholder={i === 0 ? 'the first beat; Enter for the next' : ''}
                  aria-label={`Beat ${i + 1}`}
                  onChange={(e) => setFlow(shown.map((b, j) => (j === i ? e.currentTarget.value : b)))}
                  onKeyDown={(e) => onBeatKey(e, i)}
                />
              </li>
            ))}
          </ol>
        </div>
        {aside('flow')}
      </div>

      <div className="mt-4 flex items-center justify-end gap-3">
        {questions.length > 0 && !reviewing && <span className="text-[12px] text-muted">Answer in the brief, or go on as it is.</span>}
        <button className="border-accent bg-accent px-3 text-white hover:border-accent hover:opacity-90" onClick={onDone} disabled={reviewing}>
          {questions.length > 0 ? 'Read the draft' : 'Looks good'}
        </button>
      </div>
    </div>
  )
}
