import { describe, expect, it, vi } from 'vitest'
import { recordingClient } from '@stet/ai'
import type { FileSystem } from '../platform/index.js'
import { applyDraftLine, createRecorder, isRecording, moveRecording, recordingName, setRecording, splice } from './recorder.js'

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

const lines = (text: string | null) => (text ?? '').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>)

describe('splice', () => {
  it('rebuilds each draft from the one before', () => {
    const versions = ['The cat sat.', 'The black cat sat.', 'The black cat sat down.', 'A dog.', '', 'aaa', 'aaaa', 'aa']
    let text = versions[0]!
    for (let i = 1; i < versions.length; i++) {
      const s = splice(versions[i - 1]!, versions[i]!)
      text = applyDraftLine(text, { splice: s })
      expect(text).toBe(versions[i])
    }
    expect(splice('The cat sat.', 'The black cat sat.')).toEqual({ from: 4, to: 4, insert: 'black ' })
  })
})

describe('createRecorder', () => {
  it('keeps each event once when a branch renames a recorded file and changes its name back', async () => {
    const fs = memoryFs()
    const rec = createRecorder(fs, { doc: () => ({ text: 'Draft', draft: 1 }), where: () => ({ depth: 'shape', pass: 'p' }), header: () => ({}) })
    const a = '/draft.md'
    const b = '/post/index.mdx'
    await setRecording(a, true)
    for (const [from, to] of [[a, b], [b, a]] as const) {
      rec.open(from, await isRecording(from))
      rec.writer('save')
      await rec.flush()
      await moveRecording(fs, from, to)
      expect(await isRecording(from)).toBe(false)
      expect(await isRecording(to)).toBe(true)
    }
    rec.open(a, true)
    expect(lines(await rec.read()).map(l => l.file ?? l.action)).toEqual([a, 'save', b, 'save', a])
  })

  it('writes nothing for a file that is not being recorded', async () => {
    const fs = memoryFs()
    const rec = createRecorder(fs, { doc: () => ({ text: 'x', draft: 1 }), where: () => ({ depth: 'shape', pass: 'p1' }), header: () => ({}) })
    rec.open('/home/j/why.md', false)
    rec.writer('reply', { text: 'hi' })
    expect(rec.begin()).toBeUndefined()
    expect(await rec.read()).toBeNull()
    expect(fs.data.size).toBe(0)
  })

  it('lines up each call with the draft it read, and keeps a late call in the file it started in', async () => {
    const fs = memoryFs()
    let doc = 'First draft.'
    const rec = createRecorder(fs, { doc: () => ({ text: doc, draft: 1 }), where: () => ({ depth: 'shape', pass: 'p1' }), header: () => ({ app: '0.9.0' }) })
    let answer: (v: unknown) => void = () => {}
    const client = recordingClient({ generateJson: () => new Promise((r) => (answer = r)) }, () => rec.begin())

    rec.open('/home/j/why.md', true)
    doc = 'First draft, longer.'
    const pending = client.generateJson({ instructions: 'Read it.', input: [{ role: 'user', content: doc }], schema: { name: 'impression', schema: {} } })
    // Another file opens before the model answers.
    rec.open('/home/j/other.md', true)
    answer({ score: 3 })
    await pending
    await rec.read()

    const first = [...fs.data.entries()].find(([p]) => p.includes('why-'))!
    expect(first[0]).toBe(`/data/recordings/${recordingName('/home/j/why.md')}`)
    const [header, draft, call] = lines(first[1])
    expect(header).toMatchObject({ type: 'header', format: 1, file: '/home/j/why.md', app: '0.9.0' })
    expect(draft).toMatchObject({ type: 'draft', draft: 1, text: 'First draft, longer.' })
    expect(call).toMatchObject({ type: 'call', kind: 'impression', draftAt: draft!.id, pass: 'p1', response: { score: 3 } })
    expect(lines(await rec.read())).toHaveLength(1) // other.md has only its header
  })

  it('writes a later draft as an edit to the one before', async () => {
    const fs = memoryFs()
    let doc = 'One two three.'
    const rec = createRecorder(fs, { doc: () => ({ text: doc, draft: 1 }), where: () => ({ depth: 'line', pass: 'p1' }), header: () => ({}) })
    rec.open('/home/j/why.md', true)
    const a = rec.draft()
    expect(rec.draft()).toBe(a) // unchanged text is not written again
    doc = 'One two, three.'
    rec.draft()
    const drafts = lines(await rec.read()).filter((l) => l.type === 'draft')
    expect(drafts).toHaveLength(2)
    expect(drafts[1]).toMatchObject({ splice: { from: 7, to: 7, insert: ',' } })
    expect(drafts.reduce((t, l) => applyDraftLine(t, l as never), '')).toBe(doc)
  })
})
