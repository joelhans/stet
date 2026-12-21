import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Copy, FolderOpen, Pause, Play } from 'lucide-react'
import { replay, totals, type Origin, type Paste, type Replay, type Span } from './replay.js'
import { Muted, primary } from './Dialog.js'

export interface ReplayPageProps {
  /** The open file's name and its recording so far, when it is being recorded. */
  current: { name: string; read: () => Promise<string | null> } | null
  /** Asks for a session file someone exported. */
  openSession: () => Promise<{ name: string; text: string } | null>
  onClose: () => void
}

/** How each origin reads and looks. Typing is plain ink: the draft as written, with everything else marked against it. */
const ORIGINS: Record<Origin, { label: string; mark: string }> = {
  typed: { label: 'Typed in Stet', mark: '' },
  start: { label: 'There when recording began', mark: 'text-muted' },
  moved: { label: 'Pasted from the writer’s own text', mark: 'bg-wash' },
  restored: { label: 'Brought back by undo or redo', mark: '' },
  outside: { label: 'Pasted, matching nothing in the session', mark: 'bg-caution/20' },
  model: { label: 'Pasted, matching a model’s output', mark: 'bg-warn/25' },
  disk: { label: 'Changed outside Stet', mark: 'underline decoration-dotted decoration-line-strong' },
  unlogged: { label: 'Changed with no edit in the log, or synced from a computer not recording', mark: 'underline decoration-dotted decoration-line-strong' },
  other: { label: 'Changed by Stet', mark: 'underline decoration-dotted decoration-line-strong' },
}
const ORDER: Origin[] = ['typed', 'restored', 'start', 'moved', 'outside', 'model', 'disk', 'unlogged', 'other']

const PASTE_LABEL: Record<Paste['kind'], string> = {
  moved: 'Moved within the draft',
  model: 'Matches model text',
  outside: 'Matches nothing in the session',
}

/** What made a model call, in the writer's words. */
const CALL_LABEL: Record<string, string> = {
  impression: 'Shape letter',
  notes: 'Line notes',
  discussion_reply: 'reply',
  point_turn: 'reply on a point',
  talk_reply: 'reply in a talk',
  plan: 'plan',
  feedback_points: 'split of someone’s feedback',
  rescore: 'score',
  verdicts: 'note check',
  draft_comparison: 'comparison read',
  claude: 'lookup',
}

/** Pauses longer than this play back at this length, so hours of thinking do not play as hours. */
const MAX_PAUSE = 1500
const SPEEDS = [1, 4, 16, 64]

const time = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })
const pct = (n: number, of: number) => (of ? `${n / of < 0.01 && n ? '<1' : Math.round((100 * n) / of)}%` : '0%')

/**
 * Plays a recorded session back keystroke by keystroke, with every
 * character marked by where it came from and every paste checked against
 * what the session holds. It says plainly what that can and cannot show.
 */
export function ReplayPage({ current, openSession, onClose }: ReplayPageProps) {
  const [source, setSource] = useState<{ name: string; text: string } | null>(null)
  const [r, setR] = useState<Replay | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [i, setI] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(4)

  useEffect(() => {
    if (!current) return
    void current.read().then((text) => text && setSource({ name: current.name, text }))
  }, [current])

  useEffect(() => {
    if (!source) return
    let live = true
    setR(null)
    setError(null)
    replay(source.text)
      .then((next) => {
        if (!live) return
        setR(next)
        setI(next.steps.length - 1)
        setPlaying(false)
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [source])

  async function pick() {
    const f = await openSession()
    if (f) setSource(f)
  }

  // Playback runs on its own clock: each step lands when the time since the one before (pauses shortened) has passed.
  const clock = useMemo(() => {
    if (!r) return []
    const out: number[] = []
    r.steps.forEach((s, j) => out.push(j ? out[j - 1]! + Math.min(Math.max(s.t - r.steps[j - 1]!.t, 0), MAX_PAUSE) : 0))
    return out
  }, [r])
  const at = useRef(0)
  useEffect(() => {
    if (!playing || !r) return
    let last = performance.now()
    let raf = requestAnimationFrame(function tick(now) {
      at.current += (now - last) * speed
      last = now
      setI((j) => {
        let k = j
        while (k + 1 < clock.length && clock[k + 1]! <= at.current) k++
        if (k + 1 >= clock.length) setPlaying(false)
        return k
      })
      raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, r, clock])

  function seek(j: number) {
    setI(j)
    at.current = clock[Math.max(j, 0)] ?? 0
  }
  function toggle() {
    if (!r) return
    if (!playing && i >= r.steps.length - 1) seek(-1)
    else at.current = clock[Math.max(i, 0)] ?? 0
    setPlaying((p) => !p)
  }

  const frame = r?.frame(i) ?? null
  const step = r && i >= 0 ? r.steps[i] : undefined
  const caret = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    caret.current?.scrollIntoView({ block: 'nearest' })
  }, [i])

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-bg text-[13px]" role="dialog" aria-modal="true" aria-labelledby="replay-title" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <header className="flex items-center gap-2 border-b border-line bg-panel px-3.5 py-2">
        <h2 id="replay-title" className="min-w-0 flex-1 truncate text-[15px]">
          Replay{source ? ` · ${source.name}` : ''}
        </h2>
        <button className="quiet-action" onClick={() => void pick()}>
          <FolderOpen size={14} aria-hidden="true" /> Open a session file…
        </button>
        <button className={primary} onClick={onClose}>
          Done
        </button>
      </header>

      {!source || (!r && !error) ? (
        <div className="m-auto max-w-[460px] px-6 text-center">
          {source ? (
            <Muted>Reading the recording…</Muted>
          ) : (
            <>
              <Muted>
                {current
                  ? 'Nothing is recorded for this file yet.'
                  : 'This file is not being recorded. Turn on Record this session in Settings ▸ This file, or open a session someone exported.'}
              </Muted>
              <button onClick={() => void pick()}>Open a session file…</button>
            </>
          )}
        </div>
      ) : error || !r ? (
        <div className="m-auto max-w-[460px] px-6 text-center text-warn">This file could not be read as a session: {error}</div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            <Summary r={r} />
            <div className="min-h-0 flex-1 overflow-y-auto bg-panel">
              <div
                className="mx-auto w-full px-6 py-6 leading-[1.7] break-words whitespace-pre-wrap"
                style={{ maxWidth: 'var(--draft-width, 72ch)', fontFamily: 'var(--font-prose)', fontSize: 'var(--draft-size, 16px)' }}
              >
                {frame ? <Draft text={frame.doc.toString()} spans={frame.spans} at={frame.at} caret={caret} /> : <span className="text-muted">The recording starts here.</span>}
              </div>
            </div>
            <footer className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line bg-panel px-3.5 py-2">
              <button onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} disabled={!r.steps.length}>
                {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              </button>
              <select value={speed} onChange={(e) => setSpeed(Number(e.currentTarget.value))} aria-label="Speed">
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
              <input
                type="range"
                className="min-w-40 flex-1"
                min={-1}
                max={r.steps.length - 1}
                value={i}
                aria-label="Position in the recording"
                onChange={(e) => {
                  setPlaying(false)
                  seek(Number(e.currentTarget.value))
                }}
              />
              <span className="text-muted tabular-nums">
                {step ? `${time(step.t)} · Draft ${step.draft} · ${eventLabel(step.event)}` : 'Before the first edit'} · {(i + 1).toLocaleString()} of {r.steps.length.toLocaleString()}
              </span>
            </footer>
          </main>
          <Pastes r={r} current={i} onPick={(j) => (setPlaying(false), seek(j))} />
        </div>
      )}
    </div>
  )
}

function eventLabel(event: string): string {
  if (event === 'input.paste') return 'paste'
  if (event === 'input.drop') return 'drop'
  if (event.startsWith('input')) return 'typing'
  if (event.startsWith('delete')) return 'deleting'
  if (event.startsWith('move')) return 'moving text'
  if (event === 'draft') return 'new draft'
  if (event === 'disk') return 'changed on disk'
  if (event === 'sync') return 'synced from another computer'
  if (event === 'open') return 'opened'
  if (event === 'unlogged') return 'not in the log'
  return event
}

function Summary({ r }: { r: Replay }) {
  const sums = r.final ? totals(r.final.spans) : {}
  const all = Object.values(sums).reduce((a, b) => a + b, 0)
  const [copied, setCopied] = useState(false)
  const { chain } = r
  return (
    <section className="grid gap-2 border-b border-line px-5 py-3.5">
      {r.final && (
        <p className="m-0 text-[14px]">
          Of the {all.toLocaleString()} characters in Draft {r.final.draft} as the recording ends,{' '}
          <strong>{pct(sums.typed ?? 0, all)} were typed in Stet</strong>
          {sums.model ? (
            <>
              {' '}and <strong className="text-warn">{pct(sums.model, all)} were pasted text matching a model’s output</strong>
            </>
          ) : (
            ', and none were pasted text matching a model’s output'
          )}
          .
        </p>
      )}
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs">
        {ORDER.filter((o) => sums[o]).map((o) => (
          <li key={o} className="flex items-center gap-1.5">
            <span className={`rounded px-1 font-[var(--font-prose)] ${ORIGINS[o].mark || 'border border-line'}`} aria-hidden="true">
              Aa
            </span>
            {ORIGINS[o].label} · {pct(sums[o]!, all)}
          </li>
        ))}
      </ul>
      {!r.keystrokes && (
        <p className="m-0 text-caution">This recording predates the keystroke log. It shows the draft only as each read saw it, so nothing in it can tell typing from pasting.</p>
      )}
      <p className="m-0 text-muted">
        {chain.broken !== null ? (
          <span className="text-warn">
            Line {chain.broken} does not follow from the line before it: the log was changed after it was written, or cut short. Only what comes before it holds together.
          </span>
        ) : chain.head ? (
          <>
            The log holds together: each of its {chain.linked.toLocaleString()} lines carries a hash of the one before
            {chain.heads.length > 1 ? `, on each of the ${chain.heads.length} computers it was written on. Each computer’s log has its own latest hash; the one here is the last written.` : '.'}{' '}
            {chain.unchained > 0 && `The first ${chain.unchained.toLocaleString()} were written before hashing began. `}
            Publish its latest hash somewhere public, and the log up to it can’t be rewritten without the change showing:{' '}
            <code className="rounded bg-wash px-1">{chain.head.slice(0, 16)}…</code>{' '}
            <button
              className="quiet-action inline-flex"
              onClick={() => void navigator.clipboard.writeText(chain.head!).then(() => setCopied(true))}
            >
              <Copy size={12} aria-hidden="true" /> {copied ? 'Copied' : 'Copy hash'}
            </button>
          </>
        ) : (
          'This log has no hashes: it was written before Stet began chaining them.'
        )}
        {r.bad.length > 0 && <span className="text-warn"> {r.bad.length} lines could not be read or did not fit the draft.</span>}
      </p>
      <details className="text-muted">
        <summary className="cursor-pointer">What this can and can’t show</summary>
        <div className="mt-1.5 grid max-w-[78ch] gap-1.5">
          <p className="m-0">
            Stet wrote this log on the writer’s own computer. Someone who changes the app or the file can fake it, so it is evidence of how the draft was written,
            not proof.
          </p>
          <p className="m-0">
            It covers only what happened in Stet. Text written in another app and pasted in shows as a paste; words read somewhere else and typed out by hand look
            like typing.
          </p>
          <p className="m-0">
            On a file kept in Stet Sync, text that came from another computer keeps the marks it has in that computer’s log, if that computer was recording too;
            otherwise it shows as changed with no edit in the log.
          </p>
          <p className="m-0">
            Stet never puts a model’s words into the draft. A paste is checked against everything the models returned in this session, the draft’s own text, and
            what the writer copied in Stet; a match means the writer pasted those words, and no match means they came from outside the session.
          </p>
        </div>
      </details>
    </section>
  )
}

function Draft({ text, spans, at, caret }: { text: string; spans: Span[]; at: number; caret: React.RefObject<HTMLSpanElement | null> }) {
  const out: ReactNode[] = []
  let pos = 0
  const mark = <span key="caret" ref={caret} className="relative inline-block h-[1.2em] w-0 align-text-bottom outline outline-1 outline-accent" aria-hidden="true" />
  let placed = false
  for (const [k, s] of spans.entries()) {
    const end = pos + s.n
    const cls = ORIGINS[s.o].mark
    const title = s.p !== undefined ? `${ORIGINS[s.o].label} (paste ${s.p + 1})` : ORIGINS[s.o].label
    if (!placed && at >= pos && at <= end) {
      out.push(
        <span key={k} className={cls} title={title}>
          {text.slice(pos, at)}
        </span>,
        mark,
        <span key={`${k}b`} className={cls} title={title}>
          {text.slice(at, end)}
        </span>,
      )
      placed = true
    } else
      out.push(
        <span key={k} className={cls} title={title}>
          {text.slice(pos, end)}
        </span>,
      )
    pos = end
  }
  if (!placed) out.push(mark)
  return <>{out}</>
}

function Pastes({ r, current, onPick }: { r: Replay; current: number; onPick: (step: number) => void }) {
  const counts = { moved: 0, model: 0, outside: 0 }
  for (const p of r.pastes) counts[p.kind]++
  return (
    <aside className="flex max-h-[40vh] min-h-0 shrink-0 flex-col border-t border-line bg-panel lg:max-h-none lg:w-[340px] lg:border-t-0 lg:border-l" aria-label="Pastes">
      <h3 className="m-0 border-b border-line px-4 py-2.5 text-[13px]">
        {r.pastes.length ? `${r.pastes.length} ${r.pastes.length === 1 ? 'paste' : 'pastes'}` : 'No pastes'}
        <span className="ml-2 font-normal text-muted">
          {[counts.model && `${counts.model} matching model text`, counts.outside && `${counts.outside} from outside`, counts.moved && `${counts.moved} moved`].filter(Boolean).join(' · ')}
        </span>
      </h3>
      <ol className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0">
        {r.pastes.map((p, j) => (
          <li key={j}>
            <button
              onClick={() => onPick(p.step)}
              className={`grid w-full gap-1 rounded-none border-0 border-b border-line px-4 py-2.5 text-left ${current === p.step ? 'bg-accent-soft' : 'bg-transparent hover:bg-wash'}`}
            >
              <span className={`justify-self-start rounded px-1.5 text-xs font-semibold ${ORIGINS[p.kind].mark} ${p.kind === 'model' ? 'text-warn' : p.kind === 'outside' ? 'text-caution' : 'text-muted'}`}>
                {PASTE_LABEL[p.kind]}
              </span>
              <span className="line-clamp-3 text-fg" style={{ fontFamily: 'var(--font-prose)' }}>
                {p.text.trim() || '(whitespace)'}
              </span>
              <span className="text-xs text-muted">
                <span className="tabular-nums">{time(p.t)}</span> · {pasteDetail(p)}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </aside>
  )
}

function pasteDetail(p: Paste): string {
  const copied = p.copied === 'draft' ? 'Copied from the draft. ' : p.copied === 'earlier' ? 'Copied from an earlier draft. ' : p.copied === 'stet' ? 'Copied from elsewhere in Stet. ' : ''
  if (p.kind === 'moved')
    return copied + (p.within === 'deleted' ? 'Text the writer deleted earlier.' : p.within === 'earlier' ? 'Found in an earlier draft.' : p.copied === 'draft' ? '' : 'Found in the draft.')
  if (p.kind === 'model' && p.model) {
    const what = CALL_LABEL[p.model.kind] ?? 'model call'
    const how = p.model.words === p.model.of ? `Holds all ${p.model.of} words` : `Holds ${p.model.words} of its ${p.model.of} words`
    return `${copied}${how}: the ${what} at ${time(p.model.t)}.`
  }
  return `${copied}Not in the draft, an earlier draft, or anything a model returned.`
}
