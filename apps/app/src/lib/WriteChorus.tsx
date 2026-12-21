import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { platform } from '../platform/index.js'
import { Eye } from './Witness.js'
import type { Quartet } from './quartet.js'
import { Thread, type ThreadProps } from './Thread.js'
import './writeChorus.css'

type Props = Omit<ThreadProps, 'placeholder'> & {
  awake: boolean
  onToggle: () => void
  quartet: Quartet
}

export function WriteChorus({ awake, onToggle, quartet, ...thread }: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState('sleep')

  useLayoutEffect(() => {
    if (awake) panel.current?.querySelector('textarea')?.focus({ preventScroll: true })
  }, [awake])

  useEffect(() => {
    function sleep() { setPhase('sleep') }
    function move(e: PointerEvent) {
      const button = trigger.current
      if (!button || e.pointerType === 'touch') return
      if (e.buttons || (e.target instanceof Element && e.target.closest('nav, [popover]'))) return sleep()
      const { left, right, top, bottom } = button.getBoundingClientRect()
      const { clientX: x, clientY: y } = e
      const distance = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom))
      if (distance >= 72) return sleep()
      setPhase(distance === 0 || button.contains(e.target as Node) ? 'hover' : 'peek')
      button.style.setProperty('--x', `${Math.tanh((x - (left + right) / 2) / 58) * 7}px`)
      button.style.setProperty('--y', `${Math.tanh((y - (top + bottom) / 2) / 20) * 5}px`)
    }
    function key(e: KeyboardEvent) {
      if (e.isComposing) return
      // Capture before CodeMirror handles Shift-Mod-K as Delete Line.
      const shortcut = !platform.menu && (e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'k'
      if (shortcut || (awake && e.key === 'Escape' && !document.querySelector(':popover-open'))) {
        e.preventDefault()
        e.stopPropagation()
        onToggle()
      } else if (e.key.length === 1) sleep()
    }
    if (!awake) window.addEventListener('pointermove', move)
    window.addEventListener('keydown', key, true)
    document.documentElement.addEventListener('pointerleave', sleep)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('keydown', key, true)
      document.documentElement.removeEventListener('pointerleave', sleep)
    }
  }, [awake, onToggle])

  return (
    <aside id="wake" data-mode={awake ? 'open' : phase} aria-label="Ask Stet in Write">
      <button
        ref={trigger}
        className="witness wake-button"
        data-state={awake && (thread.busy || thread.researching) ? 'reading' : 'still'}
        aria-expanded={awake}
        aria-label={awake ? 'Let Stet sleep' : 'Ask Stet'}
        onClick={onToggle}
        onFocus={e => { if (e.target.matches(':focus-visible')) setPhase('hover') }}
        onBlur={() => setPhase('sleep')}
      >
        {quartet.map(r => <Eye key={r.name} reader={r} look={r.look} />)}
        <span className="hint">Ask Stet</span>
      </button>
      <div ref={panel} className="wake-panel" inert={!awake}>
        <button className="quiet-action close" onClick={onToggle} aria-label="Close conversation" title="Close (Esc)"><X size={18} /></button>
        <h2 className="reader-question">What’s on your mind?</h2>
        <Thread {...thread} fill placeholder="Ask about your draft…" />
        {thread.canSend && !thread.messages.length && (
          <div className="ideas">
            {['Where do I lose you?', 'What needs a source?'].map(t => <button key={t} onClick={() => thread.onSend(t)}>{t}</button>)}
          </div>
        )}
      </div>
    </aside>
  )
}
