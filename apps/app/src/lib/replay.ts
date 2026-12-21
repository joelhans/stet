/**
 * Plays a session recording back: rebuilds each draft edit by edit, keeps
 * where every character came from, and checks each paste against what the
 * session holds. Pure; the viewer is `ReplayPage.tsx`.
 *
 * What it shows is evidence of a process, never proof: the writer's computer
 * wrote the log, and it covers only what happened in Stet.
 */
import { Text } from '@codemirror/state'
import { applyChanges, chainStart, linkHash, splice, type Change, type CopySource, type EditEntry } from './recorder.js'

/**
 * Where a stretch of the draft came from. `start`: there when recording
 * began. `typed`: typed (or deleted around) in Stet. `moved`, `model`,
 * `outside`: pasted or dropped, and found in the writer's own text, in a
 * model's output, or in neither. `restored`: brought back by undo or redo.
 * `disk`: the file changed outside Stet, or a branch was merged in.
 * `unlogged`: the draft changed with no edit in the log (an older
 * recording, changes made while Stet was not recording, or text synced from
 * a computer whose log is not here). `other`: an edit with no kind. Text
 * that Stet Sync brought from another computer keeps the origin it has there.
 */
export type Origin = 'start' | 'typed' | 'moved' | 'model' | 'outside' | 'restored' | 'disk' | 'unlogged' | 'other'

export interface Span {
  n: number
  o: Origin
  /** The paste it came from, by index in `Replay.pastes`. */
  p?: number
}

export interface Paste {
  step: number
  t: number
  draft: number
  text: string
  kind: 'moved' | 'model' | 'outside'
  /** The writer copied it in Stet beforehand, from here. */
  copied?: CopySource
  /** Where the writer's own text held it: this draft, an earlier one, or something deleted earlier. */
  within?: 'draft' | 'earlier' | 'deleted'
  /** The model call whose output holds it, and how many of the paste's words it holds. */
  model?: { call: string; kind: string; t: number; words: number; of: number }
}

export interface Step {
  t: number
  /** The sitting that made it, by index in `Replay.sittings`: each computer's sitting keeps its own copy of the draft. */
  sitting: number
  draft: number
  /**
   * The edit's kind (`input.type`, `input.paste`, `undo`…, `sync` for Stet Sync bringing in another computer's text),
   * `draft` for a draft's text taken whole, `open` for a sitting opening on text another sitting has, `unlogged` for
   * a change no edit explains.
   */
  event: string
  changes: Change[]
  origin: Origin
  paste?: number
  /** The text came from another sitting, which logged how it was written: its marks, character by character. */
  spans?: Span[]
  /** Starts from this copy of a draft (a state key): a new draft carries on from the last. */
  carry?: string
}

export interface Chain {
  /** Lines with a hash that checks out. */
  linked: number
  /** Lines written before the chain (a format 1 recording). */
  unchained: number
  /** The first line (1-based) whose hash fails or is missing once the chain began; null when none. */
  broken: number | null
  /** The last good hash: publish it somewhere the writer does not control, and the log up to it can no longer be rewritten unnoticed. */
  head: string | null
  /** Each machine's latest hash, for a synced file recorded on several. */
  heads: string[]
}

export interface Frame {
  sitting: number
  draft: number
  doc: Text
  spans: Span[]
  t: number
  /** Where the last edit landed, to keep in view. */
  at: number
}

export interface Replay {
  steps: Step[]
  pastes: Paste[]
  copies: number
  calls: number
  /** Edits logged keystroke by keystroke (format 2); without them only the drafts the model read are known. */
  keystrokes: boolean
  sittings: { t: number; format: number; app?: string }[]
  chain: Chain
  /** Lines that would not parse or did not fit the draft (1-based). */
  bad: number[]
  /** The draft the recording ended on, as it ended. */
  final: Frame | null
  /** The state after step `i`; -1 is before the first. */
  frame(i: number): Frame | null
}

const CHECKPOINT = 200
/** A run of this many words in a model's output marks a paste as matching it, even when the rest differs. */
const SHINGLE = 8

/** Text compared loosely: curly quotes and dashes straightened, whitespace collapsed. */
export function loose(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}

function originOf(event: string): Origin | 'paste' {
  if (event === 'input.paste' || event === 'input.drop') return 'paste'
  if (event.startsWith('move')) return 'moved'
  if (event === 'undo' || event === 'redo') return 'restored'
  if (event === 'disk') return 'disk'
  if (event === 'input' || event.startsWith('input.') || event.startsWith('delete')) return 'typed'
  return 'other'
}

/** Replaces `from`–`to` of the spans with `n` characters of `o`. Returns a new array; the old one stays valid for checkpoints. */
export function replaceSpans(spans: Span[], from: number, to: number, n: number, o: Origin, p?: number): Span[] {
  const before: Span[] = []
  const after: Span[] = []
  let pos = 0
  for (const s of spans) {
    const end = pos + s.n
    if (pos < from) before.push({ ...s, n: Math.min(end, from) - pos })
    if (end > to) after.push({ ...s, n: end - Math.max(pos, to) })
    pos = end
  }
  const out: Span[] = []
  for (const s of [...before, p === undefined ? { n, o } : { n, o, p }, ...after]) {
    if (!s.n) continue
    const prev = out[out.length - 1]
    if (prev && prev.o === s.o && prev.p === s.p) out[out.length - 1] = { ...prev, n: prev.n + s.n }
    else out.push(s)
  }
  return out
}

/** Each sitting's copy of each draft, by `key(sitting, draft)`. */
type State = Map<string, { doc: Text; spans: Span[] }>
const key = (sitting: number, draft: number) => `${sitting}:${draft}`

/**
 * A synced edit whose text no other sitting has reached waits this long, in
 * the other sittings' time, for one to reach it: the computers' clocks may
 * differ. After that it is marked as having no edit in the log.
 */
const SKEW_MS = 10 * 60_000
/** How many of its latest copies of a draft each sitting keeps, for a synced edit that lands after the writer typed on. */
const HISTORY = 400

function apply(state: State, step: Step): number {
  const here = key(step.sitting, step.draft)
  let cur = (step.carry !== undefined ? state.get(step.carry) : state.get(here)) ?? { doc: Text.empty, spans: [] }
  let { doc, spans } = cur
  let at = 0
  for (let i = step.changes.length - 1; i >= 0; i--) {
    const [from, to, insert] = step.changes[i]!
    if (to > doc.length || from > to) throw new Error('edit does not fit the draft')
    doc = doc.replace(from, to, Text.of(insert.split(/\r\n?|\n/)))
    spans = replaceSpans(spans, from, to, insert.length, step.origin, step.paste)
    at = from + insert.length
  }
  cur = { doc, spans: step.spans ?? spans }
  state.set(here, cur)
  return at
}

/** Every string a model call returned, for matching pastes against. */
function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const v of value) stringsOf(v, out)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) stringsOf(v, out)
  return out
}

/** What one sitting did, in the order it did it. */
type Event = { t: number; n: number } & (
  | { kind: 'draft'; draft: number; text?: string; splice?: { from: number; to: number; insert: string } }
  | { kind: 'edit'; event: string; changes: Change[] }
  | { kind: 'copy'; from: CopySource; text: string }
  | { kind: 'call'; id: string; call: string; text: string }
)

export async function replay(raw: string): Promise<Replay> {
  const steps: Step[] = []
  const pastes: Paste[] = []
  const sittings: Replay['sittings'] = []
  const bad: number[] = []
  const chain: Chain = { linked: 0, unchained: 0, broken: null, head: null, heads: [] }
  const copies: { t: number; from: CopySource; text: string }[] = []
  const outputs: { call: string; kind: string; t: number; text: string }[] = []
  const shingles = new Map<string, number>()
  /** Text the writer deleted, long enough to recognize when pasted back. */
  const deleted: string[] = []
  let calls = 0
  let keystrokes = false
  /** The latest hash of each machine's chain. */
  const tips = new Set<string>()
  let offset = 0

  // First the log as written: check the chain, and sort each line into the sitting it belongs to. A synced file's
  // recording keeps each sitting whole, so a line belongs to the header before it.
  const streams: Event[][] = []
  const push = (e: Event) => {
    if (!streams.length) {
      sittings.push({ t: e.t, format: 1 })
      streams.push([])
    }
    const list = streams[streams.length - 1]!
    const prev = list[list.length - 1]
    // A sitting's events keep their order even where the times written disagree.
    list.push(prev && prev.t > e.t ? { ...e, t: prev.t } : e)
  }
  const lines = raw.split('\n')
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!
    const start = offset
    offset += line.length + 1
    if (!line.trim()) continue
    let obj: Record<string, unknown>
    try {
      obj = JSON.parse(line) as Record<string, unknown>
    } catch {
      bad.push(n + 1)
      continue
    }
    // The export's last line, the session as it stood, is outside the chain.
    if (obj.type === 'session') continue

    if (typeof obj.h === 'string') {
      const { h, ...rest } = obj
      const body = JSON.stringify(rest)
      // Each machine keeps its own chain, and a synced file's recording joins them sitting by sitting, so a line follows
      // the end of any chain so far; a header may also begin a new machine's chain, or carry on from an unchained start.
      const from = [...tips]
      if (obj.type === 'header') from.push('')
      if (!tips.size && chain.unchained) from.push(await chainStart(raw.slice(0, start)))
      let prev: string | undefined
      for (const f of from) if ((await linkHash(f, body)) === h) prev = f
      if (chain.broken === null && prev !== undefined) {
        tips.delete(prev)
        tips.add(h as string)
        chain.linked++
        chain.head = h as string
      } else chain.broken ??= n + 1
    } else {
      if (tips.size) chain.broken ??= n + 1
      else chain.unchained++
    }

    const t = typeof obj.at === 'string' ? Date.parse(obj.at) : 0
    const at = { t, n: n + 1 }
    switch (obj.type) {
      case 'header':
        sittings.push({ t, format: Number(obj.format) || 1, ...(typeof obj.app === 'string' ? { app: obj.app } : {}) })
        streams.push([])
        break
      case 'draft':
        push({
          ...at,
          kind: 'draft',
          draft: Number(obj.draft) || 1,
          ...(typeof obj.text === 'string' ? { text: obj.text } : {}),
          ...(obj.splice && typeof obj.splice === 'object' ? { splice: obj.splice as { from: number; to: number; insert: string } } : {}),
        })
        break
      case 'edits': {
        keystrokes = true
        const base = Number(obj.t) || t
        for (const [dt, event, changes] of (obj.k as EditEntry[]) ?? []) push({ t: base + dt, n: n + 1, kind: 'edit', event, changes })
        break
      }
      case 'copy':
        if (typeof obj.text === 'string') push({ ...at, kind: 'copy', from: obj.from as CopySource, text: obj.text })
        break
      case 'call': {
        calls++
        const text = stringsOf(obj.response).map(loose).filter(Boolean).join(' \u0000 ')
        if (text) push({ ...at, kind: 'call', id: String(obj.id), call: String(obj.kind), text })
        break
      }
    }
  }

  // Then the sittings play together, in time. Each keeps its own copy of the draft; text one brings in from another
  // through Stet Sync takes the marks it has there.
  const state: State = new Map()
  const checkpoints: State[] = []
  const active: (number | undefined)[] = sittings.map(() => undefined)
  /** Each copy of a draft as it was lately, newest last, so synced text can be found where it was written. */
  const history = new Map<string, { doc: Text; spans: Span[] }[]>()
  /** The copy of each draft that changed last. */
  const lastOf = new Map<number, string>()
  let lastKey: string | undefined

  const draftOf = (k: string) => Number(k.slice(k.indexOf(':') + 1))
  const take = (step: Step, n: number): boolean => {
    try {
      if (steps.length === checkpoints.length * CHECKPOINT) checkpoints.push(new Map(state))
      apply(state, step)
    } catch {
      bad.push(n)
      return false
    }
    steps.push(step)
    const k = key(step.sitting, step.draft)
    active[step.sitting] = step.draft
    lastOf.set(step.draft, k)
    lastKey = k
    const h = history.get(k) ?? []
    h.push(state.get(k)!)
    if (h.length > HISTORY) h.shift()
    history.set(k, h)
    return true
  }

  /** Another sitting's copy of the draft that reads `text`, latest first. */
  const find = (text: string, draft: number, sitting: number) => {
    for (const [k, h] of history) {
      if (draftOf(k) !== draft || k.startsWith(`${sitting}:`)) continue
      for (let i = h.length - 1; i >= 0; i--) if (h[i]!.doc.length === text.length && h[i]!.doc.toString() === text) return h[i]
    }
    return undefined
  }

  const modelMatch = (text: string): Paste['model'] => {
    const p = loose(text)
    if (!p) return undefined
    const words = p.split(' ')
    for (let i = outputs.length - 1; i >= 0; i--) {
      const o = outputs[i]!
      if (o.text.includes(p)) return { call: o.call, kind: o.kind, t: o.t, words: words.length, of: words.length }
    }
    const covered = new Set<number>()
    let hit = -1
    for (let i = 0; i + SHINGLE <= words.length; i++) {
      const at = shingles.get(words.slice(i, i + SHINGLE).join(' '))
      if (at === undefined) continue
      if (hit < 0) hit = at
      for (let j = i; j < i + SHINGLE; j++) covered.add(j)
    }
    if (hit < 0) return undefined
    const o = outputs[hit]!
    return { call: o.call, kind: o.kind, t: o.t, words: covered.size, of: words.length }
  }

  const classify = (step: number, t: number, draft: number, before: Text, text: string): number => {
    const p = loose(text)
    const copy = [...copies].reverse().find((c) => c.t <= t && loose(c.text) === p)
    const here = before.toString()
    const earlier = [...state.entries()].filter(([k]) => draftOf(k) !== draft).map(([, s]) => s.doc.toString())
    const has = (s: string) => s.includes(text) || (p.length > 0 && loose(s).includes(p))
    const within: Paste['within'] =
      copy?.from === 'draft' || has(here) ? 'draft' : copy?.from === 'earlier' || earlier.some(has) ? 'earlier' : deleted.some(has) ? 'deleted' : undefined
    const model = within ? undefined : modelMatch(text)
    pastes.push({
      step,
      t,
      draft,
      text,
      kind: within ? 'moved' : model ? 'model' : 'outside',
      ...(copy ? { copied: copy.from } : {}),
      ...(within ? { within } : {}),
      ...(model ? { model } : {}),
    })
    return pastes.length - 1
  }

  /** Plays one event of a sitting. Returns the text it waits for when it is a synced edit no other sitting has reached yet. */
  const run = (si: number, e: Event, force: boolean): string | undefined => {
    const { t, n } = e
    switch (e.kind) {
      case 'copy':
        copies.push({ t, from: e.from, text: e.text })
        return
      case 'call': {
        outputs.push({ call: e.id, kind: e.call, t, text: e.text })
        for (const part of e.text.split(' \u0000 ')) {
          const words = part.split(' ')
          for (let i = 0; i + SHINGLE <= words.length; i++) shingles.set(words.slice(i, i + SHINGLE).join(' '), outputs.length - 1)
        }
        return
      }
      case 'draft': {
        const { draft } = e
        const was = active[si]
        if (e.text !== undefined) {
          const text = e.text
          if (was === undefined) {
            // The sitting opens: on text another sitting has (the file reopened, or synced from another computer), it
            // carries that text's marks; otherwise on text no edit explains, or text there when recording began.
            const found = find(text, draft, -1)
            if (found) {
              take({ t, sitting: si, draft, event: 'open', changes: [[0, 0, text]], origin: 'unlogged', spans: found.spans }, n)
              return
            }
            const carry = lastOf.get(draft) ?? lastKey
            if (!carry) {
              take({ t, sitting: si, draft, event: 'draft', changes: [[0, 0, text]], origin: 'start' }, n)
              return
            }
            const s = splice(state.get(carry)!.doc.toString(), text)
            take({ t, sitting: si, draft, event: 'unlogged', changes: [[s.from, s.to, s.insert]], origin: 'unlogged', carry }, n)
            return
          }
          // Another draft carries on from the one on screen (a new draft, or Reset making the text Draft 1 again).
          const carry = draft !== was ? key(si, was) : undefined
          const s = splice(state.get(carry ?? key(si, draft))!.doc.toString(), text)
          if (s.from !== s.to || s.insert || carry !== undefined)
            take({ t, sitting: si, draft, event: carry !== undefined ? 'draft' : 'unlogged', changes: [[s.from, s.to, s.insert]], origin: 'unlogged', ...(carry !== undefined ? { carry } : {}) }, n)
          return
        }
        if (e.splice && (e.splice.from !== e.splice.to || e.splice.insert)) {
          if (!state.has(key(si, draft))) bad.push(n)
          else take({ t, sitting: si, draft, event: 'unlogged', changes: [[e.splice.from, e.splice.to, e.splice.insert]], origin: 'unlogged' }, n)
        }
        return
      }
      case 'edit': {
        const draft = active[si]
        const cur = draft === undefined ? undefined : state.get(key(si, draft))
        if (draft === undefined || !cur) {
          bad.push(n)
          return
        }
        const { event, changes } = e
        if (event === 'sync') {
          if (changes.some(([from, to]) => from > to || to > cur.doc.length)) {
            bad.push(n)
            return
          }
          const text = applyChanges(cur.doc.toString(), changes)
          const found = find(text, draft, si)
          if (found) take({ t, sitting: si, draft, event, changes, origin: 'unlogged', spans: found.spans }, n)
          else if (force) take({ t, sitting: si, draft, event, changes, origin: 'unlogged' }, n)
          else return text
          return
        }
        const kind = originOf(event)
        const inserted = changes.map((c) => c[2]).join('')
        const paste = kind === 'paste' && inserted ? classify(steps.length, t, draft, cur.doc, inserted) : undefined
        for (const [from, to] of changes) if (to - from >= 2 && to <= cur.doc.length) deleted.push(cur.doc.sliceString(from, to))
        const origin: Origin = kind === 'paste' ? (paste === undefined ? 'typed' : pastes[paste]!.kind) : kind
        if (!take({ t, sitting: si, draft, event, changes, origin, ...(paste !== undefined ? { paste } : {}) }, n) && paste !== undefined) pastes.pop()
        return
      }
    }
  }

  const pos = streams.map(() => 0)
  const next = (s: number) => streams[s]![pos[s]!]
  /** Sittings held at a synced edit, and the text it brings. */
  const waiting = new Map<number, string>()
  for (;;) {
    let pick = -1
    for (let s = 0; s < streams.length; s++) if (next(s) && !waiting.has(s) && (pick < 0 || next(s)!.t < next(pick)!.t)) pick = s
    // A wait runs out once the others have gone well past it, or have nothing left.
    let late = -1
    for (const s of waiting.keys()) if ((pick < 0 || next(pick)!.t > next(s)!.t + SKEW_MS) && (late < 0 || next(s)!.t < next(late)!.t)) late = s
    if (late >= 0) {
      waiting.delete(late)
      run(late, next(late)!, true)
      pos[late]!++
      continue
    }
    if (pick < 0) break
    const before = steps.length
    const wait = run(pick, next(pick)!, false)
    if (wait !== undefined) {
      waiting.set(pick, wait)
      continue
    }
    pos[pick]!++
    if (waiting.size && steps.length > before) {
      const now = state.get(key(pick, active[pick]!))!.doc
      for (const [s, text] of waiting) if (now.length === text.length && now.toString() === text) waiting.delete(s)
    }
  }

  const frame = (i: number): Frame | null => {
    if (i < 0 || !steps.length) return null
    i = Math.min(i, steps.length - 1)
    const c = Math.floor(i / CHECKPOINT)
    const s: State = new Map(checkpoints[c]!)
    let at = 0
    for (let j = c * CHECKPOINT; j <= i; j++) at = apply(s, steps[j]!)
    const step = steps[i]!
    const d = s.get(key(step.sitting, step.draft))!
    return { sitting: step.sitting, draft: step.draft, doc: d.doc, spans: d.spans, t: step.t, at }
  }

  chain.heads = chain.broken === null ? [...tips] : []
  const last = steps[steps.length - 1]
  const end = last && state.get(key(last.sitting, last.draft))
  return {
    steps,
    pastes,
    copies: copies.length,
    calls,
    keystrokes,
    sittings,
    chain,
    bad,
    final: last && end ? { sitting: last.sitting, draft: last.draft, doc: end.doc, spans: end.spans, t: last.t, at: 0 } : null,
    frame,
  }
}

/** Characters of each origin in a frame's draft. */
export function totals(spans: Span[]): Partial<Record<Origin, number>> {
  const out: Partial<Record<Origin, number>> = {}
  for (const s of spans) out[s.o] = (out[s.o] ?? 0) + s.n
  return out
}
