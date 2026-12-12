import { syntaxTree } from '@codemirror/language'
import { searchPanelOpen } from '@codemirror/search'
import { Compartment, StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { proseOf } from '@stet/core'
import { conflictField } from './conflicts.js'
import { preambleEnd } from './preamble.js'

class Marker extends WidgetType {
  constructor(readonly kind: string) {
    super()
  }
  toDOM() {
    const span = document.createElement('span')
    span.className = this.kind
    return span
  }
  ignoreEvent() {
    return false
  }
}

const hide = Decoration.replace({})
const bullet = Decoration.replace({ widget: new Marker('stet-bullet') })
const bar = Decoration.replace({ widget: new Marker('stet-quote') })
const rule = Decoration.replace({ widget: new Marker('stet-rule') })
const number = Decoration.mark({ class: 'stet-number' })
const link = Decoration.mark({ class: 'stet-link' })
const code = Decoration.mark({ class: 'stet-code' })
const codeLine = Decoration.line({ class: 'stet-code-line' })

type Span = { from: number; to: number }

// Share the offset-preserving MDX mask with the word counter. Only compute
// it once per edit, never on a cursor move or scroll.
export const draftProse = StateField.define<string>({
  create: (state) => proseOf(state.doc.toString()),
  update: (text, tr) => tr.docChanged ? proseOf(tr.newDoc.toString()) : text,
})

// syntax() already styles headings, emphasis and strike. Only replace parsed
// punctuation, never line breaks or the text itself. In particular don't make
// replacements atomic: moving onto either edge reveals the source for editing.
export function markdownDecorations(state: EditorState, viewport: Span, focused: boolean): DecorationSet {
  const { doc } = state
  // Find must show hits even in destinations. Conflict widgets already own
  // their markers (which Markdown can mistake for headings and blockquotes).
  if (searchPanelOpen(state) || state.field(conflictField, false)?.size) return Decoration.none
  const ranges: Range<Decoration>[] = []
  const prose = state.field(draftProse)
  const masked = (pos: number) => prose[pos] !== state.sliceDoc(pos, pos + 1)
  const start = preambleEnd(doc)
  const active = ({ from, to }: Span) => state.selection.ranges.some((r) =>
    (!r.empty || (focused && !state.readOnly)) && r.from <= to && r.to >= from,
  )
  syntaxTree(state).iterate({
    ...viewport,
    enter(ref) {
      const { name, from, to } = ref
      if (to <= start) return false
      if (from < start || from === to) return
      if (name === 'FencedCode' || name === 'CodeBlock') {
        const first = doc.lineAt(Math.max(viewport.from, from)).number
        const last = doc.lineAt(Math.min(viewport.to, to)).number
        for (let i = first; i <= last; i++) ranges.push(codeLine.range(doc.line(i).from))
        // Leave incomplete fences alone, and don't descend into a nested language.
        const marks = ref.node.getChildren('CodeMark')
        if (marks.length === 2 && !active(ref)) for (const m of marks) ranges.push(hide.range(m.from, m.to))
        return false
      }
      if (name === 'InlineCode' && !masked(from)) ranges.push(code.range(from, to))
      if (name === 'Link' || name === 'Autolink') {
        const [open, close] = ref.node.getChildren('LinkMark')
        // Bare [brackets] need not be a link. Keep empty labels and
        // multi-line destinations visible rather than swallowing prose.
        if (!open || !close || open.to === close.from || (name === 'Link' && close.to === to)) return
        if (doc.lineAt(close.from).to < to || masked(from)) return
        ranges.push(link.range(open.to, close.from))
        if (!active(ref)) ranges.push(hide.range(from, open.to), hide.range(close.from, to))
        return
      }
      if (name === 'ListMark' || name === 'QuoteMark' || name === 'HorizontalRule') {
        if (active(doc.lineAt(from)) || masked(from)) return
        const marker = name === 'QuoteMark' ? bar : name === 'HorizontalRule' ? rule : to - from === 1 ? bullet : number
        ranges.push(marker.range(from, to))
        return
      }
      if (name === 'HeaderMark' || name === 'EmphasisMark' || name === 'StrikethroughMark' || name === 'CodeMark') {
        const parent = ref.node.parent
        if (!parent || active(parent) || masked(from)) return
        // Include the space after an opening #, but never hide a blank heading.
        if (name === 'HeaderMark' && parent.from === from) {
          const end = to + (state.sliceDoc(to, parent.to).match(/^[ \t]*/)?.[0].length ?? 0)
          if (end < parent.to) ranges.push(hide.range(from, end))
        } else ranges.push(hide.range(from, to))
      }
    },
  })
  return Decoration.set(ranges, true)
}

const preview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = markdownDecorations(view.state, view.viewport, view.hasFocus)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged ||
          syntaxTree(u.state) !== syntaxTree(u.startState) || searchPanelOpen(u.state) !== searchPanelOpen(u.startState)) {
        this.decorations = markdownDecorations(u.state, u.view.viewport, u.view.hasFocus)
      }
    }
  },
  { decorations: (p) => p.decorations },
)

const mode = new Compartment()
const live = [preview, EditorView.baseTheme({
  '.stet-bullet': { display: 'inline-block', width: '.36em', height: '.36em', borderRadius: '50%', background: 'currentColor', verticalAlign: 'middle' },
  '.stet-number': { fontWeight: '700' },
  '.stet-quote': { display: 'inline-block', height: '1.7em', verticalAlign: 'middle', borderLeft: '3px solid var(--color-line)' },
  '.stet-rule': { display: 'inline-block', width: '100%', verticalAlign: 'middle', borderTop: '1px solid var(--color-line)' },
  '.stet-link': { textDecoration: 'underline', textUnderlineOffset: '0.16em' },
  '.stet-code, .stet-code-line': { fontFamily: 'monospace', background: 'var(--color-wash)', borderRadius: '3px' },
})]

export const liveMarkdown = (enabled = true) => [draftProse, mode.of(enabled ? live : [])]

export function setLiveMarkdown(view: EditorView, enabled = true) {
  if ((mode.get(view.state) === live) !== enabled) view.dispatch({ effects: mode.reconfigure(enabled ? live : []) })
}
