import { describe, expect, it } from 'vitest'
import { Text } from '@codemirror/state'
import { preambleEnd } from './preamble.js'

const end = (s: string) => {
  const doc = Text.of(s.split('\n'))
  return doc.sliceString(0, preambleEnd(doc))
}

describe('preambleEnd (what a blank draft keeps)', () => {
  it('keeps frontmatter and every import and export, even a single line, and none of the prose', () => {
    expect(end('---\ntitle: x\n---\n\nimport A from "a"\n\nexport const b = {\n  c: 1,\n}\n\nThe prose.')).toBe('---\ntitle: x\n---\n\nimport A from "a"\n\nexport const b = {\n  c: 1,\n}')
    expect(end('import A from "a"\n\nThe prose.')).toBe('import A from "a"')
    expect(end('---\ntitle: x\n---\nThe prose.')).toBe('---\ntitle: x\n---')
  })

  it('keeps nothing from plain Markdown, or from prose that only mentions importing', () => {
    expect(end('# Title\n\nimport this sentence is prose.')).toBe('')
    expect(end('---\nnot closed\n\nThe prose.')).toBe('')
  })
})
