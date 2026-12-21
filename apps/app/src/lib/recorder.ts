/**
 * The session recording: for a file the writer
 * turned it on for, every model call with its exact request and raw output,
 * the draft as each call read it, every edit to the draft with its time and
 * kind (typing, paste, undo…), what the writer copied, and what the writer
 * and Stet did, in order, one JSON object per line under `recordings/` in
 * the app's data folder. File ▸ Export Session… copies it out with the
 * session as it stands on the last line. Nothing leaves the computer.
 *
 * Each line carries `h`, a SHA-256 over the line and the `h` before it, so a
 * line changed or dropped later breaks the chain from there on. The writer's
 * own computer writes the chain, so it only shows the log is unchanged since
 * a hash was published somewhere the writer does not control.
 */
import { Transaction, type EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { CallRecorder, RecordedCall } from '@stet/ai'
import { platform, type FileSystem } from '../platform/index.js'

/**
 * Bump when a line changes shape, so a replay script can tell.
 * 1: header, draft, call, writer and stet lines.
 * 2: adds `edits` (every change to the draft) and `copy` lines, a `draft` line
 *    with neither text nor splice (the edits already brought the draft there),
 *    and the hash chain (`h`).
 * 3: an edit may be `sync`: Stet Sync bringing in what another computer did.
 */
export const RECORDING_FORMAT = 3

/** One replacement in a transaction, in the document's coordinates before it: `[from, to, insert]`. */
export type Change = [number, number, string]

/** An edit as it lands in an `edits` line: ms after the line's `t`, the transaction's `userEvent` (`disk` for a reload from disk, `other` for none), and its changes. */
export type EditEntry = [number, string, Change[]]

/** Where the writer copied from: the working draft, an earlier draft beside it, or anything else in Stet (a note, a reply, a box). */
export type CopySource = 'draft' | 'earlier' | 'stet'

/** Typing comes in bursts; one `edits` line holds a burst of up to this long, or this many edits, so a long essay stays a few megabytes. */
const BATCH_MS = 2000
const BATCH_MAX = 200

const settingKey = (file: string) => `record:${file}`

export async function isRecording(file: string): Promise<boolean> {
  return (await platform.store.get(settingKey(file))) === 'on'
}

export async function setRecording(file: string, on: boolean): Promise<void> {
  if (on) await platform.store.set(settingKey(file), 'on')
  else await platform.store.delete(settingKey(file))
}

/** The file moved: its recording setting goes with it, and what was recorded carries on under the new name. */
export async function moveRecording(files: FileSystem, from: string, to: string): Promise<void> {
  if (!(await isRecording(from))) return
  const dir = `${(await files.dataDir()).replace(/[\\/]$/, '')}/recordings`
  const old = `${dir}/${recordingName(from)}`
  if (await files.exists(old)) await files.write(`${dir}/${recordingName(to)}`, await files.read(old))
  await setRecording(to, true)
  await setRecording(from, false)
}

/** A short stable name for a file's recording: its name and a hash of its path, so two `index.md`s never share one. */
export function recordingName(file: string): string {
  let h = 5381
  for (let i = 0; i < file.length; i++) h = ((h * 33) ^ file.charCodeAt(i)) >>> 0
  const base = (file.split(/[\\/]/).pop() ?? file).replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '-')
  return `${base}-${h.toString(36)}.jsonl`
}

/** The smallest single edit that turns `before` into `after`: what a draft line holds after the first. */
export function splice(before: string, after: string): { from: number; to: number; insert: string } {
  let start = 0
  const max = Math.min(before.length, after.length)
  while (start < max && before[start] === after[start]) start++
  let end = 0
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) }
}

/** Replays draft lines in order; the inverse of what the recorder writes. A replay script does the same, applying `edits` lines between them (`applyChanges`). */
export function applyDraftLine(prev: string, line: { text?: string; splice?: { from: number; to: number; insert: string } }): string {
  if (line.text !== undefined) return line.text
  const s = line.splice
  if (!s) return prev
  return prev.slice(0, s.from) + s.insert + prev.slice(s.to)
}

/** Applies one edit's changes, given in the coordinates before it, to a string. */
export function applyChanges(text: string, changes: Change[]): string {
  for (let i = changes.length - 1; i >= 0; i--) {
    const [from, to, insert] = changes[i]!
    text = text.slice(0, from) + insert + text.slice(to)
  }
  return text
}

/** What a transaction writes into the log: its kind and its changes. */
export function editOf(tr: Transaction, from?: 'disk' | 'sync'): { event: string; changes: Change[] } {
  const changes: Change[] = []
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => changes.push([from, to, inserted.toString()]))
  return { event: from ?? tr.annotation(Transaction.userEvent) ?? 'other', changes }
}

/**
 * What a copy or cut in the window takes, and from where. In a draft it is
 * the editor's selection, or the whole line when nothing is selected, as
 * CodeMirror copies it; elsewhere the page's selection or the box's.
 */
export function copied(target: EventTarget | null, working: EditorView | null): { from: CopySource; text: string } {
  const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null
  const editor = el?.closest('.cm-content')?.closest<HTMLElement>('.cm-editor')
  const view = editor ? EditorView.findFromDOM(editor) : null
  if (view) return { from: view === working ? 'draft' : 'earlier', text: selectedText(view.state) }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return { from: 'stet', text: el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0) }
  return { from: 'stet', text: window.getSelection()?.toString() ?? '' }
}

function selectedText(state: EditorState): string {
  const ranges = state.selection.ranges.filter((r) => !r.empty)
  if (ranges.length) return ranges.map((r) => state.sliceDoc(r.from, r.to)).join(state.lineBreak)
  const lines = [...new Set(state.selection.ranges.map((r) => state.doc.lineAt(r.head).number))]
  return lines.map((n) => state.doc.line(n).text + state.lineBreak).join('')
}

/** The chain's link before the line written after `existing`: its last line's `h`, or a hash of all of it when it has none (a format 1 recording), or '' for nothing. */
export async function chainStart(existing: string): Promise<string> {
  const body = existing.trimEnd()
  if (!body) return ''
  const last = body.slice(body.lastIndexOf('\n') + 1)
  try {
    const h = (JSON.parse(last) as { h?: unknown }).h
    if (typeof h === 'string') return h
  } catch {
    // A line cut short (the app stopped mid-write): the hash of what is there carries on from it.
  }
  return sha256(existing)
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** A line's `h`: over the `h` before it and the line as written without its `h`. */
export const linkHash = (prev: string, body: string) => sha256(`${prev}\n${body}`)

export interface RecorderContext {
  /** The draft as it is now, and which draft it is. */
  doc(): { text: string; draft: number }
  /** What a call belongs to: the step, and the Shape pass on screen. */
  where(): { depth: string; pass: string }
  header(): Record<string, unknown>
  /** Each line as it is written to the open file's recording: a synced file sends it to its other machines. */
  mirror?(line: string): void
}

export interface Recorder {
  /** Points the recorder at a file, or stops it (`file` null, or recording off). */
  open(file: string | null, on: boolean): void
  readonly on: boolean
  /** Notes the draft as it is now, or as `text` when the editor does not hold it yet (on open, on save, before a call); returns the snapshot's id. */
  draft(text?: string): string | undefined
  /** Every change to the working draft, keystroke by keystroke; `from` for one that brings in the file as it is on disk (`disk`) or as another computer left it (`sync`). */
  edit(tr: Transaction, from?: 'disk' | 'sync'): void
  /** The writer copied (or cut) `text` in Stet, from `from`. */
  copy(from: CopySource, text: string): void
  writer(action: string, details?: Record<string, unknown>): void
  stet(action: string, details?: Record<string, unknown>): void
  /** For `recordingClient` and `recordingRunner`. */
  begin: CallRecorder
  /** Finish pending writes before moving a recording to a new path. */
  flush(): Promise<void>
  /** The recording so far, or null when there is none. */
  read(): Promise<string | null>
}

export function createRecorder(files: FileSystem | null, ctx: RecorderContext, clock: () => number = Date.now): Recorder {
  let path: Promise<string> | null = null
  /** The draft as the log rebuilds it so far; `id` names its snapshot until an edit moves it on. */
  let last: { text: () => string; length: number; draft: number; id?: string } | null = null
  let calls = 0
  let snaps = 0
  // Lines go out in the order they happened, one write at a time.
  let queue: Promise<void> = Promise.resolve()
  /** Each recording's last `h`, once read or written this sitting. */
  const links = new Map<string, string>()
  /** Edits not written yet: one `edits` line per burst of typing. */
  let batch: { t: number; k: EditEntry[]; to: Promise<string>; timer: ReturnType<typeof setTimeout> } | null = null

  // Ids are unique across sittings: each open of the file starts a new run.
  let run = ''

  const append = (line: Record<string, unknown>, to: Promise<string>) => {
    const at = new Date(clock()).toISOString()
    // A synced file sends the line on as written, hash and all, so each machine's chain still checks in the merged recording.
    const mirror = to === path ? ctx.mirror : undefined
    queue = queue
      .then(async () => {
        const p = await to
        const prev = links.get(p) ?? (await chainStart((await files!.exists(p)) ? await files!.read(p) : ''))
        const body = JSON.stringify({ ...line, at })
        const h = await linkHash(prev, body)
        const text = `${body.slice(0, -1)},"h":"${h}"}\n`
        await files!.append(p, text)
        links.set(p, h)
        mirror?.(text)
      })
      .catch((e) => console.error('recording', e))
  }

  const flushEdits = () => {
    if (!batch) return
    const b = batch
    batch = null
    clearTimeout(b.timer)
    append({ type: 'edits', t: b.t, k: b.k }, b.to)
  }

  const write = (line: Record<string, unknown>, to = path) => {
    if (!to) return
    flushEdits()
    append(line, to)
  }

  async function locate(file: string): Promise<string> {
    const dir = `${(await files!.dataDir()).replace(/[\\/]$/, '')}/recordings`
    await files!.mkdir(dir)
    // Each time the file is opened the recording carries on, under a new header.
    return `${dir}/${recordingName(file)}`
  }

  const rec: Recorder = {
    get on() {
      return path !== null
    },
    open(file, on) {
      flushEdits()
      // Read each chain's end again: a recording may have been moved onto this path since.
      links.clear()
      path = file && on && files ? locate(file) : null
      last = null
      run = clock().toString(36)
      if (path) write({ type: 'header', format: RECORDING_FORMAT, run, file, ...ctx.header() })
    },
    draft(text) {
      if (!path) return undefined
      const now = text === undefined ? ctx.doc() : { text, draft: ctx.doc().draft }
      const id = () => `${run}.d${++snaps}`
      if (last && last.draft === now.draft && last.length === now.text.length && last.text() === now.text) {
        // The edits brought the draft here; the line only names it, for the calls that read it.
        if (!last.id) write({ type: 'draft', id: (last.id = id()), draft: now.draft })
        return last.id
      }
      const first = !last || last.draft !== now.draft
      const named = id()
      write({ type: 'draft', id: named, draft: now.draft, ...(first ? { text: now.text } : { splice: splice(last!.text(), now.text) }) })
      last = { text: () => now.text, length: now.text.length, draft: now.draft, id: named }
      return named
    },
    edit(tr, from) {
      if (!path || !tr.docChanged) return
      const draft = ctx.doc().draft
      // The log catches up first when it does not hold the text this edit starts from (a new draft, a remounted editor).
      if (!last || last.draft !== draft || last.length !== tr.startState.doc.length) rec.draft(tr.startState.doc.toString())
      const { event, changes } = editOf(tr, from)
      const t = clock()
      batch ??= { t, k: [], to: path, timer: setTimeout(flushEdits, BATCH_MS) }
      batch.k.push([t - batch.t, event, changes])
      if (batch.k.length >= BATCH_MAX) flushEdits()
      let text: string | undefined
      const doc = tr.state.doc
      last = { text: () => (text ??= doc.toString()), length: doc.length, draft }
    },
    copy(from, text) {
      if (text) write({ type: 'copy', from, text })
    },
    writer(action, details) {
      write({ type: 'writer', action, ...details })
    },
    stet(action, details) {
      write({ type: 'stet', action, ...details })
    },
    begin() {
      if (!path) return undefined
      const id = `${run}.c${++calls}`
      const draftAt = rec.draft()
      const where = ctx.where()
      // A call still at the model when another file opens lands in the recording it started in.
      const to = path
      return (call: RecordedCall) => write({ type: 'call', id, draftAt, ...where, ...call }, to)
    },
    flush() {
      flushEdits()
      return queue
    },
    async read() {
      if (!path) return null
      await rec.flush()
      const p = await path
      return (await files!.exists(p)) ? files!.read(p) : null
    },
  }
  return rec
}
