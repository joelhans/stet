import { useEffect, useRef, useState } from 'react'
import type { BriefField, Point } from '@stet/core'
import { latestPlan, type DiscussionMessage, type Plan } from '@stet/ai'
import { ArrowDown, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Columns2, Ellipsis, MessageCircle, FileText, Plus, RotateCcw, SkipForward, User, X } from 'lucide-react'
import type { NoteContext } from './NoteCard.js'
import { Avatar } from './NoteCard.js'
import { Composer, PendingMessage, Thread, ThreadMessage } from './Thread.js'
import { currentPoint, isReady, nextPlanned, passDone, passLabel, pieceKey, TALK_KEY, type ShapePass } from './sessionStore.js'
import type { Draft } from './drafts.js'
import { Dots } from './Wordmark.js'

/** Starting points for a new Shape pass, in the app's words; the writer can type their own. */
const FOCUS_STARTERS = [
  'Three structural concerns',
  'Where would a Hacker News commenter say “well, actually”?',
  'Does each section serve the reader I named?',
  'Where does the order lose the reader?',
]

/**
 * The pass's score as five dots. When the score rises (a point closed and
 * Stet scored the draft again), the newly filled dots pop in. Key it by pass
 * so switching passes does not read as a rise.
 */
export function ScoreDots({ score }: { score: number | null }) {
  /** The score the dots last showed before they rose; dots above it and up to the score are new. */
  const [from, setFrom] = useState(score ?? 0)
  const shown = useRef(score ?? 0)
  useEffect(() => {
    if ((score ?? 0) > shown.current) setFrom(shown.current)
    shown.current = score ?? 0
  }, [score])
  return (
    <span className="inline-flex gap-1" role="img" aria-label={score ? `${score} out of 5` : 'Not read yet'}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={`block h-2.5 w-2.5 rounded-full ${score && n <= score ? 'bg-accent' : 'bg-line'} ${score && n > from && n <= score ? 'stet-dot-fill' : ''}`}
        />
      ))}
    </span>
  )
}

/** What marks a pass: its score, or for a person's pass, the person. */
export const PassMark = ({ pass }: { pass: ShapePass }) =>
  pass.source?.github ? (
    <Avatar src={pass.source.github.avatar} login={pass.source.github.login} size={14} />
  ) : pass.source ? (
    <User size={13} className="shrink-0 text-muted" aria-label={pass.source.name} />
  ) : (
    <ScoreDots key={pass.id} score={pass.impression?.score ?? null} />
  )

export interface ShapeCardProps {
  /** Every Shape pass, oldest first, and the one on screen. */
  passes: ShapePass[]
  activePass: string
  /** The letter, the point the pass is on (`ShapePass.current`), the talk that plans the passes, or its plan. */
  face: 'letter' | 'point' | 'talk' | 'plan'
  /** The critic is reading now, and what went wrong on the last read, if anything. */
  reading: boolean
  error: { label: string; text: string } | null
  /** A model is set up but the draft is too short yet to read for anything. */
  waitingForDraft: boolean
  /** Open the brief (the dock shows it until the writer says Done). */
  onOpenBrief: () => void
  /** The letter on screen was read against an earlier brief: the writer has answered since. */
  briefChanged: boolean
  /** Read the pass again, for a letter against the brief as it is now. */
  onReread: () => void
  /** The passage the point is about is on screen (or there is none); otherwise the card offers to show it. */
  hereInSight: boolean
  onShowWhere: () => void
  onOpenLetter: () => void
  /** Go to a point of the pass on screen: the card turns to it and the draft scrolls to its passage. */
  onOpenPoint: (id: string) => void
  onPointStatus: (id: string, status: Point['status']) => void
  /** Each point's conversation is keyed by its id, with the busy and error states every thread shares. */
  ctx: NoteContext
  /** Stet is reading the passage in hand after a pause (or Check now). */
  checking: boolean
  /** Points whose opening message Stet is still writing. */
  opening: string[]
  /** Say something to Stet about the point in hand, or answer its question. */
  onSend: (id: string, text: string) => void
  /** Ask Stet to read the passage in hand now. */
  onCheck: (id: string) => void
  /** Go to the passage Stet offered: one of the point's, or a new one where the same thing recurs. */
  onJump: (id: string, quote: string) => void
  onSelectPass: (id: string) => void
  /** Start a pass for what the writer asks now (empty for the editorial read) and read for it. */
  onNewPass: (focus: string) => void
  /** Start a pass from what another person said: Stet splits it into points. Rejects with what went wrong. */
  onNewReview: (name: string, feedback: string) => Promise<void>
  /** Forget every point, score, and conversation about this file and ask what the first pass should read for. */
  onStartOver: () => void
  /** The working draft's number, and the drafts set aside before it, whose passes the menu shows as they were. */
  draft: number
  earlier: Draft[]
  /** Set the working draft aside and start the next, against these passes. */
  onStartDraft: (answers: string[], blank: boolean) => void
  /** The earlier draft a comparison would read against (the last one), or null with none. */
  compareWith: number | null
  /** The passes of the last draft that this one answers (`Session.answers`). */
  answers: string[]
  /** The working draft has moved on far enough from it to compare. */
  moved: boolean
  comparing: boolean
  compareError: string | null
  onCompare: () => void
  onStepToLine: () => void
  /** Make what holds the score a new point of the pass on screen, and open it. */
  onAddPoint: (text: string) => void
  /** Stet is scoring the pass on screen again after a point closed. */
  rescoring: boolean
  /** Talk with Stet about the piece as a whole (the pass's conversation), with a passage of an earlier draft quoted or not. */
  onAskPiece: (text: string, about: AskAbout | null) => void
  /** A passage the writer selected in the earlier draft to ask about, waiting for their question. */
  about: AskAbout | null
  onClearAbout: () => void
  /** Turn the card to the talk, or to the plan it ended in. */
  onTalk: () => void
  onPlanFace: () => void
  /** Say something in the talk, or ask for the plan (again, changed by what the writer says). */
  onTalkSend: (text: string, mode: 'talk' | 'plan') => void
  /** Make the plan's passes here and open Pass 1's first point; a plan already made opens where it stands. */
  onAcceptPlan: (plan: Plan) => void
  /** Start the next draft with a rewrite plan: its passes are the new draft's. */
  onStartPlanDraft: (plan: Plan, blank: boolean) => void
}

export type AskAbout = { draft: number; quote: string }

const label = 'text-[11px] font-semibold tracking-[0.06em] text-muted uppercase'
const quiet = 'border-transparent bg-transparent text-muted hover:border-line'
const link = 'cursor-pointer border-0 bg-transparent p-0 text-accent-deep underline underline-offset-2 hover:border-0'
const go = 'inline-flex items-center gap-1 border-accent bg-accent text-white hover:border-accent hover:opacity-90'
const chip = 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] text-muted'
const menuItem = 'flex w-full items-center gap-2.5 rounded-md border-0 bg-transparent px-2.5 py-1.5 text-left hover:border-0 hover:bg-wash'

/** Feedback past this many characters starts folded to its first lines. */
const LONG_FEEDBACK = 360

/** What a person wrote, quoted as they wrote it; a long review starts folded to its first lines, with Show all. */
function Feedback({ text }: { text: string }) {
  const long = text.length > LONG_FEEDBACK
  const [all, setAll] = useState(false)
  return (
    <div className="grid justify-items-start gap-1">
      <p className={`m-0 border-l-2 border-line pl-2.5 leading-[1.55] whitespace-pre-wrap text-muted ${long && !all ? 'line-clamp-4' : ''}`}>{text}</p>
      {long && (
        <button className="cursor-pointer border-0 bg-transparent p-0 pl-3 text-[12px] text-muted underline underline-offset-2 hover:border-0 hover:text-fg" onClick={() => setAll((a) => !a)} aria-expanded={all}>
          {all ? 'Show less' : 'Show all they wrote'}
        </button>
      )}
    </div>
  )
}

/** How the new draft did on an ask, as a small tag: mint when met, caution when partly, warn when not. */
const VERDICT = {
  met: { text: 'Met', className: 'bg-done-soft text-fg' },
  partly: { text: 'Partly', className: 'bg-wash text-caution' },
  not: { text: 'Not yet', className: 'bg-wash text-warn' },
} as const

const BRIEF_TAG: Record<BriefField, string> = { purpose: 'Purpose', audience: 'Audience', promise: 'Promise', flow: 'Flow' }

/** A question about what the piece is for, tagged with the part of the brief it asks about. */
const BriefTag = ({ field }: { field: BriefField }) => (
  <span className="mr-1.5 inline-block rounded-full bg-accent-soft px-1.5 align-[1px] text-[11px] leading-[16px] font-normal whitespace-nowrap text-accent-deep">
    Brief · {BRIEF_TAG[field]}
  </span>
)

/** A point's state: a mint check once done, the accent ring on the one in hand, a gray ring otherwise. */
const PointMark = ({ done, here }: { done: boolean; here: boolean }) => (
  <span
    className={`mt-px grid size-4 flex-none place-items-center rounded-full border-[1.5px] text-white ${done ? 'border-done bg-done' : here ? 'border-accent bg-accent-soft' : 'border-line-strong'}`}
    aria-hidden="true"
  >
    {done && <Check size={10} strokeWidth={3} />}
  </span>
)

/**
 * Shape, in one card floating at the top of the right-hand strip: the
 * letter (the summary, what works, and what would raise it, in order), then
 * the same card on one point at a time. The header names the pass; its
 * title opens the pass picker and its ⋯ the actions (the letter, skip,
 * mark done, compare, start a draft, start over); segments under it show
 * each point's state and go to one on click. One button moves on: Start
 * with point 1, Pick up at point N, Next point.
 */
export function ShapeCard(p: ShapeCardProps) {
  /** The pass picker (the title) or the actions (⋯), whichever is open. */
  const [menu, setMenu] = useState<'passes' | 'more' | null>(null)
  /** Rows of the pass picker the writer unfolded: finished passes, an earlier draft. */
  const [unfolded, setUnfolded] = useState<string[]>([])
  /** What the writer is typing for a new pass; null while the question is closed. */
  const [newFocus, setNewFocus] = useState<string | null>(null)
  const [confirmingReset, setConfirmingReset] = useState(false)
  /** The passes a new draft would answer, while the writer is starting one; null otherwise. */
  const [answering, setAnswering] = useState<string[] | null>(null)
  /** The new draft starts blank (frontmatter and imports kept) rather than from this draft's text. */
  const [blank, setBlank] = useState(false)
  /** Ask what a new draft answers; it starts blank by default when it answers feedback Stet found asks for a rewrite. */
  const askDraft = (ids: string[]) => {
    setBlank(p.passes.some((x) => ids.includes(x.id) && !!x.source?.rewrite))
    setAnswering(ids)
  }
  /** An earlier draft's pass on show, read only. */
  const [looking, setLooking] = useState<{ draft: Draft; pass: ShapePass } | null>(null)
  /** The whole conversation about the point is showing, not only Stet's latest message. */
  const [allTalk, setAllTalk] = useState(false)
  const [reply, setReply] = useState('')
  const head = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const onPointer = (e: PointerEvent) => {
      if (!head.current?.contains(e.target as Node)) setMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [menu])

  const passIndex = Math.max(0, p.passes.findIndex((x) => x.id === p.activePass))
  const pass = p.passes[passIndex]!
  const impression = pass.impression ?? null
  const points = pass.points
  const resume = currentPoint(pass)
  const point = points.find((x) => x.id === pass.current) ?? resume
  const onPoint = p.face === 'point' && !!point
  const pointId = onPoint ? point.id : null
  /** The talk that plans the passes, and the plan it last ended in. */
  const talkMsgs = p.ctx.discussions[TALK_KEY] ?? []
  const plan = latestPlan(talkMsgs)
  const talkBusy = p.ctx.busyKey === TALK_KEY || p.ctx.researchKey === TALK_KEY
  /** The card is on the talk or on its plan (the plan face falls back to the talk until there is one); a question or a draft being started takes the card over. */
  const planningFace =
    (p.face === 'talk' || p.face === 'plan') && newFocus === null && !answering && !looking && !confirmingReset ? (p.face === 'plan' && plan ? 'plan' : 'talk') : null
  /** This plan's passes, once made here. */
  const made = plan ? p.passes.filter((x) => x.plan === plan.id) : []
  const planCount = plan ? plan.passes.reduce((n, x) => n + x.points.length, 0) : 0
  useEffect(() => {
    setAllTalk(false)
    setReply('')
  }, [pointId])
  const left = points.filter((x) => x.status === 'open').length
  /** What the body shows; a new face starts at its top, not wherever the last one was scrolled to (WebKit keeps a stale offset, leaving a blank card). */
  const pieceMsgs = p.ctx.discussions[pieceKey(pass.id)] ?? []
  /** What the card shows of each half: what the draft answers (open until the writer starts talking), and the conversation. */
  const [reviewOpen, setReviewOpen] = useState<boolean | null>(null)
  const [talkOpen, setTalkOpen] = useState(true)
  /** The writer said Not yet to the comparison offer; it stays in the menu. */
  const [later, setLater] = useState(false)
  useEffect(() => {
    setReviewOpen(null)
    setTalkOpen(true)
    setLater(false)
  }, [pass.id])
  /** A row that folds one half of the card. */
  const fold = (open: boolean, toggle: () => void, children: React.ReactNode) => (
    <button
      className="flex w-full shrink-0 items-center gap-1.5 rounded-lg border-0 bg-wash px-2.5 py-1.5 text-left text-[13px] text-fg hover:border-0 hover:bg-line/60"
      onClick={toggle}
      aria-expanded={open}
    >
      {children}
      <span className="flex-1" />
      {open ? <ChevronUp size={13} className="text-muted" aria-hidden="true" /> : <ChevronDown size={13} className="text-muted" aria-hidden="true" />}
    </button>
  )
  /** A new draft not yet read: the card shows what it answers while the writer rewrites, not the first-pass question. */
  const rewriting = newFocus === null && !!pass.unasked && p.earlier.length > 0 && p.passes.length === 1
  /** Once the draft has moved on, Stet offers the comparison once, as the conversation's last word. */
  const offer = rewriting && p.compareWith !== null && p.ctx.canDiscuss && (p.moved || p.comparing || !!p.compareError) && (!later || p.comparing || !!p.compareError) && (
    <li className="max-w-[92%] justify-self-start rounded-lg bg-bubble px-2.5 py-1.5 leading-[1.45]">
      <Dots label="Stet" className="mb-1.5 pt-0.5" />
      {p.comparing
        ? `Reading Draft ${p.draft} against Draft ${p.compareWith}…`
        : `Draft ${p.draft} has moved on enough from Draft ${p.compareWith} to compare them: what it answered, what it lost, and what’s new.`}
      {p.compareError && !p.comparing && <span className="mt-1 block break-words text-warn">The comparison failed: {p.compareError}</span>}
      {!p.comparing && (
        <span className="mt-2 flex flex-wrap gap-1.5">
          <button className={go} onClick={p.onCompare}>
            Compare with Draft {p.compareWith}
          </button>
          {!p.compareError && (
            <button className={quiet} onClick={() => setLater(true)}>
              Not yet
            </button>
          )}
        </span>
      )}
    </li>
  )
  /** The conversation about the piece as a whole, under the letter and while rewriting. */
  const pieceTalk = (
    <div className="mt-3 flex min-h-0 flex-col gap-2 border-t border-line pt-3">
      {(pieceMsgs.length > 0 || offer) &&
        fold(talkOpen, () => setTalkOpen((o) => !o), (
          <>
            <MessageCircle size={13} className="text-muted" aria-hidden="true" /> Talking with Stet
            <span className="text-muted">· {pieceMsgs.length} {pieceMsgs.length === 1 ? 'message' : 'messages'}</span>
          </>
        ))}
      {(talkOpen || (pieceMsgs.length === 0 && !offer)) && (
        <Thread
          fill
          messages={pieceMsgs}
          busy={p.ctx.busyKey === pieceKey(pass.id)}
          researching={p.ctx.researchKey === pieceKey(pass.id)}
          error={p.ctx.errors[pieceKey(pass.id)] || null}
          canSend={p.ctx.canDiscuss}
          placeholder={p.about ? 'What do you want to know about it?' : p.earlier.length ? 'Ask Stet about the rewrite…' : 'Ask Stet about the piece…'}
          onSend={(text) => p.onAskPiece(text, p.about)}
          onStopLookup={p.ctx.onStopLookup}
          about={p.about}
          onClearAbout={p.onClearAbout}
          footer={offer || undefined}
        />
      )}
    </div>
  )
  const faceKey = [looking?.pass.id ?? '', answering ? 'draft' : '', rewriting ? 'rewriting' : '', newFocus !== null || !!pass.unasked ? 'ask' : '', pass.id, onPoint ? pointId : 'letter', confirmingReset].join('|')
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [faceKey])
  /** The question is showing: a new pass, or the first pass, which waits to be asked once there is something to read against. */
  const asking = !rewriting && (newFocus !== null || !!pass.unasked)
  /** New pass reads for a focus (From Stet) or splits what someone else said (From someone else). */
  const [from, setFrom] = useState<'stet' | 'person' | 'talk'>('stet')
  const [who, setWho] = useState('')
  const [said, setSaid] = useState('')
  const [splitting, setSplitting] = useState(false)
  /** The first thing the writer says in a talk, typed in New pass. */
  const [talkStart, setTalkStart] = useState('')
  /** A rewrite plan the writer is starting the next draft with, while they pick where it starts from. */
  const [planDraft, setPlanDraft] = useState<Plan | null>(null)
  const [planReply, setPlanReply] = useState('')
  const [splitError, setSplitError] = useState<string | null>(null)
  const startReview = async () => {
    if (!who.trim() || !said.trim() || splitting) return
    setSplitting(true)
    setSplitError(null)
    try {
      await p.onNewReview(who.trim(), said.trim())
      setNewFocus(null)
      setWho('')
      setSaid('')
      setFrom('stet')
    } catch (e) {
      setSplitError(e instanceof Error ? e.message : String(e))
    } finally {
      setSplitting(false)
    }
  }
  const startPass = () => {
    p.onNewPass(newFocus ?? '')
    setNewFocus(null)
  }
  const pick = (run: () => void) => () => {
    setMenu(null)
    run()
  }
  /** The next open point after this one, going round; none when every point is done. */
  const nextOpen = (from: Point | undefined) => {
    const i = from ? points.indexOf(from) : -1
    return [...points.slice(i + 1), ...points.slice(0, Math.max(0, i))].find((x) => x.status === 'open')
  }

  /** A pass with points, every one of them done. */
  const worked = (x: ShapePass) => x.points.length > 0 && x.points.every((y) => y.status === 'done')
  const toggleFold = (key: string) => setUnfolded((u) => (u.includes(key) ? u.filter((k) => k !== key) : [...u, key]))
  /** A pass in the picker: its mark (or, under its talk, whether it is done), its name, and how far it has come. */
  const passRow = (x: ShapePass, planned = false) => {
    const here = x.id === pass.id
    return (
      <button
        key={x.id}
        className={`${menuItem} ${here ? 'bg-wash' : ''} ${planned ? 'pl-7' : ''}`}
        role="menuitem"
        aria-current={here || undefined}
        onClick={pick(() => {
          if (!here) p.onSelectPass(x.id)
          else if (planningFace) p.onOpenLetter()
        })}
      >
        {planned ? <PointMark done={worked(x)} here={here} /> : <PassMark pass={x} />}
        <span className="min-w-0 flex-1 truncate">
          Pass {p.passes.indexOf(x) + 1} · {passLabel(x)}
        </span>
        <span className="shrink-0 text-[11px] text-muted">
          {x.points.filter((y) => y.status === 'done').length} of {x.points.length}
        </span>
      </button>
    )
  }
  /** A row that opens what is folded under it, in place; the menu stays open. */
  const foldRow = (key: string, text: string, note: string) => (
    <button key={key} className={menuItem} role="menuitem" aria-expanded={unfolded.includes(key)} onClick={() => toggleFold(key)}>
      <ChevronRight size={12} className={`shrink-0 text-muted transition-transform ${unfolded.includes(key) ? 'rotate-90' : ''}`} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {note && <span className="shrink-0 text-[11px] text-muted">{note}</span>}
    </button>
  )
  /** Earlier drafts, newest first, one row each that unfolds to its passes, read only. */
  const earlierRows = p.earlier.length > 0 && (
    <>
      <div className="my-1 h-px bg-line" />
      <p className={`m-0 px-2.5 pt-1 ${label} text-[10px]`}>Earlier drafts</p>
      {[...p.earlier].reverse().map((d) => {
        const shown = d.passes.filter((x) => !x.unasked)
        return (
          <div key={d.n} className="grid gap-px">
            {foldRow(`draft-${d.n}`, `Draft ${d.n}`, `${shown.length} ${shown.length === 1 ? 'pass' : 'passes'} · read only`)}
            {unfolded.includes(`draft-${d.n}`) &&
              shown.map((x, i) => (
                <button key={x.id} className={`${menuItem} pl-7 text-muted`} role="menuitem" onClick={pick(() => setLooking({ draft: d, pass: x }))}>
                  <PassMark pass={x} />
                  <span className="min-w-0 flex-1 truncate">
                    Pass {i + 1} · {passLabel(x)}
                  </span>
                </button>
              ))}
          </div>
        )
      })}
    </>
  )
  /** Passes a talk planned stay together under it, in their order; the rest put the ones with work left first. */
  const planned = p.passes.filter((x) => x.plan)
  const unplanned = p.passes.filter((x) => !x.plan)
  const doneElsewhere = unplanned.filter((x) => x.id !== pass.id && worked(x))
  const passesMenu = (
    <>
      <p className={`m-0 px-2.5 pt-1 ${label} text-[10px]`}>{p.earlier.length ? `Draft ${p.draft} · working` : 'Passes'}</p>
      {unplanned.filter((x) => !doneElsewhere.includes(x)).map((x) => passRow(x))}
      {(planned.length > 0 || talkMsgs.length > 0) &&
        (planned.length ? (
          <>
            <div className="flex items-center gap-2.5 px-2.5 pt-1.5 pb-0.5">
              <MessageCircle size={13} className="shrink-0 text-muted" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">Planned in your talk</span>
              <button className={`${link} shrink-0 text-[11.5px]`} onClick={pick(plan ? p.onPlanFace : p.onTalk)}>
                Open the talk
              </button>
            </div>
            {planned.map((x) => passRow(x, true))}
          </>
        ) : (
          <button className={menuItem} role="menuitem" onClick={pick(p.onTalk)}>
            <MessageCircle size={13} className="text-muted" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">Talk it through</span>
            <span className="shrink-0 text-[11px] text-muted">
              {talkMsgs.length} {talkMsgs.length === 1 ? 'message' : 'messages'}
            </span>
          </button>
        ))}
      {doneElsewhere.length >= 3 ? (
        <>
          {foldRow('finished', `${doneElsewhere.length} finished`, '')}
          {unfolded.includes('finished') && doneElsewhere.map((x) => passRow(x))}
        </>
      ) : (
        doneElsewhere.map((x) => passRow(x))
      )}
      {!pass.unasked && (
        <button className={menuItem} role="menuitem" onClick={pick(() => setNewFocus(''))}>
          <Plus size={13} className="text-muted" aria-hidden="true" /> New pass…
        </button>
      )}
      {earlierRows}
    </>
  )
  /** What to do now: the point in hand, then the draft, then starting over. */
  const moreMenu = (
    <>
      {onPoint && (
        <>
          <button className={menuItem} role="menuitem" onClick={pick(p.onOpenLetter)}>
            <FileText size={13} className="text-muted" aria-hidden="true" /> Read the letter
          </button>
          {point.status === 'open' && nextOpen(point) && (
            <button className={menuItem} role="menuitem" onClick={pick(() => p.onOpenPoint(nextOpen(point)!.id))}>
              <SkipForward size={13} className="text-muted" aria-hidden="true" /> Skip this point for now
            </button>
          )}
          <button className={menuItem} role="menuitem" onClick={pick(() => p.onPointStatus(point.id, point.status === 'open' ? 'done' : 'open'))}>
            {point.status === 'open' ? <Check size={13} className="text-done" aria-hidden="true" /> : <RotateCcw size={13} className="text-muted" aria-hidden="true" />}
            {point.status === 'open' ? 'Mark done' : 'Reopen'}
          </button>
          <div className="my-1 h-px bg-line" />
        </>
      )}
      {rewriting && (
        <button className={menuItem} role="menuitem" onClick={pick(() => setNewFocus(''))}>
          <Plus size={13} className="text-muted" aria-hidden="true" /> Have Stet read Draft {p.draft} fresh…
        </button>
      )}
      {p.compareWith !== null && p.ctx.canDiscuss && (
        <button className={menuItem} role="menuitem" onClick={pick(p.onCompare)} disabled={p.comparing}>
          <Columns2 size={13} className="text-muted" aria-hidden="true" /> Compare with Draft {p.compareWith}
        </button>
      )}
      <button className={menuItem} role="menuitem" onClick={pick(p.onOpenBrief)}>
        <FileText size={13} className="text-muted" aria-hidden="true" /> The brief
        <span className="ml-auto text-[11px] text-muted">⌘⇧B</span>
      </button>
      {!pass.unasked && (
        <button className={menuItem} role="menuitem" onClick={pick(() => askDraft([pass.id]))}>
          <Columns2 size={13} className="text-muted" aria-hidden="true" /> Start draft {p.draft + 1}…
        </button>
      )}
      {/* While rewriting there is no pass to pick, so the earlier drafts are here. */}
      {rewriting && earlierRows}
      <div className="my-1 h-px bg-line" />
      <button className={`${menuItem} text-muted`} role="menuitem" onClick={pick(() => setConfirmingReset(true))}>
        <RotateCcw size={13} aria-hidden="true" /> Start over…
      </button>
    </>
  )
  const menuBox = 'stet-scroll absolute top-8 z-[1] grid max-h-[60vh] grid-cols-[minmax(0,1fr)] gap-px rounded-lg border border-line bg-bg p-1.5 text-[13px] shadow-lg'

  const header = (
    <div ref={head} className="relative">
      <div className="flex items-center gap-1.5 text-[12px] text-muted">
        {!rewriting && (
          <button
            className="-ml-1.5 inline-flex min-w-0 items-center gap-1.5 border-transparent bg-transparent px-1.5 py-0.5 text-muted hover:border-transparent hover:text-fg"
            onClick={() => setMenu((m) => (m === 'passes' ? null : 'passes'))}
            aria-expanded={menu === 'passes'}
            aria-haspopup="menu"
            title={pass.focus || passLabel(pass)}
          >
            <span className="truncate">
              {planningFace === 'talk'
                ? 'Talking it through'
                : planningFace === 'plan'
                  ? `The plan · ${plan!.passes.length} ${plan!.passes.length === 1 ? 'pass' : 'passes'}, ${planCount} ${planCount === 1 ? 'point' : 'points'}`
                  : `Pass ${passIndex + 1} · ${passLabel(pass)}`}
            </span>
            <ChevronDown size={12} className="shrink-0" aria-hidden="true" />
          </button>
        )}
        <span className="flex-1" />
        <button
          className="shrink-0 border-transparent bg-transparent px-1 py-0.5 text-muted hover:border-transparent hover:text-fg"
          onClick={() => setMenu((m) => (m === 'more' ? null : 'more'))}
          aria-expanded={menu === 'more'}
          aria-haspopup="menu"
          aria-label="More"
          title="More"
        >
          <Ellipsis size={14} aria-hidden="true" />
        </button>
      </div>
      {points.length > 0 && !asking && !planningFace && (
        <div className="mt-2 flex gap-1">
          {points.map((x, i) => (
            <button
              key={x.id}
              className="group relative h-3 flex-1 rounded-none border-0 bg-transparent p-0 hover:border-0"
              onClick={() => p.onOpenPoint(x.id)}
              aria-label={`Point ${i + 1}: ${x.text}`}
              title={x.text}
            >
              {/* A question about the brief is dashed until it is answered or done, so the draft's own points read apart from it. */}
              <span
                className={`absolute inset-x-0 top-[5px] h-[3px] rounded-full ${
                  x.status === 'done'
                    ? 'bg-done'
                    : onPoint && x.id === point.id
                      ? 'bg-accent'
                      : x.brief
                        ? 'h-0 rounded-none border-t-[3px] border-dashed border-line group-hover:border-line-strong'
                        : 'bg-line group-hover:bg-line-strong'
                }`}
              />
            </button>
          ))}
        </div>
      )}
      {menu === 'passes' && (
        <div className={`${menuBox} -right-2 -left-2`} role="menu">
          {passesMenu}
        </div>
      )}
      {menu === 'more' && (
        <div className={`${menuBox} -right-2 w-72`} role="menu">
          {moreMenu}
        </div>
      )}
    </div>
  )

  /** Once the new draft has moved on, the first thing to do with it: read it against the last one. */
  const compared = p.passes.some((x) => x.compare?.against === p.compareWith)
  const compareOffer = p.compareWith !== null && p.ctx.canDiscuss && (p.comparing || !!p.compareError || (p.moved && !compared)) && (
    <div className="grid gap-2 rounded-lg bg-accent-soft px-3 py-2.5" role="status">
      <p className="m-0 leading-[1.5]">
        {p.comparing
          ? `Reading Draft ${p.draft} against Draft ${p.compareWith}…`
          : `Draft ${p.draft} has moved on from Draft ${p.compareWith}. See what the rewrite answered, what it lost, and what’s new.`}
      </p>
      {p.compareError && !p.comparing && <p className="m-0 leading-[1.45] break-words text-warn">The comparison failed: {p.compareError}</p>}
      {!p.comparing && (
        <span>
          <button className={go} onClick={p.onCompare}>
            Compare with Draft {p.compareWith}
          </button>
        </span>
      )}
    </div>
  )

  /** What the new draft answers, from the last draft's passes: a person's words and points, or Stet's letter and points. */
  const yardsticks = p.earlier.at(-1)?.passes.filter((x) => p.answers.includes(x.id)) ?? []
  /** While rewriting: what the draft answers, in full until the writer starts talking, then folded to one row. */
  const showReview = reviewOpen ?? pieceMsgs.length === 0
  const answersName = yardsticks.map((x) => (x.source ? `${x.source.name}’s review` : `Draft ${p.compareWith}’s ${passLabel(x).toLowerCase()}`)).join(' and ')
  const answersCount = yardsticks.reduce((n, x) => n + x.points.length, 0)
  const rewritingFace = rewriting && (
    <div className="grid gap-2.5 [&>button:first-child]:w-[calc(100%-32px)]">
      {yardsticks.length ? (
        <>
          {fold(showReview, () => setReviewOpen(!showReview), (
            <>
              {yardsticks.some((x) => x.source) ? <User size={13} className="text-muted" aria-hidden="true" /> : <FileText size={13} className="text-muted" aria-hidden="true" />}
              <span className="min-w-0 truncate">{answersName}</span>
              {answersCount > 0 && <span className="shrink-0 text-muted">· {answersCount} {answersCount === 1 ? 'point' : 'points'}</span>}
            </>
          ))}
          {showReview &&
        yardsticks.map((x) => (
          <div key={x.id} className="grid gap-1.5">
            {x.source ? (
              <>
                <p className={`mt-2 mb-0 ${label}`}>{x.source.name} wrote</p>
                <Feedback text={x.source.feedback} />
              </>
            ) : (
              x.impression && (
                <>
                  <p className={`mt-2 mb-0 inline-flex items-center gap-1.5 ${label}`}>
                    <PassMark pass={x} /> Stet’s letter on Draft {p.compareWith}
                  </p>
                  <p className="m-0 leading-[1.5] text-muted">{x.impression.summary}</p>
                </>
              )
            )}
            {x.points.length > 0 && (
              <>
                <p className={`mt-2 mb-0 ${label}`}>{x.source ? `${x.source.name}’s points` : 'Its points'}</p>
                <ol className="m-0 grid list-decimal gap-2.5 pl-4 leading-[1.5]">
                  {x.points.map((y) => (
                    <li key={y.id}>{y.text}</li>
                  ))}
                </ol>
              </>
            )}
          </div>
        ))}
        </>
      ) : (
        <p className="m-0 leading-[1.5] text-muted">Rewrite here with Draft {p.compareWith} beside you.</p>
      )}
    </div>
  )

  const cancel = (!pass.unasked || p.earlier.length > 0) && (
    // The first pass has nothing to go back to: until it is asked, the reader has not read.
    <button className={quiet} onClick={() => setNewFocus(null)}>
      Cancel
    </button>
  )
  const tab = (which: 'stet' | 'person' | 'talk', text: string) => (
    <button
      role="tab"
      aria-selected={from === which}
      className={`rounded-md border-0 px-2.5 py-1 text-[12px] hover:border-0 ${from === which ? 'bg-panel text-fg shadow-sm' : 'bg-transparent text-muted'}`}
      onClick={() => {
        // There is one talk per draft: with one under way, the tab goes back to it instead of starting another.
        if (which === 'talk' && talkMsgs.length) {
          setNewFocus(null)
          p.onTalk()
        } else setFrom(which)
      }}
    >
      {text}
    </button>
  )
  const question = (
    <div className="mt-3 grid gap-2">
      <span className="inline-flex w-fit gap-0.5 rounded-lg bg-wash p-0.5" role="tablist" aria-label="Where this pass comes from">
        {tab('stet', 'From Stet')}
        {tab('person', 'From someone else')}
        {tab('talk', 'Talk it through')}
      </span>
      {from === 'talk' ? (
        <>
          <p className="m-0 text-[14px] leading-[1.4]">What do you want from the next draft?</p>
          <p className="m-0 text-[12px] leading-[1.45] text-muted">Paste call notes or feedback, or think out loud about the reader and the argument. When it settles, Stet plans the passes and coaches you through them.</p>
          <Composer
            value={talkStart}
            onChange={setTalkStart}
            placeholder={p.ctx.canDiscuss ? 'Talk about what you want from the next draft…' : 'Set up a model to talk with the reader.'}
            disabled={!p.ctx.canDiscuss}
            onSend={() => {
              if (!talkStart.trim()) return
              p.onTalkSend(talkStart, 'talk')
              setTalkStart('')
              setNewFocus(null)
              setFrom('stet')
              p.onTalk()
            }}
          />
          <span className="mt-1 flex gap-1.5">{cancel}</span>
        </>
      ) : from === 'stet' ? (
        <>
          {compareOffer}
          <p className="m-0 text-[14px] leading-[1.4]">What do you want from this pass?</p>
          <textarea
            className="brief-input text-[13px]"
            rows={3}
            autoFocus
            value={newFocus ?? ''}
            placeholder="Leave it empty for the editorial read: does it earn its place, who is it for, does the order carry them?"
            onChange={(e) => setNewFocus(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                startPass()
              }
            }}
          />
          <span className="flex flex-wrap gap-1.5">
            {FOCUS_STARTERS.map((f) => (
              <button key={f} className="rounded-full px-2.5 py-0.5 text-[12px] text-muted" onClick={() => setNewFocus(f)}>
                {f}
              </button>
            ))}
          </span>
          <span className="mt-1 flex gap-1.5">
            <button className={go} onClick={startPass}>
              {newFocus?.trim() ? 'Read' : 'Editorial read'}
            </button>
            {cancel}
          </span>
        </>
      ) : (
        <>
          <label className="grid gap-1">
            <span className="text-[12px] text-muted">Who is it from?</span>
            <input className="brief-input text-[13px]" value={who} onChange={(e) => setWho(e.currentTarget.value)} placeholder="Dana" />
          </label>
          <label className="grid gap-1">
            <span className="text-[12px] text-muted">Paste what they said</span>
            <textarea className="brief-input text-[13px]" rows={7} value={said} onChange={(e) => setSaid(e.currentTarget.value)} />
          </label>
          <p className="m-0 text-[12px] leading-[1.45] text-muted">Stet splits it into points and finds where each lands in the draft. It doesn’t judge the feedback or add its own.</p>
          {splitError && <p className="m-0 leading-[1.45] break-words text-warn">{splitError}</p>}
          <span className="mt-1 flex gap-1.5">
            <button
              className={go}
              onClick={() => void startReview()}
              disabled={!who.trim() || !said.trim() || splitting || !p.ctx.canDiscuss}
              title={p.ctx.canDiscuss ? undefined : 'Set up a model in Settings to split feedback.'}
            >
              {splitting ? 'Splitting…' : 'Split into points'}
            </button>
            {cancel}
          </span>
        </>
      )}
    </div>
  )

  /** A planned pass whose points are all done hands over to the next pass of its plan, first. */
  const onward = points.length > 0 && points.every((x) => x.status === 'done') ? nextPlanned(pass, p.passes) : undefined
  const onwardBox = onward && (
    <div className="mt-4 grid gap-2.5 rounded-lg bg-done-soft px-3 py-3">
      <p className="m-0 inline-flex items-center gap-1.5 text-[14px] font-semibold">
        <span className="inline-flex size-[18px] items-center justify-center rounded-full bg-done text-white">
          <Check size={12} strokeWidth={3} aria-hidden="true" />
        </span>
        Pass {passIndex + 1} is done
      </p>
      <p className="m-0 leading-[1.5]">
        Next in the plan: {passLabel(onward)}, {onward.points.length} {onward.points.length === 1 ? 'point' : 'points'}.
      </p>
      <span>
        <button
          className={go}
          onClick={() => {
            p.onSelectPass(onward.id)
            p.onOpenPoint((currentPoint(onward) ?? onward.points[0]!).id)
          }}
        >
          On to Pass {p.passes.indexOf(onward) + 1} · {passLabel(onward)} <ChevronRight size={12} aria-hidden="true" />
        </button>
      </span>
    </div>
  )
  /** Stet scores this pass 5 with nothing left: the pass ends on that. Line is the way on once no other pass has a point open either. */
  const done = passDone(pass)
  const ready = isReady(pass, p.passes)
  /** The first other pass with points still open, which keeps a finished pass from reading as ready for Line. */
  const unfinished = done && !ready ? p.passes.findIndex((x) => x.points.some((y) => y.status === 'open')) : -1
  const openLeft = unfinished >= 0 ? p.passes[unfinished]!.points.filter((y) => y.status === 'open').length : 0
  const newPassButton = (primary: boolean) => (
    <button className={primary ? go : 'inline-flex items-center gap-1'} onClick={() => setNewFocus('')}>
      <Plus size={12} aria-hidden="true" /> New pass
    </button>
  )
  const lineButton = (primary: boolean) => (
    <button className={primary ? go : 'inline-flex items-center gap-1'} onClick={p.onStepToLine}>
      On to Line <ChevronRight size={12} aria-hidden="true" />
    </button>
  )
  /** Below 5, what holds the score: offered as the next point wherever the pass ends, on the letter or on its last point. */
  // A planned pass ends when its points are done: the plan is Stet's, so what it left out is not the writer's to linger on. Only an unplanned pass offers what holds the score.
  const held = !pass.source && !pass.plan && impression?.held && !done ? impression.held : null
  const scoring = p.rescoring && !pass.source && (
    <p className="mt-4 mb-0 flex items-center gap-2 text-[13px] text-muted">
      <Dots reading label="Stet, scoring the draft again" /> Scoring the draft again…
    </p>
  )
  const heldBox = held && !p.rescoring && (
    <div className="mt-4 grid gap-2 rounded-lg bg-accent-soft px-3 py-2.5">
      <p className={`m-0 ${label}`}>What keeps it at {impression!.score}</p>
      <p className="m-0 leading-[1.5]">{held}</p>
      <span>
        <button className={onward ? 'inline-flex items-center gap-1' : go} onClick={() => p.onAddPoint(held)}>
          Work on it <ChevronRight size={12} aria-hidden="true" />
        </button>
      </span>
    </div>
  )
  const finishedRest = done ? (
    <div className="mt-4 grid gap-2.5 rounded-lg bg-done-soft px-3 py-3">
      <p className="m-0 inline-flex items-center gap-1.5 text-[14px] font-semibold">
        <span className="inline-flex size-[18px] items-center justify-center rounded-full bg-done text-white">
          <Check size={12} strokeWidth={3} aria-hidden="true" />
        </span>
        {ready ? 'Ready for Line' : 'This pass is done'}
      </p>
      <p className="m-0 leading-[1.5]">
        {ready
          ? 'Nothing stands between this piece and its reader.'
          : `Pass ${unfinished + 1} · ${passLabel(p.passes[unfinished]!)} still has ${openLeft} ${openLeft === 1 ? 'point' : 'points'} open.`}
      </p>
      <span className="flex flex-wrap gap-1.5">
        {!ready && (
          <button className={go} onClick={() => p.onSelectPass(p.passes[unfinished]!.id)}>
            Go to Pass {unfinished + 1} <ChevronRight size={12} aria-hidden="true" />
          </button>
        )}
        {lineButton(ready)}
        {newPassButton(false)}
      </span>
    </div>
  ) : (
    <>
    {scoring}
    {heldBox}
    {!onward && (
    <div className="mt-3 grid gap-2.5">
      <p className="m-0 text-muted">{points.length ? 'Every point in this pass is done.' : 'Nothing to work on in this pass.'}</p>
      <span className="flex flex-wrap gap-1.5">
        {newPassButton(!onward && !pass.plan && !held)}
        {lineButton(!onward && !!pass.plan)}
        <button className="inline-flex items-center gap-1" onClick={() => askDraft([pass.id])}>
          <Columns2 size={12} aria-hidden="true" /> Start draft {p.draft + 1}…
        </button>
      </span>
    </div>
    )}
    </>
  )

  const finished = (
    <>
      {onwardBox}
      {/* A planned pass that scores 5 hands over to the next planned pass; one box is enough. */}
      {!(onward && done) && finishedRest}
    </>
  )

  /** The list of points on the letter, each a way into it. */
  const pointList = (
    <div className="-mx-2 grid gap-1.5">
      {points.map((x) => (
        <button
          key={x.id}
          className="flex w-full items-start gap-2.5 border-transparent bg-transparent px-2 py-1.5 text-left leading-[1.45] hover:bg-wash"
          onClick={() => p.onOpenPoint(x.id)}
        >
          <PointMark done={x.status === 'done'} here={false} />
          <span className={x.status === 'done' ? 'text-muted' : ''}>
            {x.brief && <BriefTag field={x.brief} />}
            {x.text}
          </span>
        </button>
      ))}
    </div>
  )
  const startButton =
    resume && left > 0 ? (
      <button className={`mt-3 ${go}`} onClick={() => p.onOpenPoint(resume.id)}>
        {pass.current === undefined ? 'Start with point 1' : `Pick up at point ${points.indexOf(resume) + 1}`}
        <ChevronRight size={12} aria-hidden="true" />
      </button>
    ) : (
      (points.length > 0 || (!pass.source && impression)) && finished
    )

  /** The top of the letter, and the rest of it: once every point is done the rest folds away, so the pass opens on where it stands now. */
  const top = pass.source ? null : pass.compare && impression ? (
    <>
      <p className="mt-3 mb-0 inline-flex items-center gap-2 text-[12px] text-muted">
        {pass.compare.before !== null && (
          <>
            Draft {pass.compare.against} <ScoreDots score={pass.compare.before} />
            <ChevronRight size={12} aria-hidden="true" />
          </>
        )}
        Draft {p.draft} <ScoreDots key={pass.id} score={impression.score} />
      </p>
      <p className="mt-3 mb-0 text-[14px] leading-[1.5]">{impression.summary}</p>
    </>
  ) : impression ? (
    <>
      <p className="mt-3 mb-0 text-[14px] leading-[1.5]">{impression.summary}</p>
      {impression.readingFor && (
        <p className="mt-2 mb-0 text-[12px] leading-[1.5] text-muted">
          <button
            className="cursor-pointer border-0 bg-transparent p-0 text-left text-muted hover:border-0 hover:text-fg"
            onClick={p.onOpenBrief}
            title="Stet's own reading. Open the brief to say it in your words."
          >
            Reading for: {impression.readingFor}
          </button>
          {p.briefChanged && (
            <span className="block">
              Read against an earlier brief ·{' '}
              <button className={link} onClick={p.onReread}>
                Read again
              </button>
            </span>
          )}
        </p>
      )}
    </>
  ) : null
  const rest = pass.source ? (
    <>
      <p className={`mt-3 mb-1.5 ${label}`}>{pass.source.name} wrote</p>
      <Feedback key={pass.id} text={pass.source.feedback} />
      {pass.source.rewrite && pass.points.some((x) => x.status === 'open') && (
        <div className="mt-4 grid gap-2 rounded-lg bg-accent-soft px-3 py-2.5" role="status">
          <p className="m-0 leading-[1.5]">{pass.source.rewrite}</p>
          <span>
            <button className={go} onClick={() => askDraft([pass.id])}>
              <Columns2 size={12} aria-hidden="true" /> Start draft {p.draft + 1} against {pass.source.name}’s review
            </button>
          </span>
          <p className="m-0 text-[12px] leading-[1.45] text-muted">Or work the points below in this draft.</p>
        </div>
      )}
      <p className={`mt-4 mb-1 ${label}`}>{pass.source.name}’s points, in order</p>
      {points.length ? pointList : <p className="m-0 text-muted">Stet found nothing to work on in it.</p>}
    </>
  ) : pass.compare && impression ? (
    <>
      {pass.compare.answered.length > 0 && (
        <>
          <p className={`mt-4 mb-1.5 ${label}`}>What it answered</p>
          <div className="grid gap-1.5">
            {pass.compare.answered.map((a, i) => (
              <p key={i} className="m-0 flex items-start gap-2.5 leading-[1.45]">
                <span className={`mt-px shrink-0 rounded-full px-1.5 text-[11px] ${VERDICT[a.verdict].className}`}>{VERDICT[a.verdict].text}</span>
                <span>{a.ask}</span>
              </p>
            ))}
          </div>
        </>
      )}
      {pass.compare.lost.length > 0 && (
        <>
          <p className={`mt-4 mb-1.5 ${label}`}>What it lost from Draft {pass.compare.against}</p>
          <ul className="m-0 list-disc pl-4 leading-[1.5] [&>li+li]:mt-1.5">
            {pass.compare.lost.map((x, i) => (
              <li key={i}>{x.text}</li>
            ))}
          </ul>
        </>
      )}
      {pass.compare.added.length > 0 && (
        <>
          <p className={`mt-4 mb-1.5 ${label}`}>What’s new</p>
          <ul className="m-0 list-disc pl-4 leading-[1.5] [&>li+li]:mt-1.5">
            {pass.compare.added.map((x, i) => (
              <li key={i}>{x.text}</li>
            ))}
          </ul>
        </>
      )}
      {points.length > 0 && (
        <>
          <p className={`mt-4 mb-1 ${label}`}>What to work next, in order</p>
          {pointList}
        </>
      )}
    </>
  ) : impression ? (
    <>
      {pass.focus && <p className="mt-3 mb-0 text-[12px] leading-[1.5] text-muted">You asked: {pass.focus}</p>}
      {impression.works.length > 0 && (
        <>
          <p className={`mt-4 mb-1.5 ${label}`}>What works</p>
          <ul className="m-0 list-disc pl-4 leading-[1.5] [&>li+li]:mt-1.5">
            {impression.works.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </>
      )}
      {points.length > 0 && (
        <>
          <p className={`mt-4 mb-1 ${label}`}>What would raise it, in order</p>
          {pointList}
        </>
      )}
    </>
  ) : null
  /** Every point is worked: the pass opens on its score now, what holds it there, and the way on. */
  const allDone = points.length > 0 && left === 0
  const letter =
    top || rest ? (
      allDone ? (
        <>
          {top}
          {finished}
          <details className="mt-4 border-t border-line pt-2.5">
            <summary className="flex cursor-pointer list-none items-center gap-1 text-[12px] text-muted select-none hover:text-fg [&::-webkit-details-marker]:hidden">
              {pass.source ? `${pass.source.name}’s review` : pass.compare ? 'The comparison as it first read' : 'The letter as it first read'} · {points.length} {points.length === 1 ? 'point' : 'points'} done
              <ChevronDown size={11} className="stet-fold" aria-hidden="true" />
            </summary>
            {rest}
          </details>
        </>
      ) : (
        <>
          {top}
          {rest}
          {startButton}
        </>
      )
    ) : (
      <p className={`mt-3 mb-0 ${p.error && !p.reading ? 'text-warn' : 'text-muted'}`}>
        {p.reading ? 'Reading the whole piece…' : p.error ? (p.error.label === 'Read failed' ? `The read failed: ${p.error.text}` : p.error.text) : 'No letter yet. Stet writes one when it reads the whole piece.'}
      </p>
    )

  /** Starting the next draft: what it answers, then the working draft is set aside as it stands. */
  const startingDraft = answering && (
    <div className="mt-3 grid gap-2">
      <p className="m-0 text-[14px] leading-[1.4]">Start draft {p.draft + 1}?</p>
      <p className="m-0 leading-[1.5] text-muted">
        Draft {p.draft} is kept as it stands, with its passes, and opens beside the new one. Stet reads the new draft fresh.
      </p>
      <p className={`mt-1 mb-0 ${label}`}>Start from</p>
      <div className="-mx-2 grid gap-px" role="radiogroup" aria-label="Start from">
        {[
          { on: false, text: `Draft ${p.draft}’s text`, hint: 'Revise it in place.' },
          { on: true, text: 'A blank page', hint: 'Frontmatter and imports stay. Write it again with the last draft beside you.' },
        ].map((o) => (
          <label key={String(o.on)} className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-wash">
            <input type="radio" name="draft-start" className="mt-[5px]" checked={blank === o.on} onChange={() => setBlank(o.on)} />
            <span>
              {o.text}
              <span className="block text-[12px] leading-[1.45] text-muted">{o.hint}</span>
            </span>
          </label>
        ))}
      </div>
      <p className={`mt-1 mb-0 ${label}`}>What does it answer?</p>
      <div className="-mx-2 grid gap-px">
        {p.passes.filter((x) => !x.unasked).map((x, i) => (
          <label key={x.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-wash">
            <input
              type="checkbox"
              checked={answering.includes(x.id)}
              onChange={(e) => {
                const on = e.currentTarget.checked
                setAnswering((a) => (a ? (on ? [...a, x.id] : a.filter((y) => y !== x.id)) : a))
              }}
            />
            <PassMark pass={x} />
            <span className="min-w-0 flex-1 truncate">
              Pass {i + 1} · {passLabel(x)}
            </span>
          </label>
        ))}
      </div>
      <span className="mt-1 flex gap-1.5">
        <button
          className={go}
          onClick={() => {
            p.onStartDraft(answering, blank)
            setAnswering(null)
          }}
        >
          Start draft {p.draft + 1}
        </button>
        <button className={quiet} onClick={() => setAnswering(null)}>
          Cancel
        </button>
      </span>
    </div>
  )

  /** An earlier draft's pass, as it was: its letter and its points, read only. */
  const lookingFace = looking && (
    <div className="mt-3">
      <button className={`${quiet} -ml-1 inline-flex items-center gap-1 px-1 py-0 text-[12px]`} onClick={() => setLooking(null)}>
        <ChevronLeft size={12} aria-hidden="true" /> Back to draft {p.draft}
      </button>
      <p className="mt-2 mb-0 inline-flex items-center gap-1.5 text-[12px] text-muted">
        <PassMark pass={looking.pass} /> Draft {looking.draft.n} · {passLabel(looking.pass)}
      </p>
      {looking.pass.source ? (
        <div className="mt-3"><Feedback text={looking.pass.source.feedback} /></div>
      ) : (
        looking.pass.impression && <p className="mt-3 mb-0 text-[14px] leading-[1.5]">{looking.pass.impression.summary}</p>
      )}
      {!!looking.pass.impression?.works.length && (
        <>
          <p className={`mt-4 mb-1.5 ${label}`}>What worked</p>
          <ul className="m-0 list-disc pl-4 leading-[1.5] [&>li+li]:mt-1.5">
            {looking.pass.impression.works.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </>
      )}
      {looking.pass.points.length > 0 && (
        <>
          <p className={`mt-4 mb-1 ${label}`}>Points</p>
          <div className="grid gap-1.5">
            {looking.pass.points.map((x) => (
              <p key={x.id} className="m-0 flex items-start gap-2.5 leading-[1.45]">
                <PointMark done={x.status === 'done'} here={false} />
                <span className={x.status === 'done' ? 'text-muted' : ''}>{x.text}</span>
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  )

  const talk: DiscussionMessage[] = pointId ? (p.ctx.discussions[pointId] ?? []) : []
  const busy = !!pointId && (p.ctx.busyKey === pointId || p.opening.includes(pointId))
  const researching = !!pointId && p.ctx.researchKey === pointId
  const waiting = busy || researching || p.checking
  /** Stet's latest message and whatever came after it; the rest folds behind "Show N earlier messages". */
  const lastReader = talk.map((m) => m.role).lastIndexOf('reader')
  /** The latest exchange: Stet's last message, and the edit it answers. */
  const exchange = lastReader > 0 && talk[lastReader - 1]!.edit ? lastReader - 1 : lastReader
  const shown = allTalk || exchange <= 0 ? talk : talk.slice(exchange)
  /** What Stet just suggested, while nobody has said anything since. */
  const latestSaid = !waiting && lastReader >= 0 && lastReader === talk.length - 1 ? talk[lastReader]! : null
  /** An offered passage the writer has already jumped to is no longer a suggestion. */
  const inHand = onPoint ? point.spots[point.at ?? 0]?.quote : undefined
  const jumped = !!latestSaid?.offer && !!inHand && (inHand.includes(latestSaid.offer) || latestSaid.offer.includes(inHand))
  const suggestion = jumped ? { ...latestSaid!, offer: undefined } : latestSaid
  const send = (text: string) => {
    if (!pointId || !text.trim() || waiting) return
    p.onSend(pointId, text.trim())
    setReply('')
  }

  /** At most one thing to do next: Stet's suggestion, or a quiet line saying it reads the passage when the writer pauses. */
  const nextStep = (pt: Point) => {
    if (waiting) return null
    if (suggestion?.choices) {
      return (
        <span className="mt-2.5 flex flex-wrap gap-1.5">
          {suggestion.choices.map((c) => (
            <button key={c} onClick={() => send(c)}>
              {c}
            </button>
          ))}
        </span>
      )
    }
    if (suggestion?.offer) {
      return (
        <button className={`mt-2.5 ${go}`} onClick={() => p.onJump(pt.id, suggestion.offer!)}>
          <ArrowDown size={12} aria-hidden="true" /> Take me there
        </button>
      )
    }
    const where = pt.spots.length > 0 && !p.hereInSight && (
      <button className={link} onClick={p.onShowWhere}>
        Show me where
      </button>
    )
    // A question about the brief is answered in the reply box or the brief; Check now reads a passage, so only when it has one.
    const brief = pt.brief && (
      <button className={link} onClick={p.onOpenBrief} title="Your answer can go in the brief too (⌘⇧B)">
        Open the brief
      </button>
    )
    if (!p.ctx.canDiscuss) {
      return (
        <p className="mt-2.5 mb-0 text-[12px] leading-[1.5] text-muted">
          <button className={link} onClick={() => p.onPointStatus(pt.id, 'done')}>
            Mark done
          </button>
          {brief && <> · {brief}</>}
          {where && <> · {where}</>}
        </p>
      )
    }
    return (
      <p className="mt-2.5 mb-0 text-[12px] leading-[1.5] text-muted">
        {(!pt.brief || pt.spots.length > 0) && (
          <button className={link} onClick={() => p.onCheck(pt.id)} title="Stet reads the marked passage on its own when you pause after changing it">
            Check now
          </button>
        )}
        {brief && pt.spots.length > 0 && ' · '}
        {brief}
        {where && <> · {where}</>}
      </p>
    )
  }

  const pointFace = onPoint && (
    <>
      <p className="mt-3 mb-0 text-[14px] leading-[1.4] font-semibold">
        {point.status === 'done' && <Check size={13} strokeWidth={3} className="mr-1 inline align-[-1px] text-done" aria-label="Done" />}
        {point.brief && <BriefTag field={point.brief} />}
        {point.text}
      </p>
      {(talk.length > 0 || waiting) && (
        <ol className="mt-2.5 grid gap-1.5" aria-live="polite">
          {talk.length > shown.length || (allTalk && exchange > 0) ? (
            <li>
              <button className={`${quiet} px-1 py-0 text-[11px]`} onClick={() => setAllTalk((a) => !a)}>
                {allTalk ? 'Show only the latest' : `Show ${talk.length - shown.length} earlier ${talk.length - shown.length === 1 ? 'message' : 'messages'}`}
              </button>
            </li>
          ) : null}
          {shown.map((m, i) => (
            <ThreadMessage key={talk.length - shown.length + i} m={m} onJump={(q) => p.onJump(point.id, q)} />
          ))}
          {waiting && <PendingMessage researching={researching} label={p.checking ? 'Reading your change…' : undefined} onStop={p.ctx.onStopLookup} />}
        </ol>
      )}
      {pointId && p.ctx.errors[pointId] && <p className="mt-2 mb-0 leading-[1.45] break-words text-warn">{p.ctx.errors[pointId]}</p>}
      {point.status === 'done' ? (
        !waiting &&
        (nextOpen(point) ? (
          <button
            className="mt-3 inline-flex items-center gap-1 border-done bg-done text-white hover:border-done hover:opacity-90"
            onClick={() => p.onOpenPoint(nextOpen(point)!.id)}
          >
            Next point <ChevronRight size={12} aria-hidden="true" />
          </button>
        ) : (
          finished
        ))
      ) : (
        <>
          {nextStep(point)}
          {/* The box stays under Stet's answers to a decision too: the writer may have a third. */}
          {p.ctx.canDiscuss && (
            <div className="mt-3">
              <Composer
                value={reply}
                onChange={setReply}
                placeholder={suggestion?.choices ? 'Or answer in your own words…' : point.brief ? 'Answer in your own words, or say what you changed…' : 'Ask Stet, or say what you changed…'}
                disabled={waiting}
                onSend={() => send(reply)}
              />
            </div>
          )}
        </>
      )}
    </>
  )

  /** Stet thinks it is time to plan and asked; Plan the passes or Keep talking, as the talk's last word. */
  const lastTalk = talkMsgs.at(-1)
  /** Stet just asked whether to plan: the answer, as a reply the writer can send with one click. Typing instead keeps talking. */
  const planOffer = !talkBusy && lastTalk?.role === 'reader' && lastTalk.ready && (
    <li className="justify-self-end">
      <button className="inline-flex items-center gap-1 rounded-lg border-transparent bg-bubble px-2.5 py-1.5 hover:border-line-strong" onClick={() => p.onTalkSend('', 'plan')}>
        Plan the passes <ChevronRight size={12} aria-hidden="true" />
      </button>
    </li>
  )
  const talkFace = (
    <>
      {!talkBusy && !planOffer && (plan || talkMsgs.some((m) => m.role === 'reader')) && (
        <span className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
          {plan && (
            <button className={`${quiet} px-1.5 py-0.5`} onClick={p.onPlanFace}>
              Back to the plan
            </button>
          )}
          <button className={`${quiet} px-1.5 py-0.5`} onClick={() => p.onTalkSend('', 'plan')} disabled={!p.ctx.canDiscuss}>
            {plan ? 'Plan again' : 'Plan the passes'}
          </button>
        </span>
      )}
      <div className="mt-2 flex min-h-0 flex-col">
        <Thread
          fill
          messages={talkMsgs}
          busy={p.ctx.busyKey === TALK_KEY}
          researching={p.ctx.researchKey === TALK_KEY}
          error={p.ctx.errors[TALK_KEY] || null}
          canSend={p.ctx.canDiscuss}
          placeholder="Talk about what you want from the next draft…"
          onSend={(text) => p.onTalkSend(text, 'talk')}
          onStopLookup={p.ctx.onStopLookup}
          footer={planOffer || undefined}
        />
      </div>
    </>
  )

  /** The plan's reply: Stet's words introducing it, or saying what moved, and the writer's request before it. */
  const planAt = plan ? talkMsgs.map((m) => m.plan?.id).lastIndexOf(plan.id) : -1
  const asked = planAt > 0 && talkMsgs[planAt - 1]!.role === 'writer' ? talkMsgs[planAt - 1]! : null
  const afterPlan = talkMsgs.slice(planAt + 1)
  const planFace = plan && (
    <div className="mt-3 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
      {fold(false, p.onTalk, (
        <>
          <MessageCircle size={13} className="text-muted" aria-hidden="true" /> Talking with Stet
          <span className="text-muted">· {talkMsgs.length} {talkMsgs.length === 1 ? 'message' : 'messages'}</span>
        </>
      ))}
      <ol className="m-0 grid gap-1.5">
        {asked && <ThreadMessage m={asked} />}
        <ThreadMessage m={{ ...talkMsgs[planAt]!, plan: undefined }} />
      </ol>
      {plan.rewrite && !made.length && (
        <div className="grid gap-1 rounded-lg bg-wash px-3 py-2.5">
          <p className={`m-0 ${label}`}>This is a new draft</p>
          <p className="m-0 leading-[1.5]">{plan.rewrite}</p>
        </div>
      )}
      {plan.why && <p className="m-0 leading-[1.5]">{plan.why}</p>}
      {plan.brief.length > 0 && (
        // Folded to one line: the brief is the writer's to rewrite, and the plan is what to look at now.
        <details className="min-w-0 rounded-lg bg-wash px-3 py-2">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 select-none [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">
              The talk settled {plan.brief.length === 1 ? 'one part' : `${plan.brief.length} parts`} of the brief differently
            </span>
            <ChevronDown size={12} className="stet-fold shrink-0 text-muted" aria-hidden="true" />
          </summary>
          <div className="mt-2 grid gap-2">
            {plan.brief.map((b) => (
              <p key={b.part} className="m-0 leading-[1.5] text-muted">
                {b.text}
              </p>
            ))}
            <span>
              <button onClick={p.onOpenBrief} title="Open the brief (⌘⇧B)">
                Open the brief
              </button>
            </span>
          </div>
        </details>
      )}
      {/* The pass to work first is open; the rest are one line each until the writer opens them. Quotes show once a point is worked. */}
      {plan.passes.map((x, i) => {
        const doneHere = x.points.filter((_, j) => made[i]?.points[j]?.status === 'done').length
        const first = made.length ? made.findIndex((m) => m.points.some((y) => y.status === 'open')) : 0
        return (
          <details key={`${plan.id}-${i}`} className="min-w-0" open={i === Math.max(0, first)}>
            <summary className="flex cursor-pointer list-none items-baseline gap-1.5 select-none [&::-webkit-details-marker]:hidden">
              <span className="shrink-0 text-muted">Pass {i + 1}</span>
              <span className="min-w-0 flex-1 font-semibold">{x.label}</span>
              <span className="shrink-0 text-[12px] text-muted">
                {doneHere ? `${doneHere} of ${x.points.length}` : `${x.points.length} ${x.points.length === 1 ? 'point' : 'points'}`}
              </span>
              <ChevronDown size={12} className="stet-fold shrink-0 self-center text-muted" aria-hidden="true" />
            </summary>
            <div className="mt-1.5 grid gap-1.5">
              {x.points.map((y, j) => {
                const done = made[i]?.points[j]?.status === 'done'
                return (
                  <p key={j} className="m-0 flex min-w-0 items-start gap-2.5 leading-[1.45]">
                    <PointMark done={done} here={false} />
                    <span className={`min-w-0 flex-1 ${done ? 'text-muted' : ''}`}>{y.text}</span>
                  </p>
                )
              })}
            </div>
          </details>
        )
      })}
      {planDraft ? (
        <div className="grid gap-2">
          <p className={`m-0 ${label}`}>Start draft {p.draft + 1} from</p>
          <div className="-mx-2 grid gap-px" role="radiogroup" aria-label="Start from">
            {[
              { on: false, text: `Draft ${p.draft}’s text`, hint: 'Revise it in place.' },
              { on: true, text: 'A blank page', hint: 'Frontmatter and imports stay. Write it again with the last draft beside you.' },
            ].map((o) => (
              <label key={String(o.on)} className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-wash">
                <input type="radio" name="plan-draft-start" className="mt-[5px]" checked={blank === o.on} onChange={() => setBlank(o.on)} />
                <span>
                  {o.text}
                  <span className="block text-[12px] leading-[1.45] text-muted">{o.hint}</span>
                </span>
              </label>
            ))}
          </div>
          <span className="flex gap-1.5">
            <button
              className={go}
              onClick={() => {
                p.onStartPlanDraft(planDraft, blank)
                setPlanDraft(null)
              }}
            >
              Start draft {p.draft + 1}
            </button>
            <button className={quiet} onClick={() => setPlanDraft(null)}>
              Cancel
            </button>
          </span>
        </div>
      ) : (
        <span className="flex flex-wrap gap-1.5">
          {made.length ? (
            <button className={go} onClick={() => p.onAcceptPlan(plan)}>
              {made.some((x) => x.current !== undefined) ? 'Pick up the plan' : 'Start Pass 1'} <ChevronRight size={12} aria-hidden="true" />
            </button>
          ) : plan.rewrite ? (
            <>
              <button
                className={go}
                onClick={() => {
                  setBlank(true)
                  setPlanDraft(plan)
                }}
              >
                <Columns2 size={12} aria-hidden="true" /> Start Draft {p.draft + 1} with this plan
              </button>
              <button onClick={() => p.onAcceptPlan(plan)}>Work it in this draft instead</button>
            </>
          ) : (
            <button className={go} onClick={() => p.onAcceptPlan(plan)}>
              Start Pass 1 <ChevronRight size={12} aria-hidden="true" />
            </button>
          )}
        </span>
      )}
      {(afterPlan.length > 0 || talkBusy) && (
        <ol className="m-0 grid gap-1.5" aria-live="polite">
          {afterPlan.map((m, i) => (
            <ThreadMessage key={i} m={m} />
          ))}
          {talkBusy && <PendingMessage researching={p.ctx.researchKey === TALK_KEY} onStop={p.ctx.onStopLookup} />}
        </ol>
      )}
      {p.ctx.errors[TALK_KEY] && <p className="m-0 leading-[1.45] break-words text-warn">{p.ctx.errors[TALK_KEY]}</p>}
      {p.ctx.canDiscuss && !made.some((x) => x.points.some((y) => y.status === 'done')) && (
        <Composer
          value={planReply}
          onChange={setPlanReply}
          placeholder="Change the plan…"
          disabled={talkBusy}
          onSend={() => {
            p.onTalkSend(planReply, 'plan')
            setPlanReply('')
          }}
        />
      )}
    </div>
  )

  const showLetter = !p.waitingForDraft || !!impression || !!pass.source
  const face = lookingFace ? lookingFace : startingDraft ? startingDraft : rewritingFace ? rewritingFace : asking ? question : onPoint ? pointFace : showLetter ? letter : null
  /** The letter and the rewriting face carry the conversation about the piece under them. */
  const talks = !lookingFace && !startingDraft && (!!rewritingFace || (!asking && !onPoint && showLetter))

  if (planningFace)
    return (
      <div className="relative flex min-h-0 flex-col pt-3" role="region" aria-label="Shape">
        <div className="relative z-[1] px-4">{header}</div>
        {planningFace === 'talk' ? (
          <div className="flex min-h-0 flex-col px-4 pb-4">{talkFace}</div>
        ) : (
          <div className="stet-scroll min-h-0 px-4 pb-4" ref={body}>
            {planFace}
          </div>
        )}
      </div>
    )

  return (
    // The header stays put and its menu may run past the card's foot; only the body scrolls.
    <div className="relative flex min-h-0 flex-col pt-3" role="region" aria-label="Shape">
      {/* While rewriting the header is only the menu, tucked into the corner beside the first row. */}
      <div className={rewriting ? 'absolute top-[15px] right-4 z-[2]' : 'relative z-[1] px-4'}>{header}</div>
      <div className={talks ? 'flex min-h-0 flex-col px-4 pb-4' : 'stet-scroll min-h-0 px-4 pb-4'} ref={talks ? undefined : body}>
      {/* With the conversation under it, the face keeps one height whether the conversation is open or folded (capped, scrolling inside), so the fold row never moves under the pointer. */}
      <div className={talks ? 'stet-scroll -mr-2 max-h-[45vh] shrink-0 pr-2' : undefined} ref={talks ? body : undefined}>
      {confirmingReset && (
        <div className="mt-3 grid gap-2 rounded-lg bg-wash px-3 py-2.5" role="alert">
          <p className="m-0">
            {p.earlier.length
              ? `Forget every pass, point, score, and conversation in Draft ${p.draft}? Earlier drafts stay; Settings can reset the whole file. The brief stays.`
              : 'Forget every point, score, and conversation about this file? The brief stays.'}
          </p>
          <span className="flex gap-1.5">
            <button
              className="text-warn"
              onClick={() => {
                setConfirmingReset(false)
                setNewFocus(null)
                p.onStartOver()
              }}
            >
              Start over
            </button>
            <button className={quiet} onClick={() => setConfirmingReset(false)}>
              Keep
            </button>
          </span>
        </div>
      )}
      {p.waitingForDraft && !impression && !pass.source && !asking && (
        <p className="mt-3 mb-0 leading-[1.5] text-muted" role="status">
          Stet reads once there is a draft to read: a few paragraphs.
        </p>
      )}
      {face}
      </div>
      {talks && pieceTalk}
      </div>
    </div>
  )
}
