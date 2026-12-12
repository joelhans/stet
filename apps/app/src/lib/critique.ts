import type { EditorView } from '@codemirror/view'
import { anchorDrafts, atDepth, proseOf, withinBudget, type Brief, type Critic, type Depth, type Impression, type Note, type PriorNote, type Reading } from '@stet/core'
import type { RevisitNote, Verdict } from '@stet/ai'
import { isEdited, notesField, setNotes, visibleAt } from '../editor/notes.js'

export type CritiqueStatus = 'idle' | 'thinking' | 'error'

export interface CritiqueLoop {
  /** Call after any document change; the loop debounces. */
  touch(): void
  /** Run now, cancelling any pending or in-flight run. */
  runNow(): Promise<void>
  /** Read the whole piece again from scratch, with the earlier notes and the writer's replies in mind. */
  reread(): Promise<void>
  stop(): void
}

/**
 * Runs the critic after the writer pauses. The critic sees only the prose
 * (frontmatter and MDX imports blanked, offsets kept) and gets its earlier
 * notes back with the writer's replies, so it does not repeat itself. Which
 * critic is the caller's choice (`critic`): once the model has read a step,
 * a pause brings only the offline checks and the revisits below, the way an
 * editor hands back one set of comments and then follows up on them.
 *
 * Notes arrive in batches. Each batch is anchored against the document as it
 * is at that moment, so edits made while the critic was thinking never
 * produce misplaced notes: a quote that no longer matches is dropped and
 * picked up on the next run. A note stays on screen until the writer
 * dismisses it, like a comment in a shared document: the critic not raising
 * it again is not the writer's decision. The exception is a mechanical check
 * (word counts), which withdraws itself once the run that no longer trips it
 * is done. What a run raises beyond the budget (`withinBudget`: a few open
 * notes per section at the current depth, a few about the whole, a few
 * across the piece) is dropped,
 * so pause after pause never piles notes up.
 *
 * Reviewers' comments from the post's pull request (`Note.by`) are notes
 * too: the critic hears them as earlier notes so it does not repeat them,
 * but they never count against its budget and are never revisited.
 *
 * Alongside each run, notes whose quoted text the writer has changed go back
 * to the reader (`revisit`) with the whole draft; its verdict lands in each
 * note's thread, settles the note as resolved when it is met, and otherwise
 * moves the note's quote to the text as it reads now. "Read again" revisits
 * every open note.
 */
export function startCritiqueLoop(opts: {
  view: EditorView
  /** Who reads this run. `asked` is true when the writer asked for a read (Read again); a step the model has read already gets only the offline checks otherwise. */
  critic: (asked: boolean) => Critic
  /** A run finished: `critic` has read the draft at this step (and Shape pass). */
  onRead: (critic: Critic, depth: Depth, pass: string) => void
  brief: () => Brief | null
  /** How closely to read right now. */
  depth: () => Depth
  /** The Shape pass new Shape notes belong to, and what the writer asked it for. */
  pass: () => string
  focus: () => string
  /** The word count the pass asked to reach, if it asked for a length. */
  target: () => number | undefined
  /** At Shape, the points every pass has raised, so a new letter does not repeat them. */
  points: () => { text: string; status: 'open' | 'done' }[]
  /** At Line, who the latest Shape letter read the piece as being for, for what the brief leaves open. */
  readingFor: () => string | undefined
  /** House guidance for the reader, read fresh for each run; empty when there is none. */
  guide: () => Promise<string>
  idleMs: () => number
  /** What the writer and the reader have said about a note, for the critic's next read. */
  replies: (note: Note) => PriorNote['replies']
  onStatus: (status: CritiqueStatus, error?: unknown) => void
  /** The reader's impression of the whole piece from a Shape read, for the pass that asked for it. */
  onImpression: (impression: Impression, pass: string) => void
  /** Which stretches of the draft the model is reading right now; empty between runs. Offsets index the editor document. */
  onReading: (reading: Reading[]) => void
  /** Ask the reader to look again at notes whose text changed. Absent when no model is set up. */
  revisit?: (doc: string, notes: RevisitNote[], signal: AbortSignal) => Promise<Verdict[]>
  /** Which notes the reader is looking at again right now. */
  onRevisiting: (ids: string[]) => void
  /** What the reader said about a note it looked at again, for the note's thread. */
  onVerdict: (note: Note, verdict: Verdict) => void
}): CritiqueLoop {
  let timer: ReturnType<typeof setTimeout> | null = null
  let inflight: AbortController | null = null
  /** What the last successful run saw; identical input is not re-sent to a paid model. */
  let lastSeen: { doc: string; brief: string; critic: string; depth: Depth; pass: string; guide: string } | null = null

  const current = () => opts.view.state.field(notesField).notes

  async function run(force = false, fresh = false): Promise<void> {
    const doc = opts.view.state.doc.toString()
    const brief = JSON.stringify(opts.brief())
    const critic = opts.critic(fresh)
    const depth = opts.depth()
    const pass = opts.pass()
    const focus = opts.focus()
    const target = opts.target()
    const guide = await opts.guide()
    if (
      !force &&
      lastSeen &&
      lastSeen.doc === doc &&
      lastSeen.brief === brief &&
      lastSeen.critic === critic.name &&
      lastSeen.depth === depth &&
      lastSeen.pass === pass &&
      lastSeen.guide === guide
    )
      return

    inflight?.abort()
    const controller = new AbortController()
    inflight = controller
    opts.onStatus('thinking')
    try {
      const prior: PriorNote[] = current().map((n) => ({
        kind: n.kind,
        severity: n.severity,
        quote: n.quote,
        body: n.body,
        status: n.status,
        ...(n.by ? { by: n.by.login } : {}),
        replies: opts.replies(n),
      }))
      // Mechanical notes from before this run; the ones not raised again go when it ends.
      const provisional = new Set(current().filter((n) => n.mechanical && n.status !== 'dismissed').map((n) => n.id))
      const raised = new Set<string>()
      /** Notes this run put on screen. Sections answer in any order, so each batch weighs them again with the new ones against the budget. */
      const shownThisRun = new Set<string>()
      const prose = proseOf(doc)
      const revisiting = startRevisit(prose, fresh, depth, controller.signal)
      const onImpression = (i: Impression) => {
        if (inflight === controller) opts.onImpression(i, pass)
      }

      // A run that was cancelled may still report as its calls wind down; only
      // the current one is heard. Offsets are from the document as the run
      // began; a stretch is moved to where its text sits now, or, while the
      // writer is changing it, kept by name alone (an empty range draws nothing).
      const onReading = (reading: Reading[]) => {
        if (inflight !== controller) return
        const now = opts.view.state.doc.toString()
        if (now === doc) return opts.onReading(reading)
        const moved: Reading[] = []
        for (const r of reading) {
          if (r.whole) {
            moved.push({ ...r, to: now.length })
            continue
          }
          const text = doc.slice(r.from, r.to).trimEnd()
          const at = text ? now.indexOf(text) : -1
          moved.push(at >= 0 ? { ...r, from: at, to: at + text.length } : { ...r, from: 0, to: 0 })
        }
        opts.onReading(moved)
      }

      for await (const drafts of critic.critique({ doc: prose, brief: opts.brief(), prior, points: depth === 'shape' ? opts.points() : [], fresh, depth, guide, focus, target, readingFor: depth === 'line' ? opts.readingFor() : undefined, onImpression, onReading }, controller.signal)) {
        if (controller.signal.aborted) return
        const previous = current()
        const anchored = anchorDrafts(opts.view.state.doc.toString(), drafts, previous)
        for (const n of anchored) raised.add(n.id)
        // A note already on screen keeps its place and status. A stale one
        // (its quote was gone when the file was reopened) takes the new
        // anchor, and one raised again on edited text takes the new quote.
        const byId = new Map(anchored.map((n) => [n.id, n]))
        const kept = previous.map((n) => {
          const again = byId.get(n.id)
          return again && (n.status === 'stale' || again.quote !== n.quote) ? { ...again, pass: n.pass } : n
        })
        const known = new Set(previous.map((n) => n.id))
        // New notes fit beside the open ones or wait for the writer to clear some: a few per section, a few about the whole,
        // and a few across the piece. A note this run already showed, still open and unanswered, competes again, so a sharp
        // note from a section that answered late is not shut out by a slight one from a section that answered first.
        const again = (n: Note) => shownThisRun.has(n.id) && n.status === 'open' && opts.replies(n).length === 0
        const settled = kept.filter((n) => !again(n))
        const added = withinBudget(
          opts.view.state.doc.toString(),
          // A reviewer's comment is theirs; it never takes the reader's room.
          settled.filter((n) => visibleAt(n, depth, pass) && !n.by),
          [...kept.filter(again), ...anchored.filter((n) => !known.has(n.id))],
          depth,
        )
        for (const n of added) shownThisRun.add(n.id)
        const next = [...settled, ...added]
        if (next.length !== previous.length || next.some((n, i) => n !== previous[i])) opts.view.dispatch({ effects: setNotes.of(next) })
      }
      if (controller.signal.aborted) return

      const cleared = current().filter((n) => provisional.has(n.id) && !raised.has(n.id) && opts.replies(n).length === 0)
      if (cleared.length) {
        const gone = new Set(cleared.map((n) => n.id))
        opts.view.dispatch({ effects: setNotes.of(current().filter((n) => !gone.has(n.id))) })
      }
      await revisiting
      if (controller.signal.aborted) return
      lastSeen = { doc, brief, critic: critic.name, depth, pass, guide }
      opts.onRead(critic, depth, pass)
      opts.onStatus('idle')
    } catch (e) {
      if (!controller.signal.aborted) opts.onStatus('error', e)
    } finally {
      if (inflight === controller) {
        opts.onReading([])
        inflight = null
      }
    }
  }

  /**
   * Send the reader the open notes whose text changed (every open note on a
   * fresh read) and apply what it says. Resolves once the verdicts are in;
   * a failure here is the run's failure.
   */
  async function startRevisit(prose: string, fresh: boolean, depth: Depth, signal: AbortSignal): Promise<void> {
    if (!opts.revisit) return
    const doc = opts.view.state.doc
    // Notes at another depth are out of sight; they wait there.
    const changed: RevisitNote[] = current()
      // A reviewer's comment is not the reader's to judge unasked; the writer closes it, or talks it through in its thread.
      .filter((n) => n.status === 'open' && !n.mechanical && !n.by && atDepth(n.kind, depth) && (fresh || isEdited(n, doc)))
      .map((n) => ({ note: n, now: n.anchor ? prose.slice(n.anchor.from, n.anchor.to).trim() : '', replies: opts.replies(n) }))
    if (changed.length === 0) return
    opts.onRevisiting(changed.map((r) => r.note.id))
    try {
      const verdicts = await opts.revisit(prose, changed, signal)
      if (signal.aborted) return
      const sent = new Map(changed.map((r) => [r.note.id, r]))
      const byId = new Map(verdicts.map((v) => [v.id, v]))
      const notes = current().map((n) => {
        const v = byId.get(n.id)
        if (!v || n.status !== 'open') return n
        const now = sent.get(n.id)!.now
        return { ...n, quote: n.anchor && now ? now : n.quote, status: v.resolved ? ('resolved' as const) : n.status }
      })
      opts.view.dispatch({ effects: setNotes.of(notes) })
      for (const n of notes) {
        const v = byId.get(n.id)
        if (v) opts.onVerdict(n, v)
      }
    } finally {
      opts.onRevisiting([])
    }
  }

  return {
    touch() {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void run(), opts.idleMs())
    },
    runNow() {
      if (timer) clearTimeout(timer)
      return run(true)
    },
    reread() {
      if (timer) clearTimeout(timer)
      return run(true, true)
    },
    stop() {
      if (timer) clearTimeout(timer)
      inflight?.abort()
    },
  }
}
