import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { deriveKeys, docId, fromBase64, initSync, newSecret, SyncedFile, SyncedLog, SyncServer, type SyncKeys, type SyncStore } from '@stet/sync'
import { syncServer } from './server.ts'

const TOKEN = 'a-token-of-at-least-16'
let server: Server
let url: string
let db: string
const open: SyncedFile[] = []

beforeAll(() => initSync())

async function start() {
  db = join(mkdtempSync(join(tmpdir(), 'stet-sync-')), 'sync.db')
  server = syncServer({ db, token: TOKEN })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((f) => f.close()))
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
})

const memoryStore = (): SyncStore => {
  const m = new Map<string, string>()
  return { read: async (k) => m.get(k) ?? null, write: async (k, v) => void m.set(k, v) }
}

/** One machine with the file open, polling like the app does. */
async function machine(keys: SyncKeys, token = TOKEN, store = memoryStore()) {
  let heard = 0
  const file = await SyncedFile.open({ server: new SyncServer(url, token), keys, identity: 'github.com/joel/site#7:posts/why-stet.md', store, onRemote: () => heard++ })
  open.push(file)
  file.start()
  return { file, store, heard: () => heard }
}

async function until(ok: () => boolean, ms = 5000) {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}

describe('Stet Sync', () => {
  it('merges what three machines did at once, notes, messages and text alike', async () => {
    await start()
    const keys = await deriveKeys(newSecret())
    const [a, b, c] = [await machine(keys), await machine(keys), await machine(keys)]
    a.file.write({}, {}, 'The draft starts here.\n\nIt ends here.')
    await a.file.push()
    await until(() => b.file.text() !== null && c.file.text() !== null)

    // Offline from each other: each writes before seeing the others.
    const before = a.file.entities()
    a.file.write(before, { 'note/n1': '{"id":"n1"}' }, 'The draft starts right here.\n\nIt ends here.')
    b.file.write(before, { 'msg/talk/m1': '{"text":"from b"}' }, 'The draft starts here.\n\nIt ends here, on the Linux box.')
    c.file.write(before, { 'note/n2': '{"id":"n2"}' })
    await Promise.all([a.file.push(), b.file.push(), c.file.push()])

    const want = { 'note/n1': '{"id":"n1"}', 'msg/talk/m1': '{"text":"from b"}', 'note/n2': '{"id":"n2"}' }
    for (const m of [a, b, c]) await until(() => Object.keys(m.file.entities()).length === 3)
    for (const m of [a, b, c]) {
      expect(m.file.entities()).toEqual(want)
      expect(m.file.text()).toBe('The draft starts right here.\n\nIt ends here, on the Linux box.')
    }
    expect(b.heard()).toBeGreaterThan(0)
  })

  it('never lets a machine that has not seen a change remove it', async () => {
    await start()
    const keys = await deriveKeys(newSecret())
    const [a, b] = [await machine(keys), await machine(keys)]
    a.file.write({}, { 'note/old': '1' })
    await a.file.push()
    await until(() => 'note/old' in b.file.entities())
    const seen = b.file.entities()
    a.file.write(a.file.entities(), { 'note/old': '1', 'note/new': '2' })
    await a.file.push()
    await until(() => 'note/new' in b.file.entities())
    // B's app last adopted `seen` and closes the old note; the new one, which it has not shown, stays.
    b.file.write(seen, {})
    await b.file.push()
    await until(() => !('note/old' in a.file.entities()))
    expect(a.file.entities()).toEqual({ 'note/new': '2' })
  })

  it('stores nothing the server could read', async () => {
    await start()
    const keys = await deriveKeys(newSecret())
    const a = await machine(keys)
    a.file.write({}, { 'msg/talk/m1': '{"text":"a secret conversation"}' }, 'Why I made Stet')
    await a.file.push()
    await a.file.close()
    const rows = new DatabaseSync(db).prepare('SELECT doc, data FROM chunks').all() as { doc: string; data: string }[]
    expect(rows.length).toBe(1)
    const stored = new TextDecoder().decode(fromBase64(rows[0]!.data)) + rows[0]!.doc
    expect(stored).not.toMatch(/secret|Stet|why-stet|talk/)
    // Another writer's key opens nothing.
    const stranger = await machine(await deriveKeys(newSecret()))
    expect(stranger.file.text()).toBeNull()
  })

  it('folds a long history into a snapshot a new machine starts from', async () => {
    await start()
    const keys = await deriveKeys(newSecret())
    const a = await machine(keys)
    let before = {}
    for (let i = 0; i < 205; i++) {
      const after = { 'field/count': String(i) }
      a.file.write(before, after, `Draft ${i}`)
      before = after
      await a.file.push()
    }
    const left = (new DatabaseSync(db).prepare('SELECT count(*) AS n FROM chunks').get() as { n: number }).n
    expect(left).toBeLessThan(10)
    const d = await machine(keys)
    expect(d.file.text()).toBe('Draft 204')
    expect(d.file.entities()).toEqual({ 'field/count': '204' })
  })

  it('reopens from the local copy and pushes what was written while the server was gone', async () => {
    await start()
    const keys = await deriveKeys(newSecret())
    const store = memoryStore()
    const a = await machine(keys, TOKEN, store)
    a.file.write({}, { 'note/n1': '1' }, 'Written online')
    await a.file.push()
    await a.file.close()
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
    // Offline: the copy on disk is what opens, and writing goes on.
    const offline = await SyncedFile.open({ server: new SyncServer(url, TOKEN), keys, identity: 'github.com/joel/site#7:posts/why-stet.md', store })
    expect(offline.state.state).toBe('offline')
    expect(offline.text()).toBe('Written online')
    offline.write(offline.entities(), { 'note/n1': '1', 'note/n2': '2' }, 'Written offline')
    await offline.close().catch(() => {})
    // Back online on the same port's database: a fresh server, and the machine catches it up.
    server = syncServer({ db, token: TOKEN })
    await new Promise<void>((r) => server.listen(Number(new URL(url).port), '127.0.0.1', r))
    const back = await machine(keys, TOKEN, store)
    await back.file.push()
    const other = await machine(keys)
    expect(other.file.text()).toBe('Written offline')
    expect(other.file.entities()).toEqual({ 'note/n1': '1', 'note/n2': '2' })
  })

  it('removes a file: machines holding it stop and forget it, nothing uploads it again, and it can sync afresh', async () => {
    await start()
    const keys = await deriveKeys(newSecret())
    const [a, b] = [await machine(keys), await machine(keys)]
    a.file.write({}, { 'note/n1': '1' }, 'The essay')
    await a.file.push()
    await until(() => b.file.text() === 'The essay')
    const id = await docId(keys, 'github.com/joel/site#7:posts/why-stet.md')
    await new SyncServer(url, TOKEN).remove(id)
    // B is waiting in a long poll: it hears at once, and its local copy goes.
    await until(() => b.file.state.state === 'removed')
    await until(() => b.store.read(`${id}.json`).then((v) => v === '') as unknown as boolean)
    // A writes before hearing: the server refuses it, and A stops too.
    a.file.write(a.file.entities(), { 'note/n1': '1', 'note/n2': '2' }, 'The essay, more')
    await a.file.push().catch(() => {})
    expect(a.file.state.state).toBe('removed')
    const rows = new DatabaseSync(db).prepare('SELECT count(*) AS n FROM chunks').get() as { n: number }
    expect(rows.n).toBe(0)
    // A machine opening it later is told it is removed, without uploading.
    const c = await machine(keys)
    expect(c.file.state.state).toBe('removed')
    // Synced again: it starts empty on the server, and a fresh machine sees only what is written after.
    await new SyncServer(url, TOKEN).revive(id)
    const d = await machine(keys, TOKEN, b.store)
    expect(d.file.resumed).toBe(false)
    expect(d.file.text()).toBeNull()
    d.file.write({}, { 'note/n9': '9' }, 'Fresh start')
    await d.file.push()
    expect((await machine(keys)).file.entities()).toEqual({ 'note/n9': '9' })
  })

  it('turns away a machine with the wrong token', async () => {
    await start()
    const a = await machine(await deriveKeys(newSecret()), 'not-the-token-at-all')
    expect(a.file.state).toEqual({ state: 'offline', error: expect.stringMatching(/turned down/) })
  })

  it('keeps every machine’s recording lines in one log', async () => {
    await start()
    const keys = await deriveKeys(newSecret())
    const s = new SyncServer(url, TOKEN)
    const one = await SyncedLog.for(s, keys, 'id')
    const two = await SyncedLog.for(s, keys, 'id')
    await one.append('{"run":"a"}\n')
    await two.append('{"run":"b"}\n')
    expect(await one.read()).toEqual(['{"run":"a"}\n', '{"run":"b"}\n'])
  })
})
