import { StateField, type EditorState, type Extension } from '@codemirror/state'
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view'
import { createElement, MessageCircle } from 'lucide'

/**
 * An "Ask Stet" chip under a selection: it quotes the selected passage into
 * the conversation about the piece. `ask` returns null while asking is off
 * (no model, or another step than Shape); it is read when the selection
 * changes.
 */
export function askExtension(ask: () => ((quote: string) => void) | null): Extension {
  const tooltip = (state: EditorState): Tooltip | null => {
    const sel = state.selection.main
    const quote = state.sliceDoc(sel.from, sel.to).trim()
    if (!quote || !ask()) return null
    return {
      // Under the passage's end, so it never covers the words picked.
      pos: sel.to,
      above: false,
      arrow: false,
      create: (view) => {
        const dom = document.createElement('div')
        dom.className = 'stet-ask'
        const button = document.createElement('button')
        button.title = 'Ask Stet about this passage'
        button.append(createElement(MessageCircle, { width: 12, height: 12, 'aria-hidden': 'true' }), 'Ask Stet')
        // Keep the selection while the chip is pressed.
        button.addEventListener('mousedown', (e) => e.preventDefault())
        button.addEventListener('click', () => {
          ask()?.(quote)
          // Asked: the selection gives way, and the chip with it.
          view.dispatch({ selection: { anchor: sel.to } })
        })
        dom.append(button)
        return { dom }
      },
    }
  }
  const field = StateField.define<Tooltip | null>({
    create: tooltip,
    update: (value, tr) => (tr.docChanged || tr.selection ? tooltip(tr.state) : value),
    provide: (f) => showTooltip.from(f),
  })
  return [field, EditorView.baseTheme({ '.cm-tooltip.stet-ask': { border: 'none', background: 'transparent' } })]
}
