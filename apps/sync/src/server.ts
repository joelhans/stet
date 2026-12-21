/**
 * Stet Sync: a mailbox for sealed chunks. Each document is a list of chunks
 * the machines pushed, in the order they arrived, and at most one snapshot
 * that stands for every chunk up to its `upto`. The server never sees a key:
 * documents are named by an HMAC the machines compute, and every chunk is
 * AES-GCM ciphertext (packages/sync). One writer per server, one token.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { createHash, timingSafeEqual } from 'node:crypto'
import { EventEmitter } from 'node:events'

export interface SyncServerOptions {
  /** SQLite file, or ':memory:'. */
  db: string
  /** What every request must send as `Authorization: Bearer …`. */
  token: string
  /** Largest request body in bytes. */
  maxBody?: number
}

/** Chunks returned by one pull; a machine further behind asks again. */
const PAGE = 500
const MAX_WAIT_S = 30
const DOC_ID = /^[A-Za-z0-9_-]{16,64}$/

export function syncServer({ db: path, token, maxBody = 32 * 1024 * 1024 }: SyncServerOptions): Server {
  if (token.length < 16) throw new Error('STET_SYNC_TOKEN must be at least 16 characters.')
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS chunks (seq INTEGER PRIMARY KEY AUTOINCREMENT, doc TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS chunks_doc ON chunks (doc, seq);
    CREATE TABLE IF NOT EXISTS snapshots (doc TEXT PRIMARY KEY, upto INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS removed (doc TEXT PRIMARY KEY, at INTEGER NOT NULL);
  `)
  const q = {
    snapshot: db.prepare('SELECT upto, data FROM snapshots WHERE doc = ?'),
    chunks: db.prepare(`SELECT seq, data FROM chunks WHERE doc = ? AND seq > ? ORDER BY seq LIMIT ${PAGE}`),
    count: db.prepare('SELECT count(*) AS n FROM chunks WHERE doc = ?'),
    insert: db.prepare('INSERT INTO chunks (doc, data, at) VALUES (?, ?, ?)'),
    putSnapshot: db.prepare('INSERT INTO snapshots (doc, upto, data, at) VALUES (?, ?, ?, ?) ON CONFLICT (doc) DO UPDATE SET upto = excluded.upto, data = excluded.data, at = excluded.at WHERE excluded.upto > snapshots.upto'),
    drop: db.prepare('DELETE FROM chunks WHERE doc = ? AND seq <= ?'),
    dropAll: db.prepare('DELETE FROM chunks WHERE doc = ?'),
    dropSnapshot: db.prepare('DELETE FROM snapshots WHERE doc = ?'),
    remove: db.prepare('INSERT INTO removed (doc, at) VALUES (?, ?) ON CONFLICT (doc) DO UPDATE SET at = excluded.at'),
    removed: db.prepare('SELECT 1 FROM removed WHERE doc = ?'),
    revive: db.prepare('DELETE FROM removed WHERE doc = ?'),
  }
  // A removed document answers 410 until a machine revives it, so a machine that still holds it stops instead of uploading it again.
  const gone = (doc: string) => q.removed.get(doc) !== undefined
  const news = new EventEmitter().setMaxListeners(0)
  const expected = digest(token)

  const authorized = (req: IncomingMessage) => {
    const got = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
    return got !== undefined && timingSafeEqual(digest(got), expected)
  }

  function read(doc: string, after: number) {
    const snap = q.snapshot.get(doc) as { upto: number; data: string } | undefined
    const from = snap && snap.upto > after ? snap.upto : after
    const chunks = q.chunks.all(doc, from) as { seq: number; data: string }[]
    const count = (q.count.get(doc) as { n: number }).n
    return { ...(snap && snap.upto > after ? { snapshot: snap } : {}), chunks, count }
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x')
    if (req.method === 'OPTIONS') return send(res, 204)
    if (url.pathname === '/healthz') return send(res, 200, { ok: true })
    if (!authorized(req)) return send(res, 401, { error: 'unauthorized' })
    if (url.pathname === '/v1/check') return send(res, 200, { ok: true })

    const m = /^\/v1\/docs\/([^/]+)(\/snapshot|\/revive)?$/.exec(url.pathname)
    if (!m || !DOC_ID.test(m[1]!)) return send(res, 404, { error: 'not found' })
    const doc = m[1]!

    if (req.method === 'POST' && m[2] === '/revive') {
      q.revive.run(doc)
      return send(res, 200, { ok: true })
    }
    if (req.method === 'DELETE' && !m[2]) {
      db.exec('BEGIN')
      try {
        q.dropAll.run(doc)
        q.dropSnapshot.run(doc)
        q.remove.run(doc, Date.now())
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
      // Wakes the machines waiting on it, which then hear it is gone.
      news.emit(doc)
      return send(res, 200, { ok: true })
    }
    if (gone(doc)) return send(res, 410, { error: 'removed from sync' })

    if (req.method === 'GET' && !m[2]) {
      const after = Math.max(0, Number(url.searchParams.get('after')) || 0)
      const wait = Math.min(MAX_WAIT_S, Math.max(0, Number(url.searchParams.get('wait')) || 0))
      let out = read(doc, after)
      if (!out.snapshot && !out.chunks.length && wait > 0) {
        await new Promise<void>((done) => {
          const finish = () => {
            clearTimeout(timer)
            news.off(doc, finish)
            res.off('close', finish)
            done()
          }
          const timer = setTimeout(finish, wait * 1000)
          news.on(doc, finish)
          res.on('close', finish)
        })
        if (res.destroyed) return
        if (gone(doc)) return send(res, 410, { error: 'removed from sync' })
        out = read(doc, after)
      }
      return send(res, 200, out)
    }

    if (req.method === 'POST' && !m[2]) {
      const body = await json(req, maxBody)
      if (typeof body?.data !== 'string' || !body.data) return send(res, 400, { error: 'data must be a base64 string' })
      const { lastInsertRowid } = q.insert.run(doc, body.data, Date.now())
      news.emit(doc)
      return send(res, 200, { seq: Number(lastInsertRowid), count: (q.count.get(doc) as { n: number }).n })
    }

    if (req.method === 'PUT' && m[2] === '/snapshot') {
      const body = await json(req, maxBody)
      if (typeof body?.data !== 'string' || !body.data || !Number.isInteger(body.upto) || (body.upto as number) < 0) return send(res, 400, { error: 'upto and data are required' })
      db.exec('BEGIN')
      try {
        const { changes } = q.putSnapshot.run(doc, body.upto as number, body.data, Date.now())
        if (changes) q.drop.run(doc, body.upto as number)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
      return send(res, 200, { ok: true })
    }

    return send(res, 405, { error: 'method not allowed' })
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e: Error & { status?: number }) => send(res, e.status ?? 500, { error: e.status ? e.message : 'server error' }))
  })
  server.on('close', () => db.close())
  return server
}

const digest = (s: string) => createHash('sha256').update(s).digest()

function send(res: ServerResponse, status: number, body?: unknown) {
  if (res.headersSent || res.destroyed) return
  // The desktop app's webview calls from its own origin; the token, not the origin, is what admits it.
  res.writeHead(status, {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'access-control-max-age': '86400',
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  })
  res.end(body === undefined ? undefined : JSON.stringify(body))
}

async function json(req: IncomingMessage, max: number): Promise<Record<string, unknown> | null> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length
    if (size > max) throw Object.assign(new Error('request too large'), { status: 413 })
    parts.push(part)
  }
  try {
    const v = JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}
