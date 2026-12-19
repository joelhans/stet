/**
 * The session recording: for a file the writer
 * turned it on for, every model call with its exact request and raw output,
 * the draft as each call read it, and what the writer and Stet did, in
 * order, one JSON object per line under `recordings/` in the app's data
 * folder. File ▸ Export Session… copies it out with the session as it stands
 * on the last line. Nothing leaves the computer.
 */
import type { CallRecorder, RecordedCall } from '@stet/ai'
import { platform, type FileSystem } from '../platform/index.js'

/** Bump when a line changes shape, so a replay script can tell. */
export const RECORDING_FORMAT = 1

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

/** Replays draft lines in order; the inverse of what the recorder writes. A replay script does the same. */
export function applyDraftLine(prev: string, line: { text?: string; splice?: { from: number; to: number; insert: string } }): string {
  if (line.text !== undefined) return line.text
  const s = line.splice!
  return prev.slice(0, s.from) + s.insert + prev.slice(s.to)
}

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
  writer(action: string, details?: Record<string, unknown>): void
  stet(action: string, details?: Record<string, unknown>): void
  /** For `recordingClient` and `recordingRunner`. */
  begin: CallRecorder
  /** Finish pending writes before moving a recording to a new path. */
  flush(): Promise<void>
  /** The recording so far, or null when there is none. */
  read(): Promise<string | null>
}

export function createRecorder(files: FileSystem | null, ctx: RecorderContext): Recorder {
  let path: Promise<string> | null = null
  let last: { text: string; draft: number; id: string } | null = null
  let calls = 0
  let snaps = 0
  // Lines go out in the order they happened, one write at a time.
  let queue: Promise<void> = Promise.resolve()

  // Ids are unique across sittings: each open of the file starts a new run.
  let run = ''

  const write = (line: Record<string, unknown>, to = path) => {
    if (!to) return
    const at = new Date().toISOString()
    const p = to
    const text = JSON.stringify({ ...line, at }) + '\n'
    if (to === path) ctx.mirror?.(text)
    queue = queue.then(async () => files!.append(await p, text)).catch((e) => console.error('recording', e))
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
      path = file && on && files ? locate(file) : null
      last = null
      run = Date.now().toString(36)
      if (path) write({ type: 'header', format: RECORDING_FORMAT, run, file, ...ctx.header() })
    },
    draft(text) {
      if (!path) return undefined
      const now = text === undefined ? ctx.doc() : { text, draft: ctx.doc().draft }
      if (last && last.text === now.text && last.draft === now.draft) return last.id
      const id = `${run}.d${++snaps}`
      const first = !last || last.draft !== now.draft
      write({ type: 'draft', id, draft: now.draft, ...(first ? { text: now.text } : { splice: splice(last!.text, now.text) }) })
      last = { ...now, id }
      return id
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
    flush: () => queue,
    async read() {
      if (!path) return null
      await queue
      const p = await path
      return (await files!.exists(p)) ? files!.read(p) : null
    },
  }
  return rec
}
