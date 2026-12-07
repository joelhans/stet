import { describe, expect, it } from 'vitest'
import { mergeStreams } from './critic.js'
import { outlineOf, splitSections } from './sections.js'

const para = (n: number, word = 'word') => Array.from({ length: n }, (_, i) => `${word}${i}`).join(' ') + '.'

describe('splitSections', () => {
  it('cuts at headings and keeps offsets into the source', () => {
    const doc = `${para(80)}\n\n## Second\n\n${para(80)}\n\n## Third\n\n${para(80)}\n`
    const sections = splitSections(doc)
    expect(sections.map((s) => s.heading)).toEqual([null, '## Second', '## Third'])
    for (const s of sections) expect(doc.slice(s.from, s.to)).toBe(s.text)
    expect(sections[0]!.from).toBe(0)
    expect(sections[sections.length - 1]!.to).toBe(doc.length)
  })

  it('reads a short section together with the next one', () => {
    const doc = `# Title\n\nOne line of intro.\n\n## Body\n\n${para(100)}\n`
    const sections = splitSections(doc)
    expect(sections).toHaveLength(1)
    expect(sections[0]!.text).toBe(doc)
  })

  it('joins a short closing section to the one before it', () => {
    const doc = `## A\n\n${para(100)}\n\n## B\n\n${para(100)}\n\n## Thanks\n\nThat is all.\n`
    expect(splitSections(doc).map((s) => s.heading)).toEqual(['## A', '## B'])
  })

  it('splits a long section at a paragraph break', () => {
    const doc = `## Long\n\n${para(300, 'a')}\n\n${para(300, 'b')}\n\n${para(300, 'c')}\n`
    const sections = splitSections(doc)
    expect(sections.length).toBeGreaterThan(1)
    expect(sections.map((s) => s.text).join('')).toBe(doc)
    expect(sections[0]!.heading).toBe('## Long')
    expect(sections[1]!.heading).toBeNull()
  })

  it('is empty for an empty draft and lists headings in order', () => {
    expect(splitSections('')).toEqual([])
    const doc = `## A\n\n${para(100)}\n\n## B\n\n${para(100)}\n`
    expect(outlineOf(splitSections(doc))).toEqual(['## A', '## B'])
  })
})

describe('mergeStreams', () => {
  it('yields from each source as soon as it has something', async () => {
    // Core has no timer lib; the slow source waits on a promise the fast one resolves at its end.
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    async function* slow() {
      await gate
      yield 'slow'
    }
    async function* fast() {
      yield 'fast-1'
      yield 'fast-2'
      release()
    }
    const out: string[] = []
    for await (const v of mergeStreams([slow(), fast()])) out.push(v)
    expect(out).toEqual(['fast-1', 'fast-2', 'slow'])
  })
})
