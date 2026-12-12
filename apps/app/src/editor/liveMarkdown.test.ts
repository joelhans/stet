import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { conflictsExtension } from './conflicts.js'
import { liveMarkdown, markdownDecorations } from './liveMarkdown.js'
import { syntax } from './syntax.js'

/** Text covered by inline replacements (not marks, line styles or widgets at a point). */
function hidden(doc: string, selection?: { anchor: number; head?: number }, readOnly = false) {
  const state = EditorState.create({ doc, selection, extensions: [syntax(), conflictsExtension(), liveMarkdown(), EditorState.readOnly.of(readOnly)] })
  const decorations = markdownDecorations(state, { from: 0, to: doc.length }, !!selection)
  const pieces: string[] = []
  decorations.between(0, doc.length, (from, to, deco) => {
    if (deco.point && from < to) pieces.push(doc.slice(from, to))
  })
  return pieces
}

describe('live Markdown', () => {
  it('reveals only the formatted span being edited, including at its edges', () => {
    const doc = '# Title\n\n**bold** and *italic* ~~strike~~ `*literal*`'
    expect(hidden(doc)).toEqual(['# ', '**', '**', '*', '*', '~~', '~~', '`', '`'])
    for (const anchor of [9, 12, 17]) expect(hidden(doc, { anchor })).toEqual(['# ', '*', '*', '~~', '~~', '`', '`'])
    expect(hidden(doc, { anchor: 0, head: doc.length })).toEqual([])
  })

  it('keeps link labels, bare brackets and empty links, exposing destinations for a selection in either pane', () => {
    const doc = '[read](url "title") [plain] [](url)'
    expect(hidden(doc, { anchor: 2 }, true)).toEqual(['[', '](url "title")'])
    for (const readOnly of [true, false]) expect(hidden(doc, { anchor: 3, head: 1 }, readOnly)).toEqual([])
  })

  it('leaves fenced contents alone and never replaces a newline', () => {
    const doc = '- one\n- two\n\n> Three\n\n---\n\n```md\n**four**\n```'
    expect(hidden(doc)).toEqual(['-', '-', '>', '---', '```', '```'])
    expect(hidden(doc, { anchor: doc.indexOf('four') })).toEqual(['-', '-', '>', '---'])
    expect(hidden('```\n**still typing**')).toEqual([])
  })

  it('leaves preambles, MDX expressions and merge conflicts in source', () => {
    const doc = '---\ntitle: "*title*"\n---\nimport thing from "**here**"\n\n<Thing name="*name*" />\n\n{"**test**"} and *text*'
    expect(hidden(doc)).toEqual(['*', '*'])
    expect(hidden('<<<<<<< yours\n**one**\n=======\n*two*\n>>>>>>> theirs')).toEqual([])
  })
})
