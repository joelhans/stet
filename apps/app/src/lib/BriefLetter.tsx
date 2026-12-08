import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type TextareaHTMLAttributes } from 'react'
import type { Brief } from '@stet/core'

export interface BriefLetterProps {
  brief: Brief
  onBriefChange: (brief: Brief) => void
  /** Done: the brief goes away and the dock shows the step again. */
  onDone: () => void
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
 * flows, one beat per line. Nothing waits on it: Stet takes what is left
 * open from the draft and asks, as a Shape point, only where the draft
 * leaves it unclear; an answer that settles one lands here word for word.
 * The blanks grow as the writer types. Nothing here is ever filled in by
 * the reader.
 */
export function BriefLetter({ brief, onBriefChange, onDone }: BriefLetterProps) {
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
      <p className="mt-1 mb-4 text-[12px] leading-[1.5] text-muted">
        Optional. Stet takes what you leave blank from the draft, and asks when the draft leaves it unclear. It never writes here.
      </p>

      <div className="grid gap-2.5">
        <div>
          <label className={sentence}>
            <span>This piece exists because</span>
            <Blank value={brief.purpose} placeholder="what changes once it is read" onChange={(e) => update({ purpose: e.currentTarget.value })} />
          </label>
        </div>
        <div>
          <label className={sentence}>
            <span>It&rsquo;s for</span>
            <Blank value={brief.audience} placeholder="who, what they already know, what they are trying to do" onChange={(e) => update({ audience: e.currentTarget.value })} />
          </label>
        </div>
        <div>
          <label className={sentence}>
            <span>When they finish, they&rsquo;ll</span>
            <Blank value={brief.promise} placeholder="the one thing they walk away with" onChange={(e) => update({ promise: e.currentTarget.value })} />
          </label>
        </div>
      </div>

      <div className="mt-4">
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
      </div>

      <div className="mt-4 flex items-center justify-end">
        <button className="border-accent bg-accent px-3 text-white hover:border-accent hover:opacity-90" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  )
}
