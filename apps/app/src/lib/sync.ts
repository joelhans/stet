/**
 * Stet Sync for PR files: everything Stet keeps for one (session, brief, the
 * PR record, whether it is recorded) and the working copy's text, uncommitted
 * edits included, follow the writer to every machine through their own Stet
 * Sync server (`apps/sync`). The session is flattened into entities (one per
 * note, pass, point, message, draft set aside…) so that what two machines do
 * merges instead of one overwriting the other. Files outside a PR do not sync.
 */
import { hashId, type Brief } from '@stet/core'
import type { DiscussionMessage } from '@stet/ai'
import { deriveKeys, docId, fromBase64Url, initSync, RemovedFromSync, SyncedFile, SyncedLog, SyncServer, type Entities, type SyncKeys, type SyncSetup, type SyncStatus, type SyncStore } from '@stet/sync'
import { platform } from '../platform/index.js'
import type { PrFile } from './github.js'
import type { Session, ShapePass } from './sessionStore.js'
import type { Draft } from './drafts.js'
import type { Point } from '@stet/core'
import { merge3 } from './merge.js'

/** What a file is on every machine: the PR and the file's path in it, never a path on this computer. */
export const identityOf = (pr: Pick<PrFile, 'owner' | 'repo' | 'number' | 'path'>): string => `github.com/${pr.owner}/${pr.repo}#${pr.number}:${pr.path}`

/** What syncs besides the text. A part this machine has nothing for is null. */
export interface SyncedState {
  session: Session | null
  brief: Brief | null
  pr: PrFile | null
  record: boolean
}

/**
 * Gives every message an id and a time, so two machines' replies in one
 * thread both survive and fall in order. The id comes from the message's
 * place and words, so the same message is the same id everywhere; older
 * messages without a time get ones that keep their order. Returns `d`
 * itself when nothing needed stamping.
 */
export function stampMessages(d: Record<string, DiscussionMessage[]>, now = Date.now()): Record<string, DiscussionMessage[]> {
  let out: Record<string, DiscussionMessage[]> | null = null
  for (const [key, thread] of Object.entries(d)) {
    if (thread.every((m) => m.id && m.at)) continue
    let last = 0
    const stamped = thread.map((m, i) => {
      const at = m.at ?? new Date(Math.max(now, last + 1)).toISOString()
      last = Date.parse(at)
      return m.id && m.at ? m : { ...m, id: m.id ?? hashId(`${key}\u0000${i}\u0000${m.role}\u0000${m.text}`), at }
    })
    out ??= { ...d }
    out[key] = stamped
  }
  return out ?? d
}

const json = (v: unknown) => JSON.stringify(v)

/** The state as entities: what `SyncDoc` stores, one key per thing that can change on its own. */
export function flatten(s: SyncedState): Entities {
  const e: Entities = {}
  if (s.brief) e.brief = json(s.brief)
  if (s.pr) e.pr = json(s.pr)
  if (s.record) e.record = 'on'
  const session = s.session
  if (!session) return e
  for (const n of session.notes) e[`note/${n.id}`] = json(n)
  e['order/notes'] = json(session.notes.map((n) => n.id))
  for (const { points, ...pass } of session.passes) {
    e[`pass/${pass.id}`] = json(pass)
    for (const p of points) e[`point/${pass.id}/${p.id}`] = json(p)
    e[`order/${pass.id}`] = json(points.map((p) => p.id))
  }
  for (const [key, thread] of Object.entries(stampMessages(session.discussions))) for (const m of thread) e[`msg/${key}/${m.id}`] = json(m)
  for (const d of session.drafts) e[`draft/${d.n}`] = json(d)
  e['field/depth'] = json(session.depth)
  if (session.cardOpen !== undefined) e['field/cardOpen'] = json(session.cardOpen)
  e['field/activePass'] = json(session.activePass)
  e['field/read'] = json(session.read)
  e['field/draft'] = json(session.draft)
  e['field/answers'] = json(session.answers)
  e['field/pane'] = json(session.pane)
  return e
}

/** The inverse of `flatten`, merged: lists keep the order a machine last gave them, and what another machine added joins at the end. */
export function unflatten(e: Entities): SyncedState {
  const parse = <T>(k: string): T | undefined => {
    try {
      return e[k] === undefined ? undefined : (JSON.parse(e[k]!) as T)
    } catch {
      return undefined
    }
  }
  const notes = new Map<string, Session['notes'][number]>()
  const passes: Omit<ShapePass, 'points'>[] = []
  const points = new Map<string, Map<string, Point>>()
  const threads = new Map<string, DiscussionMessage[]>()
  const drafts: Draft[] = []
  for (const k of Object.keys(e)) {
    const [kind] = k.split('/', 1)
    const rest = k.slice(kind!.length + 1)
    if (kind === 'note') notes.set(rest, parse(k)!)
    else if (kind === 'pass') passes.push(parse(k)!)
    else if (kind === 'point') {
      const [pass, id] = [rest.slice(0, rest.indexOf('/')), rest.slice(rest.indexOf('/') + 1)]
      if (!points.has(pass)) points.set(pass, new Map())
      points.get(pass)!.set(id, parse(k)!)
    } else if (kind === 'msg') {
      const thread = rest.slice(0, rest.lastIndexOf('/'))
      if (!threads.has(thread)) threads.set(thread, [])
      threads.get(thread)!.push(parse(k)!)
    } else if (kind === 'draft') drafts.push(parse(k)!)
  }
  const ordered = <T>(found: Map<string, T>, order: string[] | undefined): T[] => {
    const seen = (order ?? []).filter((id) => found.has(id))
    const rest = [...found.keys()].filter((id) => !seen.includes(id)).sort()
    return [...seen, ...rest].map((id) => found.get(id)!)
  }
  const fields = e['field/depth'] !== undefined
  const session: Session | null =
    fields || passes.length
      ? {
          notes: ordered(notes, parse('order/notes')),
          discussions: Object.fromEntries(
            [...threads].map(([k, msgs]) => [k, msgs.filter(Boolean).sort((a, b) => (a.at ?? '').localeCompare(b.at ?? '') || (a.id ?? '').localeCompare(b.id ?? ''))]),
          ),
          passes: passes
            .filter(Boolean)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
            .map((p) => ({ ...p, points: ordered(points.get(p.id) ?? new Map(), parse(`order/${p.id}`)) })),
          drafts: drafts.filter(Boolean).sort((a, b) => a.n - b.n),
          depth: parse('field/depth') ?? 'shape',
          ...(e['field/cardOpen'] !== undefined ? { cardOpen: parse<boolean>('field/cardOpen') } : {}),
          activePass: parse('field/activePass') ?? '',
          read: parse('field/read') ?? {},
          draft: parse('field/draft') ?? 1,
          answers: parse('field/answers') ?? [],
          pane: parse('field/pane') ?? { open: true },
        }
      : null
  return { session, brief: parse('brief') ?? null, pr: parse('pr') ?? null, record: e.record === 'on' }
}

/** Where a machine keeps its copies of synced files: `sync/` in the app's data folder. */
const store: SyncStore = {
  async read(name) {
    const files = platform.files!
    const path = `${await syncDir()}/${name}`
    return (await files.exists(path)) ? files.read(path) : null
  },
  async write(name, data) {
    await platform.files!.write(`${await syncDir()}/${name}`, data)
  },
}

async function syncDir(): Promise<string> {
  const dir = `${(await platform.files!.dataDir()).replace(/[\\/]$/, '')}/sync`
  await platform.files!.mkdir(dir)
  return dir
}

let connection: { key: string; keys: Promise<SyncKeys>; server: SyncServer } | null = null

/** The machine's sync settings, or null to stop syncing. Desktop only: the browser build has no data folder. */
function connect(setup: SyncSetup | null | undefined) {
  if (!setup || !platform.files) return (connection = null)
  const key = `${setup.url}\u0000${setup.token}\u0000${setup.secret}`
  if (connection?.key !== key) connection = { key, keys: initSync().then(() => deriveKeys(fromBase64Url(setup.secret))), server: new SyncServer(setup.url, setup.token) }
  return connection
}

/** A random name for this install, so a recording can tell its machines apart. */
async function machineId(): Promise<string> {
  const saved = await platform.store.get('syncMachine')
  if (saved) return saved
  const id = crypto.randomUUID()
  await platform.store.set('syncMachine', id)
  return id
}

/** A synced PR file as the index lists it: enough to find and name it, never its text. */
export interface SyncedEntry {
  identity: string
  pr: Omit<PrFile, 'sha' | 'base'>
  /** When a machine last opened it. */
  at: string
}

/**
 * The writer's own list of synced files: one more sealed document, under a
 * name only their machines can compute, so a new machine can offer the files
 * the others sync. The server cannot list them itself; it sees only ids.
 */
const INDEX = 'stet:files'
let indexQueue: Promise<unknown> = Promise.resolve()

/** Runs `fn` on the index, one at a time, and sends what it wrote. Throws when the server cannot be reached; a write made then waits on this machine for the next time. */
function withIndex<T>(setup: SyncSetup, fn: (file: SyncedFile) => T): Promise<T | null> {
  const run = indexQueue.then(async () => {
    const c = connect(setup)
    if (!c) return null
    const file = await SyncedFile.open({ server: c.server, keys: await c.keys, identity: INDEX, store })
    const value = fn(file)
    const offline = file.state.state === 'offline' ? file.state.error : null
    await file.close()
    if (offline !== null) throw new Error(offline)
    return value
  })
  indexQueue = run.catch(() => {})
  return run
}

/** Adds a file to the index, or updates its title and branch; `drop` is a file that moved away and leaves it. */
export async function indexFile(setup: SyncSetup | null | undefined, pr: PrFile, drop?: PrFile): Promise<void> {
  if (!setup) return
  const { sha: _sha, base: _base, ...named } = pr
  const entry: SyncedEntry = { identity: identityOf(pr), pr: named, at: new Date().toISOString() }
  const gone = drop ? { [`file/${identityOf(drop)}`]: '' } : {}
  await withIndex(setup, (f) => f.write(gone, { [`file/${entry.identity}`]: JSON.stringify(entry) })).catch((e) => console.error('sync index', e))
}

/** Every synced PR file, the last opened first. Throws when the server cannot be reached. */
export async function listSynced(setup: SyncSetup): Promise<SyncedEntry[]> {
  const entries = await withIndex(setup, (f) =>
    Object.entries(f.entities()).flatMap(([k, v]) => {
      if (!k.startsWith('file/')) return []
      try {
        return [JSON.parse(v) as SyncedEntry]
      } catch {
        return []
      }
    }),
  )
  return (entries ?? []).sort((a, b) => b.at.localeCompare(a.at))
}

/**
 * Removes a file from sync: deletes its document and its recording log on
 * the server, which then turns away any machine that still holds them, and
 * takes it off the list. Each machine keeps its working copy and session as
 * an ordinary PR file; a machine with it open hears and stops syncing it.
 */
export async function removeSynced(setup: SyncSetup, identity: string): Promise<void> {
  const c = connect(setup)
  if (!c) return
  const keys = await c.keys
  await c.server.remove(await docId(keys, identity))
  await c.server.remove(await docId(keys, `${identity}#recording`))
  // This machine's copy goes too, so syncing it again starts from the file as it is then.
  await store.write(`${await docId(keys, identity)}.json`, '')
  await withIndex(setup, (f) => {
    const key = `file/${identity}`
    const was = f.entities()[key]
    if (was !== undefined) f.write({ [key]: was }, {})
  })
}

/** Lets a removed file sync again; opening it then makes it the first machine's file once more. */
export async function reviveSynced(setup: SyncSetup, identity: string): Promise<void> {
  const c = connect(setup)
  if (!c) return
  const keys = await c.keys
  await c.server.revive(await docId(keys, identity))
  await c.server.revive(await docId(keys, `${identity}#recording`))
}

/** What a synced file holds now: its text and the PR record, so a machine that never had it can make its working copy. */
export async function peekSynced(setup: SyncSetup, identity: string): Promise<{ text: string | null; pr: PrFile | null }> {
  const c = connect(setup)
  if (!c) return { text: null, pr: null }
  const file = await SyncedFile.open({ server: c.server, keys: await c.keys, identity, store })
  try {
    if (file.state.state === 'offline') throw new Error(file.state.error)
    return { text: file.text(), pr: unflatten(file.entities()).pr }
  } finally {
    await file.close()
  }
}

/** The server answers and takes the token: Settings ▸ Sync checks before keeping a setup. */
export const checkServer = (setup: SyncSetup) => new SyncServer(setup.url, setup.token).check()

export interface OpenedSync {
  /** What the file is now, after what other machines did came in. */
  state: SyncedState
  text: string
  /** Records the state and text as they are here; changes since the last write or adoption are what syncs. */
  write(state: SyncedState, text: string | null): void
  /** A line the session recording just wrote here. */
  record(line: string): void
  /** Every machine's recording of the file, in one: each sitting whole, sittings in the order they began. */
  recording(): Promise<string | null>
  status(): SyncStatus
  close(): Promise<void>
}

export interface SyncHooks {
  /** What the app holds right now, written before another machine's changes merge in; null while it has not caught up with the last ones. */
  current(): { state: SyncedState | null; text: string | null }
  /** Another machine's changes came in: here is the file as it is now. */
  remote(state: SyncedState, text: string | null): void
  onStatus(s: SyncStatus): void
}

/**
 * Opens a PR file's sync, or resolves to null when sync is off. `local` is
 * what this machine kept for it; the first time this machine syncs the file
 * it joins with what the server has (the server's wins where both have the
 * same thing; edits to the text on both sides merge), and from then on the
 * synced copy is the file's state.
 */
export function openSync(setup: SyncSetup | null | undefined, local: SyncedState & { pr: PrFile }, text: string, hooks: SyncHooks): Promise<OpenedSync | null> {
  // One live sync per file in this app: a second copy would hear the first's
  // pushes as another machine's changes and feed them back, round and round.
  // Opening the file again closes the earlier copy first, and waits for it,
  // so its last changes are kept before the new one loads.
  const identity = identityOf(local.pr)
  const before = live.get(identity)
  const opening = (before ? before.then((o) => o?.close()).catch(() => {}) : Promise.resolve()).then(() => open(setup, local, text, hooks))
  live.set(identity, opening)
  return opening
}

/** The sync open for each file (by `identityOf`), or opening. */
const live = new Map<string, Promise<OpenedSync | null>>()

async function open(setup: SyncSetup | null | undefined, local: SyncedState & { pr: PrFile }, text: string, hooks: SyncHooks): Promise<OpenedSync | null> {
  const c = connect(setup)
  if (!c) return null
  const keys = await c.keys
  const identity = identityOf(local.pr)
  let shown: Entities = {}
  let file: SyncedFile | null = null
  const file$ = SyncedFile.open({
    server: c.server,
    keys,
    identity,
    store,
    beforeRemote() {
      const now = hooks.current()
      if (!file) return
      file.write(shown, now.state ? flatten(now.state) : shown, now.text)
      if (now.state) shown = flatten(now.state)
    },
    onRemote() {
      if (!file) return
      shown = file.entities()
      hooks.remote(unflatten(shown), file.text())
    },
    onStatus: (s) => hooks.onStatus(s),
  })
  file = await file$
  // Removed from sync, here or on another machine: the file stays this machine's alone.
  if (file.state.state === 'removed') throw new RemovedFromSync()
  const remote = file.entities()
  const remoteText = file.text()
  let state: SyncedState
  let merged = text
  if (file.resumed || remoteText !== null || Object.keys(remote).length) {
    state = unflatten(remote)
    if (!file.resumed) {
      // This machine joins a file another machine has synced: what only it kept comes along.
      const mine = flatten(local)
      const joined = { ...mine, ...remote }
      file.write(remote, joined)
      state = unflatten(joined)
      const base = local.pr.base
      merged = remoteText === null || text === remoteText ? text : text === base ? remoteText : merge3(base, text, remoteText, local.pr.branch).text
      if (merged !== remoteText) file.write(joined, joined, merged)
      shown = joined
    } else {
      merged = remoteText ?? text
      shown = remote
    }
    state = { ...state, pr: state.pr ?? local.pr }
  } else {
    // The first machine to sync this file.
    state = local
    shown = flatten(local)
    file.write({}, shown, text)
  }
  file.start()
  void indexFile(setup, state.pr ?? local.pr)

  const machine = await machineId()
  const log = await SyncedLog.for(c.server, keys, identity)
  let pending = ''
  let flushing: Promise<void> = Promise.resolve()
  const flushLog = () => {
    const text = pending
    pending = ''
    flushing = flushing.then(() => log.append(text ? JSON.stringify({ m: machine, lines: text }) : '')).catch(() => {
      pending = text + pending
    })
    return flushing
  }
  const logTimer = setInterval(() => void (pending && flushLog()), 10_000)

  const self: OpenedSync = {
    state,
    text: merged,
    write(next, nextText) {
      const after = next ? flatten(next) : shown
      file!.write(shown, after, nextText)
      shown = after
    },
    record(line) {
      pending += line
    },
    async recording() {
      await flushLog()
      return mergeRecordings(await log.read())
    },
    status: () => file!.state,
    async close() {
      clearInterval(logTimer)
      await Promise.all([file!.close(), pending ? flushLog() : flushing])
      const cur = live.get(identity)
      void cur?.then((o) => {
        if (o === self && live.get(identity) === cur) live.delete(identity)
      })
    },
  }
  return self
}

/** Joins what each machine recorded: a machine's lines stay in its order and each sitting (from one header to the next) stays whole; sittings go in the order they began. */
export function mergeRecordings(chunks: string[]): string | null {
  const byMachine = new Map<string, string[]>()
  for (const c of chunks) {
    try {
      const { m, lines } = JSON.parse(c) as { m: string; lines: string }
      if (!byMachine.has(m)) byMachine.set(m, [])
      byMachine.get(m)!.push(...lines.split('\n').filter(Boolean))
    } catch {
      // A chunk from something other than this format is skipped.
    }
  }
  const sittings: { at: string; lines: string[] }[] = []
  for (const lines of byMachine.values()) {
    const mine: { at: string; lines: string[] }[] = []
    for (const line of lines) {
      let parsed: { type?: string; at?: string }
      try {
        parsed = JSON.parse(line)
      } catch {
        continue
      }
      if (parsed.type === 'header' || !mine.length) mine.push({ at: parsed.at ?? '', lines: [] })
      mine[mine.length - 1]!.lines.push(line)
    }
    sittings.push(...mine)
  }
  sittings.sort((a, b) => a.at.localeCompare(b.at))
  return sittings.length ? sittings.map((s) => s.lines.join('\n') + '\n').join('') : null
}
