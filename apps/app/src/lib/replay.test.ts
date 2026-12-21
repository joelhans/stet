import { describe, expect, it, vi } from 'vitest'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { recordingClient } from '@stet/ai'
import type { FileSystem } from '../platform/index.js'
import { createRecorder, type Recorder } from './recorder.js'
import { mergeRecordings } from './sync.js'
import { minimalChange } from '../editor/reload.js'
import { replay, totals } from './replay.js'

vi.mock('../platform/index.js', () => ({ platform: { store: new Map<string, string>() } }))

function memoryFs(): FileSystem & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    read: async (p) => data.get(p) ?? '',
    write: async (p, t) => void data.set(p, t),
    append: async (p, t) => void data.set(p, (data.get(p) ?? '') + t),
    exists: async (p) => data.has(p),
    mkdir: async () => {},
    dataDir: async () => '/data/',
  }
}

const MODEL_REPLY = 'Try opening with the moment you stopped trusting autocomplete to finish your sentences for you.'

/** A writer session driven through real CodeMirror transactions: typing, a paste of each kind, undo, a reload from disk, and a reopen. */
async function session() {
  const fs = memoryFs()
  let now = Date.parse('2026-12-01T10:00:00Z')
  let state = EditorState.create({ doc: 'Notes.' })
  const rec = createRecorder(fs, { doc: () => ({ text: state.doc.toString(), draft: 1 }), where: () => ({ depth: 'shape', pass: 'p1' }), header: () => ({ app: '1.0.0' }) }, () => now)
  const edit = (spec: TransactionSpec, from?: 'disk') => {
    now += 150
    const tr = state.update(spec)
    state = tr.state
    rec.edit(tr, from)
  }
  const type = (text: string) => {
    for (const ch of text) edit({ changes: { from: state.doc.length, insert: ch }, userEvent: 'input.type' })
  }
  const paste = (text: string, at = state.doc.length) => edit({ changes: { from: at, insert: text }, userEvent: 'input.paste' })

  rec.open('/home/j/why.md', true)
  rec.draft()
  type(' I made Stet because')
  type(' I wanted a reader.')
  // The model says something, then the writer copies a line of the draft and pastes it, pastes the model's words, and pastes from elsewhere.
  const client = recordingClient({ generateJson: async () => ({ reply: MODEL_REPLY, quote: 'I wanted a reader.' }) }, () => rec.begin())
  await client.generateJson({ instructions: 'Reply.', input: [{ role: 'user', content: 'Where do I start?' }], schema: { name: 'discussion_reply', schema: {} } })
  // The model quoted the writer's own words back, and the writer copied them from its note; pasting those moves the writer's text.
  rec.copy('stet', 'I wanted a reader.')
  paste(' I wanted a reader.')
  paste(' Try opening with the moment you stopped trusting autocomplete to finish your sentences for you.')
  paste(' A sentence from somewhere else entirely.')
  // Cut a phrase (a deletion), then paste it back further on.
  const cutFrom = state.doc.toString().indexOf(' A sentence')
  edit({ changes: { from: cutFrom, to: cutFrom + ' A sentence from'.length }, userEvent: 'delete.cut' })
  paste(' A sentence from')
  // Undo brings the last paste out again; the file changes on disk.
  edit({ changes: { from: state.doc.length - ' A sentence from'.length, to: state.doc.length }, userEvent: 'undo' })
  edit({ changes: { from: 0, to: 0, insert: '# Why\n\n' } }, 'disk')
  // A paste where only an eight-word run is the model's.
  paste(' Honestly, the moment you stopped trusting autocomplete to finish your thoughts.')
  await rec.flush()
  // A second sitting: the file reopens as it is, and the writer types on.
  rec.open('/home/j/why.md', true)
  rec.draft(state.doc.toString())
  type(' Done.')
  const text = (await rec.read())!
  return { text, final: state.doc.toString() }
}

describe('replay', () => {
  it('rebuilds the draft exactly and says where each paste came from', async () => {
    const { text, final } = await session()
    const r = await replay(text)
    expect(r.bad).toEqual([])
    expect(r.keystrokes).toBe(true)
    expect(r.sittings).toHaveLength(2)
    expect(r.final!.doc.toString()).toBe(final)

    expect(r.pastes.map((p) => [p.kind, p.within ?? p.model?.kind ?? null, p.copied ?? null])).toEqual([
      ['moved', 'draft', 'stet'],
      ['model', 'discussion_reply', null],
      ['outside', null, null],
      ['moved', 'deleted', null],
      ['model', 'discussion_reply', null],
    ])
    expect(r.pastes[1]!.model).toMatchObject({ words: 15, of: 15 })
    const partial = r.pastes[4]!.model!
    expect(partial.words).toBeGreaterThanOrEqual(8)
    expect(partial.words).toBeLessThan(partial.of)

    // Every character of the final draft is accounted for, and each kind adds up to what was put in that way.
    const sums = totals(r.final!.spans)
    expect(Object.values(sums).reduce((a, b) => a + b, 0)).toBe(final.length)
    expect(sums.start).toBe('Notes.'.length)
    expect(sums.disk).toBe('# Why\n\n'.length)
    expect(sums.model).toBe(MODEL_REPLY.length + 1 + ' Honestly, the moment you stopped trusting autocomplete to finish your thoughts.'.length)
    expect(sums.outside).toBe(' somewhere else entirely.'.length) // the cut took the rest, and its paste back was undone
    expect(sums.unlogged).toBeUndefined()

    // Playing back to any step gives the draft as it was then.
    const firstPaste = r.pastes[0]!.step
    expect(r.frame(firstPaste - 1)!.doc.toString()).toBe('Notes. I made Stet because I wanted a reader.')
    expect(r.frame(firstPaste)!.doc.toString()).toBe('Notes. I made Stet because I wanted a reader. I wanted a reader.')
  })

  it('keeps the hash chain across sittings and finds the first line changed after the fact', async () => {
    const { text } = await session()
    const r = await replay(text)
    const lines = text.trim().split('\n')
    expect(r.chain).toMatchObject({ linked: lines.length, unchained: 0, broken: null, head: JSON.parse(lines.at(-1)!).h })

    // Rewriting a model reply to hide it, even with valid JSON, breaks the chain from that line.
    const at = lines.findIndex((l) => l.includes('"type":"call"'))
    const forged = [...lines]
    forged[at] = forged[at]!.replace('autocomplete', 'spellcheck')
    expect((await replay(forged.join('\n') + '\n')).chain.broken).toBe(at + 1)
    // Dropping a line does too.
    expect((await replay(lines.filter((_, i) => i !== at).join('\n') + '\n')).chain.broken).toBe(at + 1)
  })

  it('plays an old recording from the drafts the model read, and chains what is added to it', async () => {
    const old = [
      { type: 'header', format: 1, run: 'a', file: '/home/j/why.md', at: '2026-11-01T10:00:00.000Z' },
      { type: 'draft', id: 'a.d1', draft: 1, text: 'Why I made it.', at: '2026-11-01T10:00:01.000Z' },
      { type: 'draft', id: 'a.d2', draft: 1, splice: { from: 13, to: 13, insert: ', and why now' }, at: '2026-11-01T10:05:00.000Z' },
    ]
      .map((l) => JSON.stringify(l) + '\n')
      .join('')
    const fs = memoryFs()
    let doc = 'Why I made it, and why now.'
    const rec = createRecorder(fs, { doc: () => ({ text: doc, draft: 1 }), where: () => ({ depth: 'line', pass: 'p1' }), header: () => ({}) })
    // An old recording on disk carries on under the new format.
    const name = (await import('./recorder.js')).recordingName('/home/j/why.md')
    fs.data.set(`/data/recordings/${name}`, old)
    rec.open('/home/j/why.md', true)
    rec.draft()
    doc = 'Why I made it, and why now!'
    rec.draft()
    const r = await replay((await rec.read())!)
    expect(r.keystrokes).toBe(false)
    expect(r.chain).toMatchObject({ unchained: 3, linked: 3, broken: null })
    expect(r.final!.doc.toString()).toBe(doc)
    expect(totals(r.final!.spans)).toEqual({ start: 'Why I made it.'.length - 1, unlogged: ', and why now!'.length })
  })

  it('carries the text from draft to draft, through a reset, and ignores the exported session line', async () => {
    const fs = memoryFs()
    let draft = 1
    let state = EditorState.create({ doc: 'Old.' })
    const rec = createRecorder(fs, { doc: () => ({ text: state.doc.toString(), draft }), where: () => ({ depth: 'shape', pass: 'p1' }), header: () => ({}) })
    const type = (text: string) => {
      for (const ch of text) {
        const tr = state.update({ changes: { from: state.doc.length, insert: ch }, userEvent: 'input.type' })
        state = tr.state
        rec.edit(tr)
      }
    }
    rec.open('/home/j/why.md', true)
    rec.draft()
    type(' One.')
    // Draft 2 starts from Draft 1's text; then Reset makes the text as it stands Draft 1 again.
    draft = 2
    type(' Two.')
    draft = 1
    type(' Three.')
    const exported = (await rec.read())! + JSON.stringify({ type: 'session', at: '2026-12-20T00:00:00.000Z', session: {} }) + '\n'
    const r = await replay(exported)
    expect(r.final!.doc.toString()).toBe('Old. One. Two. Three.')
    expect(totals(r.final!.spans)).toEqual({ start: 4, typed: ' One. Two. Three.'.length })
    expect(r.chain.broken).toBeNull()
  })

  it('credits synced text to the computer it was typed on, with the file open on both and their clocks apart', async () => {
    let now = Date.parse('2026-12-19T09:00:00Z')
    const machine = (m: string, skew: number) => {
      const sent: string[] = []
      const box = { state: EditorState.create({ doc: 'Start.' }) }
      const rec = createRecorder(
        memoryFs(),
        { doc: () => ({ text: box.state.doc.toString(), draft: 1 }), where: () => ({ depth: 'shape', pass: 'p1' }), header: () => ({}), mirror: (line) => sent.push(line) },
        () => now + skew,
      )
      return { box, rec, chunk: () => JSON.stringify({ m, lines: sent.join('') }) }
    }
    type Machine = ReturnType<typeof machine>
    const type = (x: Machine, text: string) => {
      for (const ch of text) {
        now += 100
        const tr = x.box.state.update({ changes: { from: x.box.state.doc.length, insert: ch }, userEvent: 'input.type' })
        x.box.state = tr.state
        x.rec.edit(tr)
      }
    }
    // Stet Sync brings in another computer's text the way the app does: the one change that turns this text into that.
    const sync = (x: Machine, text: string) => {
      now += 800
      const tr = x.box.state.update({ changes: minimalChange(x.box.state.doc.toString(), text) })
      x.box.state = tr.state
      x.rec.edit(tr, 'sync')
    }
    const mac = machine('mac', 0)
    // The laptop's clock runs half a minute slow, so its log says it took in the Mac's words before the Mac typed them.
    const laptop = machine('laptop', -30_000)
    mac.rec.open('/home/j/why.md', true)
    mac.rec.draft()
    now += 1000
    laptop.rec.open('/home/j/why.md', true)
    laptop.rec.draft()

    // Morning on the Mac, with the laptop open: the first sync lands after the writer typed on.
    type(mac, ' Morning.')
    const morning = mac.box.state.doc.toString()
    type(mac, ' Also')
    sync(laptop, morning)
    sync(laptop, mac.box.state.doc.toString())
    // A break, then the afternoon on the laptop, with the Mac still open.
    now += 5 * 60_000
    type(laptop, ' Afternoon.')
    sync(mac, laptop.box.state.doc.toString())
    // Text from a computer that was not recording has no log to vouch for it.
    sync(mac, mac.box.state.doc.toString() + ' Night.')
    await mac.rec.flush()
    await laptop.rec.flush()

    const merged = mergeRecordings([mac.chunk(), laptop.chunk()])!
    const r = await replay(merged)
    expect(r.bad).toEqual([])
    expect(r.chain).toMatchObject({ broken: null, unchained: 0, linked: merged.trim().split('\n').length })
    expect(r.chain.heads).toHaveLength(2)
    expect(r.final!.doc.toString()).toBe('Start. Morning. Also Afternoon. Night.')
    expect(totals(r.final!.spans)).toEqual({ start: 6, typed: ' Morning. Also Afternoon.'.length, unlogged: ' Night.'.length })
    // The laptop's copy, just before the afternoon, already credits the Mac's typing.
    // Its slow clock puts the laptop's sitting first; it is the one that took in the Mac's morning.
    const lap = r.steps.find((s) => s.event === 'sync' && s.changes.some((c) => c[2].includes('Morning')))!.sitting
    const typing = r.steps.findIndex((s) => s.sitting === lap && s.event === 'input.type')
    const before = r.steps.slice(0, typing).map((s) => s.sitting).lastIndexOf(lap)
    expect(r.steps[before]!.event).toBe('sync')
    expect(totals(r.frame(before)!.spans)).toEqual({ start: 6, typed: ' Morning. Also'.length })

    // Retyping the Mac's morning as something else breaks the Mac's chain there.
    const lines = merged.trim().split('\n')
    const at = lines.findIndex((l) => l.includes('"M"'))
    lines[at] = lines[at]!.replace('"M"', '"W"')
    expect((await replay(lines.join('\n') + '\n')).chain.broken).toBe(at + 1)
  })
})
