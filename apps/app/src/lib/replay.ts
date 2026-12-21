/**
 * Plays a session recording back: rebuilds each draft edit by edit, keeps
 * where every character came from, and checks each paste against what the
 * session holds. Pure; the viewer is `ReplayPage.tsx`.
 *
 * What it shows is evidence of a process, never proof: the writer's computer
 * wrote the log, and it covers only what happened in Stet.
 */
import { Text } from '@codemirror/state'
import { chainStart, linkHash, splice, type Change, type CopySource, type EditEntry } from './recorder.js'

/**
 * Where a stretch of the draft came from. `start`: there when recording
 * began. `typed`: typed (or deleted around) in Stet. `moved`, `model`,
 * `outside`: pasted or dropped, and found in the writer's own text, in a
 * model's output, or in neither. `restored`: brought back by undo or redo.
 * `disk`: the file changed outside Stet, or a branch was merged in.
 * `unlogged`: the draft changed with no edit in the log (an older
 * recording, or changes made while Stet was not recording). `other`: an edit
 * with no kind.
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
  draft: number
  /** The edit's kind (`input.type`, `input.paste`, `undo`…), `draft` for a draft's text taken whole, `unlogged` for a change no edit explains. */
  event: string
  changes: Change[]
  origin: Origin
  paste?: number
  /** A new draft starts from this one's text. */
  carry?: number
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

type State = Map<number, { doc: Text; spans: Span[] }>

function apply(state: State, step: Step): number {
  let cur = (step.carry !== undefined ? state.get(step.carry) : state.get(step.draft)) ?? { doc: Text.empty, spans: [] }
  let { doc, spans } = cur
  let at = 0
  for (let i = step.changes.length - 1; i >= 0; i--) {
    const [from, to, insert] = step.changes[i]!
    if (to > doc.length || from > to) throw new Error('edit does not fit the draft')
    doc = doc.replace(from, to, Text.of(insert.split(/\r\n?|\n/)))
    spans = replaceSpans(spans, from, to, insert.length, step.origin, step.paste)
    at = from + insert.length
  }
  cur = { doc, spans }
  state.set(step.draft, cur)
  return at
}

/** Every string a model call returned, for matching pastes against. */
function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const v of value) stringsOf(v, out)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) stringsOf(v, out)
  return out
}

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
  let state: State = new Map()
  const checkpoints: { state: State; active: number }[] = []
  let active = 0
  /** The latest hash of each machine's chain. */
  const tips = new Set<string>()
  let offset = 0

  const take = (step: Step): boolean => {
    try {
      if (steps.length === checkpoints.length * CHECKPOINT) checkpoints.push({ state: new Map(state), active })
      apply(state, step)
      steps.push(step)
      active = step.draft
      return true
    } catch {
      return false
    }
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
    const earlier = [...state.entries()].filter(([n]) => n !== draft).map(([, s]) => s.doc.toString())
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
    switch (obj.type) {
      case 'header':
        sittings.push({ t, format: Number(obj.format) || 1, ...(typeof obj.app === 'string' ? { app: obj.app } : {}) })
        break
      case 'draft': {
        const draft = Number(obj.draft) || 1
        const mine = state.get(draft)
        let ok = true
        if (typeof obj.text === 'string') {
          // A draft's text whole: where recording began, the file reopened, or another draft that carries on from the one
          // on screen (a new draft, or Reset making the text Draft 1 again).
          const carry = draft !== active && state.has(active) ? active : undefined
          const from = carry !== undefined ? state.get(carry) : mine
          if (!from) ok = take({ t, draft, event: 'draft', changes: [[0, 0, obj.text]], origin: 'start' })
          else {
            const s = splice(from.doc.toString(), obj.text)
            if (s.from !== s.to || s.insert || carry !== undefined)
              ok = take({ t, draft, event: carry !== undefined ? 'draft' : 'unlogged', changes: [[s.from, s.to, s.insert]], origin: 'unlogged', ...(carry !== undefined ? { carry } : {}) })
          }
        } else if (obj.splice && typeof obj.splice === 'object') {
          const s = obj.splice as { from: number; to: number; insert: string }
          if (s.from !== s.to || s.insert) ok = take({ t, draft, event: 'unlogged', changes: [[s.from, s.to, s.insert]], origin: 'unlogged' })
        }
        if (!ok) bad.push(n + 1)
        break
      }
      case 'edits': {
        keystrokes = true
        const base = Number(obj.t) || t
        for (const [dt, event, changes] of (obj.k as EditEntry[]) ?? []) {
          const at = base + dt
          const draft = active
          const cur = state.get(draft)
          if (!cur) {
            bad.push(n + 1)
            break
          }
          const kind = originOf(event)
          const inserted = changes.map((c) => c[2]).join('')
          const paste = kind === 'paste' && inserted ? classify(steps.length, at, draft, cur.doc, inserted) : undefined
          for (const [from, to] of changes) if (to - from >= 2 && to <= cur.doc.length) deleted.push(cur.doc.sliceString(from, to))
          const origin: Origin = kind === 'paste' ? (paste === undefined ? 'typed' : pastes[paste]!.kind) : kind
          if (!take({ t: at, draft, event, changes, origin, ...(paste !== undefined ? { paste } : {}) })) {
            if (paste !== undefined) pastes.pop()
            bad.push(n + 1)
            break
          }
        }
        break
      }
      case 'copy':
        if (typeof obj.text === 'string') copies.push({ t, from: obj.from as CopySource, text: obj.text })
        break
      case 'call': {
        calls++
        const text = stringsOf(obj.response).map(loose).filter(Boolean).join(' \u0000 ')
        if (!text) break
        outputs.push({ call: String(obj.id), kind: String(obj.kind), t, text })
        for (const part of text.split(' \u0000 ')) {
          const words = part.split(' ')
          for (let i = 0; i + SHINGLE <= words.length; i++) shingles.set(words.slice(i, i + SHINGLE).join(' '), outputs.length - 1)
        }
        break
      }
    }
  }

  const frame = (i: number): Frame | null => {
    if (i < 0 || !steps.length) return null
    i = Math.min(i, steps.length - 1)
    const c = checkpoints[Math.floor(i / CHECKPOINT)]!
    const s: State = new Map(c.state)
    let at = 0
    for (let j = Math.floor(i / CHECKPOINT) * CHECKPOINT; j <= i; j++) at = apply(s, steps[j]!)
    const step = steps[i]!
    const d = s.get(step.draft)!
    return { draft: step.draft, doc: d.doc, spans: d.spans, t: step.t, at }
  }

  chain.heads = chain.broken === null ? [...tips] : []
  const last = steps[steps.length - 1]
  const end = last && state.get(active)
  return {
    steps,
    pastes,
    copies: copies.length,
    calls,
    keystrokes,
    sittings,
    chain,
    bad,
    final: last && end ? { draft: active, doc: end.doc, spans: end.spans, t: last.t, at: 0 } : null,
    frame,
  }
}

/** Characters of each origin in a frame's draft. */
export function totals(spans: Span[]): Partial<Record<Origin, number>> {
  const out: Partial<Record<Origin, number>> = {}
  for (const s of spans) out[s.o] = (out[s.o] ?? 0) + s.n
  return out
}
