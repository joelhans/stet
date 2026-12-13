import { Lock, LockOpen, Play, Shuffle, Square } from 'lucide-react'
import { useId, useState, type CSSProperties } from 'react'
import type { ReaderName } from '@stet/core'
import { dressQuartet, looks, personalities, shuffleQuartet, type Look, type Quartet } from './quartet.js'
import './witness.css'

const inky = 'M5 26C5 11 14 2 32 2S59 10 59 24 50 46 31 46 5 39 5 26'
const outline = {
  Inky: inky,
  Glass: 'M2 24Q28 -9 61 22Q34 55 2 24',
  'Rubber hose': 'M14 24C14 -5 49 -6 50 22S13 56 14 24',
  Siren: 'M3 21Q24 8 56 21Q27 52 3 21',
  Noir: 'M3 27Q28 -1 61 17Q44 46 3 27',
  Celestial: inky,
  Sleepy: 'M5 21Q32 23 59 17C55 46 9 47 5 21',
}

function Iris({ look }: { look: Look }) {
  switch (look) {
    case 'Glass':
      return (
        <>
          <circle cx="32" cy="22" r="14" />
          <circle cx="32" cy="22" r="11" stroke="var(--color-accent)" strokeWidth="4" />
          <circle cx="32" cy="22" r="10" stroke="var(--shine)" strokeWidth="5" strokeDasharray=".7 1.9" opacity=".65" />
          <circle cx="27" cy="26" r="1.5" fill="var(--shine)" />
        </>
      )
    case 'Rubber hose':
      return <path d="M31 10C17 10 17 40 31 40S44 23 42 20L32 24 40 14Q36 10 31 10" />
    case 'Siren':
      return (
        <>
          <circle cx="32" cy="20" r="10" stroke="currentColor" strokeWidth="3" />
          <path d="M36 16v8m-4-4h8" stroke="var(--shine)" strokeWidth="2" />
        </>
      )
    case 'Noir':
      return <ellipse cx="32" cy="22" rx="6" ry="14" fill="var(--shine)" />
    case 'Celestial':
      return <path d="M32 8Q34 21 46 24Q34 26 32 40Q30 26 18 24Q30 21 32 8M45 9l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z" />
    default:
      return <ellipse cx="32" cy="24" rx="10" ry="13" />
  }
}

/** Also used at signature size under the wordmark. */
export function Eye({ look = 'Inky', reader, pinId, active }: { look?: Look; reader?: Quartet[number]; pinId?: string; active?: boolean }) {
  const id = useId()
  const p = reader && personalities[reader.name]
  const d = look === 'Dots only' ? null : outline[look]
  const style = p && {
    '--lag': `${p.lag}ms`, '--blink': `${p.blink}ms`,
    '--build': `scale(${p.width}, ${p.height})`, '--pupil': p.pupil,
  } as CSSProperties
  return (
    <svg className="witness-eye" data-reader={reader?.name} data-active={active} style={style} aria-hidden="true" viewBox="0 0 64 48" strokeLinecap="round">
      <g className="witness-lid" id={pinId}>
        {d ? (
          <>
            <defs><clipPath id={id}><path d={d} /></clipPath></defs>
            <g className="witness-awake">
              <path d={d} fill={look === 'Noir' ? 'var(--ink)' : 'var(--shine)'} stroke="currentColor" strokeWidth={d === inky ? 8 : 2.5} />
              <g clipPath={`url(#${id})`}>
                <g className="witness-gaze">
                  <g className="witness-iris" fill="var(--ink)">
                    <Iris look={look} />
                    {['Inky', 'Glass', 'Sleepy'].includes(look) && <circle cx="36" cy="17" r="3.5" fill="var(--shine)" />}
                  </g>
                </g>
              </g>
              <g fill="none" stroke="currentColor" strokeWidth="3">
                {look === 'Siren' && <path d="M3 21Q26 8 56 21L63 13M46 17l6-9M53 19l6-10M8 11Q25 1 42 9" />}
                {look === 'Glass' && <path d="M11 12Q28 -1 50 8" strokeWidth="1.5" />}
                {look === 'Rubber hose' && <path d="M18 8l-5 -5M24 5l-2 -4" />}
                {look === 'Sleepy' && <path d="M8 13Q31 15 53 11" />}
                {look === 'Noir' && <path d="M5 15L53 5" strokeWidth="5" />}
              </g>
            </g>
            <path className="witness-sleep" fill="none" stroke="currentColor" strokeWidth="5"
              d={`M9 25Q30 41 55 24${look === 'Siren' ? 'M46 29l6 6M39 32l3 7' : ''}`} />
          </>
        ) : <circle cx="32" cy="24" r="10" fill="currentColor" />}
      </g>
    </svg>
  )
}

export function Witness({ quartet, busy, asleep, comparing, line, active }: {
  quartet: Quartet
  active?: ReaderName
  busy?: boolean
  asleep?: boolean
  comparing?: boolean
  line?: boolean
}) {
  const [wink, setWink] = useState(0)
  return (
    <button type="button" aria-label="Blink" className="witness" data-active={active}
      data-state={busy ? 'reading' : asleep ? 'asleep' : 'awake'} data-comparing={comparing}
      onMouseDown={e => e.preventDefault()} onClick={() => setWink(n => n + 1)}>
      {quartet.map((reader, i) => (
        <Eye key={`${i}-${reader.name}-${wink}`} reader={reader} look={reader.look} active={active && reader.name === active} pinId={line ? `line-eye-${reader.name}` : undefined} />
      ))}
    </button>
  )
}

export function WitnessPicker({ value, onChange }: { value: Quartet; onChange: (value: Quartet) => void }) {
  const locked = value.every(reader => reader.locked)
  const [preview, setPreview] = useState(false)
  const [selected, select] = useState<ReaderName>()
  const target = value.find(r => r.name === selected)
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-muted">The same four read every draft. Pick a reader to change their look, or dress the whole room. Their feedback stays the same.</p>
      <div className="grid grid-cols-2 gap-2">
        {value.map(reader => {
          const Icon = reader.locked ? Lock : LockOpen
          return (
            <div key={reader.name} className="relative">
              <button type="button" aria-pressed={selected === reader.name} aria-label={`Choose ${reader.name}`}
                className="h-full w-full rounded-2xl border-transparent bg-wash p-3.5 text-left hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent-soft"
                onClick={() => select(selected === reader.name ? undefined : reader.name)}>
                <span className="flex items-center gap-2 pr-6">
                  <span className="witness portrait" data-state={preview ? 'reading' : 'awake'}><Eye reader={reader} look={reader.look} /></span>
                  <strong className="text-base font-extrabold tracking-tight">{reader.name}</strong>
                </span>
                <span className="mt-2 block leading-relaxed text-muted">{personalities[reader.name].about}</span>
              </button>
              <button type="button" aria-pressed={reader.locked} aria-label={`Lock ${reader.name}`} title="Keep this look when changing everyone or shuffling"
                className="quiet-action absolute top-3 right-2 text-muted aria-pressed:text-accent-deep"
                onClick={() => onChange(value.map(r => r === reader ? { ...r, locked: !r.locked } : r))}>
                <Icon size={14} />
              </button>
            </div>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 font-bold text-accent-deep">
        <button type="button" onClick={() => setPreview(!preview)} className="quiet-action">
          {preview ? <Square size={13} /> : <Play size={13} />}{preview ? 'Stop preview' : 'Preview reading'}
        </button>
        <button type="button" disabled={locked} onClick={() => onChange(shuffleQuartet(value))} className="quiet-action"><Shuffle size={14} /> Shuffle looks</button>
        <button type="button" className="quiet-action ml-auto" disabled={locked} onClick={() => onChange(value.map(r => r.locked ? r : { ...r, look: personalities[r.name].look }))}>Restore looks</button>
      </div>
      <div className="flex items-center justify-between">
        <strong className="text-sm">{target ? `${target.name}’s look` : 'Everyone’s look'}</strong>
        {target && <button type="button" className="quiet-action text-accent-deep" onClick={() => select(undefined)}>Dress everyone</button>}
      </div>
      <div className="flex flex-wrap gap-2">
        {looks.map(look => (
          <button type="button" key={look} disabled={!target && locked} onClick={() => onChange(target ? value.map(r => r === target ? { ...r, look } : r) : dressQuartet(value, look))}
            aria-pressed={target ? target.look === look : value.every(r => r.look === look || (!locked && r.locked))}
            className="flex items-center gap-2 text-xs aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent-deep">
            <Eye look={look} />{look}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">Lock a look to keep it when you shuffle, restore or dress everyone.</p>
    </div>
  )
}
