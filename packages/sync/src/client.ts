/**
 * Keeps one file's document in step with the server: changes made here are
 * sealed and pushed a moment after they settle, and a long poll brings in
 * what other machines pushed. The local copy, kept through `SyncStore`, is
 * what Stet works from, so writing goes on while the server is out of reach.
 */
import { docId, seal, unseal, fromBase64, toBase64, type SyncKeys } from './crypto.js'
import { SyncDoc, type Entities } from './doc.js'

/** Where a machine keeps its copies of synced documents: small text files in the app's data folder. */
export interface SyncStore {
  read(name: string): Promise<string | null>
  write(name: string, data: string): Promise<void>
}

export type SyncStatus = { state: 'synced' } | { state: 'pending' } | { state: 'offline'; error: string } | { state: 'removed' }

/** The server answered that the document was removed from sync (on this machine or another). */
export class RemovedFromSync extends Error {
  constructor() {
    super('This file was removed from sync.')
    this.name = 'RemovedFromSync'
  }
}

interface Pulled {
  snapshot?: { upto: number; data: string }
  chunks: { seq: number; data: string }[]
  /** Chunks the server holds for the document past its snapshot. */
  count: number
}

/** The sync server's HTTP API (apps/sync). */
export class SyncServer {
  constructor(
    readonly url: string,
    private readonly token: string,
    private readonly fetcher: typeof fetch = (...a) => fetch(...a),
  ) {}

  /** Gives up after `seconds`, so a server that never answers cannot hold up opening or closing a file. */
  private async call<T>(path: string, init: RequestInit = {}, seconds = 15): Promise<T> {
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), seconds * 1000)
    const outer = init.signal
    const stop = () => timeout.abort()
    outer?.addEventListener('abort', stop, { once: true })
    let res: Response
    try {
      res = await this.fetcher(`${this.url}${path}`, {
        ...init,
        signal: timeout.signal,
        headers: { authorization: `Bearer ${this.token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
      })
    } catch (e) {
      if (outer?.aborted) throw e
      throw new Error(`Can’t reach the sync server at ${this.url}.`)
    } finally {
      clearTimeout(timer)
      outer?.removeEventListener('abort', stop)
    }
    if (res.status === 410) throw new RemovedFromSync()
    if (res.status === 401) throw new Error('The sync server turned down the token. Check STET_SYNC_TOKEN on the server, or paste the setup code again.')
    if (!res.ok) throw new Error(`The sync server answered ${res.status}${(await res.text().catch(() => '')).replace(/^(.)/, ': $1')}`)
    return (await res.json()) as T
  }

  /** Chunks after `after`, waiting up to `wait` seconds for one when there are none yet. */
  pull(doc: string, after: number, wait: number, signal?: AbortSignal): Promise<Pulled> {
    return this.call(`/v1/docs/${doc}?after=${after}&wait=${wait}`, { signal }, wait + 15)
  }

  push(doc: string, data: string): Promise<{ seq: number; count: number }> {
    return this.call(`/v1/docs/${doc}`, { method: 'POST', body: JSON.stringify({ data }) })
  }

  /** Replace every chunk up to `upto` with one snapshot of the whole document. */
  compact(doc: string, upto: number, data: string): Promise<unknown> {
    return this.call(`/v1/docs/${doc}/snapshot`, { method: 'PUT', body: JSON.stringify({ upto, data }) })
  }

  /** Deletes the document on the server and marks it removed, so no machine uploads it again until one revives it. */
  remove(doc: string): Promise<unknown> {
    return this.call(`/v1/docs/${doc}`, { method: 'DELETE' })
  }

  /** Lets a removed document be synced again. */
  revive(doc: string): Promise<unknown> {
    return this.call(`/v1/docs/${doc}/revive`, { method: 'POST' })
  }

  /** The server answers and takes the token. */
  check(): Promise<unknown> {
    return this.call('/v1/check')
  }
}

/** Past this many chunks, a machine folds them into one snapshot. */
const COMPACT_AT = 200
/** Seconds a poll waits for news before asking again. */
const POLL_WAIT = 25
const PUSH_DELAY_MS = 1500
const PERSIST_DELAY_MS = 1000

export interface SyncedFileOptions {
  server: SyncServer
  keys: SyncKeys
  /** What the file is on every machine, such as `github.com/ngrok/frontend#412:blog/why.mdx`. */
  identity: string
  store: SyncStore
  /** Called right before changes from another machine come in: write anything not yet written, so it merges with them instead of being lost. */
  beforeRemote?: () => void
  /** Another machine's changes came in. */
  onRemote?: () => void
  onStatus?: (s: SyncStatus) => void
}

export class SyncedFile {
  /** Everything the server is known to hold; what is in `doc` and not here is what to push. */
  private mirror: SyncDoc
  private cursor = 0
  private closed = false
  private poll = new AbortController()
  private pushTimer: ReturnType<typeof setTimeout> | null = null
  private persistTimer: ReturnType<typeof setTimeout> | null = null
  /** Pushes run one after another, so two never send the same changes. */
  private pushing: Promise<void> = Promise.resolve()
  private status: SyncStatus = { state: 'synced' }

  private constructor(
    private readonly o: SyncedFileOptions,
    readonly id: string,
    private doc: SyncDoc,
    mirror: SyncDoc,
    cursor: number,
    /** This machine had synced the file before: its copy, not what Stet kept apart from it, is the file's state. */
    readonly resumed: boolean,
  ) {
    this.mirror = mirror
    this.cursor = cursor
  }

  /** Loads the local copy and brings in what the server has. Opens offline too, from the local copy alone. */
  static async open(o: SyncedFileOptions): Promise<SyncedFile> {
    const id = await docId(o.keys, o.identity)
    const saved = await o.store.read(`${id}.json`)
    let file: SyncedFile
    try {
      const s = saved ? (JSON.parse(saved) as { doc: string; mirror: string; cursor: number }) : null
      file = s
        ? new SyncedFile(o, id, SyncDoc.load(fromBase64(s.doc)), SyncDoc.load(fromBase64(s.mirror)), s.cursor, true)
        : new SyncedFile(o, id, SyncDoc.create(), SyncDoc.create(), 0, false)
    } catch {
      file = new SyncedFile(o, id, SyncDoc.create(), SyncDoc.create(), 0, false)
    }
    try {
      await file.pull(0, false)
    } catch (e) {
      file.failed(e)
    }
    return file
  }

  entities(): Entities {
    return this.doc.entities()
  }

  text(): string | null {
    return this.doc.text()
  }

  get state(): SyncStatus {
    return this.status
  }

  /** Records a change made here (see `SyncDoc.write`) and pushes it shortly. */
  write(before: Entities, after: Entities, text?: string | null): void {
    if (this.closed || !this.doc.write(before, after, text)) return
    this.setStatus({ state: 'pending' })
    this.schedulePersist()
    if (this.pushTimer) clearTimeout(this.pushTimer)
    this.pushTimer = setTimeout(() => void this.push().catch(() => {}), PUSH_DELAY_MS)
  }

  /** Keeps polling until `close`, backing off while the server is out of reach. */
  start(): void {
    void (async () => {
      let backoff = 1000
      // Push anything written offline last time.
      void this.push().catch(() => {})
      while (!this.closed) {
        try {
          const asked = Date.now()
          await this.pull(POLL_WAIT, true)
          backoff = 1000
          // A proxy that answers a long poll at once must not turn it into a tight loop.
          if (Date.now() - asked < 1000) await new Promise((r) => setTimeout(r, 1000))
        } catch (e) {
          if (this.closed) return
          this.failed(e)
          if (this.removedHere) return
          await new Promise((r) => setTimeout(r, backoff))
          backoff = Math.min(backoff * 2, 60_000)
        }
      }
    })()
  }

  /** Sends what is pending, keeps the local copy, and stops polling. */
  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.poll.abort()
    if (this.pushTimer) clearTimeout(this.pushTimer)
    await this.send().catch(() => {})
    await this.persist()
  }

  private async pull(wait: number, notify: boolean): Promise<void> {
    const r = await this.o.server.pull(this.id, this.cursor, wait, this.poll.signal)
    const parts: Uint8Array[] = []
    if (r.snapshot) parts.push(await unseal(this.o.keys, this.id, r.snapshot.data))
    for (const c of r.chunks) parts.push(await unseal(this.o.keys, this.id, c.data))
    if (this.closed && notify) return
    if (parts.length && notify) this.o.beforeRemote?.()
    let changed = false
    for (const p of parts) {
      changed = this.doc.apply(p) || changed
      this.mirror.apply(p)
    }
    const last = Math.max(this.cursor, r.snapshot?.upto ?? 0, ...r.chunks.map((c) => c.seq))
    if (last !== this.cursor || changed) {
      this.cursor = last
      this.schedulePersist()
    }
    if (this.status.state === 'offline') this.setStatus({ state: this.unpushed() ? 'pending' : 'synced' })
    if (changed && notify) this.o.onRemote?.()
  }

  private unpushed(): boolean {
    return this.doc.since(this.mirror.heads()).length > 0
  }

  /** Pushes now, one push at a time; a write during a push is sent right after it. */
  push(): Promise<void> {
    if (this.pushTimer) {
      clearTimeout(this.pushTimer)
      this.pushTimer = null
    }
    return this.send()
  }

  private send(): Promise<void> {
    const run = this.pushing.then(() => this.sendOnce())
    this.pushing = run.catch(() => {})
    return run
  }

  private async sendOnce(): Promise<void> {
    const data = this.doc.since(this.mirror.heads())
    if (!data.length) {
      if (this.status.state === 'pending') this.setStatus({ state: 'synced' })
      return
    }
    try {
      const r = await this.o.server.push(this.id, await seal(this.o.keys, this.id, data))
      this.mirror.apply(data)
      this.schedulePersist()
      if (r.count >= COMPACT_AT) {
        // Catch up first: the snapshot stands for every chunk up to the cursor, so it must hold them all.
        await this.pull(0, true)
        await this.o.server.compact(this.id, this.cursor, await seal(this.o.keys, this.id, this.doc.save()))
      }
      this.setStatus({ state: this.unpushed() ? 'pending' : 'synced' })
    } catch (e) {
      this.failed(e)
      throw e
    }
  }

  /** Removed from sync: stop for good and forget the local copy, so syncing it again later starts fresh. */
  private removedHere = false

  private failed(e: unknown): void {
    if (!(e instanceof RemovedFromSync)) return this.setStatus({ state: 'offline', error: (e as Error).message })
    if (this.removedHere) return
    this.removedHere = true
    this.closed = true
    this.poll.abort()
    if (this.pushTimer) clearTimeout(this.pushTimer)
    void this.persist()
    this.setStatus({ state: 'removed' })
  }

  private schedulePersist(): void {
    if (this.persistTimer) return
    this.persistTimer = setTimeout(() => void this.persist(), PERSIST_DELAY_MS)
  }

  private async persist(): Promise<void> {
    if (this.persistTimer) clearTimeout(this.persistTimer)
    this.persistTimer = null
    if (this.removedHere) return void (await this.o.store.write(`${this.id}.json`, ''))
    await this.o.store.write(`${this.id}.json`, JSON.stringify({ doc: toBase64(this.doc.save()), mirror: toBase64(this.mirror.save()), cursor: this.cursor }))
  }

  private setStatus(s: SyncStatus): void {
    if (this.status.state === 'removed') return
    if (s.state === this.status.state && (s.state !== 'offline' || (this.status.state === 'offline' && this.status.error === s.error))) return
    this.status = s
    this.o.onStatus?.(s)
  }
}

/**
 * An append-only log beside a file's document, for the session recording:
 * each machine adds its lines, sealed, and reading returns every machine's.
 */
export class SyncedLog {
  constructor(
    private readonly server: SyncServer,
    private readonly keys: SyncKeys,
    readonly id: string,
  ) {}

  static async for(server: SyncServer, keys: SyncKeys, identity: string): Promise<SyncedLog> {
    return new SyncedLog(server, keys, await docId(keys, `${identity}#recording`))
  }

  async append(text: string): Promise<void> {
    if (text) await this.server.push(this.id, await seal(this.keys, this.id, new TextEncoder().encode(text)))
  }

  /** Every machine's text, in the order the server took it. */
  async read(): Promise<string[]> {
    const out: string[] = []
    let after = 0
    for (;;) {
      const r = await this.server.pull(this.id, after, 0)
      if (!r.chunks.length) return out
      for (const c of r.chunks) out.push(new TextDecoder().decode(await unseal(this.keys, this.id, c.data)))
      after = r.chunks[r.chunks.length - 1]!.seq
    }
  }
}
