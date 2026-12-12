import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { codeFolding, foldEffect, foldedRanges } from '@codemirror/language'
import { EditorSelection, type EditorState, type Extension, type Text } from '@codemirror/state'
import { ChevronDown, ChevronRight, createElement } from 'lucide'

/**
 * What an MDX post opens with before its prose: YAML frontmatter, then the
 * `import`/`export` lines. The reader never reads them (`proseOf` blanks
 * them) and the writer rarely edits them, so each is folded under one line
 * when a file opens; clicking that line unfolds it, and a "Hide" pill at the
 * end of an unfolded preamble's first line folds it again.
 */
function scanPreamble(doc: Text): { front: number; first: number; last: number } {
  let front = 0
  let n = 1
  if (doc.lines > 1 && /^---[ \t]*$/.test(doc.line(1).text)) {
    for (let i = 2; i <= doc.lines; i++) {
      if (/^---[ \t]*$/.test(doc.line(i).text)) {
        front = i
        n = i + 1
        break
      }
    }
  }
  // Import and export statements, which may run over several lines while a bracket is open; blank lines between them belong too.
  let first = 0
  let last = 0
  let depth = 0
  for (; n <= doc.lines; n++) {
    const text = doc.line(n).text
    if (depth === 0 && text.trim() === '') continue
    if (depth === 0 && !/^(import|export)\s/.test(text)) break
    if (!first) first = n
    last = n
    for (const c of text) depth += c === '{' || c === '(' || c === '[' ? 1 : c === '}' || c === ')' || c === ']' ? -1 : 0
    depth = Math.max(0, depth)
  }
  return { front, first, last }
}

export function preambleRanges(doc: Text): { from: number; to: number }[] {
  const { front, first, last } = scanPreamble(doc)
  const ranges: { from: number; to: number }[] = []
  if (front) ranges.push({ from: doc.line(1).from, to: doc.line(front).to })
  if (first && last > first) ranges.push({ from: doc.line(first).from, to: doc.line(last).to })
  return ranges
}

/** Where the preamble ends (frontmatter, then import and export lines, even a single one); 0 when there is none. A blank draft keeps everything before it. */
export function preambleEnd(doc: Text): number {
  const { front, last } = scanPreamble(doc)
  const end = Math.max(front, last)
  return end ? doc.line(end).to : 0
}

/** Fold the preamble of the document now in the view. */
export function foldPreamble(view: EditorView): void {
  const effects = preambleRanges(view.state.doc).map((r) => foldEffect.of(r))
  if (effects.length) view.dispatch({ effects })
}

/** Fold one range back, moving the cursor out of it first so the fold is not undone by the selection inside it. */
function refold(view: EditorView, range: { from: number; to: number }) {
  const head = view.state.selection.main.head
  const inside = head >= range.from && head <= range.to
  view.dispatch({ effects: foldEffect.of(range), ...(inside ? { selection: EditorSelection.cursor(Math.min(range.to + 1, view.state.doc.length)) } : {}) })
}

class HideWidget extends WidgetType {
  constructor(readonly from: number, readonly to: number) {
    super()
  }
  eq(other: HideWidget) {
    return other.from === this.from && other.to === this.to
  }
  toDOM(view: EditorView) {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'stet-fold stet-unfold'
    el.title = 'Hide'
    el.append(createElement(ChevronDown, { width: 12, height: 12, 'stroke-width': 2, 'aria-hidden': 'true' }), 'Hide')
    // mousedown, so the click does not move the cursor into the text first.
    el.onmousedown = (e) => {
      e.preventDefault()
      refold(view, { from: this.from, to: this.to })
    }
    return el
  }
}

/** A Hide pill after the first line of every preamble range that is open. */
function hidePills(state: EditorState): DecorationSet {
  const folded = foldedRanges(state)
  const pills = preambleRanges(state.doc).flatMap((r) => {
    let open = true
    folded.between(r.from, r.to, (from, to) => {
      if (from === r.from && to === r.to) open = false
    })
    return open ? [Decoration.widget({ widget: new HideWidget(r.from, r.to), side: 1 }).range(state.doc.lineAt(r.from).to)] : []
  })
  return Decoration.set(pills)
}

const hidePlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = hidePills(view.state)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || foldedRanges(u.state) !== foldedRanges(u.startState)) this.decorations = hidePills(u.state)
    }
  },
  { decorations: (p) => p.decorations },
)

function label(state: EditorState, range: { from: number; to: number }): string {
  const text = state.sliceDoc(range.from, range.to)
  if (text.startsWith('---')) {
    const lines = text.split('\n').length - 2
    return `Frontmatter, ${lines} ${lines === 1 ? 'line' : 'lines'}`
  }
  const imports = text.split('\n').filter((l) => /^import\s/.test(l)).length
  const exports = text.split('\n').filter((l) => /^export\s/.test(l)).length
  const parts = [imports && `${imports} ${imports === 1 ? 'import' : 'imports'}`, exports && `${exports} ${exports === 1 ? 'export' : 'exports'}`]
  return parts.filter(Boolean).join(', ')
}

export function preambleExtension(): Extension {
  return [
    codeFolding({
      preparePlaceholder: label,
      placeholderDOM: (_view, onclick, prepared: string) => {
        const el = document.createElement('button')
        el.type = 'button'
        el.className = 'stet-fold'
        el.title = 'Show'
        el.append(createElement(ChevronRight, { width: 12, height: 12, 'stroke-width': 2, 'aria-hidden': 'true' }), prepared || 'Folded')
        el.onclick = onclick
        return el
      },
    }),
    hidePlugin,
    EditorView.baseTheme({
      '.stet-fold': {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        margin: '0',
        padding: '1px 8px 1px 4px',
        border: '1px solid var(--color-line)',
        borderRadius: '999px',
        background: 'transparent',
        color: 'var(--color-muted)',
        fontFamily: 'var(--font-sans)',
        fontSize: '12px',
        cursor: 'pointer',
      },
      '.stet-fold:hover': { background: 'var(--color-wash)', color: 'var(--color-fg)' },
      '.stet-unfold': { marginLeft: '10px', verticalAlign: 'baseline' },
    }),
  ]
}
