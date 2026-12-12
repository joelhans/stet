import { StateField, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'

/**
 * A passage both the writer and the PR's branch changed stays in the text
 * between git's conflict markers (`lib/merge.ts`), so it saves and survives a
 * reopen like any text. The editor never shows the markers: it draws the two
 * versions one above the other, tinted, under a row offering Keep yours, Keep
 * theirs, or Keep both. Either version can be edited in place before picking.
 */

interface Conflict {
  /** Start of the `<<<<<<<` line. */
  from: number
  /** End of the `>>>>>>>` line. */
  to: number
  open: { from: number; to: number }
  split: { from: number; to: number }
  close: { from: number; to: number }
  branch: string
}

function findConflicts(state: EditorState): Conflict[] {
  const doc = state.doc
  const out: Conflict[] = []
  for (let n = 1; n <= doc.lines; n++) {
    const open = doc.line(n)
    if (!open.text.startsWith('<<<<<<< ')) continue
    let split = null
    let close = null
    for (let k = n + 1; k <= doc.lines; k++) {
      const line = doc.line(k)
      if (!split && line.text === '=======') split = line
      else if (split && line.text.startsWith('>>>>>>> ')) {
        close = line
        break
      } else if (line.text.startsWith('<<<<<<< ')) break
    }
    if (!split || !close) continue
    out.push({ from: open.from, to: close.to, open, split, close, branch: close.text.slice(8).trim() })
    n = close.number
  }
  return out
}

type Choice = 'mine' | 'theirs' | 'both'

/** Replace the conflict around `pos` with the chosen version. */
function resolve(view: EditorView, pos: number, choice: Choice) {
  const c = findConflicts(view.state).find((c) => pos >= c.from && pos <= c.to)
  if (!c) return
  const doc = view.state.doc
  const mine = doc.sliceString(c.open.to + 1, c.split.from)
  const theirs = doc.sliceString(c.split.to + 1, c.close.from)
  let insert = choice === 'mine' ? mine : choice === 'theirs' ? theirs : mine + theirs
  // Take the closing line's newline with it; at the very end of the file there is none to take.
  const to = c.to < doc.length ? c.to + 1 : c.to
  if (to === c.to) insert = insert.replace(/\n$/, '')
  view.dispatch({ changes: { from: c.from, to, insert }, selection: { anchor: c.from }, userEvent: 'input' })
  view.focus()
}

class Header extends WidgetType {
  constructor(readonly branch: string) {
    super()
  }
  eq(other: Header) {
    return other.branch === this.branch
  }
  toDOM(view: EditorView) {
    const dom = document.createElement('div')
    dom.className = 'stet-conflict-head'
    const label = document.createElement('span')
    label.className = 'stet-conflict-label'
    label.textContent = 'You both changed this. Yours:'
    dom.title = `You and ${this.branch} both changed this passage`
    dom.append(label)
    for (const [choice, text] of [['mine', 'Keep yours'], ['theirs', 'Keep theirs'], ['both', 'Keep both']] as const) {
      const b = document.createElement('button')
      b.textContent = text
      b.onmousedown = (e) => e.preventDefault()
      b.onclick = () => resolve(view, view.posAtDOM(dom), choice)
      dom.append(b)
    }
    return dom
  }
  ignoreEvent() {
    return true
  }
}

class Divider extends WidgetType {
  constructor(readonly branch: string) {
    super()
  }
  eq(other: Divider) {
    return other.branch === this.branch
  }
  toDOM() {
    const dom = document.createElement('div')
    dom.className = 'stet-conflict-split'
    dom.textContent = `Theirs, on ${this.branch}:`
    return dom
  }
}

class Foot extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const dom = document.createElement('div')
    dom.className = 'stet-conflict-foot'
    return dom
  }
}

function decorate(state: EditorState): DecorationSet {
  const doc = state.doc
  const ranges: Range<Decoration>[] = []
  for (const c of findConflicts(state)) {
    ranges.push(Decoration.replace({ block: true, widget: new Header(c.branch) }).range(c.open.from, c.open.to))
    const split = doc.lineAt(c.split.from).number
    // The line over ======= reads to Markdown as a setext heading; it is marked so it can stay body text.
    for (let n = doc.lineAt(c.open.to).number + 1; n < split; n++)
      ranges.push(Decoration.line({ class: n === split - 1 ? 'stet-conflict-mine stet-conflict-over' : 'stet-conflict-mine' }).range(doc.line(n).from))
    ranges.push(Decoration.replace({ block: true, widget: new Divider(c.branch) }).range(c.split.from, c.split.to))
    for (let n = doc.lineAt(c.split.to).number + 1; n < doc.lineAt(c.close.from).number; n++)
      ranges.push(Decoration.line({ class: 'stet-conflict-theirs' }).range(doc.line(n).from))
    ranges.push(Decoration.replace({ block: true, widget: new Foot() }).range(c.close.from, c.close.to))
  }
  return Decoration.set(ranges, true)
}

export const conflictField = StateField.define<DecorationSet>({
  create: decorate,
  update: (deco, tr) => (tr.docChanged ? decorate(tr.state) : deco),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
})

export const conflictsExtension = () => conflictField
